import assert from 'node:assert/strict';
import test from 'node:test';
import { whatsAppChat } from './chats.js';
import { BaileysSessions, contactJid } from './sessions.js';

test('chat metadata preserves groups and pin changes without treating a LID as a phone', () => {
  assert.deepEqual(whatsAppChat({ id: '120363999999@g.us', name: ' جروب المراجعة ', pinned: 1234 }), {
    id: '120363999999@g.us', name: 'جروب المراجعة', pinned: 1234,
  });
  assert.deepEqual(whatsAppChat({ id: '201099999999@s.whatsapp.net', pinned: null }), { id: '201099999999', pinned: 0 });
  assert.deepEqual(whatsAppChat({ id: '123@lid' }), { id: '123@lid' });
  assert.equal(whatsAppChat({ id: 'status@broadcast' }), undefined);
  assert.equal(contactJid('120363999999@g.us'), '120363999999@g.us');
  assert.throws(() => contactJid('malicious@g.us'));
});

test('manual group history is durable with its group title and normal support accounts still ignore it', async () => {
  const queued: Array<{ event: string; history?: boolean; data: { groupName?: string; key?: { participant?: string } } }> = [];
  let manualOnly = true;
  const store = { manualOnly: async () => manualOnly, enqueue: async (_account: string, payload: unknown) => { queued.push(payload as typeof queued[number]); } };
  const sessions = new BaileysSessions({} as never, store as never);
  const session = { accountId: 'account-a' } as never;
  await sessions['rememberChats']('session-a', session, [{ id: '120363999999@g.us', name: 'جروب المراجعة', pinned: 200 }]);
  const message = { key: { id: 'group-history-1', remoteJid: '120363999999@g.us', participant: '201099999999@s.whatsapp.net' },
    pushName: 'اسم المرسل', message: { conversation: 'جملة من الجروب' } };
  await sessions['receive']('session-a', session, message, true);
  assert.equal(queued[0]?.event, 'chats');
  assert.equal(queued[1]?.data.groupName, 'جروب المراجعة'); assert.equal(queued[1]?.history, true);
  assert.equal(queued[1]?.data.key?.participant, '201099999999@s.whatsapp.net');
  manualOnly = false;
  await sessions['receive']('session-a', session, message);
  assert.equal(queued.length, 2);
  sessions.close();
});

test('a pinned chat with a delayed phone mapping stays retryable until the provider supplies the mapping', async () => {
  const sessions = new BaileysSessions({} as never, {} as never);
  let phone: string | null = null;
  sessions['sessions'].set('session-a', { socket: { signalRepository: { lidMapping: { getPNForLID: async () => phone } } } } as never);
  const callback = { sessionId: 'session-a', event: 'chats', data: [{ id: '123@lid', pinned: 99 }] };
  await assert.rejects(sessions.prepareCallback(callback), /mapping pending/);
  phone = '201099999999@s.whatsapp.net';
  await sessions.prepareCallback(callback); assert.equal(callback.data[0]?.id, '201099999999');
});
