'use client';

import { useParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { PurchaseContentModal } from '@/components/balance/PurchaseContentModal';
import { usePlatformQuery } from '@/components/providers/QueryProvider';
import { isFullPackagePurchaseDisabled } from '@/lib/content-access';
import {
  contentService,
  getContentRootPurchaseReference,
  type PackageDto,
  type TermDto,
} from '@/services/content-service';
import Link from 'next/link';
import { arrangePackage, findNextLesson, lessonCount, lessonHref, useLessons, usePackages } from './data';
import h from './hall.module.css';
import { Opening } from './moments';
import { finishedShare, Gate, Gilding, Loading, Trouble } from './parts';
import { Timeline } from './timeline';

function Entry({ pkg, onBought }: { pkg: PackageDto; onBought: () => void }) {
  const [buying, setBuying] = useState(false);
  const [opened, setOpened] = useState(false);
  const target = getContentRootPurchaseReference(pkg);
  // The reveal stays up while the page behind it learns that the package is open.
  if (opened)
    return (
      <Opening
        name={pkg.name}
        imageUrl={pkg.imageUrl}
        note="الباب اتفتح لك"
        action="ادخل الجناح"
        onEnter={() => setOpened(false)}
      />
    );
  if (pkg.hasRootContentAccess ?? pkg.hasDirectPackageAccess) return null;
  if (pkg.isActive === false)
    return <p>مش متاحة للشراء دلوقتي. لو ليك فيها حصص مفتوحة هتلاقيها تحت.</p>;
  if (isFullPackagePurchaseDisabled(pkg))
    return <p>الباقة الكاملة متوقفة دلوقتي، بس تقدر تفتح أي ترم أو قسم أو حصة لوحده من تحت.</p>;
  if (!target) return <p>الشراء مش متاح دلوقتي. جرّب بعد شوية.</p>;
  return (
    <>
      <div className={h.actions}>
        <button type="button" className={h.cta} onClick={() => setBuying(true)}>
          افتح الباقة بـ {pkg.price} جنيه
        </button>
        <Link className={h.quiet} href={`/student/code-redemption/packages/${pkg.id}`}>
          معايا كود
        </Link>
      </div>
      <PurchaseContentModal
        isOpen={buying}
        onClose={() => setBuying(false)}
        onPurchaseSuccess={() => {
          setOpened(true);
          onBought();
        }}
        contentType={target.contentType}
        contentId={target.contentId}
        contentName={pkg.name}
        price={pkg.price}
      />
    </>
  );
}

export function PackageHall() {
  const { packageId } = useParams<{ packageId: string }>();
  const packages = usePackages();
  const lessons = useLessons();
  const loadTerms = useCallback(
    async () => (await contentService.getTerms(packageId)).data.data,
    [packageId]
  );
  const terms = usePlatformQuery<TermDto[]>({
    queryKey: ['content', 'packages', packageId, 'terms'],
    queryFn: loadTerms,
    staleTime: 30_000,
  });

  const failed = [packages, lessons, terms].find((query) => query.error && !query.data);
  if (failed)
    return <Trouble onRetry={() => void failed.refetch()}>الجناح ماحمّلش. جرّب تاني.</Trouble>;
  if (!packages.data || !lessons.data || !terms.data) return <Loading label="بنفتح الجناح" />;

  const own = lessons.data.filter((lesson) => lesson.packageId === packageId);
  const pkg: PackageDto = packages.data.find(({ id }) => id === packageId) ?? {
    // Subscribers keep packages the catalog no longer lists.
    id: packageId,
    name: own[0]?.packageName ?? 'باقتك',
    description: '',
    price: 0,
    programId: '',
    isEnrolled: true,
    isActive: false,
  };
  const next = findNextLesson(own);
  const done = own.filter((lesson) => lesson.isCompleted).length;
  const refresh = () => {
    void Promise.all([packages.refetch(), lessons.refetch(), terms.refetch()]);
  };
  return (
    <div className={h.page}>
      <header className={h.packageHead}>
        <Gate pkg={pkg} open={pkg.hasDirectPackageAccess || own.length > 0} eager />
        <div>
          <Link href="/student/packages" className={h.back}>
            كل الأجنحة
          </Link>
          <h1>{pkg.name}</h1>
          {pkg.description && <p className={h.about}>{pkg.description}</p>}
          {own.length > 0 && (
            <>
              <Gilding percent={finishedShare(own)} label="اللي خلصته من الباقة" />
              <p>{done ? `خلصت ${done} من ${own.length}` : `${lessonCount(own.length)} مستنياك`}</p>
            </>
          )}
          {next && (
            <Link className={h.cta} href={lessonHref(next)}>
              {done || next.lastWatchedAt ? 'كمّل من مكانك' : 'ابدأ أول حصة'}
            </Link>
          )}
          <Entry pkg={pkg} onBought={refresh} />
        </div>
      </header>
      <section className={h.section} aria-labelledby="river">
        <h2 id="river">خط الزمن</h2>
        <Timeline
          periods={arrangePackage(pkg, terms.data, own)}
          packageId={packageId}
          nextId={next?.id}
        />
      </section>
    </div>
  );
}
