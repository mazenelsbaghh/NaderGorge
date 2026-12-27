'use client';

import Link from 'next/link';
import { ChevronLeft, LockKeyhole } from 'lucide-react';
import type { Period } from './data';
import h from './hall.module.css';
import { River, type Stretch } from './river';

/** A package from its first lesson to its last, with the parts still closed in place. */
export function Timeline({
  periods,
  packageId,
  nextId,
}: {
  periods: Period[];
  packageId: string;
  nextId?: string;
}) {
  const parts: (Period | Stretch[])[] = [];
  for (const period of periods) {
    if (period.locked && period.href) {
      parts.push(period);
      continue;
    }
    const last = parts.at(-1);
    const stretch = {
      key: period.key,
      title: period.title,
      href: period.href,
      lessons: period.lessons,
      closed: period.closed.map(({ id, title, price }) => ({
        id,
        title,
        href: `/student/packages/${packageId}/lessons/${id}`,
        note: price ? `مقفولة، ${price} جنيه` : 'مقفولة، محتاجة تفعيل',
      })),
    };
    if (Array.isArray(last)) last.push(stretch);
    else parts.push([stretch]);
  }
  return parts.map((part) =>
    Array.isArray(part) ? (
      <River key={part[0].key} stretches={part} nextId={nextId} />
    ) : (
      <Link key={part.key} href={part.href!} className={h.closedPeriod}>
        <LockKeyhole size={20} aria-hidden />
        <strong>{part.title}</strong>
        <span>{part.price ? `${part.price} جنيه لوحده` : 'محتاج تفعيل'}</span>
        <ChevronLeft size={20} aria-hidden />
      </Link>
    )
  );
}
