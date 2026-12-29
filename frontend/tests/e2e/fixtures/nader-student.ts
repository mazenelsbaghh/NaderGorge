import type { Page, Route } from '@playwright/test';

export const nader = '2a0e7d2f-1dd7-4af0-9974-c999489899b2';
const stranger = '99999999-0000-4000-8000-000000000001';
/** Appears in everything that belongs to the other teacher. */
export const foreign = 'كيمياء';

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const ids = {
  modern: uuid(1),
  ancient: uuid(2),
  revision: uuid(3),
  islamic: uuid(4),
  chemistry: uuid(5),
  next: uuid(108),
  chemistryLesson: uuid(301),
};

const user = {
  id: 'student-1',
  fullName: 'مازن أحمد محمود علي',
  phone: '01012345678',
  roles: ['Student'],
  permissions: [],
  profileComplete: true,
};

const packages = [
  {
    id: ids.modern,
    name: 'تاريخ مصر الحديث والمعاصر',
    description: 'من الحملة الفرنسية لحد ثورة يوليو، حصة بحصة.',
    price: 900,
    isEnrolled: true,
    hasDirectPackageAccess: true,
    hasRootContentAccess: true,
    contentMode: 'TermWithSections',
    imageUrl: '/uploads/covers/cairo.webp',
    teacherId: nader,
  },
  {
    id: ids.ancient,
    name: 'الحضارة المصرية القديمة',
    description: '',
    price: 400,
    isEnrolled: true,
    hasDirectPackageAccess: true,
    hasRootContentAccess: true,
    contentMode: 'LessonsOnly',
    imageUrl: '/uploads/covers/giza.webp',
    teacherId: nader,
  },
  {
    id: ids.revision,
    name: 'مراجعة ليلة الامتحان',
    description: 'المنهج كله في 5 حصص.',
    price: 250,
    isEnrolled: false,
    contentMode: 'LessonsOnly',
    rootTermId: uuid(31),
    rootSectionId: uuid(32),
    directLessons: [1, 2, 3].map((n) => ({
      id: uuid(200 + n),
      title: `مراجعة الباب ${n}`,
      order: n,
      price: 60,
    })),
    imageUrl: '/uploads/covers/museum.webp',
    teacherId: nader,
  },
  {
    id: ids.islamic,
    name: 'التاريخ الإسلامي',
    description: '',
    price: 500,
    isEnrolled: false,
    contentMode: 'TermWithSections',
    imageUrl: '/uploads/covers/alexandria.webp',
    teacherId: nader,
  },
  {
    id: ids.chemistry,
    name: `${foreign} الصف الثاني`,
    description: foreign,
    price: 700,
    isEnrolled: true,
    hasDirectPackageAccess: true,
    contentMode: 'LessonsOnly',
    teacherId: stranger,
  },
].map((pkg) => ({ programId: uuid(9), isActive: true, allowFullPackagePurchase: true, ...pkg }));

const modern = [
  'الحملة الفرنسية على مصر',
  'ثورات القاهرة ضد الفرنسيين',
  'محمد علي وبناء الدولة',
  'الجيش والأسطول',
  'مصر في عهد إسماعيل',
  'الثورة العرابية',
  'الاحتلال البريطاني',
  'مصطفى كامل والحركة الوطنية',
  'ثورة 1919',
  'دستور 1923',
  'معاهدة 1936',
  'ثورة 23 يوليو',
];
const ancient = [
  'عصر بداية الأسرات',
  'بناة الأهرام',
  'الدولة الوسطى',
  'طرد الهكسوس',
  'ملوك الدولة الحديثة',
  'الحياة اليومية في مصر القديمة',
];

