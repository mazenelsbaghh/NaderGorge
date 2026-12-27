'use client';

import Image from 'next/image';
import Link from 'next/link';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { useStudentShellStore } from '@/stores/student-shell-store';
import { Drawing } from './icons';
import v from './vitrine.module.css';

export interface Exhibit {
  href: string;
  label: string;
  /** File name of the museum piece that stands for the page. */
  piece: string;
  /** Starts a new group of pages. */
  group?: boolean;
}

/**
 * Every page has a plain drawing. The one you are on is named inside a
 * cartouche, as a king's name was, and only its piece is shown in full colour.
 */
function Sign({
  piece,
  active,
  ring,
}: {
  piece: string;
  active: boolean;
  ring: string;
}) {
  const still = useReducedMotion();
  return (
    <>
      {active && (
        <motion.i
          className={v.cartouche}
          layoutId={ring}
          transition={
            still
              ? { duration: 0 }
              : { type: 'spring', stiffness: 420, damping: 38 }
          }
        />
      )}
      <span className={v.sign}>
        {active ? (
          <Image
            src={`/images/nader-george/hall/${piece}.webp`}
            alt=""
            width={96}
            height={96}
            unoptimized
            loading="eager"
          />
        ) : (
          <Drawing name={piece} />
        )}
      </span>
    </>
  );
}

/** The navigation list, down the side of a desktop or inside the phone's drawer. */
export function PageList({
  items,
  active,
  unread,
  ring,
  onOpen,
}: {
  items: Exhibit[];
  active: string;
  unread: number;
  /** Names the moving cartouche, so two lists never share one. */
  ring: string;
  onOpen?: () => void;
}) {
  return (
    <ul className={v.list}>
      {items.map(({ href, label, piece, group }) => (
        <li key={href} data-group={group || undefined}>
          <Link
            href={href}
            title={label}
            aria-current={href === active ? 'page' : undefined}
            onClick={onOpen}
          >
            <Sign piece={piece} active={href === active} ring={ring} />
            <span className={v.label}>{label}</span>
            {href === '/student/notifications' && unread > 0 && (
              <b aria-label={`${unread} غير مقروءة`}>
                {unread > 99 ? '99+' : unread}
              </b>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The main pages on a phone, within reach of the thumb. */
export function BottomBar({
  items,
  active,
  menu,
}: {
  items: Exhibit[];
  active: string;
  menu: {
    id: string;
    open: boolean;
    current: boolean;
    unread: number;
    onOpen: () => void;
  };
}) {
  return (
    <nav className={v.bar} aria-label="القائمة السفلية للطالب">
      {items.map(({ href, label, piece }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === active ? 'page' : undefined}
        >
          <Sign piece={piece} active={href === active} ring="bar" />
          <span className={v.label}>{label}</span>
        </Link>
      ))}
      <button
        type="button"
        aria-label={
          menu.unread ? `القائمة، ${menu.unread} إشعار غير مقروء` : 'القائمة'
        }
        aria-current={menu.current ? 'page' : undefined}
        aria-expanded={menu.open}
        aria-controls={menu.id}
        onClick={menu.onOpen}
      >
        <Sign piece="artifact-ankh" active={menu.current} ring="bar" />
        <span className={v.label}>القائمة</span>
        {menu.unread > 0 && <i className={v.dot} aria-hidden />}
      </button>
    </nav>
  );
}

/** The student's museum ticket: the code parents follow with, and the balance. */
export function Ticket() {
  const code = useStudentShellStore((state) => state.parentTrackingCode);
  const balance = useStudentShellStore(
    (state) => state.currentBalance + state.promotionalBalance
  );
  const loaded = useStudentShellStore((state) => state.lastFetchedAt !== null);
  const [copied, setCopied] = useState(false);
  if (!loaded) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('الرمز ماتنسخش. انسخه بإيدك.');
    }
  };
  return (
    <div className={v.ticket}>
      {code && (
        <button
          type="button"
          onClick={copy}
          aria-label={`انسخ رمز متابعة ولي الأمر ${code}`}
        >
          <small>{copied ? 'اتنسخ' : 'رمز المتابعة'}</small>
          <strong dir="ltr">{code}</strong>
          {copied ? (
            <Check size={16} aria-hidden />
          ) : (
            <Copy size={16} aria-hidden />
          )}
        </button>
      )}
      <Link href="/student/balance">
        <small>رصيدك</small>
        <strong>{balance.toLocaleString('en-US')} جنيه</strong>
      </Link>
    </div>
  );
}
