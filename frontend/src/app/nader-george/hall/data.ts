'use client';

import { useEffect, useRef } from 'react';
import { usePlatformQuery } from '@/components/providers/QueryProvider';
import { registerCacheStore } from '@/lib/cache-invalidation';
import { queryKeys } from '@/lib/query-keys';
import { contentService, type PackageDto, type TermDto } from '@/services/content-service';
import {
  studentService,
  type DashboardDto,
  type MyLessonDto,
  type QuickAccessItemDto,
} from '@/services/student-service';
import { useAuthStore } from '@/stores/auth-store';

type Options = { signal: AbortSignal };
const staleTime = 30_000;

const loadPackages = async ({ signal }: Options) =>
  (await contentService.getPackages({ signal })).data?.data ?? [];
const loadLessons = ({ signal }: Options) => studentService.getMyLessons(signal);
const loadDashboard = ({ signal }: Options) => studentService.getDashboard(signal);
const loadQuickAccess = ({ signal }: Options) => studentService.getQuickAccess(signal);

function useStudent() {
  const userId = useAuthStore((state) => state.user?.id);
  return { boundary: userId ?? 'pending', enabled: Boolean(userId) };
}

// The same keys Massar uses, so a purchase or a finished video refreshes these pages too.
export function usePackages() {
  const { boundary, enabled } = useStudent();
  return usePlatformQuery<PackageDto[]>({
    queryKey: queryKeys.student.packages(boundary),
    queryFn: loadPackages,
    staleTime,
    enabled,
  });
}

export function useLessons() {
  const { boundary, enabled } = useStudent();
  return usePlatformQuery<MyLessonDto[]>({
    queryKey: queryKeys.student.lessons(boundary),
    queryFn: loadLessons,
    staleTime,
    enabled,
  });
}

export function useDashboard() {
  const { boundary, enabled } = useStudent();
  return usePlatformQuery<DashboardDto>({
    queryKey: queryKeys.student.dashboard(boundary),
    queryFn: loadDashboard,
    staleTime,
    enabled,
  });
}

export function useQuickAccess() {
  const { boundary, enabled } = useStudent();
  return usePlatformQuery<QuickAccessItemDto[]>({
    queryKey: queryKeys.student.quickAccess(boundary),
    queryFn: loadQuickAccess,
    staleTime,
    enabled,
  });
}

/** A page's own request, read again when Massar announces a change to `store`. */
export function useStudentData<T>(name: string, load: (options: Options) => Promise<T>, store?: string) {
  const { boundary, enabled } = useStudent();
  const query = usePlatformQuery<T>({ queryKey: ['student', name, boundary], queryFn: load, enabled });
  const refetch = useRef(query.refetch);
  useEffect(() => {
    refetch.current = query.refetch;
  });
  useEffect(
    () => (store ? registerCacheStore(store, () => {}, () => void refetch.current().catch(() => {})) : undefined),
    [store]
  );
  return query;
}

export const lessonHref = (lesson: Pick<MyLessonDto, 'id' | 'packageId'>) =>
  `/student/packages/${lesson.packageId}/lessons/${lesson.id}`;

const watchedLast = (a: MyLessonDto, b: MyLessonDto) =>
  Date.parse(b.lastWatchedAt!) - Date.parse(a.lastWatchedAt!);

/** The lesson left unfinished most recently, or the one after the last finished. */
export function findNextLesson(lessons: MyLessonDto[]): MyLessonDto | undefined {
  const watched = lessons.filter((lesson) => lesson.lastWatchedAt).sort(watchedLast);
  const unfinished = watched.find((lesson) => !lesson.isCompleted);
  if (unfinished) return unfinished;
  const after = watched[0] ? lessons.indexOf(watched[0]) + 1 : 0;
  return (
    lessons.slice(after).find((lesson) => !lesson.isCompleted) ??
    lessons.find((lesson) => !lesson.isCompleted)
  );
}

/** Lessons of each package, in the order the student reaches them. */
export function groupByPackage(lessons: MyLessonDto[]) {
  const groups = new Map<string, MyLessonDto[]>();
  for (const lesson of lessons) {
    const group = groups.get(lesson.packageId);
    if (group) group.push(lesson);
    else groups.set(lesson.packageId, [lesson]);
  }
  return groups;
}

/** Arabic counts: 1, 2, 3 to 10, then 11 and up. */
export function count(value: number, [one, two, few, many]: [string, string, string, string]) {
  if (value === 1) return one;
  if (value === 2) return two;
  return `${value} ${value >= 3 && value <= 10 ? few : many}`;
}
export const lessonCount = (value: number) =>
  count(value, ['حصة واحدة', 'حصتين', 'حصص', 'حصة']);
export const videoCount = (value: number) =>
  count(value, ['فيديو واحد', 'فيديوهين', 'فيديوهات', 'فيديو']);

export interface Period {
  key: string;
  title: string;
  /** Where to buy it. Left out once the student owns all of it. */
  href?: string;
  locked: boolean;
  price?: number;
  lessons: MyLessonDto[];
  /** Lessons sold one by one that the student hasn't opened. */
  closed: { id: string; title: string; order: number; price?: number }[];
}

/** Lays a package out the way it is sold: by term, by section or as lessons. */
export function arrangePackage(
  pkg: PackageDto,
  terms: TermDto[],
  lessons: MyLessonDto[]
): Period[] {
  const base = `/student/packages/${pkg.id}`;
  const open = pkg.hasDirectPackageAccess ?? false;
  const mode = pkg.contentMode ?? 'TermWithSections';

  if (mode === 'LessonsOnly' || mode === 'SingleLesson') {
    const mine = new Set(lessons.map(({ id }) => id));
    return [
      {
        key: pkg.id,
        title: '',
        locked: false,
        lessons,
        closed: (pkg.directLessons ?? []).filter(({ id }) => !mine.has(id)),
      },
    ];
  }

  const rootTerm = pkg.rootTermId;
  const parts =
    mode === 'SectionWithLessons'
      ? (pkg.directSections ?? []).map((section) => ({
          ...section,
          href: rootTerm && `${base}/terms/${rootTerm}/sections/${section.id}`,
        }))
      : terms.map((term) => ({ ...term, href: `${base}/terms/${term.id}` }));
  const titleOf = (lesson: MyLessonDto) =>
    mode === 'SectionWithLessons' ? lesson.sectionTitle : lesson.termTitle;

  const periods: Period[] = parts.map(({ id, title, href, price, isPurchased }) => {
    const own = lessons.filter((lesson) => titleOf(lesson) === title);
    return {
      key: id,
      title,
      href: open || isPurchased ? undefined : href,
      price,
      locked: !open && !isPurchased && own.length === 0,
      lessons: own,
      closed: [],
    };
  });
  // Lessons opened on their own can sit in a part the catalog no longer lists.
  const listed = new Set(parts.map(({ title }) => title));
  const others = lessons.filter((lesson) => !listed.has(titleOf(lesson)));
  for (const title of new Set(others.map(titleOf)))
    periods.push({
      key: title,
      title,
      locked: false,
      lessons: others.filter((lesson) => titleOf(lesson) === title),
      closed: [],
    });
  return periods;
}
