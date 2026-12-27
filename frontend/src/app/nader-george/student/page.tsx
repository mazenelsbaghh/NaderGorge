import type { Metadata } from 'next';
import { Home } from '../hall/home';

export const metadata: Metadata = { title: 'متحفك | نادر جورج' };

export default function HomePage() {
  return <Home />;
}
