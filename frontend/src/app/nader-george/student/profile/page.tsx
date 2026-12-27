import type { Metadata } from 'next';
import { Profile } from '../../hall/profile';

export const metadata: Metadata = { title: 'الملف الشخصي | نادر جورج' };

export default function ProfilePage() {
  return <Profile />;
}
