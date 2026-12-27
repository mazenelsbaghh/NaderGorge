import { expect, test, type Page } from '@playwright/test';

const user = {
  id: 'student-1',
  fullName: 'مازن أحمد محمود علي',
  phone: '01012345678',
  roles: ['Student'],
  permissions: [],
  profileComplete: true,
};

async function mockApi(page: Page, { accepts = true } = {}) {
  const requests: { path: string; body: Record<string, unknown> }[] = [];
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && /auth\/(login|register)$/.test(path))
      requests.push({ path, body: request.postDataJSON() });
    if (path.endsWith('/auth/login'))
      return accepts
        ? route.fulfill({ json: { data: { accessToken: 'token', user } } })
        : route.fulfill({
            status: 401,
            json: { message: 'رقم الهاتف أو كلمة المرور غير صحيحة' },
          });
    if (path.endsWith('/auth/session'))
      return route.fulfill({
        json: { data: { user, authorizationVersion: 1, serverTime: new Date().toISOString() } },
      });
    return route.fulfill({ json: { data: [] } });
  });
  await page.route(/\/student(\?|$)/, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>لوحة الطالب</h1>' })
  );
  return requests;
}

test('signing in opens the doors and continues to the student dashboard', async ({ page }) => {
  const requests = await mockApi(page);
  await page.goto('/nader-george/login');
  // Arabic keyboards type Arabic digits.
  await page.getByLabel('رقم الموبايل').fill('٠١٠١٢٣٤٥٦٧٨');
  await expect(page.getByText('رقمك بالأرقام المصرية القديمة')).toBeVisible();
  await page.getByLabel('كلمة السر', { exact: true }).fill('nefertari1');
  await page.getByLabel('كلمة السر', { exact: true }).press('Enter');
  await expect(page.getByText('نوّرت المتحف يا مازن')).toBeVisible();
  await expect(page).toHaveURL(/\/student$/);
  expect(requests).toHaveLength(1);
  expect(requests[0].body).toMatchObject({ phoneNumber: '01012345678', password: 'nefertari1' });
});

test('a rejected password keeps the doors shut and explains why', async ({ page }) => {
  await mockApi(page, { accepts: false });
  await page.goto('/nader-george/login');
  await page.getByLabel('رقم الموبايل').fill('01012345678');
  await page.getByLabel('كلمة السر', { exact: true }).fill('wrong-one');
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
  await expect(page.getByText('رقم الهاتف أو كلمة المرور غير صحيحة')).toBeVisible();
  await expect(page.getByLabel('رقم الموبايل')).toHaveValue('01012345678');
  await expect(page).toHaveURL(/nader-george\/login$/);
});

test('registration validates each step and creates the same account as Massar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const requests = await mockApi(page);
  const next = page.getByRole('button', { name: 'التالي' });
  const field = (name: string) => page.locator(`[name="${name}"]`);
  await page.goto('/nader-george/register');

  await field('fullName').fill('مازن أحمد');
  await next.click();
  await expect(field('fullName')).toBeFocused();
  await expect(field('fullName')).toHaveAttribute('aria-invalid', 'true');
  await field('fullName').fill(user.fullName);
  await page.getByLabel('ولد').check();
  await next.click();

  await field('phoneNumber').fill(user.phone);
  await field('dateOfBirth').fill('2009-04-12');
  await field('nationality').selectOption('مصري');
  await field('governorate').selectOption('الجيزة');
  await field('district').selectOption({ index: 2 });
  await field('address').fill('15 شارع المحطة');
  await expect(page.getByText('مواليد 2009')).toBeVisible();
  await next.click();

  // Family details are checked here, not after the last step.
  await next.click();
  await expect(field('parentPhone')).toBeFocused();
  await field('parentPhone').fill('01112345678');
  await field('fatherDateOfBirth').fill('1975-02-02');
  await page.getByLabel('متوفّاة').check();
  await expect(field('motherPhone')).toHaveCount(0);
  await next.click();

  await page.getByLabel('ثانوي', { exact: true }).check();
  await page.getByLabel('الثاني الثانوي').check();
  await page.getByLabel('أدبي').check();
  await field('schoolName').fill('مدرسة السعيدية');
  await field('schoolType').selectOption('Government');
  await next.click();

  await field('avatarSlug').first().check({ force: true });
  await field('password').fill('nefertari1');
  await field('confirmPassword').fill('nefertari2');
  await page.getByRole('button', { name: 'إنشاء الحساب' }).click();
  await expect(page.getByText('كلمتا المرور غير متطابقتين')).toBeVisible();
  await field('confirmPassword').fill('nefertari1');
  await page.getByRole('button', { name: 'إنشاء الحساب' }).click();
  await expect(page.getByText('اسمك بقى في المتحف يا مازن')).toBeVisible();
  await expect(page).toHaveURL(/\/student$/);

  expect(requests.map(({ path }) => path.split('/').at(-1))).toEqual(['register', 'login']);
  expect(requests[0].body).toMatchObject({
    fullName: user.fullName,
    phoneNumber: user.phone,
    gender: 'Male',
    dateOfBirth: '2009-04-12',
    governorate: 'الجيزة',
    parentPhone: '01112345678',
    isMotherAlive: false,
    educationStage: 'Secondary',
    gradeLevel: 'SecondSecondary',
    studyTrack: 'Arts',
    schoolType: 'Government',
  });
});

