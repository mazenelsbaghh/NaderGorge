import { expect, test } from '@playwright/test';
import { foreign, ids, mockStudentApi, nader, uuid } from './fixtures/nader-student';

// Chromium resolves *.localhost itself, so no hosts file is needed.
const port = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:8739').port;
const site = `http://nader.localhost${port && `:${port}`}`;
const lessonPath = `/student/packages/${ids.modern}/lessons/${ids.next}`;

test('home greets the student and resumes the last unfinished lesson', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student`);
  await expect(page.getByRole('heading', { name: 'أهلاً يا مازن' })).toBeVisible();
  await expect(page.getByText('خلصت 13 حصة من 18')).toBeVisible();
  await page.getByRole('link', { name: 'كمّل من هنا' }).click();
  await expect(page).toHaveURL(`${site}${lessonPath}`);
  await expect(page.getByRole('heading', { name: 'مصطفى كامل والحركة الوطنية' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'ابدأ الامتحان' })).toHaveAttribute(
    'href',
    new RegExp(`^/student/exams/.*lessonId=${ids.next}`)
  );
});

test('nothing from another teacher appears anywhere', async ({ page }) => {
  test.slow();
  const requests = await mockStudentApi(page);
  const pages = ['', '/packages', '/lessons', `/packages/${ids.modern}`, '/balance', '/recharge'];
  for (const path of [...pages, '/grades', '/mistakes', '/public-exams', '/notifications', '/profile']) {
    await page.goto(`${site}/student${path}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main')).not.toContainText(foreign);
    await expect(page.locator('a[href*="/teachers"], a[href*="shared-packages"]')).toHaveCount(0);
  }
  for (const path of [
    '/student/dashboard',
    '/student/dashboard/quick-access',
    '/student/lessons',
    '/student/grades',
    '/student/mistakes',
    '/student/balance',
    '/student/notifications',
    '/student/shell-bootstrap',
    '/video-learning/review',
  ]) {
    const sent = requests.filter(({ pathname }) => pathname.endsWith(path));
    expect(sent.length, path).toBeGreaterThan(0);
    for (const { searchParams } of sent) expect(searchParams.get('teacherId'), path).toBe(nader);
  }
});

test('a link to another teacher stops at the door', async ({ page }) => {
  await mockStudentApi(page);
  for (const path of [`/student/packages/${ids.chemistry}`, `/student/lessons/${ids.chemistryLesson}`]) {
    await page.goto(site + path);
    await expect(page.getByRole('heading', { name: 'الجناح ده مش في متحف نادر' })).toBeVisible();
    await expect(page.locator('main')).not.toContainText(foreign);
  }
  const requests = await mockStudentApi(page);
  for (const path of [`/student/exams/${uuid(702)}`, `/student/homework/${uuid(702)}`, `/student/balance/recommendations/${uuid(702)}`]) {
    await page.goto(site + path);
    await expect(page.getByRole('heading', { name: 'الجناح ده مش في متحف نادر' })).toBeVisible();
  }
  expect(requests.some(({ pathname }) => /\/(exams|homework)\/[^/]+\/(start|entry-summary)/.test(pathname))).toBe(false);
  await page.goto(`${site}/student/balance/recommendations/${uuid(901)}`);
  await expect(page.getByRole('heading', { name: 'محتوى نادر جورج' })).toBeVisible();
  await page.goto(`${site}/student/teachers`);
  await expect(page).toHaveURL(`${site}/student/packages`);
});

test('the student pages exist only on their own host', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`http://localhost:${port}/nader-george/student`);
  await expect(page.getByTestId('nader-shell')).toHaveCount(0);
  await page.goto(`${site}/nader-george/student/packages`);
  await expect(page).toHaveURL(`${site}/student/packages`);
});

test('a closed package can be bought whole or by lesson', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student/packages`);
  await page.getByRole('link', { name: /مراجعة ليلة الامتحان/ }).click();
  await expect(page.getByRole('link', { name: /مراجعة الباب 2/ })).toContainText('60 جنيه');
  await page.getByRole('button', { name: 'افتح الباقة بـ 250 جنيه' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('lessons can be searched and filtered', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student/lessons`);
  await page.getByRole('button', { name: 'لسه' }).click();
  await expect(page.locator('ol > li')).toHaveCount(5);
  await page.getByRole('searchbox').fill('دستور');
  await expect(page.locator('ol > li')).toHaveCount(1);
});

