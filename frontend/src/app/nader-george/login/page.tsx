import type { Metadata } from 'next';
import { Login } from '../auth/login';

export const metadata: Metadata = {
  title: 'تسجيل الدخول | نادر جورج',
  description: 'ادخل على حصصك وامتحاناتك مع الأستاذ نادر جورج.',
};

export default function NaderLoginPage() {
  return <Login />;
}
