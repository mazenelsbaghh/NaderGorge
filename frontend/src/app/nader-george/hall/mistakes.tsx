'use client';

import Link from 'next/link';
import { useCallback, type ReactNode } from 'react';
import { MistakePracticeButton } from '@/components/mistakes/MistakePracticeButton';
import { QuestionImage } from '@/components/assessment/QuestionImage';
import {
  MistakeTermFilter,
  useStudentMistakes,
} from '@/components/mistakes/MistakeTermFilter';
import { sanitizeRichHtml } from '@/lib/sanitize-html';
import {
  type ExamMistakeGroupDto,
  type HomeworkMistakeGroupDto,
  type HomeworkWeaknessDto,
} from '@/services/student-service';
import {
  timeLabel,
  videoLearningService,
} from '@/services/video-learning-service';
import { count, useStudentData } from './data';
import h from './hall.module.css';
import { EmptyShelf, PageTitle, Pager } from './kit';
import k from './kit.module.css';
import { Loading, Trouble } from './parts';

const times = (value: number) => count(value, ['مرة', 'مرتين', 'مرات', 'مرة']);
const slips = (value: number) =>
  count(value, ['غلطة واحدة', 'غلطتين', 'غلطات', 'غلطة']);
const Rich = ({ html }: { html: string }) => (
  <div dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(html) }} />
);

/** The wrong answer and the right one, joined with a seam of gold. */
function Mended({
  mine,
  right,
  children,
}: {
  mine?: string;
  right?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={k.mended}>
      <div>
        <small>إجابتك</small>
        {mine || 'ماجاوبتش'}
      </div>
      <svg viewBox="0 0 24 120" preserveAspectRatio="none" aria-hidden>
        <path d="M13 0 7 21l9 17L6 60l12 16-8 20 5 24" />
      </svg>
      <div data-right={right ? true : undefined}>
        <small>الإجابة الصح</small>
        {right || children}
      </div>
    </div>
  );
}

function Group({
  title,
  note,
  link,
  first,
  children,
}: {
  title: string;
  note: string;
  first?: boolean;
  link?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <details className={k.group} open={first}>
      <summary>
        <strong>{title}</strong>
        <span>{note}</span>
      </summary>
      {link && (
        <Link className={h.quiet} href={link.href}>
          {link.label}
        </Link>
      )}
      <ol>{children}</ol>
    </details>
  );
}

function ExamGroup({
  group,
  first,
}: {
  group: ExamMistakeGroupDto;
  first: boolean;
}) {
  const score =
    group.latestScore != null && group.latestTotalScore != null
      ? `آخر درجة ${group.latestScore} من ${group.latestTotalScore}`
      : null;
  return (
    <Group
      title={group.examTitle}
      first={first}
      note={[
        slips(group.mistakesCount),
        score,
        group.passedEventually ? 'عديته بعد كده' : 'لسه ماعديتوش',
      ]
        .filter(Boolean)
        .join(' · ')}
      link={{
        href: `/student/exams/${group.examId}${group.packageId ? `?packageId=${group.packageId}` : ''}`,
        label: 'راجع الامتحان',
      }}
    >
      {group.items.map((item) => (
        <li key={item.examQuestionId}>
          <p>
            السؤال {item.questionOrder} · غلطت فيه {times(item.timesMissed)}
          </p>
          <Rich html={item.questionText} />
          <Mended
            mine={item.yourAnswer}
            right={item.canRevealCorrectAnswer && item.correctAnswer}
          >
            {item.canRevealCorrectAnswer
              ? 'مش متاحة'
              : 'هتظهر لما تعدّي الامتحان'}
          </Mended>
          {item.canRevealCorrectAnswer && item.aiFeedback && (
            <p dir="auto" className={k.why}>
              {item.aiFeedback}
            </p>
          )}
        </li>
      ))}
    </Group>
  );
}

function HomeworkGroup({ group }: { group: HomeworkMistakeGroupDto }) {
  return (
    <Group
      title={group.homeworkTitle}
      note={[
        slips(group.items.length),
        group.score != null &&
          group.totalScore != null &&
          `درجتك ${group.score} من ${group.totalScore}`,
      ]
        .filter(Boolean)
        .join(' · ')}
      link={
        group.packageId
          ? {
              href: `/student/packages/${group.packageId}/lessons/${group.lessonId}`,
              label: 'افتح الحصة',
            }
          : undefined
      }
    >
      {group.items.map((item) => (
        <li key={item.questionId}>
          <p>
            السؤال {item.order} · أخدت {item.scoreReceived} من {item.maxPoints}
          </p>
          <Rich html={item.questionText} />
          <QuestionImage
            imageUrl={item.imageUrl}
            alt={`صورة السؤال ${item.order}`}
          />
          <Mended
            mine={item.yourAnswer}
            right={item.correctAnswer && <Rich html={item.correctAnswer} />}
          >
            مش متاحة
          </Mended>
        </li>
      ))}
    </Group>
  );
}