test('a new student is led to the packages', async ({ page }) => {
  await mockStudentApi(page, { empty: true });
  await page.goto(`${site}/student`);
  await expect(page.getByRole('heading', { name: 'متحفك لسه فاضي' })).toBeVisible();
  await page.getByRole('link', { name: 'شوف الباقات' }).click();
  await expect(page.getByRole('heading', { name: 'أبواب لسه مقفولة' })).toBeVisible();
});

test('signed-out students come back to the page they asked for', async ({ page }) => {
  await mockStudentApi(page, { signedIn: false });
  await page.goto(`${site}/student/packages`);
  await page.getByLabel('رقم الموبايل').fill('01012345678');
  await page.getByLabel('كلمة السر', { exact: true }).fill('nefertari1');
  await page.getByLabel('كلمة السر', { exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'أجنحة متحفك' })).toBeVisible({ timeout: 15_000 });
});

test('the phone menu reaches every page and fits the screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockStudentApi(page);
  await page.goto(`${site}/student`);
  await page.getByRole('button', { name: /القائمة/ }).click();
  const menu = page.getByRole('dialog', { name: 'القائمة' });
  for (const name of ['درجاتي', 'أخطائي', 'الرصيد', 'الملف الشخصي'])
    await expect(menu.getByRole('link', { name })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  expect(
    await page.locator('main').evaluate((main) => main.scrollWidth - main.clientWidth)
  ).toBe(0);
});

test('the display case keeps the order of the pages and folds away', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockStudentApi(page);
  await page.goto(`${site}/student/packages`);
  const nav = page.getByRole('navigation', { name: 'القائمة الرئيسية' });
  await expect(nav.getByRole('link')).toHaveText([
    /الرئيسية/,
    /دروسي/,
    /باقاتي/,
    /امتحاناتي/,
    /درجاتي/,
    /أخطائي/,
    /الإشعارات/,
    /الرصيد/,
    /الملف الشخصي/,
  ]);
  await expect(nav.locator('[aria-current="page"]')).toHaveText(/باقاتي/);
  await expect(page.getByRole('button', { name: /انسخ رمز متابعة ولي الأمر/ })).toBeVisible();

  await page.getByRole('button', { name: 'طي القائمة الجانبية' }).click();
  await expect(nav.getByText('دروسي')).toBeHidden();
  await nav.getByRole('link', { name: 'دروسي' }).click();
  await expect(page).toHaveURL(/\/student\/lessons$/);
});

