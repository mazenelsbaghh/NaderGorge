import type { ReactNode } from 'react';
import { NaderOnly } from '../../../../hall/own';

export default async function PackageLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ packageId: string }>;
}) {
  const { packageId } = await params;
  return <NaderOnly packageId={packageId}>{children}</NaderOnly>;
}
