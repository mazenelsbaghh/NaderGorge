import type { Metadata } from 'next';
import { Balance } from '../../hall/balance';

export const metadata: Metadata = { title: 'فعّل كود | نادر جورج' };

export default function BalancePage() {
  return <Balance />;
}