test('a mistake shows the answer given beside the right one', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student/mistakes`);
  await expect(page.getByText('مين قاد مظاهرة عابدين سنة 1881؟')).toBeVisible();
  await expect(page.getByText('محمد شريف')).toBeVisible();
  await expect(page.locator('[data-right]').first()).toContainText('أحمد عرابي');
  await page.getByText('واجب الجيش والأسطول').click();
  await expect(page.getByText('ترسانة الإسكندرية')).toBeVisible();
});

test('changing mistake terms resets paging and filters video review too', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const requests = await mockStudentApi(page);
  await page.goto(`${site}/student/mistakes`);
  const picker = page.getByRole('combobox', { name: 'أخطاء الترم كامل' });
  await picker.selectOption({ label: 'تاريخ مصر الحديث والمعاصر — الترم الأول' });
  await page.getByRole('button', { name: 'التالي' }).click();
  await expect(page.getByText('صفحة 2')).toBeVisible();
  await picker.selectOption({ label: 'تاريخ مصر الحديث والمعاصر — الترم الثاني' });
  await expect(page.getByText('مفيش أخطاء في الترم ده')).toBeVisible();
  await expect(page.getByText('امتحان الثورة العرابية')).toHaveCount(0);
  for (const path of ['/student/mistakes', '/video-learning/review']) {
    const params = requests.filter((url) => url.pathname.endsWith(path)).at(-1)!.searchParams;
    expect(params.get('termId')).toBe(uuid(703));
    expect(params.get('teacherId')).toBe(nader);
    if (path === '/student/mistakes') expect(params.get('skip')).toBe('0');
  }
  await picker.selectOption({ label: 'كل أخطائي' });
  await expect(page.getByText('امتحان الثورة العرابية')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

for (const host of ['nader.localhost', 'app.localhost']) {
  test(`student practises mistakes and retries only the missed question on ${host}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 820 });
    await mockStudentApi(page);
    const choice = { id: uuid(920), source: 'امتحان التاريخ', text: 'من قاد المظاهرة؟', options: ['عرابي', 'شريف'] };
    const find = { id: uuid(921), source: 'واجب التاريخ', text: 'اكتشف الخطأ', baseText: 'الشمس تشرق غربًا', options: [] };
    if (host === 'app.localhost') {
      await page.route('**/api/student/mistakes?*', route => route.fulfill({
        json: { success: true, data: { terms: [], totalExamMistakes: 1, examsWithMistakes: 1, weakHomeworkCount: 0,
          totalHomeworkMistakes: 1, examMistakes: [], homeworkMistakes: [], homeworkWeaknesses: [], hasMore: false } }
      }));
    }
    await page.route(/\/api\/student\/mistakes\/practice/, async route => {
      const url = new URL(route.request().url());
      const { count, answers } = route.request().postDataJSON();
      expect(url.searchParams.get('teacherId')).toBe(host === 'nader.localhost' ? nader : null);
      expect(url.searchParams.get('termId')).toBe(host === 'nader.localhost' ? uuid(701) : null);
      expect(count).toBe(5);
      const data = !answers ? { questions: [choice, find] }
        : answers[find.id] ? { score: 1, questions: [
            { ...choice, isCorrect: false, correctAnswer: 'عرابي' },
            { ...find, isCorrect: true, correctAnswer: 'غربًا' },
          ] }
        : { score: 1, questions: [{ ...choice, isCorrect: true, correctAnswer: 'عرابي' }] };
      if (answers) expect(answers).toEqual(answers[find.id] ?
        { [choice.id]: 'شريف', [find.id]: 'غربًا' } : { [choice.id]: 'عرابي' });
      await route.fulfill({ json: { success: true, data } });
    });
    await page.goto(`http://${host}:${port}/student/mistakes`);
    if (host === 'nader.localhost') await page.getByRole('combobox', { name: 'أخطاء الترم كامل' }).selectOption(uuid(701));
    await page.getByRole('button', { name: 'امتحن نفسك في أخطائك' }).click();
    const dialog = page.getByRole('dialog', { name: 'امتحان أخطائي' });
    await dialog.getByLabel('عدد الأسئلة').selectOption('5');
    await dialog.getByRole('button', { name: 'ابدأ الامتحان' }).click();
    const next = dialog.getByRole('button', { name: 'التالي' });
    await expect(next).toBeDisabled();
    await dialog.getByLabel('شريف').check();
    await next.click();
    await dialog.getByRole('button', { name: 'غربًا' }).click();
    await dialog.getByRole('button', { name: 'السابق' }).click();
    await expect(dialog.getByLabel('شريف')).toBeChecked();
    await next.click();
    await expect(dialog.getByText(/الإجابة الصح/)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'سلّم الامتحان' }).click();
    await expect(dialog.getByText('نتيجتك 1 من 2')).toBeVisible();
    await expect(dialog.getByText('الإجابة الصح «عرابي»')).toBeVisible();
    await dialog.getByRole('button', { name: 'أعد الأسئلة اللي غلطت فيها' }).click();
    await expect(dialog.getByText('السؤال 1 من 1')).toBeVisible();
    await dialog.getByLabel('عرابي').check();
    await dialog.getByRole('button', { name: 'سلّم الامتحان' }).click();
    await expect(dialog.getByText('نتيجتك 1 من 1')).toBeVisible();
    await dialog.getByRole('button', { name: 'إغلاق الامتحان' }).click();
    await expect(dialog).toHaveCount(0);
  });
}

test('grades show their score or why there is none', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student/grades`);
  const rows = page.getByRole('list', { name: 'سجل الدرجات' }).getByRole('listitem');
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText('28');
  await expect(rows.nth(1)).toContainText('بيتصحح');
  await expect(rows.nth(3)).toContainText('فات ميعاده');
});

test('a code for another teacher is turned away before it is spent', async ({ page }) => {
  const requests = await mockStudentApi(page);
  await page.goto(`${site}/student/balance`);
  const code = page.getByLabel(/اكتبه زي ما هو مكتوب/);
  await code.fill('other-1');
  await page.getByRole('button', { name: /شوف الكود/ }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'مش لحصص مستر نادر' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'فعّل الكود' })).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(foreign);
  await code.fill('nader-2026');
  await page.getByRole('button', { name: /شوف الكود/ }).click();
  await expect(page.getByText('مراجعة ليلة الامتحان')).toBeVisible();
  await expect(page.getByRole('button', { name: 'فعّل الكود' })).toBeVisible();
  expect(requests.some(({ pathname }) => /codes\/activate/.test(pathname))).toBe(false);
});

test('a code opens a sealed door, then leads to what it opened', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student/balance`);
  await page.getByLabel(/اكتبه زي ما هو مكتوب/).fill('nader-2026');
  await page.getByRole('button', { name: /شوف الكود/ }).click();
  await page.getByRole('button', { name: 'فعّل الكود' }).click();
  const room = page.getByRole('dialog');
  await room.getByRole('button', { name: 'اكسر الختم' }).click();
  await expect(room.getByRole('heading', { name: 'مراجعة ليلة الامتحان' })).toBeVisible();
  await room.getByRole('button', { name: 'ادخل' }).click();
  await expect(page).toHaveURL(new RegExp(`/student/packages/${ids.revision}`));
});

