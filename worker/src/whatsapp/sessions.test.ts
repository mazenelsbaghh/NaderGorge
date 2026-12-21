import assert from 'node:assert/strict';
import test from 'node:test';
import { connectionSnapshot } from './sessions.js';

test('connection state exposes a live QR to status polling', () => {
  const snapshot = connectionSnapshot('connecting', 'data:image/png;base64,dGVzdA==', 31_000, 1_000);

  assert.deepEqual(snapshot, {
    instance: { state: 'connecting' },
    base64: 'data:image/png;base64,dGVzdA==',
    qrExpiresAt: 31_000,
  });
});

test('connection state never exposes an expired QR', () => {
  assert.deepEqual(
    connectionSnapshot('connecting', 'data:image/png;base64,b2xk', 1_000, 1_000),
    { instance: { state: 'connecting' } },
  );
});

test('a new connect request replaces a pairing session stalled without a QR', async () => {
  const { BaileysSessions } = await import('./sessions.js');
  const sessions = new BaileysSessions({} as never, {} as never);
  let ended = false;
  let opened = false;
  sessions['sessions'].set('session-a', {
    accountId: 'support-a', socket: { end: () => { ended = true; } },
    state: 'connecting', stopped: false, retries: 0, lastProgressAt: Date.now() - 46_000,
  } as never);
  sessions['open'] = async () => {
    opened = true;
    return { state: 'connecting', qr: 'data:image/png;base64,dGVzdA==', qrExpiresAt: Date.now() + 30_000 } as never;
  };

  const snapshot = await sessions.connection('session-a');
  assert.equal(ended, true);
  assert.equal(opened, true);
  assert.equal(snapshot.base64, 'data:image/png;base64,dGVzdA==');
  sessions.close();
});

test('phone replies and historical messages enter the durable callback queue', async () => {
  const { BaileysSessions } = await import('./sessions.js');
  const queued: unknown[] = [];
  const store = { manualOnly: async () => false, enqueue: async (_account: string, payload: unknown) => { queued.push(payload); } };
  const sessions = new BaileysSessions({} as never, store as never);
  const session = { accountId: 'support-a', socket: {} } as never;
  await sessions['receive']('session-a', session, {
    key: { remoteJid: '201099999999@s.whatsapp.net', id: 'mobile-1', fromMe: true },
    message: { conversation: 'phone reply' }, messageTimestamp: 1789236000,
  });
  await sessions['receive']('session-a', session, {
    key: { remoteJid: '201099999999@s.whatsapp.net', id: 'old-1' },
    message: { conversation: 'old message' }, messageTimestamp: 1789235000,
  }, true);
  assert.equal(queued.length, 2);
  const callbacks = queued as Array<{ history: boolean; data: { key: { fromMe?: boolean }; messageTimestamp: string } }>;
  assert.equal(callbacks[0]?.data.key.fromMe, true);
  assert.equal(callbacks[0]?.history, false);
  assert.equal(callbacks[1]?.history, true);
  assert.equal(callbacks[1]?.data.messageTimestamp, '1789235000');
});

test('a phone mapping arriving late is resolved on a subsequent delivery attempt', async () => {
  const { BaileysSessions } = await import('./sessions.js');
  const sessions = new BaileysSessions({} as never, {} as never);
  let phone: string | null = null;
  sessions['sessions'].set('session-a', { socket: { signalRepository: { lidMapping: {
    getPNForLID: async () => phone,
  } } } } as never);
  const callback = { sessionId: 'session-a', event: 'message', data: {
    key: { remoteJid: '123@lid', id: 'message-1' } as { remoteJid: string; id: string; remoteJidAlt?: string },
  } };
  await assert.rejects(sessions.prepareCallback(callback), /mapping pending/);
  phone = '201099999999@s.whatsapp.net';
  assert.equal(await sessions.prepareCallback(callback), callback);
  assert.equal(callback.data.key.remoteJidAlt, phone);
});


test('manual accounts import live inbound messages as history to suppress support automation on older backends', async () => {
  const { BaileysSessions } = await import('./sessions.js');
  const queued: unknown[] = [];
  const store = { manualOnly: async () => true, enqueue: async (_account: string, payload: unknown) => { queued.push(payload); } };
  const sessions = new BaileysSessions({} as never, store as never);
  await sessions['receive']('session-a', { accountId: 'monitor-a', socket: {} } as never, {
    key: { remoteJid: '201099999999@s.whatsapp.net', id: 'monitor-inbound' },
    message: { conversation: 'new inbound' }, messageTimestamp: 1789236000,
  });
  assert.equal((queued[0] as { history: boolean }).history, true);
});

