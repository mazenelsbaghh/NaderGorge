'use client';

import { isAxiosError } from 'axios';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { invalidateMany } from '@/lib/cache-invalidation';
import { formatCairoDateTime } from '@/lib/cairo-time';
import { naderTeacherId } from '@/packages/surface-runtime/teacher-site';
import { authService } from '@/services/auth-service';
import {
  balanceService,
  type BalanceTransactionDto,
} from '@/services/balance-service';
import { codeService } from '@/services/code-service';
import { useStudentData } from './data';
import h from './hall.module.css';
import { EmptyShelf, PageTitle, Said, Treasure } from './kit';
import k from './kit.module.css';
import { Opening } from './moments';
import { Loading, Trouble } from './parts';

const load = () => balanceService.getBalance();
const money = (value: number) => `${value.toLocaleString('en-US')} جنيه`;
const reason = (error: unknown, otherwise: string) =>
  (isAxiosError<{ message?: string }>(error) &&
    error.response?.data?.message) ||
  otherwise;

interface CodePreview {
  code: string;
  codeType: string;
  targetName: string;
  teacherId?: string | null;
}

/** Codes are written into a cartouche, the ring that held royal names. */
function CodeRing({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<CodePreview | null>(null);
  const [opened, setOpened] = useState<{ name: string; money: boolean; next?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ bad?: boolean; text: string } | null>(
    null
  );

  const attempt = async (work: () => Promise<void>, otherwise: string) => {
    setBusy(true);
    setSaid(null);
    try {
      await work();
    } catch (error) {
      setSaid({ bad: true, text: reason(error, otherwise) });
    } finally {
      setBusy(false);
    }
  };

  const check = (event: FormEvent) => {
    event.preventDefault();
    void attempt(async () => {
      const { data } = await authService.validateCode(code.trim());
      const found = data?.data as CodePreview | undefined;
      if (!data?.success || !found)
        return setSaid({
          bad: true,
          text: data?.message || 'الكود غلط أو اتستعمل قبل كده.',
        });
      if (found.teacherId && found.teacherId.toLowerCase() !== naderTeacherId)
        return setSaid({
          bad: true,
          text: 'الكود ده مش لحصص مستر نادر، فمش هيتفعّل هنا.',
        });
      setPreview(found);
    }, 'ماقدرناش نتأكد من الكود. جرّب تاني.');
  };

  const activate = (chosen: CodePreview) =>
    attempt(async () => {
      const { data } = await codeService.redeemCode(chosen.code);
      if (!data.success || !data.data)
        return setSaid({
          bad: true,
          text: data.message || 'الكود ماتفعّلش. جرّب تاني.',
        });
      setSaid({ text: data.data.message || 'الكود اتفعّل.' });
      setCode('');
      setPreview(null);
      onDone();
      invalidateMany([
        'student:balance',
        'student:shell',
        'student:lessons',
        'content:packages',
      ]);
      const next = data.data.redirectUrl;
      setOpened({
        name: chosen.targetName,
        money: chosen.codeType === 'Balance',
        next: next?.startsWith('/student/') && next !== '/student/balance' ? next : undefined,
      });
    }, 'الكود ماتفعّلش. جرّب تاني.');

  return (
    <section className={k.code} aria-labelledby="code">
      <h2 id="code">معاك كود؟</h2>
      {opened && (
        <Opening
          name={opened.name}
          note={opened.money ? 'الرصيد وصلك' : 'الباب اتفتح لك'}
          action={opened.next ? 'ادخل' : 'تمام'}
          onEnter={() => {
            setOpened(null);
            if (opened.next) router.push(opened.next);
          }}
        />
      )}
      {preview ? (
        <>
          <p>الكود ده هيفتح لك</p>
          <strong className={k.found}>{preview.targetName}</strong>
          {preview.codeType === 'Balance' && !preview.teacherId && (
            <p>الرصيد ده عام وينفع في كل حاجة هنا.</p>
          )}
          {said && <Said bad={said.bad}>{said.text}</Said>}
          <div className={h.actions}>
            <button
              type="button"
              className={h.cta}
              disabled={busy}
              onClick={() => void activate(preview)}
            >
              {busy ? 'بنفعّله…' : 'فعّل الكود'}
            </button>
            <button
              type="button"
              className={h.quiet}
              disabled={busy}
              onClick={() => setPreview(null)}
            >
              ارجع
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={check}>
          <label htmlFor="nader-code">اكتبه زي ما هو مكتوب على الكارت</label>
          <span className={k.ring}>
            <input
              id="nader-code"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              required
              minLength={6}
              dir="ltr"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
            />
          </span>
          {said && <Said bad={said.bad}>{said.text}</Said>}
          <button
            type="submit"
            className={h.cta}
            disabled={busy || code.trim().length < 6}
          >
            {busy ? 'بنتأكد منه…' : 'شوف الكود بيفتح إيه'}
          </button>
        </form>
      )}
    </section>
  );
}

function Move({ item }: { item: BalanceTransactionDto }) {
  return (
    <li>
      <div>
        <h3>{item.description}</h3>
        <p>
          <time dateTime={item.createdAt}>
            {formatCairoDateTime(item.createdAt, {
              day: 'numeric',
              month: 'long',
              hour: 'numeric',
              minute: '2-digit',
            })}
          </time>
        </p>
      </div>
      {item.affectsBalance === false ? (
        <p>اتفتح بكود</p>
      ) : (
        <p>
          <strong data-in={item.amount > 0 || undefined}>
            <bdi dir="ltr">
              {item.amount > 0 ? '+' : '−'}
              {Math.abs(item.amount).toLocaleString('en-US')}
            </bdi>{' '}
            جنيه
          </strong>
          بقى {money(item.balanceAfter)}
        </p>
      )}
    </li>
  );
}

export function Balance() {
  const { data, error, refetch } = useStudentData(
    'balance',
    load,
    'student:balance'
  );
  useEffect(() => {
    const refresh = () => void refetch().catch(() => {});
    window.addEventListener('refresh-student-balance', refresh);
    return () => window.removeEventListener('refresh-student-balance', refresh);
  });
  const own = data?.promotionalAllocations ?? [];
  return (
    <div className={h.page}>
      <PageTitle title="الرصيد" />
      <div className={k.vault}>
        {data ? (
          <section className={k.treasury} aria-label="رصيدك">
            <Treasure name="nav-packages" size={220} />
            <div>
              <p>معاك</p>
              <strong>
                {money(data.currentBalance + data.promotionalBalance)}
              </strong>
              {data.promotionalBalance > 0 && (
                <p>منهم {money(data.promotionalBalance)} هدية لحصص مستر نادر</p>
              )}
              <Link className={h.cta} href="/student/recharge">
                اشحن بتحويل
              </Link>
            </div>
          </section>
        ) : error ? (
          <Trouble onRetry={() => void refetch()}>
            رصيدك ماحمّلش. فلوسك محفوظة زي ما هي.
          </Trouble>
        ) : (
          <Loading label="بنحسب رصيدك" rows={1} />
        )}
        <CodeRing
          onDone={() =>
            window.dispatchEvent(new Event('refresh-student-balance'))
          }
        />
      </div>
      {own.length > 0 && (
        <section className={h.section} aria-labelledby="gifts">
          <h2 id="gifts">رصيد هدية</h2>
          <ul className={k.rows}>
            {own.map((gift) => (
              <li key={gift.id}>
                <div>
                  <h3>فاضل {money(gift.availableAmount)}</h3>
                  <p>من أصل {money(gift.originalAmount)}</p>
                </div>
                <p>
                  {gift.expiresAt
                    ? `لحد ${formatCairoDateTime(gift.expiresAt, { day: 'numeric', month: 'long', year: 'numeric' })}`
                    : 'من غير ميعاد انتهاء'}
                  {gift.maxPurchaseCount && (
                    <span>
                      اتستعمل {gift.purchaseCount} من {gift.maxPurchaseCount}
                    </span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data && (
        <section className={h.section} aria-labelledby="moves">
          <h2 id="moves">حركة الرصيد</h2>
          {data.recentTransactions?.length ? (
            <ol className={k.rows}>
              {data.recentTransactions.map((item) => (
                <Move key={item.id} item={item} />
              ))}
            </ol>
          ) : (
            <EmptyShelf piece="nav-balance" title="لسه مفيش حركة">
              <p>كل شحن وكل شراء هيتسجل هنا.</p>
            </EmptyShelf>
          )}
        </section>
      )}
    </div>
  );
}