test('a piece that gained gold is shown once, and a finished one can be turned', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student`);
  const kept = page.locator('button[data-done]').first();
  await expect(kept).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate((id) => {
    const key = Object.keys(localStorage).find((name) => name.startsWith('nader:gilded'))!;
    localStorage[key] = JSON.stringify({ ...JSON.parse(localStorage[key]), [id]: 40 });
  }, ids.modern);
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'قطعتك نوّرت أكتر' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await kept.click();
  await expect(page.getByRole('dialog', { name: 'الحضارة المصرية القديمة' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'لفّ القطعة' })).toBeVisible();
  await page.getByRole('button', { name: 'رجّعها مكانها' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('an exam is entered from its ticket and solved in museum colours', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student/public-exams`);
  await expect(page.getByRole('link', { name: /امتحان شامل على الباب الأول/ })).toContainText('شوف نتيجتك');
  await expect(page.getByRole('button', { name: /بروفة ليلة الامتحان/ })).toContainText('50 جنيه');
  await page.getByRole('link', { name: /بروفة الترم الأول/ }).click();
  await expect(page).toHaveURL(new RegExp(`/student/exams/${uuid(801)}`));
  await page.getByRole('button', { name: 'نعم، دخول الامتحان' }).click();
  await page.getByText('أحمد عرابي').click();
  await expect(page.getByRole('radio', { name: /أحمد عرابي/ })).toBeChecked();
  const [primary, garnet] = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return ['--primary', '--garnet'].map((name) => root.getPropertyValue(name).trim());
  });
  expect(primary).toBe(garnet);
});

test('the profile saves what the student changed', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student/profile`);
  await expect(page.getByLabel('الصف')).toHaveValue('ThirdSecondary');
  await page.getByLabel('المدرسة').fill('السعيدية الثانوية');
  const saved = page.waitForRequest((request) => request.method() === 'PUT' && /\/student\/profile/.test(request.url()));
  await page.getByRole('button', { name: 'احفظ بياناتك' }).click();
  expect((await saved).postDataJSON()).toMatchObject({
    fullName: 'مازن أحمد محمود علي',
    schoolName: 'السعيدية الثانوية',
    gradeLevel: 'ThirdSecondary',
    parentPhone: '01112345678',
    motherPhone: null,
  });
  await expect(page.getByText('بياناتك اتحفظت.')).toBeVisible();
});

test('a notification can be marked as read', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student/notifications`);
  await expect(page.getByText('عندك إشعارين جداد.')).toBeVisible();
  const read = page.waitForRequest((request) => /\/student\/notifications\/n1\/read/.test(request.url()));
  await page.getByRole('button', { name: 'قريته' }).first().click();
  await read;
});

test('the lesson plays from the plate under its frame', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockStudentApi(page);
  await page.goto(site + lessonPath);
  const start = page.getByRole('button', { name: 'ابدأ الفيديو' });
  await start.click();
  await expect(start).toBeHidden();
  const pause = page.getByRole('button', { name: 'إيقاف الفيديو مؤقتًا' });
  await expect(pause).toBeVisible();
  // The controls stand below the picture and never cover it.
  const picture = (await page.getByRole('region', { name: 'مشغل الفيديو' }).boundingBox())!;
  expect((await pause.boundingBox())!.y).toBeGreaterThanOrEqual(picture.y + picture.height);
  await page.getByLabel('سرعة التشغيل').selectOption('1.5');
  await expect(page.getByLabel('سرعة التشغيل')).toHaveValue('1.5');
  await pause.click();
  await expect(start).toBeVisible();
});

test('a wrong address stays inside the museum', async ({ page }) => {
  await mockStudentApi(page);
  await page.goto(`${site}/student/no-such-page`);
  await expect(page.getByRole('heading', { name: 'الصفحة دي مش في المتحف' })).toBeVisible();
});

test('the public pages speak of Nader alone', async ({ page }) => {
  await mockStudentApi(page, { signedIn: false });
  for (const path of ['/', '/login', '/register', '/forgot-password']) {
    await page.goto(site + path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    expect(await page.locator('main, footer, #faq').allTextContents().then((all) => all.join())).not.toMatch(/مسار|قسم المدرسين/);
  }
});
