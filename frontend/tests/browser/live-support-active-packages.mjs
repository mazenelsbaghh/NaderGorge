import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

for (const width of [390, 1440]) {
  test(`support sees current subscriptions and opens the linked profile in a new tab (${width}px)`, { timeout: 120000 }, async () => {
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      page.on('pageerror', error => console.error(error.stack));
      page.on('console', message => { if (message.type() === 'error' && !message.text().includes('WebSocket')) console.error(message.text()); });
      const staffId = '14200000-0000-0000-0000-000000000001';
      const conversations = ['أحمد', 'منى'].map((name, index) => ({
        id: `14200000-0000-0000-0000-00000000000${index + 2}`,
        linkedStudentUserId: `14200000-0000-0000-0000-00000000001${index}`,
        participantName: name, subject: `دعم ${name}`, participantType: 'Student', channel: 'Web',
        status: 'Active', currentOwnerUserId: staffId, version: 1,
        createdAt: '2026-12-14T08:00:00Z', lastMessageAt: '2026-12-14T08:01:00Z',
      }));
      const user = { id: staffId, fullName: 'دعم الاختبار', roles: ['Assistant'], permissions: [],
        allowedDomains: ['assistant'], allowedNavbarItems: ['/assistant/live-support', '/assistant/students'], profileComplete: true, authorizationVersion: 1 };
      await page.addInitScript(user => {
        localStorage.setItem('accessToken', 'synthetic-subscriptions-token');
        localStorage.setItem('user', JSON.stringify(user));
      }, user);
      const subscription = (name, grantType = 'Package') => ({ id: `${name}-${grantType}`, packageId: 'package',
        packageName: name, teacherName: 'نادر جورج', subjectName: 'تاريخ', grantType,
        targetName: grantType === 'Month' ? 'الشهر الثالث' : name, grantedAt: '2026-11-01T10:00:00Z', expiresAt: null });
      let releaseOldRequest;
      let delayed = false;
      let delayNext = false;
      let failNext = false;
      let empty = false;
      let mutations = 0;
      const oldRequest = new Promise(resolve => { releaseOldRequest = resolve; });
      await page.route('**/api/**', async route => {
        const pathname = new URL(route.request().url()).pathname;
        let data = [];
        if (pathname.endsWith('/auth/session')) data = { user, authorizationVersion: 1 };
        if (pathname.endsWith('/public/settings')) return route.fulfill({ json: { liveSupportEnabled: true } });
        if (pathname.endsWith('/staff/bootstrap')) data = { isEnabled: true, isCheckedIn: true, waitingCount: 0, activeLoad: 2,
          capacity: 3, conversations, cannedReplies: [] };
        if (pathname.endsWith('/actions')) data = [{ key: 'student.course.purchase', labelAr: 'شراء كورس', danger: 'financial', confirmationVersion: '1' }];
        if (pathname.endsWith('/actions/context')) data = { balance: 0, points: 0, videos: [], devices: [], notes: [], grants: [], watchRequests: [], staff: [] };
        if (pathname.endsWith('/block')) data = { block: null, deliveries: [], conversationVersion: 1 };
        if (pathname.includes('/actions') && route.request().method() !== 'GET') mutations++;
        if (pathname.endsWith('/student-context/packages')) {
          if (failNext) { failNext = false; return route.fulfill({ status: 503, json: { success: false } }); }
          if (delayNext && pathname.includes(conversations[0].id)) {
            delayNext = false; delayed = true;
            await oldRequest;
            return route.fulfill({ json: { success: true, data: { section: 'packages', data: { packages: [subscription('رد قديم لأحمد')] } } } }).catch(() => undefined);
          }
          data = { section: 'packages', data: { packages: empty ? [] : pathname.includes(conversations[0].id)
            ? [subscription('باقة أحمد'), subscription('باقة السنة', 'Month')] : [subscription('باقة منى')] } };
        }
        await route.fulfill({ json: { success: true, data } });
      });
      await page.context().route('**/assistant/students/*', route => route.fulfill({ contentType: 'text/html', body: '<title>ملف الطالب</title>' }));
      await page.goto('http://staff.lvh.me:8738/assistant/live-support');
      if (width < 1024) await page.getByRole('button', { name: 'ملف الطالب', exact: true }).click();
      const packages = page.getByRole('region', { name: 'اشتراكات الطالب النشطة' });
      await expect(packages.getByText('باقة أحمد', { exact: true })).toBeVisible();
      await expect(packages.getByText('اشتراك شهر: الشهر الثالث', { exact: true })).toBeVisible();
      await expect(packages.getByText('بدون تاريخ انتهاء', { exact: true })).toHaveCount(2);
      await mkdir('../artifacts/live-support-active-packages-20261214', { recursive: true });
      await packages.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `../artifacts/live-support-active-packages-20261214/packages-${width}.png` });
      const profile = page.getByRole('link', { name: 'ملف الطالب (يفتح في تبويب جديد)' });
      await expect(profile).toHaveAttribute('href', `/assistant/students/${conversations[0].linkedStudentUserId}`);
      const [popup] = await Promise.all([page.waitForEvent('popup'), profile.click()]);
      await popup.waitForURL(`**/assistant/students/${conversations[0].linkedStudentUserId}`);
      await popup.close();
      await page.screenshot({ path: `../artifacts/live-support-active-packages-20261214/profile-link-${width}.png` });
      delayNext = true;
      await packages.getByRole('button', { name: 'تحديث الباقات النشطة' }).click();
      await expect.poll(() => delayed).toBe(true);
      if (width < 1024) {
        await page.getByRole('button', { name: 'العودة للمحادثة', exact: true }).click();
        await page.getByRole('button', { name: 'قائمة المحادثات', exact: true }).click();
      }
      await page.getByRole('option').filter({ hasText: 'منى' }).click();
      if (width < 1024) await page.getByRole('button', { name: 'ملف الطالب', exact: true }).click();
      await expect(packages.getByText('باقة منى', { exact: true })).toBeVisible();
      releaseOldRequest();
      await expect(packages.getByText(/أحمد/)).toHaveCount(0);
      await expect(profile).toHaveAttribute('href', `/assistant/students/${conversations[1].linkedStudentUserId}`);
      failNext = true;
      await packages.getByRole('button', { name: 'تحديث الباقات النشطة' }).click();
      await expect(packages.getByRole('alert')).toContainText('تعذر تحميل الباقات النشطة');
      empty = true;
      await packages.getByRole('button', { name: 'إعادة المحاولة', exact: true }).click();
      await expect(packages.getByText('لا توجد باقات أو حصص باشتراك نشط لهذا الطالب حاليًا.')).toBeVisible();
      assert.equal(mutations, 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    } finally { await browser.close(); }
  });
}