test('a forgotten password is replaced after the account is confirmed', async ({ page }) => {
  await mockApi(page);
  const sent: Record<string, unknown>[] = [];
  await page.route(/auth\/(verify-reset-fields|reset-password)$/, (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    return body.governorate === 'القاهرة'
      ? route.fulfill({ status: 400, json: { message: 'البيانات المدخلة غير متطابقة' } })
      : route.fulfill({ json: { data: { resetToken: 'reset-1' } } });
  });
  await page.goto('/nader-george/login');
  await page.getByRole('link', { name: 'نسيت كلمة السر؟' }).click();
  await expect(page).toHaveURL(/nader-george\/forgot-password$/);
  await page.getByLabel('رقم الموبايل').fill('٠١٠١٢٣٤٥٦٧٨');
  await page.getByLabel('تاريخ ميلادك').fill('2009-04-12');
  await page.getByLabel('المحافظة').selectOption('القاهرة');
  await page.getByLabel('المنطقة').selectOption({ index: 1 });
  const confirm = page.getByRole('button', { name: 'أكّد إنه حسابي' });
  await confirm.click();
  await expect(page.getByText('البيانات المدخلة غير متطابقة')).toBeVisible();
  await page.getByLabel('المحافظة').selectOption('الجيزة');
  await page.getByLabel('المنطقة').selectOption({ index: 2 });
  await confirm.click();

  await expect(page.getByRole('heading', { name: 'اختار كلمة سر جديدة' })).toBeFocused();
  await page.getByLabel('كلمة السر الجديدة').fill('nefertari1');
  await page.getByLabel('اكتبها تاني').fill('nefertari2');
  await page.getByRole('button', { name: 'احفظ كلمة السر' }).click();
  await expect(page.getByText('الكلمتين مش زي بعض')).toBeVisible();
  await page.getByLabel('اكتبها تاني').fill('nefertari1');
  await page.getByRole('button', { name: 'احفظ كلمة السر' }).click();
  await expect(page.getByRole('heading', { name: 'كلمة السر اتغيّرت' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('مسار');
  await page.getByRole('link', { name: 'افتح باب المتحف' }).click();
  await expect(page).toHaveURL(/nader-george\/login$/);
  expect(sent[1]).toMatchObject({ phoneNumber: '01012345678', dateOfBirth: '2009-04-12', governorate: 'الجيزة' });
  expect(sent[2]).toEqual({ token: 'reset-1', newPassword: 'nefertari1' });
});

test('the pages work on a phone without WebGL', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = new Proxy(original, {
      apply: (target, canvas, args) =>
        args[0] === 'webgl2' ? null : Reflect.apply(target, canvas, args),
    });
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await mockApi(page);
  for (const path of ['login', 'register', 'forgot-password']) {
    await page.goto('/nader-george/' + path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBe(0);
  }
  await page.goto('/nader-george/login');
  await page.getByLabel('رقم الموبايل').fill('01012345678');
  await page.getByLabel('كلمة السر', { exact: true }).fill('nefertari1');
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
  await expect(page).toHaveURL(/\/student$/);
  expect(errors).toEqual([]);
});
