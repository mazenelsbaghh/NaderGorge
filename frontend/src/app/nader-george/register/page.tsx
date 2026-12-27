import type { Metadata } from 'next';
import { Register } from '../auth/register';

export const metadata: Metadata = {
  title: 'حساب جديد | نادر جورج',
  description: 'اعمل حساب طالب وابدأ التاريخ مع الأستاذ نادر جورج.',
};

export default function NaderRegisterPage() {
  return <Register />;
}
