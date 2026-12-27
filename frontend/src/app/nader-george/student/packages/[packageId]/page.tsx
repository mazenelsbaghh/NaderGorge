import type { Metadata } from 'next';
import { PackageHall } from '../../../hall/package';

export const metadata: Metadata = { title: 'خط الزمن | نادر جورج' };

export default function PackageHallPage() {
  return <PackageHall />;
}
