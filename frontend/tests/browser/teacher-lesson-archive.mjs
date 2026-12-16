import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';

const lessonId = '73000000-0000-0000-0000-000000000001';
const sectionId = '73000000-0000-0000-0000-000000000002';
const packageId = '73000000-0000-0000-0000-000000000003';
const title = 'حصة الاختبار';

async function openLesson(page, entry, unavailable = false) {
  const user = { id: '73000000-0000-0000-0000-000000000099', fullName: 'مدرس الاختبار', roles: ['Teacher'],
    permissions: [], profileComplete: true, allowedDomains: ['teacher'], allowedNavbarItems: [], authorizationVersion: 1 };
  await page.addInitScript(account => {
    localStorage.setItem('accessToken', 'synthetic-teacher-token');
    localStorage.setItem('user', JSON.stringify(account));
  }, user);
  const archive = { archiveMode: 'None', archivedAt: null, subscriberCutoffUtc: null };
  const writes = [];
  let reject = unavailable;
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let response = [];
    const lesson = { id: lessonId, lessonId, title, internalCode: 'LESSON-TEST', summary: '', price: 100, order: 1, ...archive };
    if (path.endsWith('/auth/session')) response = { user, authorizationVersion: 1 };
    if (path.endsWith('/public/settings')) response = { maintenanceMode: false };
    if (path.endsWith('/teacher/context')) response = { isOwner: true, permissionKeys: ['content'] };
    if (path.endsWith(`/admin/sections/${sectionId}`)) response = { id: sectionId, title: 'الشهر', termId: 'term', packageId, price: 100 };
    if (path.endsWith(`/content/sections/${sectionId}/lessons`)) response = [lesson];
    if (path.endsWith(`/teacher/lessons/${lessonId}/cockpit`)) response = {
      ...lesson, videos: [], resources: [], homework: [], commentsSummary: { pending: 0 }, examArchiveMode: 'None',
    };
    if (path.endsWith(`/admin/packages/${packageId}`)) response = {
      id: packageId, name: 'كورس الاختبار', description: '', price: 100, isActive: true,
      contentMode: 'LessonsOnly', rootTermId: 'term', rootSectionId: sectionId,
      directLessons: [lesson], directSections: [], terms: [], academicScopes: [],
    };
    if (request.method() === 'PUT' && path.endsWith('/archive')) {
      const body = request.postDataJSON();
      writes.push({ path, body });
      if (path !== `/api/teacher/lessons/${lessonId}/archive` || reject) {
        return route.fulfill({ status: 403, json: { success: false, message: 'غير مصرح' } });
      }
      Object.assign(archive, { archiveMode: body.archiveMode,
        archivedAt: body.archiveMode === 'None' ? null : '2026-12-16T10:00:00Z',
        subscriberCutoffUtc: body.freezeExistingSubscribers ? '2026-12-16T10:00:00Z' : null });
      response = { targetId: lessonId, targetType: 'Lesson', ...archive };
    }
    await route.fulfill({ json: { success: true, data: response } });
  });
  const routes = { lesson: `lessons/${lessonId}`, section: `sections/${sectionId}`, direct: `packages/${packageId}` };
  await page.goto(`http://teacher.lvh.me:8738/teacher/packages/${routes[entry]}`);
  if (entry === 'section') await page.getByRole('tab', { name: 'الحصص', exact: true }).click();
  if (entry === 'direct') await page.getByRole('tab', { name: 'المحتوى المباشر', exact: true }).click();
  await expect(page.getByRole('button', { name: `أرشفة ${title}`, exact: true })).toBeVisible();
  return { writes, allow: () => { reject = false; } };
}

for (const entry of ['lesson', 'section', 'direct']) {
  test(`teacher archives and restores a lesson from ${entry} through the scoped teacher endpoint`, { timeout: 120000 }, async () => {
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
      const page = await browser.newPage();
      const { writes } = await openLesson(page, entry);
      await page.getByRole('button', { name: `أرشفة ${title}`, exact: true }).click();
      await page.getByRole('button', { name: /^للمشتركين لحد دلوقتي فقط/ }).click();
      await expect.poll(() => writes.length).toBe(1);
      if (entry !== 'lesson') await page.getByRole('tab', { name: /^المؤرشف/ }).click();
      await page.getByRole('button', { name: `إعادة ${title} إلى المحتوى الحالي`, exact: true }).click();
      if (entry !== 'lesson') await page.getByRole('tab', { name: /^المحتوى الحالي/ }).click();
      await expect(page.getByRole('button', { name: `أرشفة ${title}`, exact: true })).toBeVisible();
      assert.deepEqual(writes, [
        { path: `/api/teacher/lessons/${lessonId}/archive`, body: { archiveMode: 'ActiveSubscribersOnly', freezeExistingSubscribers: true } },
        { path: `/api/teacher/lessons/${lessonId}/archive`, body: { archiveMode: 'None' } },
      ]);
    } finally { await browser.close(); }
  });
}

test('failed teacher archive leaves the lesson available and permits retry', { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    const { writes, allow } = await openLesson(page, 'lesson', true);
    await page.getByRole('button', { name: `أرشفة ${title}`, exact: true }).click();
    const hide = page.getByRole('button', { name: /^مخفي عن الجميع/ });
    await hide.click();
    await expect(page.getByText('تعذر تحديث حالة الأرشفة. حاول مرة أخرى.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'إلغاء', exact: true }).click();
    await expect(page.getByRole('button', { name: `أرشفة ${title}`, exact: true })).toBeVisible();
    allow();
    await page.getByRole('button', { name: `أرشفة ${title}`, exact: true }).click();
    await hide.click();
    await expect(page.getByRole('button', { name: `إعادة ${title} إلى المحتوى الحالي`, exact: true })).toBeVisible();
    assert.equal(writes.length, 2);
  } finally { await browser.close(); }
});
