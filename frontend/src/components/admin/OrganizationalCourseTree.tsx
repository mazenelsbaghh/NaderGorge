'use client';

import type { ReactNode } from 'react';
import { BookOpenText, ChevronLeft, Folder, ShieldCheck } from 'lucide-react';
import type { OrganizationalCourseDto, PackageDto } from '@/services/content-service';

export function OrganizationalCourseTree({ course, packages, renderPackage }: {
  course: OrganizationalCourseDto;
  packages: PackageDto[];
  renderPackage: (pkg: PackageDto) => ReactNode;
}) {
  const packagesById = new Map(packages.map(pkg => [pkg.id, pkg]));
  const groups = course.groups.map(group => ({
    name: group.name,
    packages: group.packageIds.flatMap(id => {
      const pkg = packagesById.get(id);
      return pkg ? [pkg] : [];
    }),
  })).filter(group => group.packages.length > 0);
  if (groups.length === 0) return null;

  return (
    <details className="group/course rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] text-[var(--admin-text)]">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-xl p-4 hover:bg-[var(--admin-card-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)] [&::-webkit-details-marker]:hidden">
        <BookOpenText className="h-6 w-6 shrink-0 text-[var(--admin-primary)]" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block break-words font-black">{course.name}</span>
          <span className="mt-1 flex items-center gap-1 text-xs text-[var(--admin-muted)]">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            خاص بالدعم والإدارة
          </span>
        </span>
        <ChevronLeft className="h-5 w-5 shrink-0 group-open/course:-rotate-90" aria-hidden="true" />
      </summary>
      <div className="divide-y divide-[var(--admin-border)] border-t border-[var(--admin-border)] px-3 sm:px-5">
        {groups.map(group => (
          <details key={group.name} className="group/grade py-2">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-lg px-2 font-bold hover:bg-[var(--admin-card-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)] [&::-webkit-details-marker]:hidden">
              <Folder className="h-5 w-5 shrink-0 text-[var(--admin-primary)]" aria-hidden="true" />
              <span className="min-w-0 flex-1 break-words">{group.name}</span>
              <span className="text-xs font-normal text-[var(--admin-muted)]">{group.packages.length} كورسات</span>
              <ChevronLeft className="h-4 w-4 shrink-0 group-open/grade:-rotate-90" aria-hidden="true" />
            </summary>
            <div className="space-y-3 py-3">{group.packages.map(renderPackage)}</div>
          </details>
        ))}
      </div>
    </details>
  );
}