function Weak({ item }: { item: HomeworkWeaknessDto }) {
  return (
    <li>
      <Link
        href={
          item.packageId
            ? `/student/packages/${item.packageId}/lessons/${item.lessonId}`
            : '/student/packages'
        }
      >
        <span>
          <strong>{item.homeworkTitle}</strong>
          <span>
            {item.status === 'Missed' ? 'فاتك' : 'ماعديتوش'}
            {item.score != null && ` · درجتك ${item.score}`}
            {item.passingScore != null && ` · النجاح من ${item.passingScore}`}
          </span>
          {item.assistantNotes && (
            <span>ملاحظة المراجع: {item.assistantNotes}</span>
          )}
        </span>
        <b>افتح الحصة</b>
      </Link>
    </li>
  );
}

export function Mistakes() {
  const { data, error, refetch, page, setPage, termId, filter } =
    useStudentMistakes();
  const loadMoments = useCallback(
    () => videoLearningService.review(termId || undefined),
    [termId]
  );
  const moments = useStudentData(`video-review:${termId}`, loadMoments);

  const exams = data?.examMistakes ?? [];
  const homework = data?.homeworkMistakes ?? [];
  const weak = data?.homeworkWeaknesses ?? [];
  const clear =
    data &&
    moments.data &&
    page === 1 &&
    !exams.length &&
    !homework.length &&
    !weak.length &&
    !moments.data.length;
  return (
    <div className={h.page}>
      <PageTitle title="أخطائي">
        زمان كانوا بيصلّحوا الفخار المكسور بالدهب، فيبقى أغلى من الأول.
      </PageTitle>
      {filter.terms.length > 0 && (
        <div className={k.field}>
          <MistakeTermFilter {...filter} className={k.field} />
          {termId && data && (
            <small role="status">
              أخطاء الامتحانات ({data.totalExamMistakes}) · أخطاء الواجبات (
              {data.totalHomeworkMistakes})
            </small>
          )}
        </div>
      )}
      {data && (data.totalExamMistakes > 0 || data.totalHomeworkMistakes > 0) && (
        <MistakePracticeButton key={termId} {...filter} />
      )}
      {!data ? (
        error ? (
          <Trouble onRetry={() => void refetch()}>
            أخطاؤك ماحمّلتش. جرّب تاني.
          </Trouble>
        ) : (
          <Loading label="بنجمّع أخطاءك" />
        )
      ) : clear ? (
        <EmptyShelf
          piece="nav-mistakes"
          title={termId ? 'مفيش أخطاء في الترم ده' : 'مفيش حاجة مكسورة'}
        >
          <p>
            لما تغلط في سؤال، أو تعلّم على جزء مش فاهمه في فيديو، هتلاقيه هنا.
          </p>
        </EmptyShelf>
      ) : (
        <>
          {weak.length > 0 && (
            <section className={h.section} aria-labelledby="weak">
              <h2 id="weak">واجبات محتاجاك</h2>
              <ul className={h.duties}>
                {weak.map((item) => (
                  <Weak
                    key={`${item.homeworkId}-${item.lessonId}`}
                    item={item}
                  />
                ))}
              </ul>
            </section>
          )}
          {exams.length > 0 && (
            <section className={h.section} aria-labelledby="exam-mistakes">
              <h2 id="exam-mistakes">من الامتحانات</h2>
              {exams.map((group, index) => (
                <ExamGroup
                  key={group.examId}
                  group={group}
                  first={index === 0}
                />
              ))}
            </section>
          )}
          {homework.length > 0 && (
            <section className={h.section} aria-labelledby="homework-mistakes">
              <h2 id="homework-mistakes">من الواجبات</h2>
              {homework.map((group) => (
                <HomeworkGroup key={group.submissionId} group={group} />
              ))}
            </section>
          )}
          <Pager
            label="صفحات الأخطاء"
            page={page}
            last={data.hasMore}
            onChange={setPage}
          />
        </>
      )}
      {moments.error && !moments.data ? (
        <Trouble onRetry={() => void moments.refetch()}>
          أجزاء الفيديو اللي علّمت عليها ماحمّلتش.
        </Trouble>
      ) : (
        moments.data &&
        moments.data.length > 0 && (
          <section className={h.section} aria-labelledby="moments">
            <h2 id="moments">أجزاء من الفيديوهات محتاجة مراجعة</h2>
            <ul className={h.duties}>
              {moments.data.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`/student/lessons/${item.lessonId}?videoId=${item.lessonVideoId}&t=${Math.max(0, item.seconds - 10)}`}
                  >
                    <em>{timeLabel(item.seconds)}</em>
                    <span>
                      <strong>{item.videoTitle}</strong>
                      {item.title && <span>{item.title}</span>}
                    </span>
                    <b>شوف الجزء</b>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )
      )}
    </div>
  );
}