for (const initialState of ['connecting', 'close']) {
  test(`discarding an unpaired ${initialState} socket clears credentials without authenticated logout`, async () => {
    const { BaileysSessions } = await import('./sessions.js');
    const { BaileysStateStore } = await import('./store.js');
    let authRows = 1; let ended = false;
    const pool = { query: async (sql: string) => {
      if (sql.startsWith('DELETE FROM live_support_baileys_auth')) authRows = 0;
      return { rows: [] };
    } } as never;
    const sessions = new BaileysSessions(pool, new BaileysStateStore(pool, Buffer.alloc(32).toString('base64')));
    sessions['sessions'].set('session-a', { accountId: 'support-a', state: initialState, stopped: false, retries: 0,
      lastProgressAt: Date.now(), socket: { end: () => { ended = true; }, logout: async () => { throw new Error('Cannot logout an unpaired socket'); } },
    } as never);
    await sessions.logout('session-a');
    assert.equal(ended, true); assert.equal(authRows, 0); assert.equal(sessions.state('session-a')?.instance.state, 'close');
    sessions.close();
  });
}

test('discarding a session absent after restart clears only that account credentials', async () => {
  const { BaileysSessions } = await import('./sessions.js');
  const { BaileysStateStore } = await import('./store.js');
  const auth = new Set(['support-a', 'support-b']);
  const pool = { query: async (sql: string, parameters: string[]) => {
    if (sql.startsWith('SELECT')) return { rows: [{ Id: 'support-a' }] };
    if (sql.startsWith('DELETE FROM live_support_baileys_auth')) auth.delete(parameters[0]!);
    return { rows: [] };
  } } as never;
  const sessions = new BaileysSessions(pool, new BaileysStateStore(pool, Buffer.alloc(32).toString('base64')));
  await sessions.logout('session-a'); await sessions.logout('session-a');
  assert.deepEqual([...auth], ['support-b']); sessions.close();
});

test('a delayed disconnect is refreshed from the matching current session only', async () => {
  const { BaileysSessions } = await import('./sessions.js');
  const sessions = new BaileysSessions({} as never, {} as never);
  sessions['sessions'].set('a', { state: 'open', socket: { user: { id: '201000000001@s.whatsapp.net' } } } as never);
  const delayed = { sessionId: 'a', event: 'connection', data: { state: 'close' } };
  assert.deepEqual(await sessions.prepareCallback(delayed), {
    ...delayed, data: { state: 'open', wuid: '201000000001@s.whatsapp.net' },
  });
  await assert.rejects(sessions.prepareCallback({ ...delayed, sessionId: 'b' }), /restore pending/);
});

test('live manual messages remain history for the backend but are scheduled separately from sync', async () => {
  const { BaileysSessions } = await import('./sessions.js');
  const events: unknown[] = [];
  const store = { manualOnly: async () => true, enqueue: async (_: string, payload: {history: boolean}, source: string) => {
    events.push([payload.history, source]);
  } };
  const sessions = new BaileysSessions({} as never, store as never);
  const item = { key: { remoteJid: '201000000001@s.whatsapp.net', id: 'mock' }, message: { conversation: 'test' } };
  for (const history of [false, true]) await sessions['receive']('a', { accountId: 'a' } as never, item, history);
  assert.deepEqual(events, [[true, 'live'], [true, 'history']]);
});

test('an unresolved sender cannot borrow a mapping from another account', async () => {
  const { BaileysSessions } = await import('./sessions.js');
  const sessions = new BaileysSessions({} as never, {} as never);
  for (const id of ['a', 'b']) {
    sessions['sessions'].set(id, { socket: { signalRepository: { lidMapping: {
      getPNForLID: async () => id === 'a' ? '201000000001@s.whatsapp.net' : null,
    } } } } as never);
  }
  const unresolved = { sessionId: 'b', event: 'message', data: { key: { remoteJid: '123@lid' } } };
  await assert.rejects(sessions.prepareCallback(unresolved), /mapping pending/);
  const resolved = await sessions.prepareCallback({ ...structuredClone(unresolved), sessionId: 'a' });
  assert.deepEqual(resolved, { sessionId: 'a', event: 'message', data: {
    key: { remoteJid: '123@lid', remoteJidAlt: '201000000001@s.whatsapp.net' },
  } });
  assert.equal('remoteJidAlt' in unresolved.data.key, false);
});
