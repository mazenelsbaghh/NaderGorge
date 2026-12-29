/**
 * Student sites that belong to a single teacher.
 *
 * They run on Massar's accounts and API, on their own host (`nader.…`), and never
 * show another teacher. Their pages live under a folder the proxy rewrites to, so
 * every link keeps Massar's `/student/…` address.
 */
export const naderTeacherId = '2a0e7d2f-1dd7-4af0-9974-c999489899b2';

interface TeacherSite {
  teacherId: string;
  folder: string;
}

const nader: TeacherSite = { teacherId: naderTeacherId, folder: '/nader-george' };

export function getTeacherSite(
  host = typeof window === 'undefined' ? '' : window.location.host
): TeacherSite | null {
  return host.startsWith('nader.') ? nader : null;
}

type SiteRoute =
  | { action: 'rewrite' | 'redirect'; pathname: string }
  | { action: 'next' | 'not-found' };

const siteHas = (pathname: string, root: string) =>
  pathname === root || pathname.startsWith(`${root}/`);

export function getTeacherSiteRoute(host: string, pathname: string): SiteRoute {
  const site = getTeacherSite(host);
  if (!site) {
    // Outside its own host nothing limits these pages to one teacher.
    return siteHas(pathname, `${nader.folder}/student`)
      ? { action: 'not-found' }
      : { action: 'next' };
  }
  if (siteHas(pathname, site.folder))
    return { action: 'redirect', pathname: pathname.slice(site.folder.length) || '/' };
  if (/^\/(student\/)?(teachers|shared-packages)(\/|$)/.test(pathname))
    return { action: 'redirect', pathname: '/student/packages' };
  if (siteHas(pathname, '/packages'))
    return { action: 'redirect', pathname: `/student${pathname}` };
  if (pathname === '/') return { action: 'rewrite', pathname: site.folder };
  if (/^\/(login|register|forgot-password)$/.test(pathname) || siteHas(pathname, '/student'))
    return { action: 'rewrite', pathname: site.folder + pathname };
  return { action: 'next' };
}

/** Endpoints that accept `teacherId` and leave everyone else's content out. */
const scopedPaths = new Set([
  '/student/dashboard',
  '/student/progress',
  '/student/lessons',
  '/student/dashboard/quick-access',
  '/student/grades',
  '/student/mistakes',
  '/student/mistakes/practice',
  '/student/balance',
  '/student/notifications',
  '/video-learning/review',
  '/student/shell-bootstrap',
]);

interface Item {
  id?: string;
  teacherId?: string | null;
  status?: number | string;
}

const isTeachers = ({ teacherId }: Item, site: TeacherSite) =>
  teacherId?.toLowerCase() === site.teacherId;

/** Lists that already name each item's teacher. */
const lists: Record<string, (item: Item, site: TeacherSite) => boolean> = {
  '/content/packages': isTeachers,
  '/public-exams': isTeachers,
  '/public/teachers': ({ id }, site) => id?.toLowerCase() === site.teacherId,
  // A pending request blocks new ones, so it stays visible until it is cancelled.
  '/student/recharge/requests': (item, site) =>
    !item.teacherId || isTeachers(item, site) || item.status === 0 || item.status === 'Pending',
};

export function scopeToTeacher<T extends { url?: string; params?: unknown }>(config: T): T {
  const site = getTeacherSite();
  if (site && scopedPaths.has(config.url ?? ''))
    config.params = { ...(config.params as object | undefined), teacherId: site.teacherId };
  return config;
}

export function keepTeacherContent<
  T extends { config: { url?: string; method?: string }; data: unknown },
>(response: T): T {
  const site = getTeacherSite();
  const keeps = lists[response.config.url ?? ''];
  if (!site || !keeps || response.config.method !== 'get') return response;
  const body = response.data as { data?: Item[] } | null;
  if (Array.isArray(body?.data)) body.data = body.data.filter((item) => keeps(item, site));
  return response;
}
