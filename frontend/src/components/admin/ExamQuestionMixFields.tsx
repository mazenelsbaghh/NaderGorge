'use client';

import type { ExamQuestionMix, RevisionQuestion } from '@/services/assessment-revision-service';

interface Props {
  mix?: ExamQuestionMix | null;
  questions?: RevisionQuestion[];
  disabled: boolean;
  onChange: (value: ExamQuestionMix | null) => void;
}

export function ExamQuestionMixFields({ mix, questions, disabled, onChange }: Props) {
  const total = mix ? mix.multipleChoice + mix.essay : 0;
  const fields = [
    { key: 'multipleChoice', label: 'عدد الأسئلة الاختيارية', type: 0 },
    { key: 'essay', label: 'عدد الأسئلة المقالية', type: 1 },
  ] as const;

  return (
    <fieldset disabled={disabled} className="space-y-3 rounded-xl border border-[var(--admin-border)] p-4">
      <label className="flex min-h-11 cursor-pointer items-center gap-3 font-bold">
        <input type="checkbox" className="size-5 accent-[var(--admin-primary)]" checked={!!mix}
          onChange={event => onChange(event.target.checked ? { multipleChoice: 0, essay: 0 } : null)} />
        تحديد عدد الأسئلة العشوائية حسب النوع
      </label>
      {mix && <>
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map(({ key, label, type }) => {
            const available = questions?.filter(q => q.type === type).length;
            const exceeded = available !== undefined && mix[key] > available;
            return (
              <label key={key} className="space-y-2 text-sm font-semibold">
                <span>{label}</span>
                <input type="number" min={0} step={1} max={available ?? 500} inputMode="numeric"
                  className="admin-input w-full" placeholder="0" value={mix[key] || ''}
                  aria-invalid={exceeded}
                  onChange={event => onChange({ ...mix, [key]: Number(event.target.value) })} />
                {available !== undefined && <span className={exceeded ? 'block text-red-600' : 'block text-[var(--admin-muted)]'}>
                  {exceeded ? 'العدد أكبر من المتاح' : 'المتاح في بنك الامتحان'} ({available})
                </span>}
              </label>
            );
          })}
        </div>
        <p role="status" className="font-bold text-[var(--admin-primary)]">
          {total > 0 ? `هيظهر لكل طالب ${total} سؤال من سحب عشوائي` : 'اكتب عدد الأسئلة المطلوب من كل نوع'}
        </p>
        <p className="text-sm leading-6 text-[var(--admin-muted)]">
          الإجمالي بيتحسب تلقائيًا. خلّي درجة الأسئلة اللي بتسحب منها عشوائيًا متساوية داخل كل نوع.
          {!questions && ' الامتحان هيتحفظ غير مفعّل لحد ما تضيف الأسئلة وتفعّله.'}
        </p>
      </>}
    </fieldset>
  );
}
