'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ClipboardCheck,
  FileText,
  LockKeyhole,
  Maximize,
  Minimize,
  Play,
  ScrollText,
} from 'lucide-react';
import { PurchaseContentModal } from '@/components/balance/PurchaseContentModal';
import { LessonCommentsSection } from '@/components/content/LessonCommentsSection';
import { StudentLessonLinks } from '@/components/content/StudentLessonLinks';
import { LessonMimGameFrame } from '@/components/mim-game/LessonMimGameFrame';
import type {
  SecureVideoPlayerRef,
  WatchStatus,
} from '@/components/video/SecureVideoPlayer';
import { InteractiveVideoPlayer } from '@/components/video-learning/InteractiveVideoPlayer';
import { useLessonDetail } from '@/hooks/useLessonDetail';
import { useLessonWorkspace } from '@/hooks/useLessonWorkspace';
import { usePlatformEvents } from '@/hooks/usePlatformEvents';
import { registerCacheStore } from '@/lib/cache-invalidation';
import { getHomeworkComingSoonLabel } from '@/lib/homework-coming-soon';
import {
  lessonProgressPercent,
  videoProgressPercent,
  type LearningVideo,
} from '@/lib/student-learning-progress';
import type { LessonDetailDto } from '@/services/content-service';
import { Controls } from './controls';
import c from './controls.module.css';
import h from './hall.module.css';
import { NaderOnly } from './own';
import { Gilding, Loading, Trouble } from './parts';
import { Views } from './views';

interface Task {
  note: string;
  action?: string;
  done?: boolean;
}

function examTask({
  examPassed,
  isExamLocked,
  examLockedReason,
  examStatus,
}: LessonDetailDto): Task {
  if (examPassed)
    return { note: 'نجحت فيه', action: 'راجع إجاباتك', done: true };
  if (isExamLocked)
    return { note: examLockedReason || 'هيتفتح بعد ما تخلص اللي قبله' };
  if (examStatus === 'PendingReview')
    return { note: 'المقالي لسه قيد التصحيح', action: 'تابع التصحيح' };
  if (examStatus === 'Failed')
    return { note: 'ماعدّتش المرة اللي فاتت', action: 'امتحن تاني' };
  if (examStatus === 'InProgress')
    return { note: 'بدأته ولسه مسلّمتوش', action: 'كمّل الامتحان' };
  return { note: 'شوف فهمت الحصة قد إيه', action: 'ابدأ الامتحان' };
}

function homeworkTask({
  homeworkPassed,
  homeworkStatus,
}: LessonDetailDto): Task {
  if (homeworkPassed)
    return { note: 'حليته ونجحت فيه', action: 'شوف نتيجتك', done: true };
  if (homeworkStatus === 'Failed')
    return { note: 'محتاج تحله تاني عشان يعدّي', action: 'حله تاني' };
  if (homeworkStatus === 'PendingReview')
    return { note: 'سلّمته ومستني التصحيح', action: 'شوف الواجب' };
  if (homeworkStatus === 'InProgress')
    return { note: 'بدأته ولسه مسلّمتوش', action: 'كمّل الواجب' };
  return { note: 'ثبّت اللي اتشرح في الحصة', action: 'حل الواجب' };
}

function Closed({
  lesson,
  onBought,
}: {
  lesson: LessonDetailDto;
  onBought: () => void;
}) {
  const [buying, setBuying] = useState(false);
  const price = lesson.price ?? 0;
  const sellable = lesson.isPackageActive !== false && price > 0;
  return (
    <div className={h.empty}>
      <LockKeyhole size={34} aria-hidden />
      <h1>{lesson.title}</h1>
      {lesson.summary && <p>{lesson.summary}</p>}
      {sellable ? (
        <>
          <button
            type="button"
            className={h.cta}
            onClick={() => setBuying(true)}
          >
            افتح الحصة بـ {price} جنيه
          </button>
          <PurchaseContentModal
            isOpen={buying}
            onClose={() => setBuying(false)}
            onPurchaseSuccess={onBought}
            contentType="Lesson"
            contentId={lesson.id}
            contentName={lesson.title}
            price={price}
          />
        </>
      ) : (
        <>
          <p>
            {lesson.isPackageActive === false
              ? 'الحصة مش متاحة للشراء دلوقتي.'
              : 'الحصة دي بتتفتح مع الباقة كلها.'}
          </p>
          <Link
            className={h.cta}
            href={`/student/packages/${lesson.packageId}`}
          >
            روح للباقة
          </Link>
        </>
      )}
    </div>
  );
}

function Waiting({ lesson }: { lesson: LessonDetailDto }) {
  const base = `/student/packages/${lesson.packageId}`;
  return (
    <div className={h.empty}>
      <LockKeyhole size={34} aria-hidden />
      <h1>{lesson.title}</h1>
      <p>
        {lesson.lockedReason ||
          'خلّص الحصة اللي قبلها بواجبها وامتحانها، وهتتفتح لوحدها.'}
      </p>
      {lesson.blockingExamId ? (
        <Link
          className={h.cta}
          href={`/student/exams/${lesson.blockingExamId}?packageId=${lesson.packageId}`}
        >
          ابدأ الامتحان المطلوب
        </Link>
      ) : (
        <Link
          className={h.cta}
          href={
            lesson.blockingHomeworkLessonId
              ? `${base}/lessons/${lesson.blockingHomeworkLessonId}`
              : base
          }
        >
          {lesson.blockingHomeworkLessonId
            ? 'حل الواجب المطلوب'
            : 'ارجع لخط الزمن'}
        </Link>
      )}
    </div>
  );
}

