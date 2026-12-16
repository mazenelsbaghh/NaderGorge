'use client';

import { createClientId } from '@/lib/client-id';
import { useEffect, useRef, useState } from 'react';
import { LiveSupportMessageContent, LiveSupportMessageMeta } from '@/components/live-support/LiveSupportMessageContent';
import { liveSupportService, getLiveSupportApiError, type LiveSupportMessage, type SupportWhatsAppAccount, type WhatsAppWorkspaceChat } from '@/services/live-support-service';

export function WhatsAppAccountThread({ chat, account }: { chat: WhatsAppWorkspaceChat; account: SupportWhatsAppAccount }) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const pendingSend = useRef<{ id: string; content: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [messages, setMessages] = useState<LiveSupportMessage[]>([]);
  const [cursor, setCursor] = useState<string | null>();
  const [loading, setLoading] = useState(true);
  const [olderLoading, setOlderLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const [retry, setRetry] = useState(0);
  const olderController = useRef<AbortController | null>(null);
  const loadedInitial = useRef(false);
  const viewport = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController(); let pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const result = await liveSupportService.getStaffWhatsAppThreadMessages(chat.conversationId, undefined, controller.signal, account.id);
        if (controller.signal.aborted) return;
        const nearBottom = !viewport.current || viewport.current.scrollHeight - viewport.current.scrollTop - viewport.current.clientHeight < 120;
        setMessages(previous => {
          const byId = new Map(previous.map(message => [message.id, message]));
          result.items.forEach(message => byId.set(message.id, message));
          return [...byId.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));
        });
        if (!loadedInitial.current) { setCursor(result.nextCursor); loadedInitial.current = true; }
        setError(''); setLastUpdated(new Date().toLocaleTimeString('ar-EG'));
        if (nearBottom) window.requestAnimationFrame(() => { if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight; });
      } catch (cause) { if (!controller.signal.aborted) setError(getLiveSupportApiError(cause, 'تعذر تحديث الرسائل.')); }
      finally { pending = false; if (!controller.signal.aborted) setLoading(false); }
    };
    void refresh(); const timer = window.setInterval(() => void refresh(), 5000);
    return () => { controller.abort(); olderController.current?.abort(); window.clearInterval(timer); };
  }, [account.id, chat.conversationId, retry]);

  async function loadOlder() {
    if (!cursor || olderLoading) return;
    const controller = new AbortController(); olderController.current = controller;
    setOlderLoading(true);
    try {
      const result = await liveSupportService.getStaffWhatsAppThreadMessages(chat.conversationId, cursor, controller.signal, account.id);
      if (!controller.signal.aborted) {
        setMessages(previous => [...new Map([...result.items, ...previous].map(message => [message.id, message])).values()]);
        setCursor(result.nextCursor); setError('');
      }
    } catch (cause) { if (!controller.signal.aborted) setError(getLiveSupportApiError(cause, 'تعذر تحميل الرسائل الأقدم.')); }
    finally { if (!controller.signal.aborted) setOlderLoading(false); }
  }
  return <section className="flex min-w-0 flex-col" aria-label={`محادثة ${chat.displayName}`}>
    <header className="border-b border-[var(--admin-border)] p-4"><h3 className="font-bold">{chat.displayName}</h3><bdi className="text-sm text-[var(--admin-muted)]">{chat.phoneNumber}{chat.username && ` · @${chat.username.replace(/^@/, '')}`}</bdi><p className="mt-1 text-xs text-[var(--admin-muted)]">{chat.isArchivedHistory ? 'سجل سابق محفوظ لنفس الرقم' : `الرد يخرج من رقم ${account.name}`} {lastUpdated && `· آخر تحديث ${lastUpdated}`}</p></header>
    {error && <div role="alert" className="p-3 text-sm text-[var(--admin-danger)]">{error}<button type="button" className="mr-2 underline" onClick={() => setRetry(value => value + 1)}>إعادة المحاولة</button></div>}
    <div ref={viewport} className="h-[32rem] space-y-3 overflow-y-auto bg-[var(--admin-bg)] p-4">
      {cursor && <button type="button" disabled={olderLoading} className="mx-auto block min-h-11 rounded-xl border border-[var(--admin-border)] px-4 text-sm font-bold" onClick={() => void loadOlder()}>{olderLoading ? 'جارٍ التحميل…' : 'رسائل أقدم'}</button>}
      {loading ? <p role="status">جارٍ تحميل الرسائل…</p> : messages.filter(message => message.externalDeliveryStatus).map(message => {
        const outgoing = message.externalDeliveryStatus?.toLowerCase() !== 'received';
        return <article key={message.id} className={`w-fit max-w-[90%] overflow-hidden rounded-2xl border border-[var(--admin-border)] p-3 ${outgoing ? 'mr-auto bg-[var(--admin-card-strong)]' : 'ml-auto bg-[var(--admin-card)]'}`}>
          {chat.isGroup && message.senderDisplayName && <p className="mb-1 text-xs font-bold text-[var(--admin-muted)]">{message.senderDisplayName}</p>}
          <LiveSupportMessageContent message={message} audience="staff" staffWhatsAppThreadConversationId={message.conversationId} />
          <LiveSupportMessageMeta message={message} audience="staff" />
        </article>;
      })}
      {!loading && !messages.length && !error && <p className="text-sm text-[var(--admin-muted)]">لا توجد رسائل متاحة.</p>}
    </div>
    {chat.isArchivedHistory ? <p className="border-t border-[var(--admin-border)] p-4 text-sm text-[var(--admin-muted)]">السجل القديم متاح للقراءة. الرد يتاح من محادثة هذا الشخص بعد مزامنتها مع التاب الحالي.</p> : <form className="space-y-2 border-t border-[var(--admin-border)] p-4" onSubmit={event => {
      event.preventDefault(); if (sending || !draft.trim() || account.status !== 'Connected' || !account.isEnabled) return;
      const content = draft.trim();
      if (!pendingSend.current || pendingSend.current.content !== content) pendingSend.current = { id: createClientId(), content };
      const pending = pendingSend.current;
      setSending(true); setSendError('');
      void liveSupportService.sendAdminWhatsAppMessage(account.id, chat.conversationId, pending.id, pending.content).then(result => {
        if (!alive.current) return;
        setMessages(previous => [...previous.filter(message => message.id !== result.message.id), result.message]);
        setDraft(''); pendingSend.current = null;
        window.requestAnimationFrame(() => { if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight; });
      }).catch(cause => { if (alive.current) setSendError(getLiveSupportApiError(cause, 'تعذر تأكيد الإرسال. النص محفوظ؛ أعد المحاولة.')); })
        .finally(() => { if (alive.current) setSending(false); });
    }}>
      <label className="block text-sm font-bold" htmlFor={`whatsapp-draft-${chat.conversationId}`}>رسالة من {account.name}</label>
      <textarea id={`whatsapp-draft-${chat.conversationId}`} value={draft} onChange={event => setDraft(event.target.value)} disabled={sending} maxLength={4000} rows={3} placeholder="اكتب رسالتك…" className="w-full resize-y rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-3 text-sm disabled:opacity-50" />
      <div className="flex items-center justify-between gap-3"><p className="text-xs text-[var(--admin-muted)]">{account.status === 'Connected' && account.isEnabled ? `إرسال يدوي من ${account.phoneNumber || account.name}` : 'أعد ربط الرقم قبل الإرسال.'}</p><button type="submit" disabled={sending || !draft.trim() || account.status !== 'Connected' || !account.isEnabled} className="min-h-11 rounded-xl bg-[var(--admin-primary)] px-5 text-sm font-bold text-[var(--admin-primary-contrast)] disabled:opacity-50">{sending ? 'جارٍ الإرسال…' : 'إرسال'}</button></div>
      {sendError && <p role="alert" className="text-sm text-[var(--admin-danger)]">{sendError}</p>}
    </form>}
  </section>;
}
