'use client';

/**
 * Shared sign-in state and submission.
 *
 * API: POST /auth/login → { accessToken, user } plus an HttpOnly refresh cookie.
 * On success: opens the return URL or the destination for the account's role.
 */

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useAuthStore } from '@/stores/auth-store';
import { authService, getDeviceFingerprint } from '@/services/auth-service';
import { getRoleDestination, getSurfaceOrigins, getSurfaceName } from '@/packages/surface-runtime/config';
import { resolveReturnNavigation } from '@/lib/safe-return-url';
import { getApiErrorSummary } from '@/lib/api-errors';

/** Opens the return URL when it is safe, otherwise the home for the account's role. */
export function openDestination(
  account: { roles?: string[]; allowedDomains?: string[] },
  router: { replace: (href: string) => void },
) {
  const navigation = resolveReturnNavigation({
    returnUrl: new URLSearchParams(window.location.search).get('returnUrl') || '',
    defaultDestination: getRoleDestination(
      account.roles || [],
      account.allowedDomains || [],
      getSurfaceOrigins(),
    ),
    surface: getSurfaceName(),
    currentOrigin: window.location.origin,
  });
  if (navigation.sameOrigin) {
    router.replace(navigation.href);
  } else {
    window.location.replace(navigation.href);
  }
}

interface LoginOptions {
  /** Runs after the session is stored and before leaving the page. */
  onSignedIn?: (fullName: string) => Promise<void>;
}

export function useLogin({ onSignedIn }: LoginOptions = {}) {
  const { setAuth } = useAuthStore();
  const router = useRouter();

  const [formData, setFormData] = useState({ phoneNumber: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const { data } = await authService.login({
        phoneNumber: formData.phoneNumber,
        password: formData.password,
        deviceFingerprint: getDeviceFingerprint(),
        deviceName: navigator.userAgent.slice(0, 100),
      });

      const { accessToken, user } = data.data;

      // Role-based check
      const isStaff = user.roles.length > 0 && !user.roles.includes('Student');

      // On landing surface: block staff — they must use the admin portal
      const surface = getSurfaceName();
      if (isStaff && surface === 'landing') {
        setError('هذا الحساب مخصص للإدارة فقط. يرجى تسجيل الدخول من بوابة الإدارة.');
        return;
      }

      setAuth(
        {
          id: user.id,
          fullName: user.fullName,
          phone: user.phone,
          roles: user.roles,
          profileComplete: user.profileComplete,
          permissions: user.permissions || [],
          allowedDomains: user.allowedDomains || [],
          allowedNavbarItems: user.allowedNavbarItems || [],
        },
        accessToken,
        rememberMe
      );

      await onSignedIn?.(user.fullName);

      openDestination(user, router);
    } catch (error: unknown) {
      setError(getApiErrorSummary(error));
    } finally {
      setLoading(false);
    }
  };

  return { formData, setFormData, loading, error, rememberMe, setRememberMe, handleSubmit };
}
