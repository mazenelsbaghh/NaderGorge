import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from '@playwright/test';

const port = process.env.ESSAY_BROWSER_PORT || '8738';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS4QAAAAASUVORK5CYII=', 'base64');

test('mobile photo survives reload, counts as an answer and opens for manual grading (synthetic HTTP)', { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP *.lvh.me 127.0.0.1'] });
  let draft = { version: 0, answers: {}, isClosed: false };
  let submission;
  let homeworkAnswers;
  const attempt = { attemptId: 'attempt', title: 'امتحان', startedAt: new Date().toISOString(), totalScore: 5,
    allowEssayPhotos: true, questions: [{ id: 'essay', text: 'فسّر السبب', type: 'Essay', points: 5, options: [] }] };
  async function open(surface, path, width) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    const user = { id: surface, fullName: 'حساب تجريبي', roles: [surface === 'teacher' ? 'Teacher' : 'Student'],
      allowedDomains: [surface], allowedNavbarItems: [], permissions: ['exams.manage'], profileComplete: true, authorizationVersion: 1 };
    await page.addInitScript(user => {
      localStorage.setItem('accessToken', 'synthetic-test-token');
      localStorage.setItem('user', JSON.stringify(user));
    }, user);
    await page.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      let data = [];
      if (path.endsWith('/auth/session')) data = { user, authorizationVersion: 1 };
      if (path.endsWith('/latest-result')) return route.fulfill({ status: 404, json: { success: false } });
      if (path.endsWith('/entry-summary')) data = { total: 1, essay: { minimum: 1, maximum: 1 } };
      if (path.endsWith('/start')) data = attempt;
      if (path.endsWith('/homework/hw/start')) data = {
        homeworkId: 'hw', submissionId: 'work', title: 'واجب الحصة', allowEssayPhotos: true,
        questions: [{ id: 'written', questionType: 1, text: 'ما أسباب الثورة؟', maxPoints: 5 }],
      };
      if (path.endsWith('/homework/hw/attempts/work/questions/written/photo')) {
        assert.match(request.headers()['content-type'], /^multipart\/form-data/);
        data = 'hw-image';
      }
      if (path.endsWith('/homework/hw/submit')) {
        homeworkAnswers = request.postDataJSON();
        data = true;
      }
      if (path.endsWith('/homework/hw/result')) data = {
        homeworkId: 'hw', submissionId: 'work', title: 'واجب الحصة', status: 'PendingReview', questionReviews: [],
      };
      if (path.endsWith('/admin/homework/hw/dashboard')) data = {
        id: 'hw', title: 'واجب الحصة', isActive: true, questionCount: 1, totalScore: 5, passingScore: 3, questions: [],
        submissions: [{ submissionId: 'work', studentName: 'طالب', status: 'PendingReview', submittedAt: attempt.startedAt }],
      };
      if (path.endsWith('/admin/homework/hw/submissions/work/review')) data = {
        title: 'واجب الحصة', studentName: 'طالب', score: 0, total: 5, canGrade: true,
        questions: [{ questionId: 'written', text: 'ما أسباب الثورة؟', maximum: 5, score: null, photoId: 'hw-image' }],
      };
      if (path.endsWith('/homework/attempts/work/photos/hw-image') ||
          path.endsWith('/admin/homework/hw/submissions/work/photos/hw-image')) {
        assert.ok(request.headers().authorization);
        return route.fulfill({ contentType: 'image/png', body: png });
      }
      if (path.endsWith('/draft')) {
        if (request.method() === 'PUT') {
          const { answers, photoIds, expectedVersion } = request.postDataJSON();
          assert.equal(expectedVersion, draft.version);
          draft = { ...draft, savedAt: new Date().toISOString(), version: expectedVersion + 1, answers, photoIds };
        }
        data = draft;
      }
      if (path.endsWith('/questions/essay/photo')) {
        assert.match(request.headers()['content-type'], /^multipart\/form-data/);
        data = 'file-id';
      }
      if (path.endsWith('/submit/attempt')) {
        submission = request.postDataJSON();
        assert.equal(url.searchParams.get('draftVersion'), String(draft.version));
        data = { attemptId: 'attempt', resultState: 'PartiallyGraded', questions: [], totalScore: 5 };
      }
      if (path.endsWith('/teacher/context')) data = { isOwner: true, permissionKeys: ['essays', 'content'] };
      if (path.endsWith('/teacher/essays')) data = [{ id: 'answer', studentName: 'طالب', examTitle: 'امتحان',
        submittedAt: attempt.startedAt, questionText: 'فسّر السبب', answerText: '', maxPoints: 5, photoId: 'file-id' }];
      if (path.endsWith('/attempts/attempt/photos/file-id') || path.endsWith('/teacher/essays/answer/photo')) {
        assert.ok(request.headers().authorization);
        return route.fulfill({ contentType: 'image/png', body: png });
      }
      return route.fulfill({ json: { success: true, data } });
    });
    await page.goto(`http://${surface === 'student' ? 'app' : 'teacher'}.lvh.me:${port}/${surface}/${path}`);
    return page;
  }

  try {
    const student = await open('student', 'exams/exam', 390);
    const enter = () => student.getByRole('button', { name: 'نعم، دخول الامتحان' }).click();
    await enter();
    const camera = student.getByLabel('تصوير الإجابة');
    assert.equal(await camera.getAttribute('capture'), 'environment');
    const file = { name: 'answer.png', mimeType: 'image/png', buffer: png };
    await camera.setInputFiles(file);
    const preview = student.getByAltText('صورة الإجابة المقالية');
    await preview.waitFor();
    await student.getByRole('button', { name: 'حذف الصورة' }).click();
    await preview.waitFor({ state: 'detached' });
    await student.getByLabel('اختيار صورة').setInputFiles(file);
    await preview.waitFor();
    await student.getByText(/تم حفظ إجاباتك|إجاباتك محفوظة/).first().waitFor();
    assert.deepEqual(draft.photoIds, { essay: 'file-id' });
    await student.reload();
    await enter();
    await preview.waitFor();
    await Promise.all([
      student.waitForResponse(response => response.url().includes('/submit/attempt')),
      student.getByRole('button', { name: 'تسليم وإنهاء' }).click(),
    ]);
    assert.equal(submission[0].photoId, 'file-id');
    const teacher = await open('teacher', 'essays', 1280);
    await teacher.getByRole('button', { name: 'بدء التصحيح' }).first().click();
    const photo = teacher.getByAltText('صورة الإجابة المقالية');
    await photo.waitFor();
    assert.ok(await photo.evaluate(async image => { await image.decode(); return image.naturalWidth > 0; }));
    assert.ok(await teacher.getByRole('button', { name: 'اعتماد ورصد الدرجة' }).isVisible());
    const homework = await open('student', 'homework/hw', 390);
    const start = () => homework.getByRole('button', { name: 'نعم، دخول الواجب' }).click();
    await start();
    const capture = homework.getByLabel('تصوير الإجابة');
    assert.equal(await capture.getAttribute('capture'), 'environment');
    await capture.setInputFiles(file);
    const attached = homework.getByAltText('صورة الإجابة المقالية');
    await attached.waitFor();
    await homework.reload();
    await start();
    await attached.waitFor();
    await homework.getByRole('button', { name: 'حذف الصورة' }).click();
    await attached.waitFor({ state: 'detached' });
    await homework.getByLabel('اختيار صورة').setInputFiles(file);
    await attached.waitFor();
    await Promise.all([
      homework.waitForResponse(response => response.url().includes('/homework/hw/submit')),
      homework.getByRole('button', { name: 'تسليم الواجب' }).click(),
    ]);
    assert.deepEqual(homeworkAnswers, [{ questionId: 'written', providedAnswer: '', photoId: 'hw-image' }]);
    const review = await open('teacher', 'packages/homework/hw', 1280);
    await review.getByRole('button', { name: 'الإجابات والتصحيح' }).click();
    const work = review.getByAltText('صورة الإجابة المقالية');
    await work.waitFor();
    assert.ok(await work.evaluate(async image => { await image.decode(); return image.naturalWidth > 0; }));
    assert.ok(await review.getByRole('button', { name: 'حفظ التصحيح اليدوي' }).isVisible());
  } finally { await browser.close(); }
});
