'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Bell, ChevronLeft, ChevronRight, LogOut, X } from 'lucide-react';
import { MaintenanceGuard } from '@/components/layout/MaintenanceGuard';
import { StudentGuard } from '@/components/layout/StudentGuard';
import { DeferredLiveSupportLauncher } from '@/components/live-support/participant/DeferredLiveSupportLauncher';
import {
  NavigationFocusManager,
  SkipToContentLink,
} from '@/components/navigation/NavigationFocusManager';
import { DeferredStudentRealtimeBridge } from '@/components/student/DeferredStudentRealtimeBridge';
import { AccessibleOverlay } from '@/components/ui/AccessibleOverlay';
import { AnimatedThemeToggler } from '@/components/ui/animated-theme-toggler';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { useRootOverscrollBackground } from '@/hooks/useRootOverscrollBackground';
import { useShellNavigationState } from '@/hooks/useShellNavigationState';
import { StudentThemeProvider, useStudentTheme } from '@/hooks/useStudentTheme';
import { useAuthStore } from '@/stores/auth-store';
import { useLessonFocusStore } from '@/stores/lesson-focus-store';
import { useStudentShellStore } from '@/stores/student-shell-store';
import { firstName } from '../auth/inscription';
import { modeKey } from '../mode';
import { Signature } from '../signature';
import { ruqaa } from '../font';
import h from './hall.module.css';
import { BottomBar, PageList, Ticket, type Exhibit } from './vitrine';
import v from './vitrine.module.css';

const ParentCodePopup = dynamic(
  () =>
    import('@/components/student/ParentCodePopup').then(
      (module) => module.ParentCodePopup
    ),
  { ssr: false }
);

// Massar's student navigation in the same order, without the pages about other teachers.
const home: Exhibit = {
  href: '/student',
  label: 'الرئيسية',
  piece: 'nav-home',
};
const primary: Exhibit[] = [
  { href: '/student/lessons', label: 'دروسي', piece: 'nav-lessons' },
  { href: '/student/packages', label: 'باقاتي', piece: 'nav-packages' },
  { href: '/student/public-exams', label: 'امتحاناتي', piece: 'nav-exams' },
];
const secondary: Exhibit[] = [
  {
    href: '/student/grades',
    label: 'درجاتي',
    piece: 'nav-grades',
    group: true,
  },
  { href: '/student/mistakes', label: 'أخطائي', piece: 'nav-mistakes' },
  {
    href: '/student/notifications',
    label: 'الإشعارات',
    piece: 'nav-notifications',
    group: true,
  },
  { href: '/student/balance', label: 'الرصيد', piece: 'nav-balance' },
  { href: '/student/profile', label: 'الملف الشخصي', piece: 'nav-profile' },
];
const everything = [home, ...primary, ...secondary];

