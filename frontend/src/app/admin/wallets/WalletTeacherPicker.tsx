import { useState } from 'react';
import type { WalletTeacher, WalletTeacherScope } from '@/services/wallet-service';

type Props = {
  value: WalletTeacherScope;
  onChange: (value: WalletTeacherScope) => void;
  teachers: WalletTeacher[] | null;
  failed: boolean;
  retry: () => void;
};

export function WalletTeacherPicker({ value, onChange, teachers, failed, retry }: Props) {
  const [filter, setFilter] = useState('');
  const { allTeachers, teacherIds } = value;
  const visible = teachers?.filter(t => t.name.includes(filter.trim()));
  const toggle = (id: string) => onChange({
    allTeachers: false,
    teacherIds: teacherIds.includes(id) ? teacherIds.filter(item => item !== id) : [...teacherIds, id],
  });

  return (
    <fieldset className="min-w-0 space-y-3 rounded-2xl border border-[var(--admin-border)] p-3">
      <legend className="px-1 text-sm font-black text-[var(--admin-text)]">ظهور رقم التحويل عند الشحن</legend>
      <div className="grid grid-cols-2 gap-2">
        {[true, false].map(all => (
          <label key={String(all)} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-bold ${all === allTeachers
            ? 'border-[var(--admin-primary)] bg-[var(--admin-primary-10)] text-[var(--admin-primary)]'
            : 'border-[var(--admin-border)] text-[var(--admin-muted)]'}`}>
            <input type="radio" name="wallet-scope" className="accent-[var(--admin-primary)]"
              checked={all === allTeachers} onChange={() => onChange({ ...value, allTeachers: all })} />
            {all ? 'كل المدرسين' : 'مدرسون محددون'}
          </label>
        ))}
      </div>
      <p className="text-xs leading-5 text-[var(--admin-muted)]">
        {allTeachers ? 'يمكن اختيار هذا الرقم عند شحن رصيد أي مدرس.'
          : 'يظهر الرقم فقط عند شحن رصيد أحد المدرسين المختارين. يمكنك اختيار أكثر من مدرس.'}
      </p>
      {!allTeachers && (
        <>
          <div className="flex flex-wrap gap-2">
            {teacherIds.map(id => (
              <button type="button" key={id} onClick={() => toggle(id)}
                className="rounded-lg bg-[var(--admin-primary-10)] px-2 py-1 text-sm font-bold text-[var(--admin-primary)]">
                {teachers?.find(t => t.id === id)?.name ?? (teachers ? 'مدرس غير متاح' : 'مدرس محدد')} ×
              </button>
            ))}
          </div>
          {failed ? (
            <button className="text-sm font-bold text-red-600" type="button" onClick={retry}>تعذر تحميل المدرسين. أعد المحاولة</button>
          ) : !teachers ? <p role="status">جارٍ تحميل المدرسين…</p> : (
            <>
              <input type="search" aria-label="البحث عن مدرس" placeholder="ابحث باسم المدرس" className="admin-input w-full"
                value={filter} onChange={event => setFilter(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
              <div className="max-h-44 overflow-y-auto overscroll-contain">
                {visible?.map(teacher => (
                  <label key={teacher.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm font-semibold hover:bg-[var(--admin-hover)]">
                    <input type="checkbox" className="size-4 accent-[var(--admin-primary)]"
                      checked={teacherIds.includes(teacher.id)} onChange={() => toggle(teacher.id)} />
                    {teacher.name}
                    {!teacher.available && <span className="text-xs text-[var(--admin-muted)]">غير متاح للشحن حاليًا</span>}
                  </label>
                ))}
                {!visible?.length && <p className="py-2 text-sm text-[var(--admin-muted)]">لا يوجد مدرس مطابق</p>}
              </div>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
