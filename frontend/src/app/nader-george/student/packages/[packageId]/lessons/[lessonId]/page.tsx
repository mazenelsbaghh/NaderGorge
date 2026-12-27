import type { Metadata } from 'next';
import { LessonHall } from '../../../../../hall/lesson';

export const metadata: Metadata = { title: 'الحصة | نادر جورج' };

export default function LessonHallPage() {
  return <LessonHall />;
}
