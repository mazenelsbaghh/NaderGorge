'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import apiClient from '@/services/api-client';

type WelcomeStats = {
  totalStudents: number;
  completed: number;
  pending: number;
  completedToday: number;
  completionPercent: number;
};
const number = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 1 });

export function StudentWelcomeStats({ enabled, onEnabledChange }: {
  enabled: boolean | null;
  onEnabledChange: (enabled: boolean) => Promise<void>;
}) {
  const [stats, setStats] = useState<WelcomeStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  async function toggleWelcome() {
    if (enabled === null || saving) return;
    setSaving(true);
    setSaveFailed(false);
    try { await onEnabledChange(!enabled); }
    catch { setSaveFailed(true); }
    finally { setSaving(false); }
  }
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setFailed(false);
    try {
      const { data } = await apiClient.get<{ success: boolean; data: WelcomeStats }>(
        '/admin/settings/student-welcome-stats', { signal, suppressErrorToast: true },
      );
      if (!signal?.aborted) {
        if (data.success) setStats(data.data);
        else setFailed(true);
      }
    } catch {
      if (!signal?.aborted) setFailed(true);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <section dir="rtl" aria-labelledby="welcome-stats-title" className="space-y-6 rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="welcome-stats-title" className="text-xl font-bold text-[var(--admin-text)]">ترحيب البداية مع ميم</h2>
          <p className="mt-2 max-w-2xl text-sm leading-7 text-[var(--admin-muted)]">متابعة إكمال الترحيب الأول لكل الطلاب، الجدد والقدامى. الإكمال يُسجّل بعد انتهاء الترحيب، وليس بمجرد ظهوره.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--admin-border)] px-4 text-sm font-medium text-[var(--admin-text)] disabled:opacity-50">
          <RefreshCw size={16} aria-hidden="true" />{loading ? 'جارٍ التحديث…' : 'تحديث الأرقام'}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--admin-border)] pb-5">
        <div className="max-w-2xl">
          <h3 className="font-bold text-[var(--admin-text)]">تشغيل ترحيب ميم</h3>
          <p className="mt-1 text-sm leading-7 text-[var(--admin-muted)]">التحكم في ترحيب البداية وترحيب الرجوع للطلاب. يُحفظ التغيير مباشرة، ويقدر الطالب يختار «تخطّي» من بداية الترحيب.</p>
        </div>
        <button type="button" role="switch" aria-label="تشغيل ترحيب ميم" aria-checked={enabled === true}
          aria-busy={saving} disabled={enabled === null || saving} onClick={() => void toggleWelcome()}
          className="inline-flex min-h-11 items-center gap-3 rounded-xl px-2 text-sm font-bold text-[var(--admin-text)] hover:bg-[var(--admin-card-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--admin-primary)] disabled:cursor-not-allowed disabled:opacity-50">
          <span aria-hidden="true" className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${enabled ? 'bg-[var(--admin-primary)]' : 'bg-[var(--admin-border)]'}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-transform ${enabled ? 'left-1 translate-x-5' : 'left-1'}`} />
          </span>
          <span role="status">{saving ? 'جارٍ الحفظ…' : enabled === null ? 'الحالة غير متاحة' : enabled ? 'مفعّل' : 'متوقف'}</span>
        </button>
      </div>
      {enabled === null && <p role="alert" className="text-sm text-[var(--admin-text)]">تعذر تحميل حالة الترحيب. أعد تحميل الصفحة قبل تغيير الإعداد.</p>}
      {saveFailed && <p role="alert" className="text-sm text-[var(--admin-text)]">تعذر حفظ إعداد الترحيب. لم تتغير الحالة؛ حاول مرة أخرى.</p>}
      {failed && <p role="alert" className="text-sm text-[var(--admin-text)]">تعذّر تحديث الإحصائيات. جرّب التحديث مرة أخرى.{stats ? ' الأرقام الظاهرة من آخر تحميل ناجح.' : ''}</p>}
      {!stats && loading && <p role="status" className="text-sm text-[var(--admin-muted)]">جارٍ تحميل إحصائيات الترحيب…</p>}
      {stats && <>
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-busy={loading}>
          {[
            ['إجمالي الطلاب', stats.totalStudents],
            ['أكملوا ترحيب البداية', stats.completed],
            ['لم يكملوا الترحيب بعد', stats.pending],
            ['أكملوه اليوم', stats.completedToday],
          ].map(([label, count]) => <div key={label} className="rounded-xl bg-[var(--admin-card-soft)] p-4">
            <dt className="text-sm leading-6 text-[var(--admin-muted)]">{label}</dt>
            <dd className="mt-3 text-3xl font-bold tabular-nums text-[var(--admin-text)]">{number.format(Number(count))}</dd>
          </div>)}
        </dl>
        <div>
          <div className="mb-3 flex items-center justify-between text-sm text-[var(--admin-text)]"><span>نسبة إكمال ترحيب البداية</span><strong>{number.format(stats.completionPercent)}٪</strong></div>
          <progress aria-label="نسبة إكمال ترحيب البداية" max={100} value={stats.completionPercent} className="h-2 w-full overflow-hidden rounded-full accent-[var(--admin-primary)]" />
        </div>
        <p className="text-xs leading-6 text-[var(--admin-muted)]">تشمل «لم يكملوا» من لم يظهر لهم الترحيب ومن اختاروا تخطيه أو أغلقوه قبل النهاية. الأرقام تشمل الحسابات الموقوفة وتستبعد المحذوفة. «اليوم» بتوقيت مصر؛ ترحيب الرجوع اليومي لا يزيد عدد إكمال ترحيب البداية.</p>
      </>}
    </section>
  );
}
