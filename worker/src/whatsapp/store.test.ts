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

test('a slow import cannot block a new connection, another account or a live message on the next tick', async () => {
  const originalFetch = globalThis.fetch;
  const rows = new Map<string, { Id: string; AccountId: string; Lane: string; Ciphertext: string }>();
  const pool = { query: async (sql: string, params: string[]) => {
    if (sql.startsWith('SELECT')) return { rows: [...rows.values()] };
    if (sql.startsWith('DELETE')) rows.delete(params[0]!);
    return { rows: [] };
  } };
  const store = new BaileysStateStore(pool as never, randomBytes(32).toString('base64'));
  function queue(id: string, account: string, lane: string, providerId = id) {
    const event = lane === 'connection' ? 'connection' : 'message';
    rows.set(id, { Id: id, AccountId: account, Lane: lane, Ciphertext: store.encrypt(
      { event, id, data: { key: { id: providerId } } }, 'callback:' + id) });
  }
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const delivered: string[] = [];
  globalThis.fetch = async (_url, init) => {
    const id = JSON.parse(String(init?.body)).id;
    delivered.push(id);
    if (id === 'slow') { started.resolve(); await release.promise; }
    return new Response('{}', { headers: { 'X-Massar-WhatsApp-Protocol': '2' } });
  };
  const tick = () => store.deliverCallbacks('https://unused.test', 'test', async value => value);
  try {
    queue('slow', 'a', 'legacy');
    const first = tick();
    await started.promise;
    queue('status', 'a', 'connection');
    queue('second', 'b', 'legacy', 'slow');
    queue('copy', 'a', 'live', 'slow');
    queue('new', 'a', 'live');
    await tick();
    assert.deepEqual(delivered.sort(), ['new', 'second', 'slow', 'status']);
    assert.deepEqual([...rows.keys()], ['slow', 'copy']);
    release.resolve();
    await first;
    assert.deepEqual([...rows.keys()], ['copy']);
  } finally { release.resolve(); globalThis.fetch = originalFetch; }
});

test('missing mappings keep their encrypted row and do not prevent delivery of the next message', async () => {
  const originalFetch = globalThis.fetch;
  const actions: string[] = [];
  const rows: unknown[] = [];
  const pool = { query: async (sql: string, params: string[]) => {
    if (sql.startsWith('SELECT')) return { rows };
    actions.push(sql.split(' ')[0] + ':' + params[0]);
    return { rows: [] };
  } };
  const store = new BaileysStateStore(pool as never, randomBytes(32).toString('base64'));
  for (const id of ['pending','ready']) rows.push({ Id: id, AccountId: 'a', Lane: 'live',
    Ciphertext: store.encrypt({ event: 'message', id }, 'callback:' + id) });
  globalThis.fetch = async () => new Response('{}', { headers: { 'X-Massar-WhatsApp-Protocol': '2' } });
  try {
    await store.deliverCallbacks('https://unused.test', 'test', async payload => {
      if ((payload as {id: string}).id === 'pending') throw new Error('Phone mapping pending');
      return payload;
    });
    assert.deepEqual(actions, ['UPDATE:pending', 'DELETE:ready']);
  } finally { globalThis.fetch = originalFetch; }
});

test('live media, text and history use independent scheduling tags without changing webhook semantics', async () => {
  const tags: unknown[] = [];
  const pool = { query: async (_sql: string, params: string[]) => {
    const [id, , encrypted, tag] = params;
    const event = store.decrypt<{ event: string; history: boolean }>(encrypted!, 'callback:' + id);
    tags.push([tag, event.event, event.history]);
    return { rows: [] };
  } };
  const store = new BaileysStateStore(pool as never, randomBytes(32).toString('base64'));
  const video = { event: 'message', history: true, data: { message: { videoMessage: {} } } };
  await store.enqueue('a', video, 'live');
  await store.enqueue('a', video, 'history');
  await store.enqueue('a', { event: 'message', history: false, data: { message: { conversation: 'test' } } }, 'live');
  assert.deepEqual(tags, [['live-media', 'message', true], ['history', 'message', true], ['live', 'message', false]]);
});
