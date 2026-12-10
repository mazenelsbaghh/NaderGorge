import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';

const output = '../artifacts/production/nader-homework-first2-stop-20261210';
for (const width of [1440, 390]) {
  test(`lesson archive freezes subscribers and restores access at ${width}px`, { timeout: 90000 }, async () => {
    const user = { id: 'archive-admin', fullName: 'إدارة مسار', roles: ['Admin'], permissions: ['content.manage'],
      allowedDomains: ['admin'], allowedNavbarItems: [], profileComplete: true, authorizationVersion: 1 };
    let archiveMode = 'None';
    let subscriberCutoffUtc = null;
    const writes = [];
    const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP admin.lvh.me 127.0.0.1'] });
    try {
      const page = await browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
      await page.addInitScript(user => { localStorage.setItem('accessToken', 'synthetic-archive-test'); localStorage.setItem('user', JSON.stringify(user)); }, user);
      await page.route('**/api/**', async route => {
        const request = route.request();
        const endpoint = new URL(request.url()).pathname.replace(/^\/api/, '');
        let data = [];
        if (endpoint === '/auth/session') data = { user, authorizationVersion: 1 };
        if (endpoint === '/public/settings') return route.fulfill({ json: { maintenanceMode: false } });
        if (endpoint === '/admin/sections/cohort-section') data = { id: 'cohort-section', title: 'حصص الواجبات', order: 1, archiveMode: 'None', price: 0 };
        if (endpoint === '/content/sections/cohort-section/lessons') data = [{ id: 'cohort-lesson', title: 'واجب الحصة الأولى', summary: '', order: 1, price: 0, hasAccess: true, isCompleted: false, archiveMode, subscriberCutoffUtc }];
        if (request.method() === 'PUT' && endpoint === '/admin/content/Lesson/cohort-lesson/archive') {
          const payload = request.postDataJSON();
          writes.push(payload);
          archiveMode = payload.archiveMode;
          subscriberCutoffUtc = payload.freezeExistingSubscribers ? '2026-12-10T21:00:00Z' : null;
          data = { targetType: 'Lesson', targetId: 'cohort-lesson', archiveMode, subscriberCutoffUtc };
        }
        return route.fulfill({ json: { success: true, data } });
      });
      await page.goto('http://admin.lvh.me:8743/admin/content/sections/cohort-section', { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.getByRole('tab', { name: 'الحصص', exact: true }).click();
      await page.getByRole('button', { name: 'أرشفة واجب الحصة الأولى', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText('للمشتركين لحد دلوقتي فقط', { exact: true })).toBeVisible();
      await fs.mkdir(output, { recursive: true });
      await dialog.screenshot({ path: `${output}/archive-option-${width}.png` });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await dialog.getByRole('button', { name: /للمشتركين لحد دلوقتي فقط/ }).click();
      await page.getByRole('tab', { name: /المؤرشف/ }).click();
      await expect(page.getByRole('button', { name: 'إعادة واجب الحصة الأولى إلى المحتوى الحالي' })).toHaveText('للمشتركين السابقين فقط');
      assert.deepEqual(writes[0], { archiveMode: 'ActiveSubscribersOnly', freezeExistingSubscribers: true });
      await page.getByRole('button', { name: 'إعادة واجب الحصة الأولى إلى المحتوى الحالي' }).click();
      await page.getByRole('tab', { name: /المحتوى الحالي/ }).click();
      await expect(page.getByRole('button', { name: 'أرشفة واجب الحصة الأولى' })).toBeVisible();
      assert.equal(writes[1].archiveMode, 'None');
    } finally { await browser.close(); }
  });
}
