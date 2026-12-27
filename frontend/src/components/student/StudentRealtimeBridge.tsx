'use client';

import { usePlatformEvents } from '@/hooks/usePlatformEvents';
import { getTeacherSite } from '@/packages/surface-runtime/teacher-site';
import { useStudentShellStore } from '@/stores/student-shell-store';

export function StudentRealtimeBridge() {
  usePlatformEvents({
    onBalanceChanged: (payload) => {
      useStudentShellStore.getState().setBalance(payload.newBalance);
    },
    onNotificationCreated: () => {
      // It may be about another teacher, which only the server can tell.
      if (getTeacherSite()) return void useStudentShellStore.getState().fetchBootstrap(true);
      const current = useStudentShellStore.getState().unreadNotificationsCount;
      useStudentShellStore.getState().setUnreadCount(current + 1);
    },
    onNotificationRead: () => {
      if (getTeacherSite()) return void useStudentShellStore.getState().fetchBootstrap(true);
      const current = useStudentShellStore.getState().unreadNotificationsCount;
      useStudentShellStore.getState().setUnreadCount(Math.max(0, current - 1));
    },
    onNotificationsCleared: () => {
      useStudentShellStore.getState().setUnreadCount(0);
    },
  });

  return null;
}
