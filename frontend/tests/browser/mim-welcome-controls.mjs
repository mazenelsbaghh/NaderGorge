import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';

const port = process.env.WELCOME_TEST_PORT || '8742';
const output = '../artifacts/production/mim-welcome-controls-20261206';
const claimToken = '17deaf02-7999-4ac0-b3a3-07315ec68d4a';
const localDomains = '--host-resolver-rules=MAP app.lvh.me 127.0.0.1, MAP admin.lvh.me 127.0.0.1';
const student = { id: 'welcome-student', fullName: 'طالب الاختبار', roles: ['Student'], permissions: [],
  allowedDomains: ['student'], allowedNavbarItems: [], profileComplete: true, authorizationVersion: 1 };
const admin = { ...student, id: 'welcome-admin', fullName: 'أدمن الاختبار', roles: ['Admin'], permissions: ['settings.manage'], allowedDomains: ['admin'] };

async function authenticate(page, user) {
  await page.addInitScript(user => {
    localStorage.setItem('accessToken', 'synthetic-welcome-test');
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem(`onboarding_ack_${user.id}`, '1');
  }, user);
}

for (const { width, kind } of [{ width: 390, kind: 'first' }, { width: 1280, kind: 'returning' }]) {
  test(`Student can skip ${kind} welcome immediately at ${width}px even with unavailable media or network`, { timeout: 90000 }, async () => {
    const browser = await chromium.launch({ channel: 'chrome', args: [localDomains, '--autoplay-policy=user-gesture-required'] });
    try {
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(20000);
      await authenticate(page, student);
      const releases = [];
      let completions = 0;
      await page.route('**/api/**', async route => {
        const endpoint = new URL(route.request().url()).pathname.replace(/^\/api/, '');
        let data = [];
        if (endpoint === '/auth/session') data = { user: student, authorizationVersion: 1 };
        if (endpoint === '/public/settings') return route.fulfill({ json: { maintenanceMode: false } });
        if (endpoint === '/student/shell-bootstrap') data = { unreadNotificationsCount: 0, currentBalance: 0,
          gamification: { totalPoints: 0, levelName: 'طالب' }, hasSeenTrackingCodePopup: true };
        if (endpoint === '/student/lessons') data = [{ id: 'lesson', title: 'حصة اختبار', order: 1, packageId: 'course',
          packageName: 'كورس الاختبار', termTitle: 'الترم', sectionTitle: 'الشهر', teacherName: 'مدرس', isCompleted: false,
          videoCount: 1, watchedVideoCount: 0, watchProgressPercent: 0 }];
        if (endpoint === '/content/packages') data = [{ id: 'course', name: 'كورس الاختبار', description: 'كورس تجريبي',
          price: 100, programId: 'program', isEnrolled: true, hasDirectPackageAccess: true }];
        if (endpoint === '/student/welcome/claim') data = { token: claimToken, kind, expiresAt: new Date(Date.now() + 180000).toISOString() };
        if (endpoint === '/student/welcome/complete') { completions++; data = true; }
        if (endpoint === '/student/welcome/release') {
          releases.push(route.request().postDataJSON());
          return route.fulfill({ status: kind === 'first' ? 503 : 200, json: { success: kind !== 'first', data: true } });
        }
        return route.fulfill({ json: { success: true, data } });
      });
      if (kind === 'first') await page.route('**/mim-welcome/embedded.html?*', route => route.abort());
      await page.goto(`http://app.lvh.me:${port}/student/packages`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      const dialog = page.getByRole('dialog', { name: 'ترحيب ميم في مسار' });
      const skip = dialog.getByRole('button', { name: 'تخطّي ترحيب ميم' });
      await expect(skip).toBeVisible();
      const box = await skip.boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44);
      await fs.mkdir(output, { recursive: true });
      await page.screenshot({ path: `${output}/student-${kind}-${width}.png` });
      await skip.click();
      await expect(dialog).not.toBeVisible();
      await expect(page.getByRole('heading', { name: 'الباقات والمسارات', exact: true })).toBeVisible();
      assert.deepEqual(releases, [{ token: claimToken }]);
      assert.equal(completions, 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    } finally { await browser.close(); }
  });
}

for (const width of [390, 1280]) {
  test(`Admin welcome control persists only its setting and keeps previous state after failure at ${width}px`, { timeout: 90000 }, async () => {
    const browser = await chromium.launch({ channel: 'chrome', args: [localDomains] });
    try {
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(20000);
      await authenticate(page, admin);
      let enabled = 'true';
      let failSave = true;
      const saves = [];
      await page.route('**/api/**', async route => {
        const endpoint = new URL(route.request().url()).pathname.replace(/^\/api/, '');
        let data = [];
        if (endpoint === '/auth/session') data = { user: admin, authorizationVersion: 1 };
        if (endpoint === '/public/settings') return route.fulfill({ json: { maintenanceMode: false } });
        if (endpoint === '/admin/settings') {
          if (route.request().method() === 'PUT') {
            const body = route.request().postDataJSON();
            saves.push(body);
            assert.deepEqual(Object.keys(body.settings), ['StudentWelcomeEnabled']);
            if (failSave) { failSave = false; return route.fulfill({ status: 503, json: { success: false, message: 'Synthetic save failure' } }); }
            enabled = body.settings.StudentWelcomeEnabled;
            return route.fulfill({ json: { success: true, data: true } });
          }
          data = [{ key: 'StudentWelcomeEnabled', value: enabled }];
        }
        if (endpoint === '/admin/settings/student-welcome-stats') data = { totalStudents: 10, completed: 4, pending: 6, completedToday: 2, completionPercent: 40 };
        return route.fulfill({ json: { success: true, data } });
      });
      const visitWelcome = async () => {
        await page.getByRole('button', { name: 'ترحيب البداية', exact: true }).click();
        await expect(page.getByRole('switch', { name: 'تشغيل ترحيب ميم' })).toBeEnabled();
      };
      await page.goto(`http://admin.lvh.me:${port}/admin/settings`, { waitUntil: 'domcontentloaded' });
      await visitWelcome();
      const toggle = page.getByRole('switch', { name: 'تشغيل ترحيب ميم' });
      await expect(toggle).toBeChecked();
      await toggle.click();
      await expect(page.getByRole('alert').filter({ hasText: 'لم تتغير الحالة' })).toBeVisible();
      await expect(toggle).toBeChecked();
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await visitWelcome();
      await expect(toggle).not.toBeChecked();
      await toggle.click();
      await expect(toggle).toBeChecked();
      assert.deepEqual(saves.map(save => save.settings.StudentWelcomeEnabled), ['false', 'false', 'true']);
      await toggle.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${output}/admin-welcome-${width}.png`, fullPage: true });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    } finally { await browser.close(); }
  });
}
