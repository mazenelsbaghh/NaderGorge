import apiClient from './api-client';
import { getAccessToken } from '@/lib/auth-memory';
import { getStoredAccessToken } from '@/lib/auth-storage';
import { getSurfaceName } from '@/packages/surface-runtime/config';

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5245/api').replace(/\/+$/, '');

export interface WatchInfo {
  learningWatchedSeconds?: number;
  currentCount: number;
  maxCount: number;
  isLocked: boolean;
  totalTrackedSeconds: number;
}

export interface VideoSession {
  sessionId: string;
  expiresAt: string;
  provider: string;
  watchInfo: WatchInfo;
  videoTitle: string;
  thresholdPercentage: number;
  durationSeconds?: number | null;
  isPreview: boolean;
  youTubeQualityEnabled?: boolean;
  youTubeHlsEnabled?: boolean;
}

export interface TrackProgressRequest {
  lessonVideoId: string;
  sessionId: string;
  progressSequence: number;
  secondsWatched: number;
  playbackRate: number;
  totalDurationSeconds: number;
}

export interface TrackProgressSegmentRequest {
  progressSequence: number;
  secondsWatched: number;
  playbackRate: number;
}

export interface TrackProgressBatchRequest {
  lessonVideoId: string;
  sessionId: string;
  totalDurationSeconds: number;
  progressSegments: TrackProgressSegmentRequest[];
}

export interface WatchProgressResponse {
  learningWatchedSeconds?: number;
  currentCount: number;
  maxCount: number;
  isLocked: boolean;
  viewRegistered: boolean;
  sessionHasRegisteredView?: boolean;
  totalTrackedSeconds: number;
  thresholdSeconds: number;
  sessionExpiresAt: string;
  duplicate: boolean;
}

export interface VideoPlaybackClientEvent {
  provider: 'bunny-hls' | 'bunny' | 'youtube';
  event: 'playback-error' | 'bridge-timeout' | 'buffering';
  phase: string;
  statusCode: number;
  elapsedMs?: number;
  online?: boolean;
  visibility?: 'visible' | 'hidden';
}

export interface VideoPlaybackSource {
  serverNowMs: number;
  source: string;
  signedSourceExpiresAtMs: number;
  sessionExpiresAtMs: number;
}

export type ExtraWatchRequestStatus = 'Pending' | 'Approved' | 'Rejected';

export interface ExtraWatchStatusDto {
  canWatch: boolean;
  hasPendingRequest: boolean;
  hasRejectedRequest: boolean;
  requestStatus?: ExtraWatchRequestStatus | null;
  rejectionReason?: string | null;
}

function progressPayload(request: TrackProgressRequest) {
  return {
    sessionId: request.sessionId,
    progressSequence: request.progressSequence,
    secondsWatched: request.secondsWatched,
    playbackRate: request.playbackRate,
    totalDurationSeconds: request.totalDurationSeconds,
  };
}

function progressBatchPayload(request: TrackProgressBatchRequest) {
  return {
    sessionId: request.sessionId,
    totalDurationSeconds: request.totalDurationSeconds,
    progressSegments: request.progressSegments,
  };
}

function postProgressWithKeepalive(
  lessonVideoId: string,
  payload: ReturnType<typeof progressPayload> | ReturnType<typeof progressBatchPayload>,
) {
  const token = getAccessToken() ?? getStoredAccessToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-App-Surface': getSurfaceName(),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  // Calling fetch directly starts the keepalive request within the pagehide
  // event itself; an async Axios interceptor may not run before a Custom Tab
  // freezes or discards its page.
  return fetch(`${API_BASE_URL}/student/video-session/${encodeURIComponent(lessonVideoId)}/track-progress`, {
    method: 'POST',
    headers,
    credentials: 'include',
    keepalive: true,
    body: JSON.stringify(payload),
  }).then(async (response) => {
    const body = await response.json().catch(() => null) as { data?: WatchProgressResponse; message?: string } | null;
    if (!response.ok) {
      throw {
        message: body?.message || `Progress delivery failed with HTTP ${response.status}`,
        response: { status: response.status, data: body, headers: { 'retry-after': response.headers.get('Retry-After') } },
      };
    }
    return { data: body as { data: WatchProgressResponse } };
  });
}

function trackProgressWithKeepalive(request: TrackProgressRequest) {
  return postProgressWithKeepalive(request.lessonVideoId, progressPayload(request));
}

function trackProgressBatchWithKeepalive(request: TrackProgressBatchRequest) {
  return postProgressWithKeepalive(request.lessonVideoId, progressBatchPayload(request));
}

export const videoSessionService = {
  authorizePlayback: (sessionId: string, signal?: AbortSignal) => {
    return apiClient.post('/api/video/session', { sessionId, purpose: 'start' }, {
      baseURL: window.location.origin, signal, suppressErrorToast: true,
    });
  },

  renewPlaybackSource: (sessionId: string, nativeHls = false) => {
    return apiClient.post<{ data: VideoPlaybackSource }>('/api/video/session', { sessionId, purpose: 'renew', nativeHls }, {
      baseURL: window.location.origin, suppressErrorToast: true,
    });
  },

  createSession: (lessonVideoId: string, recoverFromSessionId?: string) => {
    return apiClient.post<{ data: VideoSession }>('/student/video-session', {
      lessonVideoId, recoverFromSessionId,
    });
  },

  consumeSession: (sessionId: string) => {
    return apiClient.post(`/student/video-session/${sessionId}/consume`, {});
  },

  reportClientEvent: (sessionId: string, event: VideoPlaybackClientEvent) => {
    return apiClient.post(`/student/video-session/${sessionId}/client-event`, event, { suppressErrorToast: true });
  },

  requestExtraWatch: (lessonVideoId: string, reason: string) => {
    return apiClient.post(`/student/video-session/${lessonVideoId}/request-extra`, { reason });
  },

  getExtraWatchStatus: (lessonVideoId: string) => {
    return apiClient.get<{ data: ExtraWatchStatusDto }>(`/student/video-session/${lessonVideoId}/request-status`);
  },

  trackProgress: (request: TrackProgressRequest, options?: { keepalive?: boolean }) => {
    if (options?.keepalive) return trackProgressWithKeepalive(request);
    return apiClient.post<{ data: WatchProgressResponse }>(
      `/student/video-session/${request.lessonVideoId}/track-progress`,
      progressPayload(request),
    );
  },

  trackProgressBatch: (request: TrackProgressBatchRequest, options?: { keepalive?: boolean }) => {
    if (options?.keepalive) return trackProgressBatchWithKeepalive(request);
    return apiClient.post<{ data: WatchProgressResponse }>(
      `/student/video-session/${request.lessonVideoId}/track-progress`,
      progressBatchPayload(request),
    );
  },
};
