import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { BaileysStateStore } from './store.js';

test('session credentials survive encryption without exposing keys and cannot be moved between accounts', () => {
  const pool = new Pool();
  const store = new BaileysStateStore(pool, randomBytes(32).toString('base64'));
  const credentials = { privateKey: randomBytes(32), token: 'session-token-private' };
  const encrypted = store.encrypt(credentials, 'account-a:creds');
  assert.equal(encrypted.includes(credentials.token), false);
  assert.deepEqual(store.decrypt(encrypted, 'account-a:creds'), credentials);
  assert.throws(() => store.decrypt(encrypted, 'account-b:creds'));
  const corrupted = Buffer.from(encrypted, 'base64');
  corrupted[corrupted.length - 1] = corrupted[corrupted.length - 1]! ^ 1;
  assert.throws(() => store.decrypt(corrupted.toString('base64'), 'account-a:creds'));
});

test('new metadata stays durable when an older backend returns success without the import protocol acknowledgment', async () => {
  const originalFetch = globalThis.fetch;
  let pending = true; let retries = 0; let compatible = false;
  const callbackId = 'callback-a';
  let ciphertext = '';
  const pool = { query: async (sql: string) => {
    if (sql.startsWith('SELECT')) return { rows: pending ? [{ Id: callbackId, Ciphertext: ciphertext }] : [] };
    if (sql.startsWith('DELETE')) pending = false;
    if (sql.startsWith('UPDATE')) retries++;
    return { rows: [] };
  } };
  const store = new BaileysStateStore(pool as never, randomBytes(32).toString('base64'));
  const payload = { event: 'chats', data: [{ id: '120363999999@g.us', name: 'مجموعة اختبار' }] };
  ciphertext = store.encrypt(payload, `callback:${callbackId}`);
  globalThis.fetch = async () => new Response('{}', { status: 200, headers: compatible ? { 'X-Massar-WhatsApp-Protocol': '2' } : {} });
  try {
    await store.deliverCallbacks('https://unused.test', 'test', async callback => callback);
    assert.equal(pending, true); assert.equal(retries, 1);
    compatible = true;
    await store.deliverCallbacks('https://unused.test', 'test', async callback => callback);
    assert.equal(pending, false);
  } finally { globalThis.fetch = originalFetch; }
});
