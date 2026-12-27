'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ClipboardCheck, ScrollText } from 'lucide-react';
import { learningSummary } from '@/lib/student-learning-progress';
import type { MyLessonDto } from '@/services/student-service';
import { useAuthStore } from '@/stores/auth-store';
import {
  findNextLesson,
  groupByPackage,
  lessonCount,
  lessonHref,
  useDashboard,
  useLessons,
} from './data';
import h from './hall.module.css';
import { Homecoming, Keepsake, Ticket } from './moments';
import { artifactOf, finishedShare, Gilding, Loading, Trouble } from './parts';
import { Wall } from './wall';

function Continue() {
  const { data: lessons, error, refetch } = useLessons();
  if (!lessons)
    return error ? (
      <Trouble onRetry={() => void refetch()}>حصصك ماحمّلتش. تقدّمك محفوظ زي ما هو.</Trouble>
    ) : (
      <Loading label="بنجهّز حصتك" rows={2} />
    );
  const next = findNextLesson(lessons);
  if (!lessons.length)
    return (
      <>
        <h2>متحفك لسه فاضي</h2>
        <p>افتح أول باقة، وكل حصة تخلصها هتتنقش هنا بالدهب.</p>
        <div className={h.actions}>
          <Link className={h.cta} href="/student/packages">
            شوف الباقات
          </Link>
          <Link className={h.quiet} href="/student/balance">
            معايا كود
          </Link>
        </div>
      </>
    );
  if (!next)
    return (
      <>
        <h2>خلصت كل حصصك</h2>
        <p>الجدار كله بقى دهب. راجع اللي تحبه لحد ما الحصة الجديدة تنزل.</p>
        <Link className={h.cta} href="/student/lessons">
          راجع حصصك
        </Link>
      </>
    );
  const percent = next.watchProgressPercent ?? 0;
  return (
    <>
      <p className={h.from}>{next.packageName}</p>
      <h2>{next.title}</h2>
      {percent > 0 && (
        <>
          <Gilding percent={percent} label="اللي اتفرجت عليه من الحصة" />
          <p>اتفرجت على {percent}% من الحصة</p>
        </>
      )}
      <Link className={h.cta} href={lessonHref(next)}>
        {next.lastWatchedAt ? 'كمّل من هنا' : 'ابدأ الحصة'}
      </Link>
    </>
  );
}

function Duties() {
  const { data, error, refetch } = useDashboard();
  if (!data)
    return error ? (
      <Trouble onRetry={() => void refetch()}>الواجبات والامتحانات ماحمّلتش.</Trouble>
    ) : null;
  const duties = [
    ...data.upcomingHomeworks.map(({ homeworkId, homeworkTitle, lessonTitle }) => ({
      href: `/student/homework/${homeworkId}`,
      title: homeworkTitle,
      lesson: lessonTitle,
      action: 'حل الواجب',
      Icon: ClipboardCheck,
    })),
    ...data.upcomingExams.map(({ examId, examTitle, lessonTitle }) => ({
      href: `/student/exams/${examId}`,
      title: examTitle,
      lesson: lessonTitle,
      action: 'ابدأ الامتحان',
      Icon: ScrollText,
    })),
  ];
  if (!duties.length) return null;
  return (
    <section className={h.section} aria-labelledby="duties">
      <h2 id="duties">اللي عليك</h2>
      <ul className={h.duties}>
        {duties.map(({ href, title, lesson, action, Icon }) => (
          <li key={href}>
            <Ticket href={href}>
              <Icon size={24} aria-hidden />
              <span>
                <strong>{title}</strong>
                <span>{lesson}</span>
              </span>
              <b>{action}</b>
            </Ticket>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A museum piece that fills with gold as its package is finished. */
function Artifact({
  index,
  lessons,
}: {
  index: number;
  lessons: MyLessonDto[];
}) {
  const { packageId, packageName } = lessons[0];
  const percent = finishedShare(lessons);
  const { completedLessons } = learningSummary(lessons);
  const src = `/images/nader-george/hall/${artifactOf(index)}.webp`;
  const inside = (
    <>
      <span className={h.piece} aria-hidden>
        <Image src={src} alt="" width={420} height={420} unoptimized />
        <Image
          src={src}
          alt=""
          width={420}
          height={420}
          unoptimized
          style={{ clipPath: `inset(${100 - percent}% 0 0)` }}
        />
      </span>
      <strong>{packageName}</strong>
      <span>
        {percent === 100
          ? 'القطعة كملت، وبقت بتاعتك'
          : `${completedLessons} من ${lessons.length} · ${percent}%`}
      </span>
    </>
  );
  // A finished piece belongs to the student, who can take it out and turn it.
  return percent === 100 ? (
    <Keepsake index={index} lessons={lessons} className={h.artifact}>
      {inside}
    </Keepsake>
  ) : (
    <Link href={`/student/packages/${packageId}`} className={h.artifact}>
      {inside}
    </Link>
  );
}

function Collection() {
  const { data: lessons } = useLessons();
  if (!lessons?.length) return null;
  return (
    <section className={h.section} aria-labelledby="collection">
      <h2 id="collection">مقتنياتك</h2>
      <p>لكل باقة قطعة. القطعة بتنوّر مع كل حصة تخلصها.</p>
      <div className={h.shelf}>
        {[...groupByPackage(lessons)].map(([id, group], index) => (
          <Artifact key={id} index={index} lessons={group} />
        ))}
      </div>
    </section>
  );
}

export function Home() {
  const fullName = useAuthStore((state) => state.user?.fullName ?? '');
  const userId = useAuthStore((state) => state.user?.id);
  const { data: lessons = [] } = useLessons();
  const done = lessons.filter((lesson) => lesson.isCompleted).length;
  return (
    <div className={h.page}>
      <Wall
        fullName={fullName}
        finished={lessons.map((lesson) => lesson.isCompleted)}
        greeting={
          lessons.length > 0 && (
            <p>
              {done
                ? `خلصت ${lessonCount(done)} من ${lessons.length}، واتنقشوا دهب على جدارك`
                : 'كل علامة هنا حصة. خلّصها تبقى دهب'}
            </p>
          )
        }
      >
        <Continue />
      </Wall>
      {userId && lessons.length > 0 && <Homecoming userId={userId} lessons={lessons} />}
      <Duties />
      <Collection />
    </div>
  );
}