function Stage({
  lesson,
  onBought,
}: {
  lesson: LessonDetailDto;
  onBought: () => void;
}) {
  const work = useLessonWorkspace(lesson);
  const { videos } = lesson;
  const video = videos[work.activeVideoIndex];
  const player = useRef<SecureVideoPlayerRef>(null);
  const [watch, setWatch] = useState<{
    videoId: string;
    status: WatchStatus;
  } | null>(null);
  const [live, setLive] = useState<Record<string, LearningVideo>>({});
  const [buying, setBuying] = useState(false);
  const progress = videos.map((item) => ({ ...item, ...live[item.id] }));
  const percent = lessonProgressPercent(
    progress.filter((item) => item.hasAccess !== false)
  );
  const query = `?packageId=${lesson.packageId}&lessonId=${lesson.id}`;
  const comingSoon = getHomeworkComingSoonLabel(lesson.homeworkComingSoonOn);
  const homework = lesson.homeworkId
    ? homeworkTask(lesson)
    : comingSoon
      ? { note: comingSoon }
      : null;
  const exam = lesson.examId ? examTask(lesson) : null;
  const blockedBefore = videos.find(
    (item) => item.examId && !item.examPassed
  )?.examId;

  const tasks = [
    homework && {
      ...homework,
      key: 'homework',
      title: 'واجب الحصة',
      Icon: ClipboardCheck,
      href: `/student/homework/${lesson.homeworkId}${query}`,
    },
    exam && {
      ...exam,
      key: 'exam',
      title: 'امتحان الحصة',
      Icon: ScrollText,
      href: `/student/exams/${lesson.examId}${query}`,
    },
  ].filter((task) => task !== null);

  return (
    <article className={h.lesson}>
      <header className={h.lessonBar}>
        <Link href={`/student/packages/${lesson.packageId}`} className={h.back}>
          <ArrowRight size={18} aria-hidden /> خط الزمن
        </Link>
        <button
          type="button"
          className={h.quiet}
          onClick={work.toggleFocusMode}
        >
          {work.isFocusMode ? (
            <Minimize size={18} aria-hidden />
          ) : (
            <Maximize size={18} aria-hidden />
          )}
          {work.isFocusMode ? 'أظهر القوائم' : 'ركّز في الحصة'}
        </button>
      </header>

      <div className={h.screening}>
        <div className={c.frame}>
          <div>
            {!video ? (
              <p className={h.noVideo}>
                الحصة دي من غير فيديوهات. هتلاقي الواجب والملفات تحت.
              </p>
            ) : video.hasAccess === false ? (
              <div className={h.noVideo}>
                <LockKeyhole size={30} aria-hidden />
                <p>الفيديو ده لسه مقفول. افتح الحصة كاملة عشان تشوفه.</p>
                {!!lesson.price && (
                  <button
                    type="button"
                    className={h.cta}
                    onClick={() => setBuying(true)}
                  >
                    افتح الحصة بـ {lesson.price} جنيه
                  </button>
                )}
              </div>
            ) : (
              <InteractiveVideoPlayer
                key={video.id}
                ref={player}
                controls={Controls}
                className="w-full !rounded-none !border-0 !shadow-none"
                lessonVideoId={video.id}
                isExamLocked={video.isExamLocked}
                blockingExamId={video.isExamLocked ? blockedBefore : undefined}
                videoExamId={video.examId}
                chapters={video.chapters}
                lessonPrice={lesson.price}
                lessonId={lesson.id}
                onWatchStatusChange={(status: WatchStatus) => {
                  setWatch({ videoId: video.id, status });
                  setLive((previous) => ({
                    ...previous,
                    [video.id]: {
                      durationSeconds:
                        status.durationSeconds || video.durationSeconds,
                      learningWatchedSeconds:
                        status.learningWatchedSeconds ??
                        video.learningWatchedSeconds,
                    },
                  }));
                }}
                onEnded={() => {
                  if (work.activeVideoIndex < videos.length - 1)
                    work.setActiveVideoIndex(work.activeVideoIndex + 1);
                }}
              />
            )}
          </div>
        </div>

        <div className={h.steps}>
          <h1>{lesson.title}</h1>
          {percent !== null && (
            <>
              <Gilding percent={percent} label="اللي اتفرجت عليه من الحصة" />
              <p>
                {lesson.isCompleted || percent === 100
                  ? 'خلصت فيديوهات الحصة'
                  : `اتفرجت على ${percent}%`}
              </p>
            </>
          )}
          <ol>
            {progress.map((item, index) => {
              const seen = videoProgressPercent(item);
              const locked = item.hasAccess === false || item.isExamLocked;
              const Icon = locked ? LockKeyhole : seen === 100 ? Check : Play;
              return (
                <li key={item.id} data-done={seen === 100 || undefined}>
                  <button
                    type="button"
                    aria-current={
                      index === work.activeVideoIndex ? 'step' : undefined
                    }
                    onClick={() => work.setActiveVideoIndex(index)}
                  >
                    <Icon size={18} aria-hidden />
                    <span>
                      <strong>{item.title}</strong>
                      <span>
                        {[
                          item.videoTypeName,
                          seen ? `${seen}%` : null,
                          item.isUnlockedByCode && 'مفتوح بالكود',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'فيديو'}
                      </span>
                    </span>
                  </button>
                  {item.examId && !locked && (
                    <Link href={`/student/exams/${item.examId}${query}`}>
                      {item.examPassed
                        ? 'نتيجة اختبار الفيديو'
                        : 'اختبار الفيديو'}
                    </Link>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
        {video && video.hasAccess !== false && (
          <div className={h.watch}>
            <Views status={watch?.videoId === video.id ? watch.status : null} />
          </div>
        )}
      </div>

      {tasks.length > 0 && (
        <ul className={h.tasks}>
          {tasks.map(({ key, title, note, action, done, href, Icon }) => (
            <li key={key} data-done={done || undefined}>
              <Icon size={28} aria-hidden />
              <h2>{title}</h2>
              <p>{note}</p>
              {action ? (
                <Link className={done ? h.quiet : h.cta} href={href}>
                  {action}
                </Link>
              ) : (
                <LockKeyhole size={20} aria-label="مقفول دلوقتي" />
              )}
            </li>
          ))}
        </ul>
      )}
      {lesson.otherLessonWithCourseworkId && (
        <Link
          className={h.back}
          href={`/student/lessons/${lesson.otherLessonWithCourseworkId}`}
        >
          افتح محاولاتك السابقة في الحصة
        </Link>
      )}

      <div className={h.lessonNotes}>
        {lesson.summary && (
          <section aria-labelledby="about-lesson">
            <h2 id="about-lesson">عن الحصة</h2>
            <p>
              <StudentLessonLinks text={lesson.summary} />
            </p>
          </section>
        )}
        {work.resourceError ? (
          <Trouble onRetry={work.retryResources}>
            الملفات ماحمّلتش. الحصة نفسها تمام.
          </Trouble>
        ) : (
          work.resources.length > 0 && (
            <section aria-labelledby="files">
              <h2 id="files">ملفات الحصة</h2>
              <ul className={h.files}>
                {work.resources.map((file) => (
                  <li key={file.id}>
                    {file.lessonUrl ? (
                      <Link href={file.lessonUrl}>
                        <FileText size={20} aria-hidden /> {file.title}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled={work.downloadingResourceId === file.id}
                        onClick={() => void work.openResource(file.id)}
                      >
                        <FileText size={20} aria-hidden /> {file.title}
                        {work.downloadingResourceId === file.id && (
                          <span>بنجهّزه…</span>
                        )}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )
        )}
        {work.mimGameContent && work.mimGameKey && (
          <section aria-labelledby="game">
            <h2 id="game">{work.mimGameContent.title}</h2>
            <p>{work.mimGameContent.intro}</p>
            <LessonMimGameFrame
              content={work.mimGameContent}
              progressKey={work.mimGameKey}
              mode="student"
            />
          </section>
        )}
      </div>

      <div className={h.talk}>
        <LessonCommentsSection lessonId={lesson.id} />
      </div>
      <PurchaseContentModal
        isOpen={buying}
        onClose={() => setBuying(false)}
        onPurchaseSuccess={onBought}
        contentType="Lesson"
        contentId={lesson.id}
        contentName={lesson.title}
        price={lesson.price ?? 0}
      />
    </article>
  );
}

export function LessonHall() {
  const { lessonId } = useParams<{ lessonId: string }>();
  const { lesson, loading, error, refreshError, fetchLessonDetail } =
    useLessonDetail(lessonId);
  const { joinLesson, leaveLesson } = usePlatformEvents({});

  useEffect(
    () =>
      registerCacheStore(
        `content:lesson:${lessonId}:detail`,
        () => {},
        fetchLessonDetail
      ),
    [fetchLessonDetail, lessonId]
  );
  useEffect(() => {
    void joinLesson(lessonId);
    return () => void leaveLesson(lessonId);
  }, [lessonId, joinLesson, leaveLesson]);

  if (loading) return <Loading label="بنجهّز الحصة" />;
  if (!lesson)
    return <Trouble onRetry={() => void fetchLessonDetail()}>{error}</Trouble>;
  const reload = () => void fetchLessonDetail();
  return (
    <NaderOnly packageId={lesson.packageId}>
      {refreshError && <Trouble onRetry={reload}>{refreshError}</Trouble>}
      {lesson.hasAccess === false ? (
        <Closed lesson={lesson} onBought={reload} />
      ) : lesson.isLocked ? (
        <Waiting lesson={lesson} />
      ) : (
        <Stage key={lesson.id} lesson={lesson} onBought={reload} />
      )}
    </NaderOnly>
  );
}
