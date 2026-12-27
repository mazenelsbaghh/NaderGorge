import type { Metadata } from 'next';
import { Mistakes } from '../../hall/mistakes';

export const metadata: Metadata = { title: 'أخطائي | نادر جورج' };

export default function MistakesPage() {
  return <Mistakes />;
}