const lesson = (
  n: number,
  title: string,
  pkg: { id: string; name: string; teacherId: string },
  extra: object
) => ({
  id: uuid(n),
  title,
  order: n,
  packageId: pkg.id,
  packageName: pkg.name,
  termTitle: 'الترم الأول',
  sectionTitle: 'القسم الأول',
  teacherName: pkg.teacherId === nader ? 'نادر جورج' : foreign,
  teacherId: pkg.teacherId,
  isCompleted: false,
  videoCount: 2,
  watchProgressPercent: 0,
  lastWatchedAt: null as string | null,
  ...extra,
});
const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}T18:00:00Z`;

const lessons = [
  ...modern.map((title, i) =>
    lesson(101 + i, title, packages[0], {
      termTitle: i < 7 ? 'الترم الأول' : 'الترم الثاني',
      isCompleted: i < 7,
      watchProgressPercent: i < 7 ? 100 : i === 7 ? 45 : 0,
      lastWatchedAt: i < 8 ? day(10 + i) : null,
      videoCount: (i % 3) + 1,
    })
  ),
  ...ancient.map((title, i) =>
    lesson(151 + i, title, packages[1], {
      isCompleted: true,
      watchProgressPercent: 100,
      lastWatchedAt: day(1 + i),
    })
  ),
  // Watched last of all, so it would be the next lesson if it ever leaked in.
  lesson(301, `${foreign} عضوية`, packages[4], {
    watchProgressPercent: 30,
    lastWatchedAt: day(22),
  }),
];

const detail = (id: string) => {
  const summary = lessons.find((item) => item.id === id);
  if (!summary)
    return {
      id,
      title: 'مراجعة الباب 1',
      summary: 'أهم أسئلة الباب الأول.',
      packageId: ids.revision,
      hasAccess: false,
      price: 60,
      videos: [],
    };
  const video = (n: number, title: string, watched: number) => ({
    id: uuid(400 + n),
    title,
    provider: 'telegram',
    order: n,
    limit: 5,
    watched: 1,
    isLocked: false,
    hasAccess: true,
    videoTypeName: n === 3 ? 'حل أسئلة' : 'شرح',
    watchedSeconds: watched,
    learningWatchedSeconds: watched,
    durationSeconds: 1200,
    chapters: [],
  });
  return {
    id,
    title: summary.title,
    summary: 'إزاي خطب مصطفى كامل ومقالاته حرّكت الشارع، وليه حادثة دنشواي كانت نقطة تحول.',
    packageId: summary.packageId,
    hasAccess: true,
    isLocked: false,
    videos: [
      video(1, 'مصطفى كامل: البداية', 1200),
      video(2, 'حادثة دنشواي', 420),
      video(3, 'حل أسئلة الدرس', 0),
    ],
    homeworkId: uuid(501),
    homeworkPassed: true,
    homeworkStatus: 'Passed',
    examId: uuid(502),
    examPassed: false,
    isExamLocked: false,
  };
};

const grades = [
  { id: 'g1', kind: 'exam', title: 'امتحان الاحتلال البريطاني', lessonTitle: modern[6], status: 'Graded', score: 28, totalScore: 30, attemptedAt: day(17) },
  { id: 'g2', kind: 'homework', title: 'واجب الحركة الوطنية', lessonTitle: modern[7], status: 'PendingReview', score: null, totalScore: null, attemptedAt: day(16) },
  { id: 'g3', kind: 'exam', title: 'امتحان الثورة العرابية', lessonTitle: modern[5], status: 'Graded', score: 19.5, totalScore: 30, attemptedAt: day(14) },
  { id: 'g4', kind: 'homework', title: 'واجب عهد إسماعيل', lessonTitle: modern[4], status: 'Missed', score: null, totalScore: null, attemptedAt: day(12) },
];

const mistakes = {
  terms: [
    { termId: uuid(701), termTitle: 'الترم الأول', packageId: ids.modern, packageName: packages[0].name },
    { termId: uuid(703), termTitle: 'الترم الثاني', packageId: ids.modern, packageName: packages[0].name },
  ],
  totalExamMistakes: 2,
  examsWithMistakes: 1,
  weakHomeworkCount: 1,
  totalHomeworkMistakes: 1,
  hasMore: false,
  examMistakes: [
    {
      examId: uuid(502),
      examTitle: 'امتحان الثورة العرابية',
      packageId: ids.modern,
      packageName: packages[0].name,
      lessonTitle: modern[5],
      passedEventually: true,
      lastMistakeAt: day(14),
      mistakesCount: 2,
      latestScore: 19.5,
      latestTotalScore: 30,
      items: [
        { examQuestionId: 'q1', questionOrder: 4, questionText: '<p>مين قاد مظاهرة عابدين سنة 1881؟</p>', yourAnswer: 'محمد شريف', correctAnswer: 'أحمد عرابي', timesMissed: 2, lastMissedAt: day(14), canRevealCorrectAnswer: true, aiFeedback: 'شريف باشا رأس الوزارة بعد المظاهرة، لكن اللي قادها ووقف قدام الخديوي توفيق هو أحمد عرابي.' },
        { examQuestionId: 'q2', questionOrder: 9, questionText: '<p>إيه السبب المباشر للاحتلال البريطاني؟</p>', yourAnswer: 'ديون إسماعيل', correctAnswer: 'مذبحة الإسكندرية', timesMissed: 1, lastMissedAt: day(14), canRevealCorrectAnswer: true },
      ],
    },
  ],
  homeworkWeaknesses: [
    { homeworkId: uuid(504), homeworkTitle: 'واجب عهد إسماعيل', packageId: ids.modern, packageName: packages[0].name, lessonId: uuid(105), lessonTitle: modern[4], score: 4, passingScore: 6, status: 'Failed' },
  ],
  homeworkMistakes: [
    {
      submissionId: 's1',
      homeworkId: uuid(505),
      homeworkTitle: 'واجب الجيش والأسطول',
      lessonId: uuid(104),
      packageId: ids.modern,
      score: 8,
      totalScore: 10,
      items: [
        { questionId: 'h1', order: 2, questionText: 'فين اتبنى الأسطول الجديد بعد نافارين؟', yourAnswer: 'السويس', correctAnswer: 'ترسانة الإسكندرية', scoreReceived: 0, maxPoints: 2 },
      ],
    },
  ],
};

const exams = [
  { id: 'e1', examId: uuid(801), examTitle: 'بروفة الترم الأول', isPaid: false, price: 0, gradeLevel: 'ThirdSecondary', hasAccess: true, teacherId: nader },
  { id: 'e2', examId: uuid(802), examTitle: 'امتحان شامل على الباب الأول', isPaid: true, price: 40, gradeLevel: 'ThirdSecondary', hasAccess: true, hasCompletedAttempt: true, teacherId: nader },
  { id: 'e3', examId: uuid(803), examTitle: 'بروفة ليلة الامتحان', isPaid: true, price: 50, gradeLevel: 'ThirdSecondary', hasAccess: false, teacherId: nader },
  { id: 'e4', examId: uuid(804), examTitle: `امتحان ${foreign} شامل`, isPaid: false, price: 0, gradeLevel: 'ThirdSecondary', hasAccess: true, teacherId: stranger },
];

const questions = [
  ['مين قاد مظاهرة عابدين سنة 1881؟', ['محمد شريف', 'أحمد عرابي', 'محمود سامي البارودي', 'مصطفى كامل'], 1],
  ['إيه السبب المباشر للاحتلال البريطاني لمصر؟', ['مذبحة الإسكندرية', 'ديون إسماعيل', 'حفر قناة السويس', 'معركة نافارين'], 0],
  ['في أي سنة صدر دستور 1923؟', ['1919', '1922', '1923', '1936'], 2],
] as const;

const attempt = {
  attemptId: uuid(901),
  title: 'بروفة الترم الأول',
  description: 'جاوب على مهلك. إجاباتك بتتحفظ أول بأول.',
  startedAt: day(22),
  durationMinutes: 45,
  remainingSeconds: 2650,
  totalScore: 30,
  questions: questions.map(([text, options], index) => ({
    id: uuid(910 + index),
    text,
    type: 'MCQ',
    points: 10,
    hintText: 'راجع حصة الثورة العرابية.',
    options: options.map((option, order) => ({ id: uuid(920 + index * 10 + order), text: option })),
  })),
};

const examResult = {
  attemptId: uuid(902),
  allowRetake: true,
  answersVisible: true,
  scoreVisible: true,
  scoreAchieved: 20,
  totalScore: 30,
  isPassed: true,
  blocksNextLesson: false,
  evaluation: 'شغل حلو. راجع أسباب الاحتلال مرة كمان.',
  isTimeExpired: false,
  resultState: 'Completed',
  questions: questions.map(([text, options, right], index) => ({
    examQuestionId: uuid(910 + index),
    order: index + 1,
    questionText: text,
    selectedOptionText: options[index === 1 ? 1 : right],
    correctOptionText: options[right],
    isAnswered: true,
    isCorrect: index !== 1,
    pointsAwarded: index === 1 ? 0 : 10,
    maximumPoints: 10,
  })),
};

const homeworkAttempt = {
  homeworkId: uuid(503),
  submissionId: uuid(903),
  title: 'واجب ثورة 1919',
  instructions: 'اكتب بأسلوبك، وراجع الخريطة قبل ما تجاوب.',
  totalScore: 10,
  passingScore: 6,
  alreadyCompleted: false,
  startedAt: day(22),
  questions: [
    { id: uuid(940), order: 1, questionType: 0, text: questions[0][0], maxPoints: 4, possibleAnswers: questions[0][1] },
    { id: uuid(941), order: 2, questionType: 1, text: 'اشرح دور الطلبة في ثورة 1919.', maxPoints: 6 },
  ],
};

const entry = {
  total: 3,
  essay: { minimum: 0, maximum: 0 },
  multipleChoice: { minimum: 3, maximum: 3 },
  findTheMistake: { minimum: 0, maximum: 0 },
};

const notifications = [
  { id: 'n1', title: 'حصة جديدة نزلت', body: 'ثورة 1919 بقت على خط الزمن بتاعك.', isRead: false, createdAt: day(21), actionUrl: `/student/lessons/${uuid(109)}` },
  { id: 'n2', title: 'درجتك ظهرت', body: 'أخدت 28 من 30 في امتحان الاحتلال البريطاني.', isRead: false, createdAt: day(18), actionUrl: `/student/exams/${uuid(502)}` },
  { id: 'n3', title: 'رصيدك اتشحن', body: 'وصلك 100 جنيه.', isRead: true, createdAt: day(20) },
];

const profile = {
  userId: user.id,
  fullName: user.fullName,
  phoneNumber: user.phone,
  dateOfBirth: '2008-03-14',
  gender: 'Male',
  governorate: 'القاهرة',
  district: 'شبرا',
  address: '12 شارع شبرا',
  secondaryPhone: null,
  parentPhone: '01112345678',
  secondaryParentPhone: null,
  motherPhone: null,
  schoolName: 'التوفيقية الثانوية',
  educationStage: 'Secondary',
  gradeLevel: 'ThirdSecondary',
  studyTrack: null,
  deviceCount: 1,
  maxDevices: 2,
};

const files = [
  { id: uuid(601), title: 'مذكرة الحصة', fileUrl: '/files/1', type: 'pdf' },
  { id: uuid(602), title: 'خريطة الأحداث', fileUrl: '/files/2', type: 'pdf' },
];

/** Stands in for the protected player: reports time while it is playing. */
const player = `<!doctype html><style>body{margin:0;height:100vh;background:#000 url(/images/nader-george/cairo.webp) center/cover}</style>
<script>let t=420,on=false;const say=(type,data={})=>parent.postMessage({source:'video-embed',type,data},location.origin);
addEventListener('message',e=>{const c=e.data||{};if(c.type==='play'){on=true;say('stateChange',{isPlaying:true,state:1})}if(c.type==='pause'){on=false;say('stateChange',{isPlaying:false,state:2,currentTime:t})}});
setInterval(()=>{if(on){t+=.25;say('timeUpdate',{currentTime:t,duration:1200})}},250);
onload=()=>say('ready',{duration:1200,volume:100,isMuted:false,provider:'telegram'});</script>`;

/** Answers like the real API: other teachers are included unless the request asks for one. */
export async function mockStudentApi(
  page: Page,
  {
    mode = 'dark',
    empty = false,
    signedIn = true,
  }: { mode?: 'light' | 'dark'; empty?: boolean; signedIn?: boolean } = {}
) {
  if (signedIn)
    await page.addInitScript((stored) => {
      localStorage.setItem('accessToken', 'token');
      localStorage.setItem('user', stored);
    }, JSON.stringify(user));
  const requests: URL[] = [];
  const json = (route: Route, data: unknown) => route.fulfill({ json: { success: true, data } });
  await page.route(/\/uploads\/covers\//, (route) =>
    route.fulfill({
      path: `public/images/nader-george/${new URL(route.request().url()).pathname.split('/').pop()}`,
    })
  );
  await page.route(/\/hubs\//, (route) => route.abort());
  await page.route(/\/api\//, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api(\/v\d+)?/, '');
    if (path === '/video/embed')
      return route.fulfill({ contentType: 'text/html', body: player });
    requests.push(url);
    const only = url.searchParams.get('teacherId');
    const scoped = <T extends { teacherId: string }>(items: T[]) =>
      empty
        ? items.filter((item) => item.teacherId !== nader && !only)
        : items.filter((item) => !only || item.teacherId === only);
    if (path === '/auth/login') return json(route, { accessToken: 'token', user });
    if (path === '/auth/session')
      return json(route, { user, authorizationVersion: 1, serverTime: new Date().toISOString() });
    if (path === '/student/shell-bootstrap')
      return json(route, {
        unreadNotificationsCount: 2,
        currentBalance: 150,
        promotionalBalance: 0,
        gamification: { totalPoints: 0, levelName: 'طالب' },
        avatarSlug: null,
        parentTrackingCode: 'NG-4821',
        hasSeenTrackingCodePopup: true,
      });
    if (path === '/student/theme-preferences')
      return json(route, {
        currentMode: route.request().postDataJSON()?.currentMode ?? mode,
        selectedLightPaletteId: '',
        selectedDarkPaletteId: '',
        defaultLightPaletteId: '',
        defaultDarkPaletteId: '',
        availableLightPalettes: [],
        availableDarkPalettes: [],
      });
    if (path === '/content/packages')
      return json(
        route,
        empty ? packages.map((pkg) => ({ ...pkg, isEnrolled: false, hasDirectPackageAccess: false })) : packages
      );
    if (/^\/content\/packages\/[^/]+\/terms$/.test(path))
      return json(route, [
        { id: uuid(11), title: 'الترم الأول', order: 1, isPurchased: true },
        { id: uuid(12), title: 'الترم الثاني', order: 2, isPurchased: true },
      ]);
    if (path === '/student/lessons') return json(route, scoped(lessons));
    if (path === '/student/dashboard/quick-access')
      return json(
        route,
        scoped([
          {
            title: `فيديو ${foreign}`,
            pathBreadcrumb: foreign,
            url: '/student/lessons/x',
            accessType: 'Video',
            packageId: ids.chemistry,
            teacherId: stranger,
          },
        ])
      );
    if (path === '/student/dashboard')
      return json(route, {
        studentName: user.fullName,
        activePackages: [],
        upcomingExams: scoped([
          { examId: uuid(502), examTitle: 'امتحان الحركة الوطنية', lessonTitle: modern[7], teacherId: nader },
          { examId: uuid(702), examTitle: `امتحان ${foreign}`, lessonTitle: foreign, teacherId: stranger },
        ]),
        upcomingHomeworks: scoped([
          { homeworkId: uuid(503), homeworkTitle: 'واجب ثورة 1919', lessonTitle: modern[8], teacherId: nader },
        ]),
        overallProgressPercent: 0,
        totalLessonsCompleted: 0,
        totalLessons: 0,
        codesRedeemed: 0,
      });
    if (/^\/content\/lessons\/[^/]+$/.test(path)) return json(route, detail(path.split('/')[3]));
    if (/^\/content\/lessons\/[^/]+\/resources$/.test(path)) return json(route, files);
    if (path === '/public/teachers')
      return json(route, [
        { id: nader, fullName: 'نادر جورج', bio: '', specialization: '' },
        { id: stranger, fullName: `مدرس ${foreign}`, bio: '', specialization: '' },
      ]);
    if (path === '/student/recharge/requests')
      return json(route, [
        { id: 'r1', reviewCode: 'R-1', amount: 100, teacherId: nader, teacherName: 'نادر جورج', status: 'Approved' },
        { id: 'r2', reviewCode: 'R-2', amount: 90, teacherId: stranger, teacherName: `مدرس ${foreign}`, status: 'Approved' },
      ]);
    if (path === '/student/balance')
      return json(route, {
        currentBalance: 150,
        promotionalBalance: 0,
        recentTransactions: [
          { id: 't1', amount: 100, balanceAfter: 150, transactionType: 'Recharge', description: 'شحن بتحويل محفظة', createdAt: day(20), affectsBalance: true },
          { id: 't2', amount: -60, balanceAfter: 50, transactionType: 'Purchase', description: 'شراء حصة: الحياة اليومية في مصر القديمة', createdAt: day(12), affectsBalance: true },
          { id: 't3', amount: 0, balanceAfter: 110, transactionType: 'Code', description: 'تاريخ مصر الحديث والمعاصر', createdAt: day(8), affectsBalance: false },
        ].slice(0, empty ? 0 : 3),
        promotionalAllocations: scoped([
          { id: 'b1', teacherId: stranger, teacherName: foreign, originalAmount: 40, availableAmount: 40 },
        ]),
      });
    if (path === '/student/grades')
      return json(route, { items: only && !empty ? grades : [], totalCount: only && !empty ? grades.length : 0, page: 1, pageSize: 20 });
    if (path === '/student/mistakes') {
      if (!only || empty) return json(route, { examMistakes: [], homeworkWeaknesses: [], examsWithMistakes: 0 });
      const term = url.searchParams.get('termId');
      if (term === uuid(703)) return json(route, { ...mistakes, terms: [], examMistakes: [], homeworkMistakes: [], homeworkWeaknesses: [], totalExamMistakes: 0, totalHomeworkMistakes: 0, examsWithMistakes: 0, weakHomeworkCount: 0 });
      if (term === uuid(701)) return json(route, { ...mistakes, terms: [], hasMore: url.searchParams.get('skip') === '0' });
      return json(route, mistakes);
    }
    if (path.endsWith('/entry-summary')) return json(route, entry);
    if (path === `/exams/${uuid(802)}/latest-result`) return json(route, examResult);
    if (path.endsWith('/latest-result') || path === `/homework/${uuid(503)}/result`)
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{"success":false}' });
    if (path === `/exams/${uuid(801)}/start`) return json(route, attempt);
    if (path === `/homework/${uuid(503)}/start`) return json(route, homeworkAttempt);
    if (path.endsWith('/draft')) return json(route, { version: 0, answers: {}, isClosed: false });
    if (path === '/public-exams') return json(route, empty ? [] : exams);
    if (path.startsWith('/codes/recharge-recommendations/')) {
      const own = !path.endsWith(uuid(702));
      return json(route, {
        teacherId: own ? nader : stranger, teacherName: own ? 'نادر جورج' : foreign,
        rechargedAmount: 100, availableBalance: 100, page: 1, hasMore: false, items: [],
      });
    }
    if (path.includes('/owns/')) return json(route, !path.endsWith(uuid(702)));
    if (path === '/student/notifications') return json(route, empty ? [] : notifications);
    if (path === '/student/profile') return json(route, profile);
    if (path === '/codes/activate')
      return json(route, { message: 'الكود اتفعّل.', redirectUrl: `/student/packages/${ids.revision}` });
    if (path === '/codes/validate/NADER-2026')
      return json(route, { code: 'NADER-2026', codeType: 'Package', targetName: packages[2].name, teacherId: nader });
    if (path.startsWith('/codes/validate/'))
      return json(route, { code: 'OTHER-1', codeType: 'Package', targetName: packages[4].name, teacherId: stranger });
    if (path === '/video-learning/review')
      return json(
        route,
        scoped([{ id: 'v1', lessonVideoId: 'v', lessonId: 'l', videoTitle: foreign, seconds: 9, kind: 'answer', title: '', teacherId: stranger }])
      );
    if (path.endsWith('/track-progress')) {
      const id = path.split('/').at(-2);
      const seconds = detail(ids.next).videos.find((video) => video.id === id)?.watchedSeconds ?? 0;
      return json(route, {
        watchCounted: false,
        currentCount: 1,
        maxCount: 5,
        isLocked: false,
        thresholdSeconds: 960,
        durationSeconds: 1200,
        totalTrackedSeconds: seconds,
        learningWatchedSeconds: seconds,
      });
    }
    if (path === '/student/video-session') {
      const { lessonVideoId } = route.request().postDataJSON();
      const seconds = detail(ids.next).videos.find(({ id }) => id === lessonVideoId)?.watchedSeconds ?? 0;
      return json(route, {
        sessionId: 'session-1',
        expiresAt: '2030-01-01T00:00:00Z',
        provider: 'telegram',
        watchInfo: { currentCount: 1, maxCount: 5, isLocked: false, totalTrackedSeconds: seconds, learningWatchedSeconds: seconds },
        videoTitle: 'حادثة دنشواي',
        thresholdPercentage: 80,
        durationSeconds: 1200,
        isPreview: false,
      });
    }
    if (/video-learning/.test(path) || /\/learning$/.test(path))
      return json(route, { version: '1', sourceRevision: 1, stale: false, document: { activities: [] }, entries: [], density: [] });
    return json(route, []);
  });
  return requests;
}
