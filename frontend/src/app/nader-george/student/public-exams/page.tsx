import type { Metadata } from 'next';
import { Exams } from '../../hall/exams';

export const metadata: Metadata = { title: 'امتحاناتي | نادر جورج' };

export default function ExamsPage() {
  return <Exams />;
}
