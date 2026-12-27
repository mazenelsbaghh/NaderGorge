'use client';

import Image from 'next/image';
import type { ReactNode } from 'react';
import type { PackageDto } from '@/services/content-service';
import type { MyLessonDto } from '@/services/student-service';
import { resolveMediaUrl } from '@/utils/resolve-media-url';
import h from './hall.module.css';

const art = '/images/nader-george/hall/';

export function Loading({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className={h.loading} role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

export function Trouble({
  children,
  onRetry,
}: {
  children: ReactNode;
  onRetry?: () => void;
}) {
  return (
    <div className={h.trouble} role="alert">
      <p>{children}</p>
      {onRetry && (
        <button type="button" className={h.quiet} onClick={onRetry}>
          جرّب تاني
        </button>
      )}
    </div>
  );
}

/** Progress as a strip that is gilded from the start of the line. */
export function Gilding({
  percent,
  label,
}: {
  percent: number;
  label: string;
}) {
  return (
    <div
      className={h.gilding}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <i style={{ width: `${percent}%` }} />
    </div>
  );
}

const artifacts = ['scarab', 'eye', 'falcon', 'ankh', 'jar', 'crown'];

export const artifactOf = (index: number) => `artifact-${artifacts[index % artifacts.length]}`;

/** Share of finished lessons. Watch time alone never completes a piece. */
export const finishedShare = (lessons: MyLessonDto[]) =>
  Math.floor(
    (lessons.filter((lesson) => lesson.isCompleted).length / lessons.length) *
      100
  );

/** A package as a temple gate: open to its owner, shut until it is activated. */
export function Gate({
  pkg,
  open,
  eager,
  children,
}: {
  pkg: Pick<PackageDto, 'name' | 'imageUrl'>;
  open: boolean;
  eager?: boolean;
  children?: ReactNode;
}) {
  return (
    <span className={h.gate} data-open={open || undefined} aria-hidden>
      <span className={h.opening}>
        <Image
          src={
            pkg.imageUrl
              ? resolveMediaUrl(pkg.imageUrl)
              : '/images/nader-george/giza.webp'
          }
          alt=""
          fill
          sizes="(max-width: 700px) 90vw, 460px"
          priority={eager}
          // Covers come from the API's own host, already sized for the web.
          unoptimized={Boolean(pkg.imageUrl)}
        />
        <span className={h.leaf} />
        <span className={h.leaf} />
      </span>
      {/* eslint-disable-next-line @next/next/no-img-element -- stretched frame, already sized */}
      <img src={art + 'gate.webp'} alt="" className={h.gateFrame} />
      {children}
    </span>
  );
}
