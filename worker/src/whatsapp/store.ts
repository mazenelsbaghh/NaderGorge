import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { BufferJSON, initAuthCreds, proto, type AuthenticationCreds, type AuthenticationState, type SignalDataTypeMap } from '@whiskeysockets/baileys';
import type { Pool } from 'pg';

type CallbackRow = { Id: string; AccountId: string; Lane: string; Ciphertext: string };

// Rank IDs only. A history import can contain tens of thousands of large encrypted envelopes.
const dueCallbacks = `SELECT c."Id", c."AccountId", c."Ciphertext", due."Lane"
  FROM (
    SELECT "Id", "Lane", row_number() OVER (
      PARTITION BY "AccountId", "Lane" ORDER BY "NextAttemptAt", "Id"
    ) AS position
    FROM (
      SELECT "Id", "AccountId", "NextAttemptAt",
        CASE
          WHEN "EventType"='connection' THEN 'connection'
          WHEN "Attempts">0 THEN 'retry'
          WHEN "EventType" IS NULL THEN 'legacy'
          WHEN "EventType" IN ('contacts','chats') THEN 'directory'
          WHEN "EventType" IN ('message','history') THEN 'import'
          WHEN "EventType"='receipt' THEN 'receipt'
          WHEN "EventType"='live-media' THEN 'media'
          ELSE 'live'
        END COLLATE "C" AS "Lane"
      FROM live_support_baileys_callbacks WHERE "NextAttemptAt"<=NOW()
    ) classified
  ) due CROSS JOIN LATERAL (
    SELECT "Id", "AccountId", "Ciphertext" FROM live_support_baileys_callbacks WHERE "Id"=due."Id" LIMIT 1
  ) c
  WHERE due.position<=20 ORDER BY due.position`;

function containsMedia(payload: unknown): boolean {
  const content = (payload as { data?: { message?: Record<string, unknown> } })?.data?.message;
  return ['imageMessage', 'audioMessage', 'videoMessage', 'documentMessage'].some(type => content?.[type]);
}

export class BaileysStateStore {
  private readonly key: Buffer;
  private readonly writes = new Map<string, Promise<void>>();
  private selecting = false;
  private readonly inFlightMessages = new Set<string>();
  private readonly activeBatches = new Set<string>();
  constructor(private readonly pool: Pool, encodedKey: string) {
    this.key = Buffer.from(encodedKey, 'base64');
    if (this.key.length !== 32) throw new Error('BAILEYS_AUTH_KEY must be a base64-encoded 32-byte key.');
  }

