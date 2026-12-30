export const MAX_BUNNY_PLAYBACK_RECOVERY_ATTEMPTS = 2;
export const BUNNY_PLAYBACK_STABILITY_WINDOW_MS = 10_000;

export function canRetryBunnyPlayback(provider: string, attempts: number): boolean {
  return ['bunny', 'bunny-hls'].includes(provider.toLowerCase())
    && attempts < MAX_BUNNY_PLAYBACK_RECOVERY_ATTEMPTS;
}

export function isExpiredHlsSourceError(status: number, signedExpiresAtMs: number, nowMs: number): boolean {
  return (status === 401 || status === 403)
    && signedExpiresAtMs > 0 && signedExpiresAtMs <= nowMs;
}

export function shouldRenewHlsSource(signedExpiresAtMs: number, sessionExpiresAtMs: number, nowMs: number): boolean {
  return signedExpiresAtMs > 0 && signedExpiresAtMs - nowMs <= 30_000
    && sessionExpiresAtMs > Math.max(nowMs, signedExpiresAtMs) + 60_000;
}

export function isBunnyPlaybackError(provider: unknown): boolean {
  return typeof provider === 'string' && provider.toLowerCase() === 'bunny';
}

export function isBunnyPlaybackStable(readyAtMs: number, nowMs: number): boolean {
  return readyAtMs > 0 && nowMs - readyAtMs >= BUNNY_PLAYBACK_STABILITY_WINDOW_MS;
}

export type BunnyRecovery = {
  sessionId: string;
  expired: boolean;
  time: number;
  rate: number;
  playing: boolean;
};

export function bunnyRecoveryAction(
  recovery: BunnyRecovery,
  activeId: string | null,
  state: { visible: boolean; online: boolean; blocked: boolean },
) {
  if (state.blocked || recovery.sessionId !== activeId) return 'cancel';
  if (!state.visible || !state.online) return 'wait';
  return recovery.expired ? 'replace' : 'reconnect';
}

export function isCurrentVideoSession(responseSessionId: string, activeSessionId: string | null): boolean {
  return responseSessionId === activeSessionId;
}
