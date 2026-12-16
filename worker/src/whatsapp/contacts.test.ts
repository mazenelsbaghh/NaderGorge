import assert from 'node:assert/strict';
import test from 'node:test';
import { whatsAppContact } from './contacts.js';
import { BaileysSessions } from './sessions.js';

test('provider contact names and usernames stay distinct and a LID is never treated as a phone number', () => {
  assert.deepEqual(whatsAppContact({ id: '123456789@lid', name: ' اسم محفوظ ', notify: 'اسم البروفايل', username: ' real_alias ' }), {
    aliases: ['123456789@lid'], phone: undefined, profile: { name: 'اسم محفوظ', username: 'real_alias' },
  });
  const linked = whatsAppContact({ id: '123@lid', phoneNumber: '201099999999@s.whatsapp.net', notify: 'اسم البروفايل' });
  assert.equal(linked.phone, '201099999999'); assert.equal(linked.profile.name, 'اسم البروفايل');
});

test('contact aliases reach durable historical message callbacks and partial updates retain the known name', async () => {
  const callbacks: Array<{ event: string; data: { contactName?: string; contactUsername?: string } }> = [];
  const store = { manualOnly: async () => true, enqueue: async (_account: string, payload: unknown) => { callbacks.push(payload as typeof callbacks[number]); } };
  const sessions = new BaileysSessions({} as never, store as never);
  const session = { accountId: 'account-a' } as never;
  await sessions['rememberContacts']('session-a', session, [{ id: '123@lid', phoneNumber: '201099999999@s.whatsapp.net', name: 'اسم صاحب الرقم', username: 'old_alias' }]);
  await sessions['rememberContacts']('session-a', session, [{ id: '123@lid', username: 'new_alias' }]);
  await sessions['receive']('session-a', session, { key: { remoteJid: '123@lid', id: 'history-a', fromMe: true },
    pushName: 'اسم صاحب الحساب نفسه', message: { conversation: 'رسالة محفوظة' } }, true);
  assert.equal(callbacks[0]?.event, 'contacts');
  assert.equal(callbacks.at(-1)?.event, 'message');
  assert.equal(callbacks.at(-1)?.data.contactName, 'اسم صاحب الرقم');
  assert.equal(callbacks.at(-1)?.data.contactUsername, 'new_alias');
  sessions.close();
});
