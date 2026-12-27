import Link from 'next/link';
import { useId } from 'react';
import type { MyLessonDto } from '@/services/student-service';
import { numeral } from '../auth/inscription';
import { lessonHref, videoCount } from './data';
import r from './river.module.css';
import { Signs } from './signs';

export type ClosedLesson = {
  id: string;
  href: string;
  title: string;
  note: string;
};
type Stop = {
  id: string;
  href: string;
  title: string;
  note: string;
  state: 'done' | 'next' | 'started' | 'new' | 'closed' | 'term';
  number: number;
  begun?: boolean;
};
/** A stretch of the river; a named one is announced on the bank before its lessons. */
export type Stretch = {
  key: string;
  title?: string;
  href?: string;
  lessons: MyLessonDto[];
  closed?: ClosedLesson[];
};
const isWet = (stop?: Stop) => stop?.state === 'done' || stop?.state === 'next';

const openStop = (
  lesson: MyLessonDto,
  number: number,
  nextId?: string
): Stop => {
  const percent = lesson.watchProgressPercent ?? 0;
  const videos =
    lesson.videoCount > 0 ? videoCount(lesson.videoCount) : 'من غير فيديوهات';
  return {
    id: lesson.id,
    number,
    href: lessonHref(lesson),
    title: lesson.title,
    note: lesson.isCompleted
      ? `${videos}، خلصتها`
      : percent > 0
        ? `${videos}، اتفرجت على ${percent}%`
        : videos,
    state: lesson.isCompleted
      ? 'done'
      : lesson.id === nextId
        ? 'next'
        : percent > 0
          ? 'started'
          : 'new',
    begun: Boolean(lesson.lastWatchedAt),
  };
};

/** One bend of the river, 200 by 120. Bends join because each crosses the middle at the same slope. */
function bend(side: 1 | -1, from: 'spring' | 'above', to: 'here' | 'below') {
  const x = (reach: number) => 100 + reach * side;
  // Each end runs on into the neighbouring bend, so the banks meet cleanly.
  const start =
    from === 'above'
      ? `M${x(-48)} -60C${x(-48)} -40 ${x(-25)} -20 100 0S${x(48)} 40 ${x(48)} 60`
      : `M${x(48)} 60`;
  const end =
    to === 'below'
      ? `C${x(48)} 80 ${x(25)} 100 100 120S${x(-48)} 160 ${x(-48)} 180`
      : 'v.1';
  return start + end;
}

function Boat() {
  return (
    <svg className={r.boat} viewBox="0 0 96 92" aria-hidden>
      <path className={r.sail} d="M50 4C70 22 82 42 86 64L50 60Z" />
      <path className={r.sail} d="M45 16C34 30 25 45 20 60L45 58Z" />
      <path className={r.mast} d="M47.500 2V70" />
      <path
        className={r.hull}
        d="M3 57C9 57 12 60 14 66H80C84 66 88 62 90 55L95 57C93 74 84 86 70 86H28C14 86 7 74 3 57Z"
      />
    </svg>
  );
}

/** A clump of papyrus on the empty bank. */
function Papyrus() {
  return (
    <svg className={r.papyrus} viewBox="0 0 80 96" aria-hidden>
      <path
        className={r.stem}
        d="M40 96C39 70 38 50 40 26M34 96C30 74 22 58 15 47M47 96C50 76 58 60 66 52"
      />
      <path className={r.umbel} d="M40 30L22 8C32 3 48 3 58 8Z" />
      <path className={r.umbel} d="M15 50L1 37C6 29 18 25 27 29Z" />
      <path className={r.umbel} d="M66 55L55 36C64 32 75 36 79 44Z" />
    </svg>
  );
}

/**
 * Lessons along the Nile. The water has come down as far as the student has,
 * and their boat waits at the lesson that is next.
 */
export function River({
  stretches,
  nextId,
}: {
  stretches: Stretch[];
  nextId?: string;
}) {
  const ripples = useId();
  const stops = stretches.flatMap(
    ({ key, title, href = '', lessons, closed = [] }): Stop[] => [
      ...(title
        ? [
            {
              id: key,
              title,
              href,
              note: '',
              number: 0,
              state: 'term' as const,
            },
          ]
        : []),
      ...lessons.map((lesson, index) => openStop(lesson, index + 1, nextId)),
      ...closed.map((lesson, index) => ({
        ...lesson,
        number: lessons.length + index + 1,
        state: 'closed' as const,
      })),
    ]
  );
  const wet = stops.filter((stop) => isWet(stop)).length;
  const pace = Math.min(0.2, 1.6 / Math.max(1, wet));
  let flooded = 0;
  return (
    <ol className={r.river}>
      {stops.map(({ id, href, title, note, state, number, begun }, index) => {
        const side = index % 2 ? -1 : 1;
        const from = index ? 'above' : 'spring';
        const water = isWet(state === 'term' ? stops[index + 1] : stops[index]);
        const order = water ? flooded++ : 0;
        const bed = bend(
          side,
          from,
          index < stops.length - 1 ? 'below' : 'here'
        );
        const flow = state === 'next' ? bend(side, from, 'here') : bed;
        return (
          <li
            key={id}
            className={r.stop}
            data-state={state}
            data-side={side > 0 ? 'right' : 'left'}
            style={{
              ['--pace' as string]: `${pace}s`,
              ['--at' as string]: `${order * pace}s`,
            }}
          >
            <span className={r.course} aria-hidden>
              <svg viewBox="0 0 200 120" preserveAspectRatio="none">
                <path className={r.bank} d={bed} />
                <path className={r.bed} d={bed} />
              </svg>
              {water && (
                <svg
                  className={r.water}
                  viewBox="0 0 200 120"
                  preserveAspectRatio="none"
                >
                  <pattern
                    id={ripples + index}
                    width="30"
                    height="19"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      className={r.ripple}
                      d="M0 12L5 7L10 12L15 7L20 12L25 7L30 12"
                    />
                  </pattern>
                  <path className={r.nile} d={flow} />
                  <path
                    className={r.nile}
                    d={flow}
                    style={{ stroke: `url(#${ripples}${index})` }}
                  />
                </svg>
              )}
              {(state === 'term' || number % 4 === 2) && <Papyrus />}
              {state !== 'term' && (
                <span className={r.landing}>
                  {state === 'next' ? (
                    <Boat />
                  ) : (
                    <span className={r.stone}>
                      {number < 100 && <Signs line={numeral(number)} />}
                    </span>
                  )}
                </span>
              )}
            </span>
            {state === 'term' ? (
              <div className={r.text}>
                <h3>{title}</h3>
                {href && <Link href={href}>افتح الباقي منه</Link>}
              </div>
            ) : (
              <Link href={href} className={r.text}>
                <strong>{title}</strong>
                <span>{note}</span>
                {state === 'next' && (
                  <b>{begun ? 'كمّل الحصة' : 'ابدأ الحصة'}</b>
                )}
              </Link>
            )}
          </li>
        );
      })}
    </ol>
  );
}
