import type { Metadata } from 'next';
import { Forgot } from '../auth/forgot';

export const metadata: Metadata = {
  title: 'نسيت كلمة السر | نادر جورج',
  description: 'اختار كلمة سر جديدة لحسابك مع الأستاذ نادر جورج.',
};

export default function NaderForgotPasswordPage() {
  return <Forgot />;
}
