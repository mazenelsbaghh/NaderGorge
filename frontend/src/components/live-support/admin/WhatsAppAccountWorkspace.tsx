'use client';

import Image from 'next/image';
import { useCallback, useEffect, useState } from 'react';
import { AdminConfirmationDialog } from '@/components/admin/AdminConfirmationDialog';
import { liveSupportService, getLiveSupportApiError, type SupportWhatsAppAccount, type SupportWhatsAppConnection, type WhatsAppWorkspaceChat } from '@/services/live-support-service';
import { WhatsAppAccountThread } from './WhatsAppAccountThread';

const buttonClass = 'min-h-11 rounded-xl border border-[var(--admin-border)] px-3 text-sm font-bold hover:bg-[var(--admin-hover)] disabled:opacity-50';
const statusLabels: Record<string, string> = { Connected: 'متصل', Created: 'جاهز للربط', AwaitingQr: 'في انتظار مسح الرمز', Connecting: 'جارٍ الاتصال', Disconnected: 'غير متصل', NumberChanged: 'امسح الرمز من نفس الرقم السابق أو أضف تابًا جديدًا' };

export function WhatsAppAccountWorkspace({ account, onUpdate, onArchive }: { account: SupportWhatsAppAccount; onUpdate: (row: SupportWhatsAppAccount) => void; onArchive: (id: string) => void }) {
  const [connection, setConnection] = useState<SupportWhatsAppConnection>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [disconnect, setDisconnect] = useState(false);
  const [archive, setArchive] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [chats, setChats] = useState<WhatsAppWorkspaceChat[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [chatError, setChatError] = useState('');
  const [selected, setSelected] = useState<WhatsAppWorkspaceChat>();
  const [retry, setRetry] = useState(0);
  const observe = Boolean(connection);

  const applyConnection = useCallback((next: SupportWhatsAppConnection) => {
    onUpdate(next.account); setConnection(next.account.status === 'Connected' ? undefined : next); setNow(Date.now());
  }, [onUpdate]);

  useEffect(() => {
    if (!observe) return;
    let active = true; let pending = false;
    const refresh = async () => {
      setNow(Date.now());
      if (pending || document.hidden) return;
      pending = true;
      try { const updated = await liveSupportService.getWhatsAppConnection(account.id); if (active) { applyConnection(updated); setError(''); } }
      catch (cause) { if (active) setError(getLiveSupportApiError(cause, 'تعذر تحديث حالة الربط.')); }
      finally { pending = false; }
    };
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [account.id, observe, applyConnection]);

  useEffect(() => {
    if (search.trim() === query) return;
    const timer = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [search, query]);

  useEffect(() => {
    const controller = new AbortController(); let pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const result = await liveSupportService.getWhatsAppChats(account.id, query, page, controller.signal);
        if (!controller.signal.aborted) {
          setChats(result.items); setHasMore(result.hasMore); setChatError('');
          setSelected(previous => previous ? result.items.find(chat => chat.conversationId === previous.conversationId ||
            !previous.isGroup && previous.phoneNumber !== '' && chat.phoneNumber === previous.phoneNumber) ?? previous : undefined);
        }
      } catch (cause) { if (!controller.signal.aborted) setChatError(getLiveSupportApiError(cause, 'تعذر تحميل المحادثات.')); }
      finally { pending = false; if (!controller.signal.aborted) setLoading(false); }
    };
    void refresh(); const timer = window.setInterval(() => void refresh(), 10000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [account.id, query, page, retry]);

  async function operate(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); } catch (cause) { setError(getLiveSupportApiError(cause, 'تعذر إتمام الطلب.')); }
    finally { setBusy(false); }
  }
  const qrValid = connection?.qrExpiresAt && Date.parse(connection.qrExpiresAt) > now;
  return <div className="overflow-hidden rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-card)]">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--admin-border)] p-4">
      <div><h2 className="font-bold">{account.name} {account.phoneNumber && <bdi className="mr-2 font-mono text-sm">{account.phoneNumber}</bdi>}</h2><p role="status" className="mt-1 text-sm text-[var(--admin-muted)]">{statusLabels[account.status] ?? 'حالة غير معروفة'} · {account.manualOnly ? 'رقم إدارة — بدون ردود تلقائية' : 'رقم مرتبط بالدعم'}</p></div>
      <div className="flex flex-wrap gap-2">
        {account.status !== 'Connected' && <button type="button" className={buttonClass} disabled={busy} onClick={() => void operate(async () => applyConnection(await liveSupportService.connectWhatsAppAccount(account.id)))}>عرض رمز الربط</button>}
        <button type="button" className={buttonClass} disabled={busy} onClick={() => void operate(async () => applyConnection(await liveSupportService.getWhatsAppConnection(account.id)))}>تحديث الحالة</button>
        {account.isEnabled && account.status !== 'Created' && <button type="button" className={buttonClass} disabled={busy} onClick={() => setDisconnect(true)}>فصل الرقم</button>}
        <button type="button" className={`${buttonClass} text-[var(--admin-danger)]`} disabled={busy} onClick={() => setArchive(true)}>إزالة التاب</button>
      </div>
    </header>
    {error && <p role="alert" className="p-4 text-sm text-[var(--admin-danger)]">{error}</p>}
    {connection && <div className="flex flex-wrap items-center gap-5 border-b border-[var(--admin-border)] p-5">
      {qrValid && connection.qrDataUrl ? <Image unoptimized src={connection.qrDataUrl} width={220} height={220} alt={`رمز ربط ${account.name}`} className="rounded-xl bg-white p-2" /> : <p role="status">الرمز غير متاح حاليًا. اضغط «عرض رمز الربط» للمحاولة مجددًا.</p>}
      <div className="space-y-2 text-sm leading-7"><p>من موبايل الرقم: واتساب ← الأجهزة المرتبطة ← ربط جهاز، ثم امسح الرمز.</p><p>الجلسة مشتركة بين حسابات الأدمن وتستمر بعد إغلاق الصفحة.</p><button type="button" className="underline" onClick={() => setConnection(undefined)}>إخفاء الرمز</button></div>
    </div>}
    <div className="grid min-h-[32rem] lg:grid-cols-[19rem_minmax(0,1fr)]">
      <aside className="border-b border-[var(--admin-border)] lg:border-b-0 lg:border-l">
        <p className="px-3 pt-3 text-sm font-bold">١٠٠ محادثة في الصفحة · المثبّتة ثم الأحدث</p>
        <div className="p-3"><label className="text-sm font-bold">بحث المحادثات<input value={search} onChange={event => setSearch(event.target.value)} maxLength={100} className="mt-2 min-h-11 w-full rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] px-3 font-normal" placeholder="اسم، رقم، يوزرنيم أو جملة من الرسائل" /></label></div>
        {chatError && <div role="alert" className="px-3 text-sm text-[var(--admin-danger)]">{chatError}<button type="button" className="mr-2 underline" onClick={() => setRetry(value => value + 1)}>إعادة المحاولة</button></div>}
        {loading ? <p role="status" className="p-4">جارٍ تحميل المحادثات…</p> : <>
          <ul className="max-h-[32rem] overflow-y-auto">{chats.map(chat => <li key={chat.conversationId}><button type="button" onClick={() => setSelected(chat)} className={`w-full border-b border-[var(--admin-border)] p-4 text-right hover:bg-[var(--admin-hover)] ${selected?.conversationId === chat.conversationId ? 'bg-[var(--admin-card-strong)]' : ''}`}>
            <span className="block truncate font-bold">{chat.displayName || chat.phoneNumber}</span>{(chat.isGroup || chat.isPinned) && <span className="block text-xs text-[var(--admin-muted)]">{[chat.isPinned && 'مثبّتة', chat.isGroup && 'جروب'].filter(Boolean).join(' · ')}</span>}<bdi className="block text-xs text-[var(--admin-muted)]">{chat.phoneNumber}</bdi>{chat.username && <bdi className="block text-xs text-[var(--admin-muted)]">{chat.username.startsWith('@') ? chat.username : `@${chat.username}`}</bdi>}{chat.isArchivedHistory && <span className="block text-xs text-[var(--admin-muted)]">سجل سابق لنفس الرقم</span>}<span className="mt-1 block truncate text-sm text-[var(--admin-muted)]">{chat.preview || 'رسالة واتساب'}</span>
          </button></li>)}</ul>
          {!chats.length && !chatError && <p className="p-4 text-sm text-[var(--admin-muted)]">{query ? 'لا توجد محادثات تطابق البحث.' : 'لا توجد رسائل مسجلة لهذا الرقم بعد.'}</p>}
          <div className="flex items-center justify-between gap-2 p-3"><button type="button" className={buttonClass} disabled={page === 1} onClick={() => { setLoading(true); setPage(value => value - 1); }}>السابق</button><span className="text-sm">صفحة {page} · {chats.length} محادثة</span><button type="button" className={buttonClass} disabled={!hasMore} onClick={() => { setLoading(true); setPage(value => value + 1); }}>التالي</button></div>
        </>}
      </aside>
      {selected ? <WhatsAppAccountThread key={selected.conversationId} chat={selected} account={account} /> : <div className="grid place-items-center p-8 text-sm text-[var(--admin-muted)]">اختر محادثة لعرض الوارد والصادر.</div>}
    </div>
    <AdminConfirmationDialog open={disconnect} onClose={() => setDisconnect(false)} title="فصل رقم واتساب" consequence="سيتوقف تحديث هذا الرقم لكل حسابات الأدمن، وستحتاج لمسح رمز QR لإعادة ربطه. الرسائل المسجلة ستظل موجودة." confirmLabel="فصل الرقم" variant="danger" isConfirming={busy} onConfirm={() => operate(async () => { onUpdate(await liveSupportService.disconnectWhatsAppAccount(account.id)); setConnection(undefined); setDisconnect(false); })} />
    <AdminConfirmationDialog open={archive} onClose={() => setArchive(false)} title="إزالة تاب واتساب" consequence="سيختفي التاب لكل حسابات الأدمن ويتوقف ربطه. سجل المحادثات والرسائل سيظل محفوظًا، ويمكنك إضافة رقم جديد." confirmLabel="إزالة التاب" variant="danger" isConfirming={busy} onConfirm={() => operate(async () => { await liveSupportService.archiveWhatsAppAccount(account.id); setConnection(undefined); onArchive(account.id); })} />
  </div>;
}
