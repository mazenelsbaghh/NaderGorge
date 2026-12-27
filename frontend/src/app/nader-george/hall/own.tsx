'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { naderTeacherId } from '@/packages/surface-runtime/teacher-site';
import { codeService } from '@/services/code-service';
import { studentService } from '@/services/student-service';
import { useLessons, usePackages, useQuickAccess, useStudentData } from './data';
import h from './hall.module.css';
import { Torch } from './moments';
import { Loading, Trouble } from './parts';

const NotHere = () => (
  <Torch>
    <h1>الجناح ده مش في متحف نادر</h1>
    <p>المكان ده فيه حصص مستر نادر جورج بس.</p>
    <Link className={h.cta} href="/student/packages">
      ارجع لأجنحتك
    </Link>
  </Torch>
);

/**
 * Accounts are shared with Massar, so a link can lead to another teacher's package.
 * Only Nader's packages, or ones the student owns from him, get past this point.
 */
export function NaderOnly({ packageId, children }: { packageId: string; children: ReactNode }) {
  const packages = usePackages();
  const lessons = useLessons();
  const opened = useQuickAccess();
  const sources = [packages, lessons, opened];
  const wanted = packageId.toLowerCase();
  const known =
    packages.data?.some(({ id }) => id.toLowerCase() === wanted) ||
    lessons.data?.some((lesson) => lesson.packageId.toLowerCase() === wanted) ||
    opened.data?.some((item) => item.packageId?.toLowerCase() === wanted);
  if (known) return children;
  const failed = sources.find(({ data, error }) => error && !data);
  if (failed)
    return <Trouble onRetry={() => void failed.refetch()}>الصفحة ماحمّلتش. جرّب تاني.</Trouble>;
  if (sources.some(({ data }) => !data)) return <Loading label="بنفتح الجناح" />;
  return <NotHere />;
}

/** The same door for addresses that name no package, where the server says whose they are. */
function Door({
  name,
  check,
  children,
}: {
  name: string;
  check: () => Promise<boolean>;
  children: ReactNode;
}) {
  const { data, error, refetch } = useStudentData(`nader-owns:${name}`, check);
  if (data) return children;
  if (data === false) return <NotHere />;
  if (error)
    return <Trouble onRetry={() => void refetch()}>الصفحة ماحمّلتش. جرّب تاني.</Trouble>;
  return <Loading label="بنفتح لك الصفحة" />;
}

export function NaderAssessment({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Door name={id} check={() => studentService.teacherOwns(naderTeacherId, id)}>
      {children}
    </Door>
  );
}

/** What to buy after a balance code, which belongs to the teacher who issued it. */
export function NaderRecharge({ id, children }: { id: string; children: ReactNode }) {
  const check = async () =>
    (await codeService.getRechargeRecommendations(id, 1)).teacherId.toLowerCase() ===
    naderTeacherId;
  return (
    <Door name={id} check={check}>
      {children}
    </Door>
  );
}
