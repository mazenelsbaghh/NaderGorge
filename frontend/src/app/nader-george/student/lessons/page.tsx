import type { Metadata } from 'next';
import { MyLessons } from '../../hall/lessons';

export const metadata: Metadata = { title: 'دروسك | نادر جورج' };

export default function MyLessonsPage() {
  return <MyLessons />;
}
