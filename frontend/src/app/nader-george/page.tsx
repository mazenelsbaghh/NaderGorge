import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowUp, Plus } from 'lucide-react';
import { ruqaa } from './font';
import { Gallery, Hero, Lessons, Navigation } from './showcase';
import { Signature } from './signature';
import { Soundscape } from './soundscape';
import { Honors } from './honors';
import { Courses, Entrance } from './museum';
import { latestCourses, latestLessons } from './catalog';
import s from './history.module.css';

export const metadata: Metadata = {
  title: 'نادر جورج | التاريخ للمرحلة الثانوية',
  description:
    'اكتشف التاريخ مع الأستاذ نادر جورج. شاهد دروس الشرح والمراجعات وحل الأسئلة للصفوف الثانوية الثلاثة.',
};

const questions = [
  [
    'أبدأ منين لو دي أول مرة أذاكر مع مستر نادر؟',
    'اختار حصّة من أحدث الحصص المجانية. وأنت بتسمع، اكتب سبب كل حدث والنتيجة اللي ترتبت عليه. جرّب تحل السؤال قبل ما تسمع الإجابة.',
  ],
  [
    'هل لازم أعمل حساب علشان أشوف المحاضرات المجانية؟',
    'تقدر تشاهد المحاضرات المعروضة هنا مباشرة أو تفتحها على يوتيوب من غير حساب على المنصة.',
  ],
  [
    'إزاي أوصل لباقي الدروس على المنصة؟',
    'سجّل دخولك، أو اعمل حساب وحدّد صفك الدراسي. هتلاقي الباقات المتاحة لصفك في صفحة الباقات.',
  ],
  [
    'أعمل إيه لو نسيت كلمة المرور؟',
    <>
      من صفحة تسجيل الدخول اختار{' '}
      <Link href="/nader-george/forgot-password">نسيت كلمة المرور</Link> واتبع خطوات استعادة
      الحساب.
    </>,
  ],
] as const;

export const revalidate = 1800;
export default async function NaderGeorgePage() {
  const [courses, videos] = await Promise.all([
    latestCourses(),
    latestLessons(),
  ]);
  return (
    <Soundscape className={`public-page-scroll ${ruqaa.variable} ${s.page}`}>
      <Navigation />
      <Entrance>
        <Hero />
      </Entrance>
      <Honors />
      <Courses courses={courses} />
      <Lessons videos={videos} />
      <section className={s.about} id="about" aria-labelledby="about-title">
        <div className={s.wrap}>
          <Gallery />
          <div className={s.bio}>
            <span className={s.kicker}>عن الأستاذ</span>
            <h2 id="about-title">نادر جورج</h2>
            <p>
              مدرّس تاريخ للمرحلة الثانوية. في حصصه، بتبدأ الحكاية بسؤال. ليه
              اختار نابليون مصر؟ وإزاي غيّر اكتشاف طريق بحري مصير دولة كاملة؟
            </p>
            <p>
              من الخريطة والوثيقة التاريخية لأسئلة الامتحان، هتتتبّع القرارات
              وتفهم إزاي حدث واحد أدّى للي بعده.
            </p>
            <a
              className={s.textLink}
              href="https://www.youtube.com/@mrnadergeorge"
              target="_blank"
              rel="noopener noreferrer"
            >
              زور قناة نادر جورج <ArrowLeft size={19} />
            </a>
          </div>
        </div>
      </section>
      <section
        id="faq"
        className={`${s.wrap} ${s.faq}`}
        aria-labelledby="faq-title"
      >
        <h2 id="faq-title">الأسئلة الشائعة</h2>
        <div>
          {questions.map(([question, answer]) => (
            <details key={question}>
              <summary>
                {question}
                <Plus aria-hidden size={22} />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>
      <footer className={`${s.wrap} ${s.footer}`}>
        <Signature />
        <Link href="/nader-george/login">تسجيل الدخول</Link>
        <Link href="/nader-george/register">إنشاء حساب</Link>
        <a href="#home" aria-label="العودة لأعلى الصفحة" className={s.circle}>
          <ArrowUp size={20} />
        </a>
      </footer>
    </Soundscape>
  );
}
