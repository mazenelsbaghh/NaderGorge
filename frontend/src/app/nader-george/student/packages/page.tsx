import type { Metadata } from 'next';
import { Packages } from '../../hall/packages';

export const metadata: Metadata = { title: 'أجنحة متحفك | نادر جورج' };

export default function PackagesPage() {
  return <Packages />;
}
