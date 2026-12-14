'use client';

import { useEffect, useId, useState } from 'react';
import { BookOpenCheck, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import { liveSupportService, type LiveSupportActivePackage } from '@/services/live-support-service';
import { formatCairoDateTime } from '@/lib/cairo-time';

const accessLabels: Record<LiveSupportActivePackage['grantType'], string> = {
  Package: 'الباقة كاملة', Term: 'اشتراك ترم', Month: 'اشتراك شهر', Lesson: 'حصة واحدة', Video: 'فيديو واحد',
};

export function StudentActivePackages({ conversationId, refreshVersion }: { conversationId: string; refreshVersion: number }) {
  const [packages, setPackages] = useState<LiveSupportActivePackage[]>();
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [requestVersion, setRequestVersion] = useState(0);
  const contentId = useId();

  useEffect(() => {
    const controller = new AbortController();
    setPackages(undefined);
    setError(false);
    liveSupportService.getStudentContextSection(conversationId, 'packages', controller.signal)
      .then(section => { if (!controller.signal.aborted) setPackages(section.packages); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [conversationId, refreshVersion, requestVersion]);

  return (
    <section aria-label="اشتراكات الطالب النشطة" className="mb-3 border-b border-slate-200 pb-3">
      <div className="flex items-center gap-2">
        <button type="button" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded(current => !current)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg text-right text-sm font-bold text-slate-900 hover:text-teal-800 focus-visible:outline-2 focus-visible:outline-teal-700">
          <BookOpenCheck size={17} className="shrink-0 text-teal-700" aria-hidden="true" />
          <span className="flex-1">الباقات النشطة</span>
          {packages && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs text-teal-900" aria-label={`${packages.length} اشتراك`}>{packages.length}</span>}
          {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
        <button type="button" aria-label="تحديث الباقات النشطة" onClick={() => setRequestVersion(current => current + 1)}
          className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-teal-700">
          <RefreshCw size={16} aria-hidden="true" />
        </button>
      </div>
      <div id={contentId} hidden={!expanded} aria-live="polite">
        {!packages && !error && <div role="status" className="space-y-2 py-3" aria-label="جارٍ تحميل الباقات النشطة">
          <div className="h-4 w-3/4 rounded bg-slate-200 motion-safe:animate-pulse" />
          <div className="h-3 w-1/2 rounded bg-slate-200 motion-safe:animate-pulse" />
        </div>}
        {error && <div role="alert" className="py-3 text-sm text-red-800">
          <p>تعذر تحميل الباقات النشطة.</p>
          <button type="button" onClick={() => setRequestVersion(current => current + 1)} className="min-h-11 font-bold underline">إعادة المحاولة</button>
        </div>}
        {packages?.length === 0 && <p className="py-3 text-sm leading-6 text-slate-600">لا توجد باقات أو حصص باشتراك نشط لهذا الطالب حاليًا.</p>}
        {packages && packages.length > 0 && <ul className="max-h-80 divide-y divide-slate-200 overflow-y-auto">
          {packages.map(subscription => <li key={subscription.id} className="space-y-1 py-3 text-sm leading-6">
            <p className="break-words font-bold text-slate-900">{subscription.packageName}</p>
            <p className="break-words text-slate-700">{subscription.teacherName} · {subscription.subjectName}</p>
            <p className="break-words text-teal-900">{accessLabels[subscription.grantType]}{subscription.grantType !== 'Package' ? `: ${subscription.targetName}` : ''}</p>
            <p className="text-xs leading-5 text-slate-600">بداية الاشتراك: <time dateTime={subscription.grantedAt}>{formatCairoDateTime(subscription.grantedAt, { dateStyle: 'medium' })}</time></p>
            <p className="text-xs leading-5 text-slate-600">{subscription.expiresAt ? <>ينتهي: <time dateTime={subscription.expiresAt}>{formatCairoDateTime(subscription.expiresAt, { dateStyle: 'medium' })}</time></> : 'بدون تاريخ انتهاء'}</p>
          </li>)}
        </ul>}
      </div>
    </section>
  );
}
