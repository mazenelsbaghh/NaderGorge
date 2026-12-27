'use client';

import Image from 'next/image';
import { motion, useReducedMotion } from 'framer-motion';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { Dig } from './moments';
import k from './kit.module.css';

/** A treasure from the display case, for page titles and empty places. */
export function Treasure({
  name,
  size = 128,
}: {
  name: string;
  size?: number;
}) {
  return (
    <Image
      src={`/images/nader-george/hall/${name}.webp`}
      alt=""
      width={size}
      height={size}
      unoptimized
      loading="eager"
    />
  );
}

export function PageTitle({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className={k.title}>
      <div>
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {action && <div className={k.titleAction}>{action}</div>}
    </header>
  );
}

/** A choice between a few views; the mark moves to the chosen one. */
export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  const id = useId();
  const still = useReducedMotion();
  return (
    <div className={k.choices} role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === value}
          onClick={() => onChange(key)}
        >
          {key === value && (
            <motion.i
              layoutId={id}
              transition={
                still
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 320, damping: 32 }
              }
            />
          )}
          <span>{text}</span>
        </button>
      ))}
    </div>
  );
}

/** An empty shelf that says what will stand on it. */
export function EmptyShelf({
  piece,
  title,
  children,
  buried = true,
}: {
  piece: string;
  title: string;
  children?: ReactNode;
  /** Whether sand covers the piece. Not for a search that found nothing. */
  buried?: boolean;
}) {
  const treasure = <Treasure name={piece} size={180} />;
  return (
    <div className={k.shelf}>
      {buried ? <Dig>{treasure}</Dig> : treasure}
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Pager({
  label,
  page,
  last,
  onChange,
}: {
  label: string;
  page: number;
  /** The last page, or whether more pages follow when the total is unknown. */
  last: number | boolean;
  onChange: (page: number) => void;
}) {
  const more = typeof last === 'number' ? page < last : last;
  if (page === 1 && !more) return null;
  return (
    <nav className={k.pager} aria-label={label}>
      <button
        type="button"
        className={k.plate}
        disabled={page === 1}
        onClick={() => onChange(page - 1)}
      >
        السابق
      </button>
      <span>
        صفحة {page}
        {typeof last === 'number' && ` من ${last}`}
      </span>
      <button
        type="button"
        className={k.plate}
        disabled={!more}
        onClick={() => onChange(page + 1)}
      >
        التالي
      </button>
    </nav>
  );
}

export function Field({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & ComponentProps<'input'>) {
  const id = useId();
  return (
    <div className={k.field}>
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-describedby={hint && `${id}-hint`} {...input} />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function Select({
  label,
  children,
  ...select
}: { label: string } & ComponentProps<'select'>) {
  const id = useId();
  return (
    <div className={k.field}>
      <label htmlFor={id}>{label}</label>
      <select id={id} {...select}>
        {children}
      </select>
    </div>
  );
}

export function Said({
  bad,
  children,
}: {
  bad?: boolean;
  children: ReactNode;
}) {
  return (
    <p
      className={k.said}
      data-bad={bad || undefined}
      role={bad ? 'alert' : 'status'}
    >
      {children}
    </p>
  );
}