function findActive(pathname: string) {
  if (/^\/student\/(lessons|packages\/[^/]+\/lessons)(\/|$)/.test(pathname))
    return '/student/lessons';
  if (/^\/student\/exams\//.test(pathname)) return '/student/public-exams';
  if (/^\/student\/(recharge|code-redemption)(\/|$)/.test(pathname))
    return '/student/balance';
  const [match] = everything
    .slice(1)
    .filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`));
  return match?.href ?? '/student';
}

/** The address without the folder the proxy rewrites to, which prerendering still sees. */
function useSitePath() {
  return usePathname().replace(/^\/nader-george(?=\/student)/, '');
}

function ThemeButton() {
  const { isDark, toggleTheme, isReady, isSavingPreferences } =
    useStudentTheme();
  return (
    <AnimatedThemeToggler
      checked={isDark}
      onToggle={toggleTheme}
      disabled={!isReady || isSavingPreferences}
      aria-label={
        isDark ? 'التحويل إلى الوضع الفاتح' : 'التحويل إلى الوضع الداكن'
      }
      className={h.round}
    />
  );
}

function BellLink({ unread }: { unread: number }) {
  return (
    <Link
      href="/student/notifications"
      className={h.round}
      aria-label={unread > 0 ? `الإشعارات، ${unread} غير مقروءة` : 'الإشعارات'}
    >
      <Bell size={20} aria-hidden />
      {unread > 0 && <i className={h.dot} aria-hidden />}
    </Link>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = useSitePath();
  const { user, isAuthenticated, logout } = useAuthStore();
  const { mode } = useStudentTheme();
  const focused = useLessonFocusStore((state) => state.isFocusMode);
  const unread = useStudentShellStore(
    (state) => state.unreadNotificationsCount
  );
  const fetchBootstrap = useStudentShellStore((state) => state.fetchBootstrap);
  const [collapsed, setCollapsed] = useState(false);
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const drawerOpen = drawerPath === pathname;
  const closeDrawer = useCallback(() => setDrawerPath(null), []);
  const main = useRef<HTMLElement>(null);
  const sidebarId = useId();
  const drawerId = useId();
  const active = findActive(pathname);

  useShellNavigationState({ surface: 'student', pathname, scrollRef: main });
  useRootOverscrollBackground();

  useEffect(() => {
    if (!isAuthenticated) return;
    void fetchBootstrap();
    const refresh = () => void fetchBootstrap(true);
    const events = ['notificationsUpdated', 'refresh-student-balance'];
    for (const event of events) window.addEventListener(event, refresh);
    return () => {
      for (const event of events) window.removeEventListener(event, refresh);
    };
  }, [fetchBootstrap, isAuthenticated]);

  // The public pages and sign-in follow the choice made here.
  useEffect(() => {
    try {
      localStorage.setItem(modeKey, mode);
    } catch {
      /* Storage can be disabled. */
    }
  }, [mode]);

  const leave = () => {
    void logout().finally(() => router.replace('/login'));
  };

  const avatar = (
    <UserAvatar
      avatarSlug={user?.avatarSlug}
      fullName={user?.fullName}
      size="md"
    />
  );

  return (
    <div
      className={h.shell}
      data-focus={focused || undefined}
      data-testid="nader-shell"
    >
      <SkipToContentLink />
      <NavigationFocusManager />

      {!focused && (
        <aside
          id={sidebarId}
          className={v.case}
          data-collapsed={collapsed || undefined}
        >
          <div className={v.top}>
            <Signature href="/student" />
            <button
              type="button"
              aria-label={
                collapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'
              }
              aria-expanded={!collapsed}
              aria-controls={sidebarId}
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? (
                <ChevronLeft size={20} />
              ) : (
                <ChevronRight size={20} />
              )}
            </button>
          </div>
          <nav aria-label="القائمة الرئيسية">
            <PageList
              items={everything}
              active={active}
              unread={unread}
              ring="side"
            />
          </nav>
          <button
            type="button"
            className={v.leave}
            onClick={leave}
            title="تسجيل الخروج"
          >
            <LogOut size={20} aria-hidden />
            <span>تسجيل الخروج</span>
          </button>
        </aside>
      )}

      <main ref={main} id="main-content" className={h.main}>
        {!focused && (
          <header className={h.head}>
            <Signature href="/student" />
            <span className={h.deskOnly}>
              <Ticket />
            </span>
            <div>
              <span className={h.deskOnly}>
                <ThemeButton />
              </span>
              <BellLink unread={unread} />
              <Link
                href="/student/profile"
                aria-label="الملف الشخصي"
                className={h.avatar}
              >
                {avatar}
              </Link>
            </div>
          </header>
        )}
        {children}
      </main>

      {!focused && (
        <BottomBar
          items={[home, ...primary]}
          active={active}
          menu={{
            id: drawerId,
            open: drawerOpen,
            current: secondary.some(({ href }) => href === active),
            unread,
            onOpen: () => setDrawerPath(pathname),
          }}
        />
      )}

      <AccessibleOverlay
        open={drawerOpen}
        onClose={closeDrawer}
        label="القائمة"
        layerClassName="lg:hidden"
        className={`${v.sheet} ${ruqaa.variable}`}
      >
        <div id={drawerId}>
          <div className={v.sheetTop}>
            {avatar}
            <strong>أهلاً يا {firstName(user?.fullName ?? '') || 'بطل'}</strong>
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="إغلاق القائمة"
            >
              <X size={22} aria-hidden />
            </button>
          </div>
          <PageList
            items={secondary}
            active={active}
            unread={unread}
            ring="drawer"
            onOpen={closeDrawer}
          />
          <Ticket />
          <div className={v.sheetEnd}>
            <button type="button" className={v.leave} onClick={leave}>
              <LogOut size={20} aria-hidden />
              <span>تسجيل الخروج</span>
            </button>
            <ThemeButton />
          </div>
        </div>
      </AccessibleOverlay>
    </div>
  );
}

const closedNotice = (message: string) => (
  <main className={h.notice}>
    <Signature href="/" />
    <h1>المتحف مقفول شوية</h1>
    <p>{message}</p>
  </main>
);

export function StudentSite({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.documentElement.classList.add('admin-route-active');
    return () =>
      document.documentElement.classList.remove('admin-route-active');
  }, []);
  return (
    <StudentThemeProvider>
      <StudentGuard>
        <MaintenanceGuard renderNotice={closedNotice}>
          <DeferredStudentRealtimeBridge />
          <Shell>{children}</Shell>
          <ParentCodePopup />
          <DeferredLiveSupportLauncher avoidMobileBottomNav />
        </MaintenanceGuard>
      </StudentGuard>
    </StudentThemeProvider>
  );
}
