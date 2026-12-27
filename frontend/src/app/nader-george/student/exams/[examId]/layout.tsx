import type { ReactNode } from 'react';
import { NaderAssessment } from '../../../hall/own';

export default async function AssessmentLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ examId: string }>;
}) {
  const { examId } = await params;
  return <NaderAssessment id={examId}>{children}</NaderAssessment>;
}
