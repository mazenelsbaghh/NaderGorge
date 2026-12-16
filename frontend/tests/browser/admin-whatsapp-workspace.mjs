import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';

const accountA = { id: '74000000-0000-0000-0000-000000000001', name: 'رقم الإدارة', phoneNumber: '201011111111', status: 'Connected', isEnabled: true, manualOnly: true };
const accountB = { ...accountA, id: '74000000-0000-0000-0000-000000000002', name: 'رقم السنتر' };
async function prepare(page) {
  const user = { id: '74000000-0000-0000-0000-000000000099', fullName: 'أدمن الاختبار', roles: ['Admin'], permissions: [], profileComplete: true, allowedDomains: ['admin'], allowedNavbarItems: [], authorizationVersion: 1 };
  await page.addInitScript(account => { localStorage.setItem('accessToken', 'synthetic-admin-token'); localStorage.setItem('user', JSON.stringify(account)); }, user);
  const accounts = [accountA, accountB]; const writes = [];
  await page.route('**/api/**', async route => {
    const request = route.request(); const path = new URL(request.url()).pathname;
    let response = [];
    if (path.endsWith('/auth/session')) response = { user, authorizationVersion: 1 };
    if (path.endsWith('/public/settings')) response = { maintenanceMode: false };
    if (path.endsWith('/connections/whatsapp')) response = accounts;
    if (path.endsWith('/chats')) {
      const id = path.includes(accountA.id) ? 'contact-a' : 'contact-b';
      response = { items: [{ conversationId: id, displayName: id === 'contact-a' ? 'عميل الإدارة' : 'عميل السنتر', phoneNumber: '01099999999', lastMessageAt: '2026-12-16T10:00:00Z', preview: 'رسالة اختبار' }], hasMore: false };
    }
    if (path.endsWith('/whatsapp-thread/messages')) {
      const id = path.includes('contact-a') ? 'a' : 'b';
      response = { items: [{ id, conversationId: `contact-${id}`, senderType: 'Guest', type: 'Text', content: `محتوى الرقم ${id}`, sentAt: '2026-12-16T10:00:00Z', externalDeliveryStatus: 'received' }] };
    }
    if (request.method() === 'DELETE' && path.includes('/connections/whatsapp/')) {
      writes.push(path);
      const index = accounts.findIndex(account => path.endsWith('/' + account.id));
      response = { ...accounts[index], status: 'Archived', isEnabled: false }; accounts.splice(index, 1);
    }
    if (request.method() === 'POST') {
      writes.push(path);
      if (path.endsWith('/whatsapp/manual')) { response = { ...accountA, id: '74000000-0000-0000-0000-000000000003', name: request.postDataJSON().name, status: 'Created', phoneNumber: null }; accounts.push(response); }
      if (path.endsWith('/connect')) response = { account: { ...accounts.at(-1), status: 'AwaitingQr' }, qrDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1kAAAAASUVORK5CYII=', qrExpiresAt: new Date(Date.now() + 30000).toISOString() };
      if (path.endsWith('/messages')) { response = { replayed: false, message: { id: 'sent-1', conversationId: 'contact-b', senderType: 'Admin', type: 'Text', content: request.postDataJSON().content, sentAt: '2026-12-16T10:01:00Z', externalDeliveryStatus: 'Pending' } }; }
      if (path.endsWith('/connection')) response = { account: { ...accounts.at(-1), status: 'Connected' } };
    }
    await route.fulfill({ json: { success: true, data: response } });
  });
  await page.goto(`${process.env.MASSAR_TEST_BASE_URL || 'http://admin.lvh.me:8738'}/admin/whatsapp`);
  await expect(page.getByRole('button', { name: /رقم الإدارة/ }).first()).toBeVisible();
  return writes;
}

test('shared number tabs isolate messages and remain after reload with manual send controls', { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage(); const writes = await prepare(page);
    await page.getByRole('button', { name: /عميل الإدارة/ }).click();
    await expect(page.locator('article').filter({ hasText: 'محتوى الرقم a' })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /رقم السنتر/ }).first().click();
    await expect(page.locator('article').filter({ hasText: 'محتوى الرقم a' })).toHaveCount(0);
    await page.getByRole('button', { name: /عميل السنتر/ }).click();
    await expect(page.locator('article').filter({ hasText: 'محتوى الرقم b' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'إرسال', exact: true })).toBeVisible(); assert.deepEqual(writes, []);
    await page.getByRole('textbox', { name: 'رسالة من رقم السنتر' }).fill('رد يدوي تجريبي');
    await page.getByRole('button', { name: 'إرسال', exact: true }).click();
    await expect(page.locator('article').filter({ hasText: 'رد يدوي تجريبي' })).toBeVisible();
    assert.equal(writes[0], `/api/live-support/connections/whatsapp/${accountB.id}/chats/contact-b/messages`);
    await page.reload(); await expect(page.getByRole('button', { name: /رقم السنتر/ }).first()).toBeVisible();
  } finally { await browser.close(); }
});

test('new shared monitor tab persists before QR pairing and can be connected', { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage(); const writes = await prepare(page);
    await page.getByRole('button', { name: 'تاب جديد', exact: true }).click();
    await page.getByLabel('اسم التاب').fill('رقم إضافي');
    await page.getByRole('button', { name: 'إضافة التاب', exact: true }).click();
    await expect(page.getByRole('button', { name: /رقم إضافي/ }).first()).toBeVisible();
    await page.getByRole('button', { name: 'عرض رمز الربط', exact: true }).click();
    await expect(page.getByRole('img', { name: 'رمز ربط رقم إضافي', exact: true })).toBeVisible();
    assert.equal(writes[0], '/api/live-support/connections/whatsapp/manual');
    assert.ok(writes[1].endsWith('/connect'));
  } finally { await browser.close(); }
});


test('removing a shared tab asks once, hides it after reload, and leaves the other tab available', { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage(); const writes = await prepare(page);
    await page.getByRole('button', { name: 'إزالة التاب', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('سجل المحادثات والرسائل سيظل محفوظًا');
    await dialog.getByRole('button', { name: 'إلغاء', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    assert.deepEqual(writes, []);
    await page.getByRole('button', { name: 'إزالة التاب', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'إزالة التاب', exact: true }).click();
    await expect(page.getByRole('button', { name: /رقم الإدارة/ }).first()).toHaveCount(0);
    await expect(page.getByRole('button', { name: /رقم السنتر/ }).first()).toBeVisible();
    assert.deepEqual(writes, [`/api/live-support/connections/whatsapp/${accountA.id}`]);
    await page.reload();
    await expect(page.getByRole('button', { name: /رقم الإدارة/ }).first()).toHaveCount(0);
    await expect(page.getByRole('button', { name: /رقم السنتر/ }).first()).toBeVisible();
  } finally { await browser.close(); }
});
