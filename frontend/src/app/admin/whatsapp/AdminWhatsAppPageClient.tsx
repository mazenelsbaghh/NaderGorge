'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, MessageSquareText } from 'lucide-react';
import { AdminPage } from '@/components/admin/AdminShellChrome';
import { AdminModal } from '@/components/admin/AdminModal';
import { liveSupportService, getLiveSupportApiError, type SupportWhatsAppAccount } from '@/services/live-support-service';
import { WhatsAppAccountWorkspace } from '@/components/live-support/admin/WhatsAppAccountWorkspace';

const buttonClass = 'min-h-11 rounded-xl border border-[var(--admin-border)] px-4 text-sm font-bold disabled:opacity-50 hover:bg-[var(--admin-hover)]';

export default function AdminWhatsAppPageClient() {
  const [accounts, setAccounts] = useState<SupportWhatsAppAccount[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const updateAccount = useCallback((updated: SupportWhatsAppAccount) => {
    setAccounts(rows => rows.map(row => row.id === updated.id ? updated : row));
  }, []);

  useEffect(() => {
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const rows = await liveSupportService.getWhatsAppAccounts();
        if (!active) return;
        setAccounts(rows); setError('');
        setSelectedId(current => rows.some(row => row.id === current) ? current : rows[0]?.id ?? '');
      } catch (cause) { if (active) setError(getLiveSupportApiError(cause, 'تعذر تحديث أرقام واتساب.')); }
      finally { pending = false; if (active) setLoading(false); }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const selected = accounts.find(row => row.id === selectedId);
  return <AdminPage activePath="/admin/whatsapp" sectionLabel="المحادثات" pageTitle="واتساب" subtitle="تاب مستقل لكل رقم، محفوظ ومتاح لكل حسابات الأدمن.">
    <section className="space-y-4 text-[var(--admin-text)]" dir="rtl">
      <div className="flex items-center gap-2 overflow-x-auto rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-2" aria-label="أرقام واتساب">
        {accounts.map(account => <button type="button" key={account.id} aria-pressed={selectedId === account.id} onClick={() => setSelectedId(account.id)} className={`${buttonClass} shrink-0 ${selectedId === account.id ? 'bg-[var(--admin-primary)] text-[var(--admin-primary-contrast)]' : ''}`}>
          <span className="flex items-center gap-2"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${account.status === 'Connected' ? 'bg-emerald-400' : 'bg-amber-400'}`} />{account.name}</span>
          {account.phoneNumber && <bdi className="block text-xs font-normal">{account.phoneNumber}</bdi>}
        </button>)}
        <button type="button" onClick={() => { setShowCreate(true); setError(''); }} className={`${buttonClass} flex shrink-0 items-center gap-2`}><Plus size={16} />تاب جديد</button>
      </div>
      {error && <p role="alert" className="text-sm text-[var(--admin-danger)]">{error}</p>}
      {loading ? <p role="status">جارٍ تحميل الأرقام…</p> : selected ?
        <WhatsAppAccountWorkspace key={selected.id} account={selected} onUpdate={updateAccount} onArchive={id => {
          setAccounts(rows => rows.filter(row => row.id !== id)); setSelectedId(accounts.find(row => row.id !== id)?.id ?? '');
        }} /> :
        <div className="rounded-2xl border border-dashed border-[var(--admin-border)] p-12 text-center"><MessageSquareText className="mx-auto mb-3" /><p>أضف أول رقم من «تاب جديد»، ثم امسح رمز الربط من موبايله.</p></div>}
      <p className="text-xs leading-6 text-[var(--admin-muted)]">تقدر تقرأ وترد يدويًا من الرقم المختار. تظهر المحادثات الفردية والرسائل القديمة التي يتيحها واتساب أثناء المزامنة؛ قد لا يتوفر السجل القديم كاملًا.</p>
    </section>
    <AdminModal open={showCreate} onClose={() => { if (!creating) setShowCreate(false); }} title="إضافة رقم واتساب" maxWidth="max-w-md">
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault(); if (creating || !name.trim()) return;
        setCreating(true); setError('');
        void liveSupportService.createWhatsAppManualAccount(name.trim()).then(account => {
          setAccounts(rows => [...rows.filter(row => row.id !== account.id), account]); setSelectedId(account.id); setShowCreate(false); setName('');
        }).catch(cause => setError(getLiveSupportApiError(cause, 'تعذر إضافة الرقم.'))).finally(() => setCreating(false));
      }}>
        <label className="block text-sm font-bold">اسم التاب<input required maxLength={80} value={name} onChange={event => setName(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] px-3" placeholder="مثال: رقم إدارة السنتر" /></label>
        <p className="text-sm leading-6 text-[var(--admin-muted)]">الرقم الجديد يتيح الرد اليدوي للأدمن، من غير ردود تلقائية من مسار. بعد الإضافة اضغط «عرض رمز الربط».</p>
        {error && <p role="alert" className="text-sm text-[var(--admin-danger)]">{error}</p>}
        <button disabled={creating || !name.trim()} className={buttonClass}>{creating ? 'جارٍ الإضافة…' : 'إضافة التاب'}</button>
      </form>
    </AdminModal>
  </AdminPage>;
}
