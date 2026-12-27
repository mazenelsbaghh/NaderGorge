'use client';

import Link from 'next/link';
import { getStudentQuickAccessKind } from '@/lib/student-quick-access';
import type { PackageDto } from '@/services/content-service';
import type { MyLessonDto } from '@/services/student-service';
import {
  groupByPackage,
  lessonCount,
  useLessons,
  usePackages,
  useQuickAccess,
} from './data';
import h from './hall.module.css';
import { EmptyShelf, PageTitle } from './kit';
import { finishedShare, Gate, Gilding, Loading, Trouble } from './parts';

const kinds = { term: 'ترم', section: 'قسم', lesson: 'حصة', video: 'فيديو' };

const isOpen = (pkg: PackageDto) =>
  pkg.hasDirectPackageAccess ?? pkg.isEnrolled;

function Wing({
  pkg,
  lessons = [],
  eager,
}: {
  pkg: PackageDto;
  lessons?: MyLessonDto[];
  eager: boolean;
}) {
  const open = isOpen(pkg) || lessons.length > 0;
  const percent = lessons.length ? finishedShare(lessons) : 0;
  const done = lessons.filter((lesson) => lesson.isCompleted).length;
  return (
    <li>
      <Link href={`/student/packages/${pkg.id}`} className={h.wing}>
        <Gate pkg={pkg} open={open} eager={eager} />
        <strong>{pkg.name}</strong>
        {lessons.length > 0 ? (
          <>
            <Gilding percent={percent} label={`اللي خلصته من ${pkg.name}`} />
            <span>
              {done
                ? `خلصت ${done} من ${lessons.length}`
                : lessonCount(lessons.length)}
              {!isOpen(pkg) && ' · مفتوح منها جزء'}
            </span>
          </>
        ) : open ? (
          <span>مفتوحة ليك</span>
        ) : pkg.isActive === false ? (
          <span>مش متاحة للشراء دلوقتي</span>
        ) : (
          <span>
            {pkg.price > 0 ? `${pkg.price} جنيه، أو بكود` : 'محتاجة تفعيل'}
          </span>
        )}
      </Link>
    </li>
  );
}

function OpenedAlone() {
  const { data: items = [] } = useQuickAccess();
  if (!items.length) return null;
  return (
    <section className={h.section} aria-labelledby="alone">
      <h2 id="alone">مفتوح ليك لوحده</h2>
      <ul className={h.duties}>
        {items.map((item) => {
          const kind = getStudentQuickAccessKind(item.accessType);
          return (
            <li key={`${item.accessType}-${item.url}`}>
              <Link href={item.url}>
                <em>{kind ? kinds[kind] : item.badge}</em>
                <span>
                  <strong>{item.title}</strong>
                  <span>{item.pathBreadcrumb}</span>
                </span>
                <b>افتح</b>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Packages() {
  const packages = usePackages();
  const lessons = useLessons();
  if (!packages.data || (!lessons.data && !lessons.error))
    return packages.error ? (
      <Trouble onRetry={() => void packages.refetch()}>
        الباقات ماحمّلتش. جرّب تاني.
      </Trouble>
    ) : (
      <Loading label="بنفتح أجنحة المتحف" />
    );

  const mine = groupByPackage(lessons.data ?? []);
  const owned = packages.data.filter((pkg) => isOpen(pkg) || mine.has(pkg.id));
  const shut = packages.data.filter((pkg) => !owned.includes(pkg));
  return (
    <div className={h.page}>
      <PageTitle
        title="أجنحة متحفك"
        action={
          <Link className={h.quiet} href="/student/balance">
            فعّل كود
          </Link>
        }
      >
        الباب المقفول يتفتح بكود أو من رصيدك.
      </PageTitle>
      {owned.length > 0 && (
        <section aria-label="باقاتك المفتوحة">
          <ul className={h.wings}>
            {owned.map((pkg, index) => (
              <Wing
                key={pkg.id}
                pkg={pkg}
                lessons={mine.get(pkg.id)}
                eager={index < 2}
              />
            ))}
          </ul>
        </section>
      )}
      <OpenedAlone />
      {shut.length > 0 && (
        <section className={h.section} aria-labelledby="shut">
          <h2 id="shut">أبواب لسه مقفولة</h2>
          <ul className={h.wings}>
            {shut.map((pkg) => (
              <Wing key={pkg.id} pkg={pkg} eager={!owned.length} />
            ))}
          </ul>
        </section>
      )}
      {!packages.data.length && (
        <EmptyShelf piece="nav-packages" title="مفيش باقات لصفّك دلوقتي">
          <p>أول ما مستر نادر ينزّل باقة لصفّك هتلاقيها هنا.</p>
        </EmptyShelf>
      )}
    </div>
  );
}
