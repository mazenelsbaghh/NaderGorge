import type { ReactNode } from 'react';
import { NaderRecharge } from '../../../../hall/own';

export default async function RecommendationsLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ redemptionId: string }>;
}) {
  const { redemptionId } = await params;
  return <NaderRecharge id={redemptionId}>{children}</NaderRecharge>;
}
