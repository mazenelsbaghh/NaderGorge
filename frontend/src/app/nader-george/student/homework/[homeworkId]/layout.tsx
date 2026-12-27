import type { ReactNode } from 'react';
import { NaderAssessment } from '../../../hall/own';

export default async function AssessmentLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ homeworkId: string }>;
}) {
  const { homeworkId } = await params;
  return <NaderAssessment id={homeworkId}>{children}</NaderAssessment>;
}
