import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';

const output = '../artifacts/production/abdelmaboud-organizational-course-20261207';
const teacherId = 'c75d0b2e-047d-42ae-ab38-7c6ba9d99343';
const courseName = 'كورس الهايبرد التنظيمي - مستر عبد المعبود';
const stages = [
  ['الاول بكالوريا', 'FirstBaccalaureate'],
  ['الثاني بكالوريا', 'SecondBaccalaureate'],
  ['الثالث الثانوي', 'SecondaryGrade3'],
];
const months = ['الاول', 'الثاني', 'الثالث', 'الرابع'];
const packages = stages.flatMap(([label, targetGrade], stage) => months.map((month, index) => ({
  id: `original-course-${stage}-${index}`, name: `نظام الهايبرد لطلاب ${label} (الشهر ${month})`,
  description: '', price: 100, teacherId, subjectId: 'physics', targetGrade, isActive: false,
  archiveMode: 'None', contentMode: 'TermWithSections',
})));
packages.push({ ...packages[4], id: 'original-archived-course', name: 'الشهر الثالث المؤرشف', archiveMode: 'HiddenFromEveryone' });
const groups = [ ['أولى بكالوريا', 'FirstBaccalaureate'], ['تانية بكالوريا', 'SecondBaccalaureate'], ['تالتة ثانوي', 'SecondaryGrade3'] ]
  .map(([name, grade]) => ({ name, packageIds: packages.filter(pkg => pkg.targetGrade.split(',').includes(grade)).map(pkg => pkg.id) }));
const course = { id: 'hybrid-internal-preview', name: courseName, teacherId, groups };
const teacher = { id: teacherId, fullName: 'مستر عبد المعبود', phoneNumber: '', specialization: 'SecondaryGrade3', subjectIds: ['physics'], subjectNames: ['الفيزياء'] };

for (const { mode, width, domain } of [
  { mode: 'admin', width: 1440, domain: 'admin' },
  { mode: 'assistant', width: 390, domain: 'staff' },
]) {
  test(`${mode} expands the internal course through grades and original months at ${width}px`, { timeout: 90000 }, async () => {
    const user = { id: `organization-${mode}`, fullName: mode === 'admin' ? 'إدارة مسار' : 'الدعم',
      roles: [mode === 'admin' ? 'Admin' : 'Assistant'], permissions: ['content.manage'],
      allowedDomains: [domain === 'staff' ? 'assistant' : 'admin'], allowedNavbarItems: [], profileComplete: true, authorizationVersion: 1 };
    const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP admin.lvh.me 127.0.0.1, MAP staff.lvh.me 127.0.0.1'] });
    try {
      const page = await browser.newPage({ viewport: { width, height: 1200 }, reducedMotion: 'reduce' });
      await page.addInitScript(user => { localStorage.setItem('accessToken', 'synthetic-organizational-test'); localStorage.setItem('user', JSON.stringify(user)); }, user);
      await page.route('**/api/**', async route => {
        const endpoint = new URL(route.request().url()).pathname.replace(/^\/api/, '');
        let data = [];
        if (endpoint === '/auth/session') data = { user, authorizationVersion: 1 };
        if (endpoint === '/public/settings') return route.fulfill({ json: { maintenanceMode: false } });
        if (endpoint === '/content/packages') data = packages;
        if (endpoint === '/admin/content/organizational-courses') data = [course];
        if (endpoint === '/admin/content/summary/teachers' || endpoint === '/admin/teachers' || endpoint === '/teachers' || endpoint === '/teacher/list') data = [teacher];
        if (endpoint.endsWith('/subjects')) data = [{ id: 'physics', name: 'الفيزياء' }];
        if (endpoint.endsWith('/terms')) data = [{ id: 'original-term', title: 'حصص الشهر الأول', order: 1, price: 0 }];
        return route.fulfill({ json: { success: true, data } });
      });
      await page.goto(`http://${domain}.lvh.me:8742/${mode}/content?view=content&teacher=${teacherId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      const courseRoot = page.locator('details').filter({ has: page.locator(':scope > summary', { hasText: courseName }) }).first();
      await expect(courseRoot).toBeVisible({ timeout: 30000 });
      await courseRoot.locator(':scope > summary').click();
      for (const group of groups) await expect(courseRoot.getByText(group.name, { exact: true })).toBeVisible();
      const thirdGrade = courseRoot.locator('details').filter({ has: page.locator(':scope > summary', { hasText: 'تالتة ثانوي' }) }).first();
      await thirdGrade.locator(':scope > summary').click();
      await expect(thirdGrade.getByText('نظام الهايبرد لطلاب الثالث الثانوي (الشهر الرابع)', { exact: true })).toBeVisible();
      await thirdGrade.getByText('نظام الهايبرد لطلاب الثالث الثانوي (الشهر الاول)', { exact: true }).click();
      await expect(thirdGrade.getByText('حصص الشهر الأول', { exact: true })).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await courseRoot.scrollIntoViewIfNeeded();
      await fs.mkdir(output, { recursive: true });
      await courseRoot.screenshot({ path: `${output}/course-${mode}-${width}.png` });
      if (mode === 'admin') {
        await page.getByPlaceholder('ابحث في الباقات...').fill('التنظيمي');
        await expect(courseRoot).toBeVisible();
        await page.getByRole('tab', { name: /المؤرشف/ }).click();
        await expect(courseRoot.getByText('تانية بكالوريا', { exact: true })).toBeVisible();
      }
    } finally { await browser.close(); }
  });
}
