import type { Metadata } from 'next';
import Link from 'next/link';
import h from '../../hall/hall.module.css';
import { EmptyShelf } from '../../hall/kit';

export const metadata: Metadata = { title: 'الصفحة مش موجودة | نادر جورج', robots: { index: false } };

/** Massar's own "not found" page would lead students out of the museum. */
export default function Missing() {
  return (
    <EmptyShelf piece="nav-home" title="الصفحة دي مش في المتحف">
      <p>الرابط غلط أو الصفحة اتنقلت.</p>
      <Link className={h.cta} href="/student">
        ارجع للرئيسية
      </Link>
    </EmptyShelf>
  );
}
