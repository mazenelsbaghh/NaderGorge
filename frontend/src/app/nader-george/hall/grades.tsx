'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';
import { usePlatformQuery } from '@/components/providers/QueryProvider';
import { formatCairoDateTime } from '@/lib/cairo-time';
import { queryKeys } from '@/lib/query-keys';
import {
  studentService,
  type StudentGradeDto,
  type StudentGradeKind,
  type StudentGradesDto,
} from '@/services/student-service';
import { useAuthStore } from '@/stores/auth-store';
import h from './hall.module.css';
import { Choices, EmptyShelf, Pager } from './kit';
import k from './kit.module.css';
import { Loading, Trouble } from './parts';

const kinds = [
  ['all', 'الكل'],
  ['exam', 'الامتحانات'],
  ['homework', 'الواجبات'],
] as const;
const waiting = {
  Graded: 'اتصحح',
  PendingReview: 'بيتصحح',
  Missed: 'فات ميعاده',
};
const day = { day: 'numeric', month: 'long', year: 'numeric' } as const;
const tidy = (value: number) => Number(value.toFixed(2));

const pen = (value: number) => tidy(value).toLocaleString('ar-EG');

const isFull = ({ status, score, totalScore }: StudentGradeDto) =>
  status === 'Graded' && Boolean(totalScore) && score === totalScore;

/** Full marks earn the museum's stamp, inked over the line. */
function Seal({ turn }: { turn: number }) {
  return (
    <span className={k.stamp} style={{ ['--turn' as string]: turn }}>
      العلامة الكاملة
    </span>
  );
}

/** The mark as the teacher leaves it: a fraction in red pen, ringed by hand. */
function Mark({
  grade: { status, score, totalScore },
  turn,
}: {
  grade: StudentGradeDto;
  turn: number;
}) {
  if (status !== 'Graded' || score === null || totalScore === null)
    return (
      <span className={k.mark} data-waiting={status !== 'Missed' || undefined}>
        {waiting[status]}
      </span>
    );
  return (
    <span className={k.mark} style={{ ['--turn' as string]: turn }}>
      <span className="sr-only">
        {tidy(score)} من {tidy(totalScore)}
      </span>
      <svg viewBox="0 0 120 100" aria-hidden>
        <path
          pathLength={1}
          d="M80 9C44 0 9 19 8 50C7 80 40 95 70 91C99 87 116 65 111 41C106 18 77 5 43 14"
        />
      </svg>
      <span className={k.fraction} aria-hidden>
        <b>{pen(score)}</b>
        {pen(totalScore)}
      </span>
    </span>
  );
}

export function Grades() {
  const userId = useAuthStore((state) => state.user?.id);
  const name = useAuthStore((state) => state.user?.fullName);
  const [kind, setKind] = useState<StudentGradeKind>('all');
  const [page, setPage] = useState(1);
  const load = useCallback(
    ({ signal }: { signal: AbortSignal }) =>
      studentService.getGrades(kind, page, signal),
    [kind, page]
  );
  const { data, error, refetch } = usePlatformQuery<StudentGradesDto>({
    queryKey: queryKeys.student.grades(userId ?? 'pending', kind, page),
    queryFn: load,
    enabled: Boolean(userId),
  });
  return (
    <div className={h.page}>
      <section className={k.sheet} aria-labelledby="grades">
        <header className={k.sheetHead}>
          <h1 id="grades">درجاتي</h1>
          {name && (
            <p>
              الاسم: <span>{name}</span>
            </p>
          )}
        </header>
        <Choices
          label="نوع الدرجات"
          options={kinds}
          value={kind}
          onChange={(next) => {
            setKind(next);
            setPage(1);
          }}
        />
        {!data ? (
          error ? (
            <Trouble onRetry={() => void refetch()}>
              درجاتك ماحمّلتش. هي محفوظة زي ما هي.
            </Trouble>
          ) : (
            <Loading label="بنجيب درجاتك" />
          )
        ) : data.items.length === 0 ? (
          <EmptyShelf piece="nav-grades" title="لسه مفيش درجات هنا">
            <p>سلّم أول امتحان أو واجب ودرجتك هتتعلّق هنا.</p>
            <Link className={h.cta} href="/student/lessons">
              روح لدروسك
            </Link>
          </EmptyShelf>
        ) : (
          <>
            <ol className={k.marks} aria-label="سجل الدرجات">
              {data.items.map((grade, index) => (
                <li key={`${grade.kind}-${grade.id}`}>
                  <div>
                    <h2>{grade.title}</h2>
                    {isFull(grade) && <Seal turn={index} />}
                    {grade.lessonTitle && <p>{grade.lessonTitle}</p>}
                  </div>
                  <p>
                    {grade.kind === 'exam' ? 'امتحان' : 'واجب'}
                    <time dateTime={grade.attemptedAt}>
                      {formatCairoDateTime(grade.attemptedAt, day)}
                    </time>
                  </p>
                  <Mark grade={grade} turn={index} />
                </li>
              ))}
            </ol>
            <Pager
              label="صفحات الدرجات"
              page={page}
              last={Math.max(1, Math.ceil(data.totalCount / data.pageSize))}
              onChange={setPage}
            />
          </>
        )}
      </section>
    </div>
  );
}
