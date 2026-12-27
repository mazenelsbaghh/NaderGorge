import type { Metadata } from 'next';
import { Grades } from '../../hall/grades';

export const metadata: Metadata = { title: 'درجاتي | نادر جورج' };

export default function GradesPage() {
  return <Grades />;
}