  encrypt(value: unknown, context: string): string {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    cipher.setAAD(Buffer.from(context));
    const bytes = Buffer.concat([cipher.update(JSON.stringify(value, BufferJSON.replacer)), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), bytes]).toString('base64');
  }

  decrypt<T>(value: string, context: string): T {
    const bytes = Buffer.from(value, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString(), BufferJSON.reviver) as T;
  }

  private async read<T>(accountId: string, key: string): Promise<T | undefined> {
    await this.writes.get(accountId);
    const result = await this.pool.query<{ Ciphertext: string }>(
      'SELECT "Ciphertext" FROM live_support_baileys_auth WHERE "AccountId"=$1 AND "Key"=$2', [accountId, key]);
    return result.rows[0] ? this.decrypt<T>(result.rows[0].Ciphertext, `${accountId}:${key}`) : undefined;
  }

  private persist(accountId: string, entries: [string, unknown][]): Promise<void> {
    const snapshot = entries.map(([key, value]) => [key, value == null ? null : this.encrypt(value, `${accountId}:${key}`)] as const);
    const previous = this.writes.get(accountId) ?? Promise.resolve();
    const pending = previous.catch(() => undefined).then(async () => {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        for (const [key, encrypted] of snapshot) {
          if (encrypted === null) await client.query('DELETE FROM live_support_baileys_auth WHERE "AccountId"=$1 AND "Key"=$2', [accountId, key]);
          else await client.query(`INSERT INTO live_support_baileys_auth ("Id","AccountId","Key","Ciphertext","CreatedAt")
            VALUES ($1,$2,$3,$4,NOW()) ON CONFLICT ("AccountId","Key") DO UPDATE SET "Ciphertext"=EXCLUDED."Ciphertext","UpdatedAt"=NOW()`,
          [randomUUID(), accountId, key, encrypted]);
        }
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
    });
    this.writes.set(accountId, pending);
    return pending.finally(() => { if (this.writes.get(accountId) === pending) this.writes.delete(accountId); });
  }

  async auth(accountId: string): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void> }> {
    const creds = await this.read<AuthenticationCreds>(accountId, 'creds') ?? initAuthCreds();
    const state: AuthenticationState = {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const values: { [id: string]: SignalDataTypeMap[T] } = {};
          for (const id of ids) {
            const value = await this.read<SignalDataTypeMap[T]>(accountId, `${type}:${id}`);
            if (value !== undefined) values[id] = type === 'app-state-sync-key'
              ? proto.Message.AppStateSyncKeyData.fromObject(value as unknown as Record<string, unknown>) as unknown as SignalDataTypeMap[T] : value;
          }
          return values;
        },
        set: async values => {
          const updates: [string, unknown][] = [];
          for (const [type, entries] of Object.entries(values))
            for (const [id, value] of Object.entries(entries ?? {})) updates.push([`${type}:${id}`, value]);
          await this.persist(accountId, updates);
        },
      },
    };
    return { state, saveCreds: () => this.persist(accountId, [['creds', creds]]) };
  }

  async manualOnly(accountId: string): Promise<boolean> {
    const result = await this.pool.query<{ ManualOnly: boolean }>(
      'SELECT "ManualOnly" FROM live_support_whatsapp_accounts WHERE "Id"=$1', [accountId]);
    if (!result.rows[0]) throw new Error('WhatsApp account not found');
    return result.rows[0].ManualOnly;
  }

  async clear(accountId: string): Promise<void> {
    await this.writes.get(accountId);
    await this.pool.query('DELETE FROM live_support_baileys_auth WHERE "AccountId"=$1', [accountId]);
  }

  async enqueue(accountId: string, payload: unknown, source?: 'live' | 'history'): Promise<void> {
    const id = randomUUID();
    // Only the scheduling tag changes. The webhook still receives the original event and history flag.
    const eventType = source === 'live' && containsMedia(payload)
      ? 'live-media' : source ?? (payload as { event?: string }).event ?? null;
    await this.pool.query(`INSERT INTO live_support_baileys_callbacks ("Id","AccountId","Ciphertext","EventType","Attempts","NextAttemptAt","CreatedAt")
      VALUES ($1,$2,$3,$4,0,NOW(),NOW())`, [id, accountId, this.encrypt(payload, `callback:${id}`), eventType]);
  }

  async deliverCallbacks(url: string, token: string, prepare: (payload: unknown) => Promise<unknown>): Promise<void> {
    // The bridge has a singleton advisory lock. Skip batches busy when the query started,
    // even if their last row is acknowledged while PostgreSQL returns its snapshot.
    if (this.selecting) return;
    this.selecting = true;
    const busy = new Set(this.activeBatches);
    const batches = new Map<string, CallbackRow[]>();
    try {
      const result = await this.pool.query<CallbackRow>(dueCallbacks);
      for (const row of result.rows) {
        const key = `${row.AccountId}:${row.Lane}`;
        if (busy.has(key)) continue;
        const rows = batches.get(key) ?? [];
        rows.push(row);
        batches.set(key, rows);
      }
    } finally { this.selecting = false; }
    await Promise.all([...batches].map(async ([key, rows]) => {
      this.activeBatches.add(key);
      try {
        for (const row of rows) await this.deliverOne(row, url, token, prepare);
      } finally { this.activeBatches.delete(key); }
    }));
  }

  private async deliverOne(row: CallbackRow, url: string, token: string, prepare: (payload: unknown) => Promise<unknown>): Promise<void> {
    let messageKey: string | undefined;
    try {
      const payload = await prepare(this.decrypt(row.Ciphertext, `callback:${row.Id}`));
      // Live delivery and a history import can contain the same provider message.
      const event = payload as { event?: string; data?: { key?: { id?: string } } };
      if (event.event === 'message' && event.data?.key?.id) {
        const key = JSON.stringify([row.AccountId, event.data.key.id]);
        if (this.inFlightMessages.has(key)) return;
        messageKey = key;
        this.inFlightMessages.add(key);
      }
      // The backend can spend up to 180 seconds downloading any media before persisting it.
      const timeout = containsMedia(payload) ? 200_000 : 20_000;
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Baileys-Token': token },
        body: JSON.stringify(payload, BufferJSON.replacer), signal: AbortSignal.timeout(timeout) });
      await response.body?.cancel();
      // Old backends acknowledge unknown event kinds; retain them until a compatible node handles the import.
      if (!response.ok || response.headers.get('X-Massar-WhatsApp-Protocol') !== '2') throw new Error('Compatible callback acknowledgment pending');
      await this.pool.query('DELETE FROM live_support_baileys_callbacks WHERE "Id"=$1', [row.Id]);
    } catch {
      // Retain the encrypted payload until the backend acknowledges it; message IDs deduplicate retries.
      await this.pool.query(`UPDATE live_support_baileys_callbacks SET "Attempts"="Attempts"+1,
        "NextAttemptAt"=NOW()+INTERVAL '1 second' * LEAST(900,30 * (1 << LEAST("Attempts",5)))
        WHERE "Id"=$1`, [row.Id]);
    } finally {
      if (messageKey) this.inFlightMessages.delete(messageKey);
    }
  }
}
