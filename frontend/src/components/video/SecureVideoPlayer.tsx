'use client';

import { youtubeQualityFullscreenGeometry, youtubeQualityPreviewGeometry, YOUTUBE_QUALITY_GEAR_CLIP } from '@/lib/youtube-quality-preview';
import { installVideoInspectionGuard } from '@/lib/video-embed-devtools-guard';
import { devConsole } from '@/utils/dev-console';
import { formatPlayerTime } from '@/lib/player-time';
import { isVideoLearningComplete } from '@/lib/student-learning-progress';
import { trackedPlaybackTickSeconds } from '@/lib/video-tracking-clock';
import { videoProgressRetryDelayMs } from '@/lib/video-progress-retry';
import { clearVideoPlaybackCookies } from '@/lib/video-playback-cleanup';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { videoSessionService, type ExtraWatchRequestStatus, type WatchProgressResponse } from '@/services/video-session-service';
import { AlertCircle, Play, Info, Map, Maximize2, Minimize2, Settings } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { SpinnerLoader } from '@/components/ui/loading-indicator';
import PlayerControls, { type PlayerControlsProps } from './PlayerControls';
import { PlayerChapterPanel } from './PlayerChapterPanel';
import { applyDomShields } from '@/utils/dom-shield';
import { useRouter, useParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import apiClient from '@/services/api-client';
import { platformQueryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth-store';
import {
  resolveProgressReportDurationSeconds,
  resolveStableVideoDuration,
  resolveTrackableDurationSeconds,
  resolveWatchThresholdSeconds,
} from '@/lib/video-tracking-duration';
import {
  bunnyRecoveryAction,
  type BunnyRecovery,
  canRetryBunnyPlayback,
  isBunnyPlaybackError,
  isBunnyPlaybackStable,
  isCurrentVideoSession,
} from '@/lib/video-playback-recovery';
import { VIDEO_PLAYBACK_RATES, usesNativeProviderControls, usesRenewableHlsSource } from '@/lib/video-player-provider';
import { openVideoResume } from '@/lib/video-resume';
import {
  exitVideoFullscreen,
  enterNativeVideoFullscreen,
  findNativeFullscreenVideo,
  getFullscreenElement,
  lockVideoToLandscape,
  requestVideoFullscreen,
  unlockVideoOrientation,
  waitForVideoFullscreen,
} from '@/lib/video-fullscreen';
import {
  DOUBLE_TAP_SEEK_SECONDS,
  DOUBLE_TAP_WINDOW_MS,
  isDoubleTapSeek,
  resolveSeekTarget,
  type SeekDirection,
} from '@/lib/video-seek';
import {
  acknowledgeSequencedVideoProgressRequests,
  appendVideoProgressSegment,
  materializeVideoProgressRequests,
  sumVideoProgressMediaSeconds,
  sumVideoProgressWallSeconds,
  type SequencedVideoProgressSegment,
  type VideoProgressSegment,
} from '@/lib/video-progress-segments';
import {
  createBunnyBridgeReadinessWatchdog,
  type BunnyBridgeReadinessWatchdog,
} from '@/lib/bunny-bridge-readiness';
import {
  createYouTubeStartupRecovery,
  YOUTUBE_BOOTSTRAP_DEADLINE_MS,
  type YouTubeStartupFailurePhase,
  type YouTubeStartupRecovery,
} from '@/lib/youtube-startup-recovery';

const SUPPORTED_PLAYBACK_RATES = new Set(VIDEO_PLAYBACK_RATES);
export type VideoQualityLevel = { id: string; label: string; height?: number; bitrate?: number };

function isSupportedVideoPlaybackRate(playbackRate: number): boolean {
  return SUPPORTED_PLAYBACK_RATES.has(playbackRate);
}

export interface WatchStatus {
  learningWatchedSeconds?: number;
  durationSeconds?: number;
  current: number;
  max: number;
  isLocked?: boolean;
  viewTracked: boolean;
  displayedWatched: number;
  thresholdSeconds: number;
}

interface SecureVideoPlayerProps {
  lessonVideoId: string;
  localYouTubeQualityPreview?: boolean;
  localYouTubeHlsPreview?: boolean;
  localVcdnHlsPreview?: boolean;
  isExamLocked?: boolean;
  blockingExamId?: string;
  videoExamId?: string;
  chapters?: import("@/services/content-service").VideoChapterDto[];
  onWatchProgress?: (secondsWatched: number) => void;
  onWatchStatusChange?: (status: WatchStatus) => void;
  onEnded?: () => void;
  enableChapterAids?: boolean;
  reactionDensity?: { seconds: number; understood: number; confused: number; example: number }[];
  onPlaybackTime?: (seconds: number, duration: number) => void;
  className?: string;
  onSessionError?: (error: string) => void;
  lessonPrice?: number;
  lessonId?: string;
  /** Draws the controls in place of the shared ones, below the video outside fullscreen. */
  controls?: React.ComponentType<PlayerControlsProps>;
}

/**
 * SecureVideoPlayer — Server-Side Embed Approach
 * 
 * Instead of loading the YouTube IFrame API directly (which exposes the video URL
 * in DevTools), we load an iframe pointing to our own `/api/video/embed` route.
 * That route decrypts the video ID server-side and returns an HTML page with YouTube
 * embedded. Communication happens via postMessage.
 * 
 * The outer iframe URL contains only an opaque session id. The nested provider
 * still receives its playback identifier, so the embed uses a best-effort
 * inspection guard rather than treating browser DevTools as a security boundary.
 */
export interface SecureVideoPlayerRef {
  seekTo: (seconds: number) => void;
  play: () => void;
  pause: () => void;
}

const SESSION_START_MAX_ATTEMPTS = 3;
const TRACKING_FLUSH_INTERVAL_SECONDS = 30;
const TRACKING_RETRY_MAX_ATTEMPTS = 3;
const TRACKING_BATCH_MAX_SEGMENTS = 30;
const RECENT_MEDIA_PROGRESS_WINDOW_MS = 3_000;

type ProgressFlushOptions = {
  keepalive?: boolean;
  drain?: boolean;
};

type ActiveProgressRequest = SequencedVideoProgressSegment;

async function createVideoSessionWithRetry(lessonVideoId: string, recoverFromSessionId?: string) {
  let lastFailure: unknown;
  for (let attempt = 1; attempt <= SESSION_START_MAX_ATTEMPTS; attempt += 1) {
    try {
      return await videoSessionService.createSession(lessonVideoId, recoverFromSessionId);
    } catch (error) {
      lastFailure = error;
      const status = (error as { response?: { status?: number } })?.response?.status;
      const isTransient = status === undefined || status >= 500;
      if (!isTransient || attempt === SESSION_START_MAX_ATTEMPTS) {
        throw error;
      }

      await new Promise<void>((resolve) => window.setTimeout(resolve, attempt * 250));
    }
  }

  throw lastFailure;
}

function createVideoEmbedIframe(sessionId: string): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.src = `/api/video/embed?s=${encodeURIComponent(sessionId)}`;
  Object.assign(iframe.style, {
    position: 'absolute', top: '0', left: '0', width: '100%', height: '100%', border: 'none',
  });
  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
  iframe.setAttribute('allowfullscreen', '');
  iframe.setAttribute('playsinline', '');
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  return iframe;
}

function applyYouTubeQualityFrameGeometry(
  iframe: HTMLIFrameElement,
  geometry: ReturnType<typeof youtubeQualityPreviewGeometry> & { offsetLeft?: number; offsetTop?: number },
) {
  Object.assign(iframe.style, {
    left: `${geometry.offsetLeft ?? 0}px`, top: `${geometry.offsetTop ?? 0}px`,
    width: `${geometry.canvasWidth}px`, height: `${geometry.canvasHeight}px`,
    transform: `scale(${geometry.scale})`, transformOrigin: '0 0',
  });
}

const SecureVideoPlayerComponent = React.forwardRef<SecureVideoPlayerRef, SecureVideoPlayerProps>(({ 
  lessonVideoId, 
  localYouTubeQualityPreview = false,
  localYouTubeHlsPreview = false,
  localVcdnHlsPreview = false,
  isExamLocked = false,
  blockingExamId,
  videoExamId,
  chapters,
  onWatchProgress,
  onWatchStatusChange,
  onEnded,
  onPlaybackTime,
  reactionDensity = [],
  enableChapterAids = true,
  className = '',
  onSessionError,
  lessonPrice,
  lessonId,
  controls
}, ref) => {
  const isLocalQualityPreview = process.env.NODE_ENV === 'development' && localYouTubeQualityPreview;
  const isLocalVcdnPreview = process.env.NODE_ENV === 'development' && localVcdnHlsPreview;
  const isLocalHlsPreview = process.env.NODE_ENV === 'development' && (localYouTubeHlsPreview || localVcdnHlsPreview);
  const localHlsPreviewEndpoint = isLocalVcdnPreview ? '/api/dev/vcdn' : '/api/dev/youtube-hls';
  const isLocalPreview = isLocalQualityPreview || isLocalHlsPreview;
  const [qualityGear, setQualityGear] = useState({ left: 26, top: 2, size: 44 });
  const [touchQualityControls, setTouchQualityControls] = useState(false);
  const qualityPreviewStartedRef = useRef(false);
  const [qualityPreviewStarted, setQualityPreviewStarted] = useState(false);
  const [nativeQualityMenuOpen, setNativeQualityMenuOpen] = useState(false);
  const [nativeQuality, setNativeQuality] = useState('');
  const nativeQualityLabel = ({ tiny: '144p', small: '240p', medium: '360p', large: '480p', hd720: '720p', hd1080: '1080p', hd1440: '1440p', hd2160: '2160p' } as Record<string, string>)[nativeQuality] ?? nativeQuality;
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [embedRequest, setEmbedRequest] = useState<{ sessionId: string; youTubeQualityEnabled?: boolean } | null>(null);
  const youtubeQualityEnabled = isLocalQualityPreview || embedRequest?.youTubeQualityEnabled === true;
  const router = useRouter();
  const params = useParams();
  const packageId = params?.packageId as string;
  const onEndedRef = useRef(onEnded);
  const hasEndedRef = useRef(false);

  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);
  
  React.useImperativeHandle(ref, () => ({
    seekTo: (seconds: number) => {
      sendCommand('seekTo', { time: seconds, seconds, allowSeekAhead: true });
    },
    play: () => sendCommand('play'),
    pause: () => sendCommand('pause')
  }));

  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error' | 'locked' | 'superseded' | 'protected'>('idle');
  const statusRef = useRef(status);
  useEffect(() => { statusRef.current = status; }, [status]);
  const [errorMessage, setErrorMessage] = useState('');
  const [watchInfo, setWatchInfo] = useState<{current: number, max: number, isLocked?: boolean} | null>(null);
  const [extraWatchReqStatus, setExtraWatchReqStatus] = useState<ExtraWatchRequestStatus | null>(null);
  const [canWatchAfterStatusRefresh, setCanWatchAfterStatusRefresh] = useState(false);
  const [extraWatchRejectionReason, setExtraWatchRejectionReason] = useState<string | null>(null);
  const [extraWatchStatusError, setExtraWatchStatusError] = useState<string | null>(null);
  const [requestingExtra, setRequestingExtra] = useState(false);
  const [showExtraWatchRequestForm, setShowExtraWatchRequestForm] = useState(false);
  const [extraWatchRequestReason, setExtraWatchRequestReason] = useState('');
  const [extraWatchRequestValidationError, setExtraWatchRequestValidationError] = useState('');
  const [isBuyingAgain, setIsBuyingAgain] = useState(false);
  const [showConfirmRepurchase, setShowConfirmRepurchase] = useState(false);

  const handleRepurchaseLesson = () => {
    if (!lessonId || isBuyingAgain) return;
    setShowConfirmRepurchase(true);
  };

  const executeRepurchase = async () => {
    if (!lessonId) return;
    setShowConfirmRepurchase(false);
    setIsBuyingAgain(true);
    try {
      const { balanceService } = await import('@/services/balance-service');
      const success = await balanceService.purchaseContent('Lesson', lessonId);
      if (success) {
        toast.success('تم إعادة شراء الحصة بنجاح!');
        window.location.reload();
      } else {
        toast.error('فشل في إعادة شراء الحصة');
      }
    } catch (err: any) {
      toast.error(err.message || 'فشل في إعادة شراء الحصة. تأكد من رصيدك.');
    } finally {
      setIsBuyingAgain(false);
    }
  };

  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [nativeProviderSurfaceLoaded, setNativeProviderSurfaceLoaded] = useState(false);
  const [provider, setProvider] = useState<string>('youtube');
  const [qualityLevels, setQualityLevels] = useState<VideoQualityLevel[]>([]);
  const [currentQuality, setCurrentQuality] = useState('auto');
  const providerRef = useRef('youtube');
  const serverCanResolveDurationRef = useRef(false);
  
  const [showControls, setShowControls] = useState(true);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [rotateLandscapeFallback, setRotateLandscapeFallback] = useState(false);
  const fullscreenActive = isPseudoFullscreen || isNativeFullscreen;
  const [showPlayerShadows, setShowPlayerShadows] = useState(true);
  const controlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const shadowTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const embedReadinessWatchdogRef = useRef<BunnyBridgeReadinessWatchdog | null>(null);
  const youtubeStartupRecoveryRef = useRef<YouTubeStartupRecovery | null>(null);
  const playFallbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bunnyRecoveryTimerRef = useRef<NodeJS.Timeout | null>(null);
  const bunnyRecoveryAttemptsRef = useRef(0);
  const bunnyRecoveryVideoIdRef = useRef(lessonVideoId);
  const bunnyReadyAtRef = useRef(0);
  const bunnyRecoveryResumeTimeRef = useRef(0);
  const watchThresholdPercentageRef = useRef<number>(30);
  const youtubeShadowDelayMsRef = useRef(5000);
  const bunnyShadowDelayMsRef = useRef(5000);
  const [shadowOpacity, setShadowOpacity] = useState({ top: 0.70, bottom: 0.98 });
  const [shadowCoverage, setShadowCoverage] = useState({ top: 40, bottom: 38 });
  const [shadowSolid, setShadowSolid] = useState({ top: 10, bottom: 12 });
  const [enabledShadowProviders, setEnabledShadowProviders] = useState<string[]>(['youtube', 'bunny', 'vk', 'telegram', 'telegram-direct', 'rutube', 'google-drive', 'vcdn']);
  const qualityShadowsVisible = showPlayerShadows && enabledShadowProviders.includes('youtube');
  const cleanFullscreen = fullscreenActive && !showControls && !nativeQualityMenuOpen && !qualityShadowsVisible;
  const loadingSessionRef = useRef(false);
  const securitySuspendedRef = useRef(false);
  const inspectionResumeRef = useRef<{ time: number; rate: number; trackingEnabled: boolean } | null>(null);
  const domShieldsCleanupRef = useRef<(() => void) | null>(null);
  const reloadSessionRef = useRef<((recoverFromSessionId?: string) => void) | null>(null);
  const pendingBunnyRef = useRef<BunnyRecovery | null>(null);
  const restoringBunnyRef = useRef<BunnyRecovery | null>(null);
  const reloadActiveEmbedRef = useRef<(() => void) | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const sessionExpiresAtRef = useRef(0);
  const sourceRenewalInFlightRef = useRef<Window | null>(null);
  const progressRetryAtRef = useRef(0);
  const progressRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifyEndedRef = useRef<() => void>(() => undefined);
  const endedSessionNotifiedRef = useRef<string | null>(null);
  const nativeFullscreenCleanupRef = useRef<(() => void) | null>(null);
  const recoveryPlaybackRateRef = useRef(1);
  const embedSessionRefreshCountRef = useRef(0);
  const loadingExtraWatchStatusRef = useRef(false);
  const requestingExtraRef = useRef(false);
  const approvedLoadAttemptedRef = useRef(false);
  const lastSeekTapRef = useRef<{ direction: SeekDirection; timestamp: number } | null>(null);
  const seekPointerStartRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [seekFeedback, setSeekFeedback] = useState<SeekDirection | null>(null);

  const [isHoveringControls, setIsHoveringControls] = useState(false);
  const [isChapterInfoOpen, setIsChapterInfoOpen] = useState(false);
  const [isMindmapOpen, setIsMindmapOpen] = useState(false);
  const fullscreenRootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isLocalPreview && !isLocalQualityPreview) return;
    let active = true;
    const appearanceRequest = isLocalQualityPreview
      ? fetch('/api/dev/youtube-quality?settings=1').then(async (response) => {
          if (!response.ok) throw new Error('Local player appearance settings are unavailable.');
          return { data: await response.json() };
        })
      : apiClient.get('/public/settings');
    appearanceRequest.then(({ data }) => {
      if (!active) return;
      const top = Number(data?.playerShadowTopOpacity ?? data?.PlayerShadowTopOpacity ?? 0.70);
      const bottom = Number(data?.playerShadowBottomOpacity ?? data?.PlayerShadowBottomOpacity ?? 0.98);
      setShadowOpacity({ top: Math.min(1, Math.max(0, top)), bottom: Math.min(1, Math.max(0, bottom)) });
      
      const topCov = Number(data?.playerShadowTopCoverage ?? data?.PlayerShadowTopCoverage ?? 40);
      const bottomCov = Number(data?.playerShadowBottomCoverage ?? data?.PlayerShadowBottomCoverage ?? 38);
      setShadowCoverage({ top: Math.min(100, Math.max(0, topCov)), bottom: Math.min(100, Math.max(0, bottomCov)) });

      const topSol = Number(data?.playerShadowTopSolid ?? data?.PlayerShadowTopSolid ?? 10);
      const bottomSol = Number(data?.playerShadowBottomSolid ?? data?.PlayerShadowBottomSolid ?? 12);
      setShadowSolid({ top: Math.min(100, Math.max(0, topSol)), bottom: Math.min(100, Math.max(0, bottomSol)) });

      const providers = data?.enabledPlayerShadowProviders ?? data?.EnabledPlayerShadowProviders;
      if (typeof providers === 'string') {
        setEnabledShadowProviders(providers.toLowerCase().split(',').map(s => s.trim()).filter(Boolean));
      }

      youtubeShadowDelayMsRef.current = Math.min(60, Math.max(0, Number(data?.youTubePlayerShadowHideDelaySeconds ?? data?.YouTubePlayerShadowHideDelaySeconds ?? 5))) * 1000;
      bunnyShadowDelayMsRef.current = Math.min(60, Math.max(0, Number(data?.bunnyPlayerShadowHideDelaySeconds ?? data?.BunnyPlayerShadowHideDelaySeconds ?? 5))) * 1000;
    }).catch((error) => devConsole.error('Failed to load player appearance settings:', error));
    return () => { active = false; };
  }, [isLocalPreview, isLocalQualityPreview]);

  const showPersistentPlayerShadows = useCallback(() => {
    if (shadowTimeoutRef.current) clearTimeout(shadowTimeoutRef.current);
    shadowTimeoutRef.current = null;
    setShowPlayerShadows(true);
  }, []);

  const showTimedPlayerShadows = useCallback(() => {
    showPersistentPlayerShadows();
    const delay = providerRef.current === 'bunny' ? bunnyShadowDelayMsRef.current : youtubeShadowDelayMsRef.current;
    shadowTimeoutRef.current = setTimeout(() => {
      setShowPlayerShadows(false);
      shadowTimeoutRef.current = null;
    }, delay);
  }, [showPersistentPlayerShadows]);

  useEffect(() => () => {
    if (shadowTimeoutRef.current) clearTimeout(shadowTimeoutRef.current);
  }, []);

  useEffect(() => () => {
    domShieldsCleanupRef.current?.();
    domShieldsCleanupRef.current = null;
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    if (seekFeedbackTimerRef.current) clearTimeout(seekFeedbackTimerRef.current);
    if (playFallbackTimeoutRef.current) clearTimeout(playFallbackTimeoutRef.current);
  }, []);

  const handlePlayerInteraction = useCallback(() => {
    setShowControls(true);
    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current);
    }
    // Only set timeout if we are playing and not actively hovering the controls overlay
    if (isPlaying && !isHoveringControls) {
      controlsTimeoutRef.current = setTimeout(() => {
        setShowControls(false);
      }, 3000);
    }
  }, [isPlaying, isHoveringControls]);

  useEffect(() => {
    if (!isPlaying) {
      setShowControls(true);
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    } else {
      handlePlayerInteraction();
    }
    return () => {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    };
  }, [isPlaying, handlePlayerInteraction]);

  const loadExtraWatchStatus = useCallback(async () => {
    if (loadingExtraWatchStatusRef.current) return;
    loadingExtraWatchStatusRef.current = true;
    setExtraWatchStatusError(null);
    try {
      const response = await videoSessionService.getExtraWatchStatus(lessonVideoId);
      setExtraWatchReqStatus(response.data?.data?.requestStatus ?? null);
      setExtraWatchRejectionReason(response.data?.data?.rejectionReason ?? null);
      setCanWatchAfterStatusRefresh(response.data?.data?.canWatch === true);
    } catch (error) {
      devConsole.error(error);
      setExtraWatchStatusError('تعذر التحقق من حالة طلب المشاهدة الإضافية.');
    } finally {
      loadingExtraWatchStatusRef.current = false;
    }
  }, [lessonVideoId]);

  useEffect(() => {
    if (status === 'locked') void loadExtraWatchStatus();
  }, [loadExtraWatchStatus, status]);

  useEffect(() => {
    if (extraWatchReqStatus !== 'Approved' && !canWatchAfterStatusRefresh) {
      approvedLoadAttemptedRef.current = false;
    }

    if (
      status === 'locked'
      && (extraWatchReqStatus === 'Approved' || canWatchAfterStatusRefresh)
      && !approvedLoadAttemptedRef.current
    ) {
      approvedLoadAttemptedRef.current = true;
      void loadVideo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canWatchAfterStatusRefresh, extraWatchReqStatus, status]);

  const handleRequestExtra = async () => {
    const requestReason = extraWatchRequestReason.trim();
    if (!requestReason) {
      setExtraWatchRequestValidationError('اكتب سبب احتياجك لمشاهدة إضافية قبل إرسال الطلب.');
      return;
    }

    if (requestingExtraRef.current) return;
    requestingExtraRef.current = true;
    setRequestingExtra(true);
    setExtraWatchStatusError(null);
    try {
      await videoSessionService.requestExtraWatch(lessonVideoId, requestReason);
      setExtraWatchReqStatus('Pending');
      setExtraWatchRejectionReason(null);
      setShowExtraWatchRequestForm(false);
      setExtraWatchRequestReason('');
      setExtraWatchRequestValidationError('');
    } catch(err: any) {
      devConsole.error(err);
      const errors = err.response?.data?.errors || [];
      if (errors.includes('REQUEST_LIMIT_REACHED')) {
        setExtraWatchStatusError('لقد استنفدت الحد الأقصى لطلبات المشاهدة الإضافية المسموح بها لهذه الحصة.');
      } else {
        setExtraWatchStatusError('تعذر إرسال طلب المشاهدة الإضافية. أعد المحاولة.');
      }
    } finally {
      setRequestingExtra(false);
      requestingExtraRef.current = false;
    }
  };

  const [progress, setProgress] = useState(0);
  const [volume, setVolume] = useState(100);
  const [isMuted, setIsMuted] = useState(false);
  const [duration, setDuration] = useState(0);
  const durationRef = useRef(0);
  const stableDurationRef = useRef<number | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  useEffect(() => { onPlaybackTime?.(currentTime, duration); }, [currentTime, duration, onPlaybackTime]);
  const currentTimeRef = useRef(0);
  const videoResumeRef = useRef<ReturnType<typeof openVideoResume> | null>(null);
  const lastReportedMediaTimeRef = useRef(0);
  const lastMediaProgressAtRef = useRef(0);
  const consecutiveAdvancingMediaSamplesRef = useRef(0);
  const lastSeekCommandAtRef = useRef(0);
  const lastRenderedTimeUpdateAtRef = useRef(0);
  const flushTrackedProgressRef = useRef<(options?: ProgressFlushOptions) => Promise<void>>(async () => undefined);
  const pageExitProgressPromiseRef = useRef<Promise<void> | null>(null);
  const accrueTrackedPlaybackRef = useRef<(now?: number) => void>(() => undefined);
  const onWatchProgressRef = useRef(onWatchProgress);
  useEffect(() => { onWatchProgressRef.current = onWatchProgress; }, [onWatchProgress]);

  const consumeActiveSession = useCallback(() => {
    const sessionId = activeSessionIdRef.current;
    if (!sessionId || consumedSessionIdRef.current === sessionId) return;

    consumedSessionIdRef.current = sessionId;
    void videoSessionService.consumeSession(sessionId).catch((error) => {
      if (isCurrentVideoSession(sessionId, activeSessionIdRef.current)) {
        consumedSessionIdRef.current = null;
      }
      devConsole.error('Failed to consume video session after player became available:', error);
    });
  }, []);

  const applyStableDuration = useCallback((rawDuration: unknown) => {
    const stableDuration = resolveStableVideoDuration(stableDurationRef.current, rawDuration);
    if (stableDuration === null) return durationRef.current;

    // Bunny sessions carry the authoritative asset duration from our API. For
    // providers without server metadata, lock the first valid player duration.
    // Repeated HLS metadata callbacks can differ by a second and must not move
    // the watch threshold while the student is already watching.
    stableDurationRef.current = stableDuration;
    if (durationRef.current !== stableDuration) {
      durationRef.current = stableDuration;
      setDuration(stableDuration);
    }
    return stableDuration;
  }, []);

  const fitQualityPreview = useCallback((iframe: HTMLIFrameElement, surface: HTMLElement) => {
    if (surface.clientWidth === 0 || surface.clientHeight === 0) return;
    const geometry = cleanFullscreen
      ? youtubeQualityFullscreenGeometry(surface.clientWidth, surface.clientHeight)
      : { ...youtubeQualityPreviewGeometry(surface.clientWidth, surface.clientHeight), offsetLeft: 0, offsetTop: 0 };
    applyYouTubeQualityFrameGeometry(iframe, geometry);
    iframe.contentWindow?.postMessage({ type: 'fullscreenPresentation', clean: cleanFullscreen }, window.location.origin);
    setQualityGear({ left: geometry.left, top: geometry.top, size: geometry.size });
  }, [cleanFullscreen]);

  const mountVideoEmbed = useCallback((sessionId: string) => {
    const playerContainer = containerRef.current;
    if (!playerContainer) return;

    domShieldsCleanupRef.current?.();
    playerContainer.replaceChildren();
    setNativeProviderSurfaceLoaded(false);

    const iframe = createVideoEmbedIframe(sessionId);
    if (providerRef.current === 'youtube' && youtubeStartupRecoveryRef.current?.isRecoveryAttempt()) {
      iframe.src += '&youtubeRecovery=1';
    }
    const resumeAt = videoResumeRef.current?.startAt ?? 0;
    if (providerRef.current === 'youtube' && resumeAt > 0) iframe.src += `#resume=${resumeAt}`;
    if (isLocalHlsPreview) iframe.src = `${localHlsPreviewEndpoint}?player=1`;
    qualityPreviewStartedRef.current = false;
    setQualityPreviewStarted(false);
    setNativeQualityMenuOpen(false);
    setNativeQuality('');
    if (youtubeQualityEnabled) {
      if (isLocalQualityPreview) iframe.src = '/api/dev/youtube-quality';
      // Native links must not open tabs or navigate the containing page.
      iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
      if (playerContainer.clientWidth > 0 && playerContainer.clientHeight > 0) {
        applyYouTubeQualityFrameGeometry(iframe,
          youtubeQualityPreviewGeometry(playerContainer.clientWidth, playerContainer.clientHeight));
      }
    }
    iframeRef.current = iframe;
    playerContainer.appendChild(iframe);
    domShieldsCleanupRef.current = applyDomShields(playerContainer, () => {
      securitySuspendedRef.current = true;
      youtubeStartupRecoveryRef.current?.cancel();
      setStatus('error');
      setErrorMessage('تم اكتشاف محاولة تعديل المشغل. لإعادة المشاهدة، قم بتحديث الصفحة.');
    });
  }, [isLocalHlsPreview, isLocalQualityPreview, localHlsPreviewEndpoint, youtubeQualityEnabled]);

  const recoverYouTubeStartup = useCallback((failure: {
    phase: YouTubeStartupFailurePhase;
    code?: number;
    elapsedMs?: number;
    online?: boolean;
    visibility?: 'hidden' | 'visible';
  }) => {
    if (securitySuspendedRef.current) return false;
    const recovery = youtubeStartupRecoveryRef.current;
    const decision = recovery?.failAttempt() ?? 'ignored';

    const sessionId = activeSessionIdRef.current;
    if (sessionId) {
      const statusCode = Number(failure.code ?? 0);
      void videoSessionService.reportClientEvent(sessionId, {
        provider: 'youtube', event: 'playback-error', phase: failure.phase,
        statusCode: Number.isInteger(statusCode) && statusCode >= 0 && statusCode <= 599 ? statusCode : 0,
        elapsedMs: Number.isInteger(failure.elapsedMs) ? failure.elapsedMs : undefined,
        online: typeof failure.online === 'boolean' ? failure.online : navigator.onLine,
        visibility: failure.visibility === 'hidden' ? 'hidden' : 'visible',
      }).catch(() => {
        // Diagnostics are best-effort; recovery cannot depend on delivery.
      });
    }
    if (decision === 'ignored') return false;

    const failedIframe = iframeRef.current;
    iframeRef.current = null;
    domShieldsCleanupRef.current?.();
    domShieldsCleanupRef.current = null;
    if (failedIframe) {
      failedIframe.src = 'about:blank';
      failedIframe.remove();
    }
    isPlayingRef.current = false;
    setIsPlaying(false);
    setIsBuffering(decision === 'retry');
    if (decision === 'retry') {
      setErrorMessage('');
      reloadActiveEmbedRef.current?.();
    } else {
      setStatus('error');
      setErrorMessage('تعذر اتصال المتصفح بمشغل الفيديو بعد إعادة المحاولة تلقائيًا. افتح الحصة في نافذة Chrome خاصة أو في Microsoft Edge، ثم سجّل الدخول.');
    }
    return true;
  }, []);

  const continueBunnyRecovery = useCallback(() => {
    const pending = pendingBunnyRef.current;
    if (!pending) return;
    const action = bunnyRecoveryAction(pending, activeSessionIdRef.current, {
      visible: !document.hidden, online: navigator.onLine !== false,
      blocked: securitySuspendedRef.current || isExamLocked || ['locked', 'superseded', 'protected'].includes(statusRef.current),
    });
    if (action === 'wait') return;
    pendingBunnyRef.current = null;
    if (action === 'cancel') return;
    restoringBunnyRef.current = pending;
    if (action === 'replace') reloadSessionRef.current?.(pending.sessionId);
    else reloadActiveEmbedRef.current?.();
  }, [isExamLocked]);

  const queueBunnyRecovery = useCallback((expired: boolean, playing: boolean, time: number) => {
    const sessionId = activeSessionIdRef.current;
    if (!sessionId || providerRef.current !== 'bunny-hls' || securitySuspendedRef.current || isExamLocked) return false;
    if (pendingBunnyRef.current?.sessionId === sessionId) {
      pendingBunnyRef.current.expired ||= expired;
      return true;
    }
    if (expired && embedSessionRefreshCountRef.current >= 1) return false;
    if (expired) embedSessionRefreshCountRef.current++;
    pendingBunnyRef.current = { sessionId, expired, playing, time, rate: playbackRateRef.current };
    setIsBuffering(true);
    continueBunnyRecovery();
    return true;
  }, [continueBunnyRecovery, isExamLocked]);

  useEffect(() => {
    window.addEventListener('online', continueBunnyRecovery);
    document.addEventListener('visibilitychange', continueBunnyRecovery);
    window.addEventListener('pageshow', continueBunnyRecovery);
    return () => {
      window.removeEventListener('online', continueBunnyRecovery);
      document.removeEventListener('visibilitychange', continueBunnyRecovery);
      window.removeEventListener('pageshow', continueBunnyRecovery);
    };
  }, [continueBunnyRecovery]);

  const scheduleBunnyPlaybackRecovery = useCallback(() => {
    if (bunnyRecoveryTimerRef.current) return true;
    if (!canRetryBunnyPlayback(providerRef.current, bunnyRecoveryAttemptsRef.current)) {
      return false;
    }

    bunnyRecoveryAttemptsRef.current += 1;
    bunnyRecoveryResumeTimeRef.current = videoResumeRef.current?.startAt ? 0 : currentTimeRef.current;
    recoveryPlaybackRateRef.current = playbackRateRef.current;
    bunnyReadyAtRef.current = 0;
    embedReadinessWatchdogRef.current?.cancel();
    embedReadinessWatchdogRef.current = null;

    const failedIframe = iframeRef.current;
    iframeRef.current = null;
    domShieldsCleanupRef.current?.();
    domShieldsCleanupRef.current = null;
    if (failedIframe) {
      failedIframe.removeAttribute('src');
      failedIframe.src = 'about:blank';
      failedIframe.remove();
    }

    setErrorMessage('');
    accrueTrackedPlaybackRef.current();
    isPlayingRef.current = false;
    setIsPlaying(false);
    setIsBuffering(true);
    setStatus('loading');

    const retryDelayMs = bunnyRecoveryAttemptsRef.current * 750;
    bunnyRecoveryTimerRef.current = setTimeout(() => {
      bunnyRecoveryTimerRef.current = null;
      reloadActiveEmbedRef.current?.();
    }, retryDelayMs);
    return true;
  }, []);

  const loadActiveEmbed = useCallback(async (sessionId: string, signal: AbortSignal) => {
    if (isLocalPreview) {
      if (signal.aborted || securitySuspendedRef.current) return;
      mountVideoEmbed(sessionId);
      return;
    }
    try {
      await videoSessionService.authorizePlayback(sessionId, signal);
    } catch (error) {
      if (!signal.aborted && sessionId === activeSessionIdRef.current) {
        const statusCode = (error as { response?: { status?: number } }).response?.status;
        const resume = restoringBunnyRef.current;
        if (statusCode === 410 && resume && queueBunnyRecovery(true, resume.playing, resume.time)) return;
        if (statusCode === 409) { setStatus('superseded'); return; }
        setStatus('error');
        setErrorMessage('تعذر تجهيز إذن المشاهدة. تحقق من الاتصال ثم حاول مرة أخرى.');
      }
      return;
    }
    if (signal.aborted || sessionId !== activeSessionIdRef.current || securitySuspendedRef.current) return;
    embedReadinessWatchdogRef.current?.cancel();
    embedReadinessWatchdogRef.current = null;
    if (providerRef.current === 'youtube') {
      youtubeStartupRecoveryRef.current ??= createYouTubeStartupRecovery({
        schedule: (callback, delayMs) => window.setTimeout(callback, delayMs),
        cancelScheduled: (handle) => window.clearTimeout(handle),
        onTimeout: () => {
          if (sessionId !== activeSessionIdRef.current) return;
          recoverYouTubeStartup({
            phase: 'bootstrap_timeout', elapsedMs: YOUTUBE_BOOTSTRAP_DEADLINE_MS,
            online: navigator.onLine, visibility: document.visibilityState === 'hidden' ? 'hidden' : 'visible',
          });
        },
      });
      if (!youtubeStartupRecoveryRef.current.startAttempt()) return;
      mountVideoEmbed(sessionId);
      return;
    }
    // HLS owns its media deadlines; it cannot answer Player.js bridge probes.
    if (providerRef.current !== 'bunny') {
      mountVideoEmbed(sessionId);
      return;
    }
    const watchdog = createBunnyBridgeReadinessWatchdog({
      schedule: (callback, delayMs) => window.setTimeout(callback, delayMs),
      cancelScheduled: (handle) => window.clearTimeout(handle),
      retryBridgeInPlace: ({ source }) => {
        const embedWindow = iframeRef.current?.contentWindow;
        if (!embedWindow) return false;
        embedWindow.postMessage({ type: 'retryBridge', bridgeSource: source }, window.location.origin);
        return true;
      },
      recoverEmbed: () => {
        if (securitySuspendedRef.current) return;
        const sessionId = activeSessionIdRef.current;
        if (sessionId) {
          void videoSessionService.reportClientEvent(sessionId, {
            provider: 'bunny',
            event: 'bridge-timeout',
            phase: 'readiness_deadline',
            statusCode: 0,
          }).catch(() => {
            // Recovery must continue even when diagnostic delivery fails.
          });
        }
        if (scheduleBunnyPlaybackRecovery()) return;
        setStatus('error');
        setErrorMessage('تعذر تحميل مشغل الفيديو بعد عدة محاولات. تحقق من الاتصال ثم اضغط «حاول مرة أخرى».');
      },
    });
    embedReadinessWatchdogRef.current = watchdog;
    watchdog.start();
    mountVideoEmbed(sessionId);
  }, [isLocalPreview, mountVideoEmbed, queueBunnyRecovery, recoverYouTubeStartup, scheduleBunnyPlaybackRecovery]);

  useEffect(() => () => {
    youtubeStartupRecoveryRef.current?.cancel();
    embedReadinessWatchdogRef.current?.cancel();
    embedReadinessWatchdogRef.current = null;
    if (bunnyRecoveryTimerRef.current) clearTimeout(bunnyRecoveryTimerRef.current);
  }, [lessonVideoId]);

  useEffect(() => {
    let suspendedSessionId: string | null = null;
    const suspendStartup = (event: PageTransitionEvent) => {
      suspendedSessionId = event.persisted ? activeSessionIdRef.current : null;
      if (event.persisted) youtubeStartupRecoveryRef.current?.suspend();
      else youtubeStartupRecoveryRef.current?.cancel();
    };
    const resumeStartup = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const sessionExpired = sessionExpiresAtRef.current > 0 && sessionExpiresAtRef.current <= Date.now();
      if (suspendedSessionId && suspendedSessionId === activeSessionIdRef.current
        && !securitySuspendedRef.current && !sessionExpired) {
        youtubeStartupRecoveryRef.current?.resume();
      } else {
        youtubeStartupRecoveryRef.current?.cancel();
      }
      suspendedSessionId = null;
    };
    window.addEventListener('pagehide', suspendStartup);
    window.addEventListener('pageshow', resumeStartup);
    return () => {
      window.removeEventListener('pagehide', suspendStartup);
      window.removeEventListener('pageshow', resumeStartup);
    };
  }, []);

  const formatTime = formatPlayerTime;

  const sendCommand = useCallback((type: string, data?: Record<string, unknown>) => {
    if (securitySuspendedRef.current) return;
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage({ type, ...data }, window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!youtubeQualityEnabled) return;
    const touchQuery = window.matchMedia('(any-pointer: coarse)');
    const syncTouchControls = () => setTouchQualityControls(touchQuery.matches);
    syncTouchControls();
    touchQuery.addEventListener('change', syncTouchControls);
    return () => touchQuery.removeEventListener('change', syncTouchControls);
  }, [youtubeQualityEnabled]);

  useEffect(() => {
    if (!youtubeQualityEnabled || nativeQualityMenuOpen) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onFrameFocus = () => {
      clearTimeout(timer);
      // A direct mobile Play tap must finish before quality entry is enabled.
      if (!qualityPreviewStartedRef.current) return;
      // Keep the trusted pointerdown/up on the same native target.
      timer = setTimeout(() => {
        if (!document.hasFocus()) return;
        if (document.activeElement !== iframeRef.current) return;
        // This is our same-origin shadow host, not YouTube's cross-origin DOM.
        if (iframeRef.current?.contentDocument?.activeElement?.id !== 'shell') return;
        sendCommand('openNativeQualityMenu');
      }, 250);
    };
    window.addEventListener('blur', onFrameFocus);
    return () => { window.removeEventListener('blur', onFrameFocus); clearTimeout(timer); };
  }, [youtubeQualityEnabled, nativeQualityMenuOpen, sendCommand]);

  useEffect(() => {
    const surface = containerRef.current;
    if (!youtubeQualityEnabled || status !== 'ready' || !surface) return;
    if (iframeRef.current) fitQualityPreview(iframeRef.current, surface);
    const observer = new ResizeObserver(() => {
      if (iframeRef.current) fitQualityPreview(iframeRef.current, surface);
    });
    observer.observe(surface);
    return () => observer.disconnect();
  }, [fitQualityPreview, youtubeQualityEnabled, status]);

  useEffect(() => {
    if (!youtubeQualityEnabled || status !== 'ready') return;
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'playerShadows', visible: qualityShadowsVisible }, window.location.origin,
    );
  }, [youtubeQualityEnabled, status, qualityShadowsVisible]);

  useEffect(() => {
    if (!isLocalPreview || status !== 'loading') return;
    const timer = setTimeout(() => {
      setStatus('error');
      setErrorMessage('تحميل الفيديو اتأخر. اضغط إعادة المحاولة لتشغيل التجربة من جديد.');
    }, 30000);
    return () => clearTimeout(timer);
  }, [isLocalPreview, status]);

  const cancelRecoveryForInspection = useCallback(() => {
    youtubeStartupRecoveryRef.current?.cancel();
    embedReadinessWatchdogRef.current?.cancel();
    embedReadinessWatchdogRef.current = null;
    for (const timer of [playFallbackTimeoutRef, bunnyRecoveryTimerRef, progressRetryTimerRef]) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    }
    if (trackingInterval.current) clearInterval(trackingInterval.current);
    trackingInterval.current = null;
  }, []);

  const removeInspectedVideoSurface = useCallback(() => {
    domShieldsCleanupRef.current?.();
    domShieldsCleanupRef.current = null;
    const playerIframe = iframeRef.current;
    iframeRef.current = null;
    if (playerIframe) {
      playerIframe.removeAttribute('src');
      playerIframe.src = 'about:blank';
      playerIframe.remove();
    }
    containerRef.current?.replaceChildren();
  }, []);

  const suspendPlaybackForInspection = useCallback(() => {
    if (securitySuspendedRef.current) return;
    inspectionResumeRef.current = {
      time: currentTimeRef.current, rate: playbackRateRef.current, trackingEnabled: trackingEnabledRef.current,
    };
    accrueTrackedPlaybackRef.current();
    void flushTrackedProgressRef.current({ drain: true });
    securitySuspendedRef.current = true;
    cancelRecoveryForInspection();
    removeInspectedVideoSurface();
    trackingEnabledRef.current = false;
    isPlayingRef.current = false;
    setIsPlaying(false);
    setIsBuffering(false);
    setShowControls(true);
    setNativeQualityMenuOpen(false);
    showPersistentPlayerShadows();
    setStatus('protected');
    setErrorMessage('أغلق أدوات المطوّر، ثم اضغط «متابعة المشاهدة» للرجوع إلى نفس موضع الفيديو.');
  }, [cancelRecoveryForInspection, removeInspectedVideoSurface, showPersistentPlayerShadows]);

  useEffect(() => installVideoInspectionGuard(window, suspendPlaybackForInspection), [suspendPlaybackForInspection]);

  // ── PostMessage listener ──
  // Receives events from the embedded video page
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      const msg = event.data;
      if (!msg || msg.source !== 'video-embed') return;
      if (securitySuspendedRef.current && msg.type !== 'securityViolation') return;

      switch (msg.type) {
        case 'nativeQualityMenu':
          if (youtubeQualityEnabled) {
            setNativeQualityMenuOpen(msg.data?.open === true);
            if (msg.data?.open === false) {
              // Reset frame focus so the next trusted gear click fires blur again.
              if (!document.activeElement?.closest('[data-quality-controls-dock]')) {
                containerRef.current?.parentElement?.focus({ preventScroll: true });
              }
              handlePlayerInteraction();
            }
          }
          break;
        case 'nativeQualityChanged':
          if (youtubeQualityEnabled && typeof msg.data?.quality === 'string') setNativeQuality(msg.data.quality);
          break;
        case 'bootstrapError': {
          const statusCode = Number(msg.data?.status) || 0;
          if (providerRef.current === 'youtube' && !isLocalPreview) {
            if (statusCode !== 403 && recoverYouTubeStartup({ phase: 'bootstrap_timeout', code: statusCode })) break;
            youtubeStartupRecoveryRef.current?.cancel();
            setStatus('error');
            setErrorMessage('تعذر التحقق من جلسة المشاهدة. أعد المحاولة.');
            break;
          }
          if (statusCode !== 403 && embedSessionRefreshCountRef.current < 1) {
            embedSessionRefreshCountRef.current += 1;
            reloadActiveEmbedRef.current?.();
          } else {
            setStatus('error');
            setErrorMessage('تعذر التحقق من جلسة المشاهدة. أعد المحاولة.');
          }
          break;
        }
        case 'renewSourceRequired': {
          if (isLocalHlsPreview) {
            void fetch(`${localHlsPreviewEndpoint}?info=1`, { cache: 'no-store' })
              .then(async response => {
                if (!response.ok) throw new Error('Preview source unavailable');
                const metadata = await response.json();
                sendCommand('renewSource', {
                  source: metadata.source ?? '/api/dev/youtube-hls?s=11111111-1111-4111-8111-111111111111&playlist=master',
                  serverNowMs: metadata.serverNowMs,
                  sessionExpiresAtMs: metadata.expiresAt,
                  signedSourceExpiresAtMs: metadata.expiresAt,
                });
              })
              .catch(() => sendCommand('sourceRenewalFailed', { status: 503 }));
            break;
          }
          const sessionId = activeSessionIdRef.current;
          const playerWindow = iframeRef.current?.contentWindow;
          if (!sessionId || !playerWindow || !usesRenewableHlsSource(providerRef.current)
            || sourceRenewalInFlightRef.current === playerWindow) break;
          sourceRenewalInFlightRef.current = playerWindow;
          void videoSessionService.renewPlaybackSource(sessionId, msg.data?.native === true)
            .then(response => {
              if (sessionId !== activeSessionIdRef.current || playerWindow !== iframeRef.current?.contentWindow) return;
              sendCommand('renewSource', { ...response.data.data });
            })
            .catch((error: unknown) => {
              if (sessionId !== activeSessionIdRef.current || playerWindow !== iframeRef.current?.contentWindow) return;
              const status = (error as { response?: { status?: number } }).response?.status ?? 0;
              sendCommand('sourceRenewalFailed', { status });
            })
            .finally(() => {
              if (sourceRenewalInFlightRef.current === playerWindow) sourceRenewalInFlightRef.current = null;
            });
          break;
        }
        case 'playerInteraction':
          handlePlayerInteraction();
          break;
        case 'securityViolation':
          suspendPlaybackForInspection();
          break;
        case 'providerLoaded': {
          const loadedProvider = String(msg.data?.provider || '').toLowerCase();
          if (loadedProvider === 'bunny') {
            // Treat iframe load only as a watchdog signal. A browser-generated
            // network error document can also fire load, so keep the platform
            // loader covering the nested frame until Bunny proves that its
            // media-clock bridge is ready.
            embedReadinessWatchdogRef.current?.markSurfaceLoaded();
            providerRef.current = loadedProvider;
            serverCanResolveDurationRef.current = true;
            setProvider(loadedProvider);
          } else if (usesRenewableHlsSource(loadedProvider)) {
            providerRef.current = loadedProvider;
            serverCanResolveDurationRef.current = loadedProvider === 'bunny-hls';
            setProvider(loadedProvider);
          }
          break;
        }
        case 'ready':
          youtubeStartupRecoveryRef.current?.markReady();
          embedSessionRefreshCountRef.current = 0;
          embedReadinessWatchdogRef.current?.markReady();
          embedReadinessWatchdogRef.current = null;
          consumeActiveSession();
          setStatus('ready');
          applyStableDuration(msg.data.duration);
          setVolume(msg.data.volume ?? 100);
          setIsMuted(msg.data.isMuted ?? false);
          const embedProvider = (msg.data.provider || 'youtube').toLowerCase();
          providerRef.current = embedProvider;
          serverCanResolveDurationRef.current = embedProvider === 'bunny' || embedProvider === 'bunny-hls';
          bunnyReadyAtRef.current = ['bunny', 'bunny-hls'].includes(embedProvider) ? Date.now() : 0;
          setProvider(embedProvider);
          setNativeProviderSurfaceLoaded(embedProvider === 'bunny');
          showPersistentPlayerShadows();

          const restoring = restoringBunnyRef.current;
          restoringBunnyRef.current = null;
          if (restoring && embedProvider === 'bunny-hls' && !inspectionResumeRef.current) {
            if (restoring.time > 0) sendCommand('seekTo', { time: restoring.time });
            sendCommand('setPlaybackRate', { rate: restoring.rate });
            if (restoring.playing) sendCommand('play');
            setIsBuffering(false);
            setShowControls(true);
            break;
          }
          const resumeAt = videoResumeRef.current?.startAt ?? 0;
          if (resumeAt > 0 && !inspectionResumeRef.current && !bunnyRecoveryResumeTimeRef.current) {
            currentTimeRef.current = resumeAt;
            lastReportedMediaTimeRef.current = resumeAt;
            setCurrentTime(resumeAt);
            setProgress(durationRef.current > 0 ? Math.min(100, resumeAt / durationRef.current * 100) : 0);
            if (embedProvider !== 'youtube') sendCommand('seekTo', { time: resumeAt });
            setIsBuffering(false);
            setShowControls(true);
            break;
          }

          if (embedProvider === 'bunny' || usesRenewableHlsSource(embedProvider)) {
            const resumeTime = bunnyRecoveryResumeTimeRef.current;
            if (resumeTime > 0) {
              iframeRef.current?.contentWindow?.postMessage(
                { type: 'seekTo', time: resumeTime },
                window.location.origin,
              );
              iframeRef.current?.contentWindow?.postMessage(
                { type: 'setPlaybackRate', rate: recoveryPlaybackRateRef.current },
                window.location.origin,
              );
              iframeRef.current?.contentWindow?.postMessage(
                { type: 'play' },
                window.location.origin,
              );
              bunnyRecoveryResumeTimeRef.current = 0;
            }
          }
          const inspectionResume = inspectionResumeRef.current;
          if (inspectionResume) {
            inspectionResumeRef.current = null;
            sendCommand('seekTo', { time: inspectionResume.time, seconds: inspectionResume.time });
            sendCommand('setPlaybackRate', { rate: inspectionResume.rate });
            sendCommand('play');
          }
          if (embedProvider === 'bunny') {
            setIsBuffering(false);
            setShowControls(false);
          } else {
            setIsBuffering(true);
            // Browsers may reject autoplay. Stop covering the provider after a
            // bounded wait so the explicit play affordance remains reachable.
            if (playFallbackTimeoutRef.current) clearTimeout(playFallbackTimeoutRef.current);
            playFallbackTimeoutRef.current = setTimeout(() => {
              setIsBuffering(false);
              playFallbackTimeoutRef.current = null;
            }, 5000);
          }

          // Debug: Log VK player available methods
          if (msg.data.vkMethods) {
            devConsole.log('[SecureVideoPlayer] VK Player methods:', msg.data.vkMethods);
          }
          break;
        case 'qualityLevels': {
          const levels = Array.isArray(msg.data?.levels)
            ? msg.data.levels.filter((level: VideoQualityLevel) => level && typeof level.id === 'string' && typeof level.label === 'string')
            : [];
          setQualityLevels(levels);
          setCurrentQuality(typeof msg.data?.currentQuality === 'string' ? msg.data.currentQuality : 'auto');
          break;
        }
        case 'stateChange':
          if (youtubeQualityEnabled && msg.data.state === 0) {
            qualityPreviewStartedRef.current = false;
            setQualityPreviewStarted(false);
          }
          if (msg.data.isPlaying) {
            videoResumeRef.current?.beginPlayback();
            if (youtubeQualityEnabled && !qualityPreviewStartedRef.current) {
              qualityPreviewStartedRef.current = true;
              setQualityPreviewStarted(true);
              // A native Play tap must not consume the next gear's focus transition.
              if (!document.activeElement?.closest('[data-quality-controls-dock]')) {
                containerRef.current?.parentElement?.focus({ preventScroll: true });
              }
            }
            isPlayingRef.current = true;
            consecutiveAdvancingMediaSamplesRef.current = 0;
            setIsPlaying(true);
            hasEndedRef.current = false;
            if (playFallbackTimeoutRef.current) {
              clearTimeout(playFallbackTimeoutRef.current);
              playFallbackTimeoutRef.current = null;
            }
            setShowControls(false);
            setIsBuffering(false);
            showTimedPlayerShadows();
          } else {
            accrueTrackedPlaybackRef.current();
            isPlayingRef.current = false;
            setIsPlaying(false);
            if ((msg.data.state === 0 || msg.data.state === 'ended') && !hasEndedRef.current) {
              hasEndedRef.current = true;
              videoResumeRef.current?.finish();
              const endingSessionId = activeSessionIdRef.current;
              void flushTrackedProgressRef.current({ keepalive: true, drain: true }).then(() => {
                if (endingSessionId && isCurrentVideoSession(endingSessionId, activeSessionIdRef.current)) {
                  notifyEndedRef.current();
                }
              });
            } else {
              if (msg.data.state === 2 && typeof msg.data.currentTime === 'number') {
                videoResumeRef.current?.recordPosition(msg.data.currentTime);
              }
              videoResumeRef.current?.save();
            }
            // Check for actual buffering statuses (like YT state === 3 or VK string states)
            if (msg.data.state === 3 || msg.data.state === 'buffering') {
              setIsBuffering(true);
            } else {
              setIsBuffering(false);
              showPersistentPlayerShadows();
            }
          }
          break;
        case 'autoplayBlocked':
          if (playFallbackTimeoutRef.current) {
            clearTimeout(playFallbackTimeoutRef.current);
            playFallbackTimeoutRef.current = null;
          }
          isPlayingRef.current = false;
          setIsPlaying(false);
          setIsBuffering(false);
          setShowControls(true);
          showPersistentPlayerShadows();
          break;
        case 'timeUpdate':
          if (videoResumeRef.current?.startAt && !isPlayingRef.current) break;
          // Prevent rubber-banding: ignore stale time updates for 1.2 seconds after seeking
          if (Date.now() - lastSeekCommandAtRef.current < 1200) {
            break;
          }
          if (msg.data.currentTime !== undefined) {
            const reportedCurrentTime = Number(msg.data.currentTime);
            if (Number.isFinite(reportedCurrentTime)) {
              const nextMediaTime = Math.max(0, reportedCurrentTime);
              if (nextMediaTime > lastReportedMediaTimeRef.current + 0.01) {
                lastMediaProgressAtRef.current = Date.now();
                consecutiveAdvancingMediaSamplesRef.current += 1;
                // A native Bunny Play tap can happen before Player.js installs
                // its play listener on older WebViews. Two advancing media-clock
                // samples are stronger evidence than that missed event and let
                // tracking recover without crediting a single seek operation.
                if (
                  (providerRef.current === 'bunny' || providerRef.current === 'bunny-hls')
                  && !isPlayingRef.current
                  && consecutiveAdvancingMediaSamplesRef.current >= 2
                  && Date.now() - lastSeekCommandAtRef.current >= 1200
                ) {
                  isPlayingRef.current = true;
                  setIsPlaying(true);
                }
              } else if (nextMediaTime < lastReportedMediaTimeRef.current - 0.5) {
                consecutiveAdvancingMediaSamplesRef.current = 0;
              }
              lastReportedMediaTimeRef.current = nextMediaTime;
              currentTimeRef.current = nextMediaTime;
              if (isPlayingRef.current) {
                videoResumeRef.current?.beginPlayback();
                videoResumeRef.current?.recordPosition(nextMediaTime);
              }
            }
            const reportedPlaybackRate = Number(msg.data.playbackRate);
            if (isSupportedVideoPlaybackRate(reportedPlaybackRate)) {
              if (reportedPlaybackRate !== playbackRateRef.current) {
                accrueTrackedPlaybackRef.current();
                void flushTrackedProgressRef.current();
              }
              playbackRateRef.current = reportedPlaybackRate;
            }
            if (
              (providerRef.current === 'bunny' || providerRef.current === 'bunny-hls')
              && isBunnyPlaybackStable(bunnyReadyAtRef.current, Date.now())
            ) {
              bunnyRecoveryAttemptsRef.current = 0;
            }
            const now = Date.now();
            if (now - lastRenderedTimeUpdateAtRef.current < 900) {
              break;
            }
            lastRenderedTimeUpdateAtRef.current = now;
            // Since time is confidently updating past the deadzone, we're definitely not buffering anymore!
            setIsBuffering(false);
            
            setCurrentTime(msg.data.currentTime);
            const stableDuration = applyStableDuration(msg.data.duration);
            if (stableDuration > 0) {
              setProgress((msg.data.currentTime / stableDuration) * 100);
            }
            if (typeof msg.data.volume === 'number') setVolume(msg.data.volume);
            if (typeof msg.data.isMuted === 'boolean') setIsMuted(msg.data.isMuted);
            if (onWatchProgressRef.current) {
              onWatchProgressRef.current(msg.data.currentTime);
            }
          }
          break;
        case 'playbackRateChange': {
          const nextPlaybackRate = Number(msg.data?.playbackRate);
          if (isSupportedVideoPlaybackRate(nextPlaybackRate) && nextPlaybackRate !== playbackRateRef.current) {
            accrueTrackedPlaybackRef.current();
            void flushTrackedProgressRef.current();
            playbackRateRef.current = nextPlaybackRate;
          }
          break;
        }
        case 'buffering': {
          const sessionId = activeSessionIdRef.current;
          const { phase, elapsedMs, online } = msg.data ?? {};
          if (!sessionId || providerRef.current !== 'bunny-hls' || !Number.isInteger(elapsedMs)
            || elapsedMs <= 0 || elapsedMs > 120000 || !['direct', 'relay', 'fallback'].includes(phase)) break;
          void videoSessionService.reportClientEvent(sessionId, {
            provider: 'bunny-hls', event: 'buffering', phase, statusCode: 0,
            elapsedMs, online, visibility: 'visible',
          }).catch(() => devConsole.warn('Buffering diagnostic unavailable'));
          break;
        }
        case 'error':
          embedReadinessWatchdogRef.current?.cancel();
          embedReadinessWatchdogRef.current = null;
          if (msg.data?.provider === 'youtube' && !isLocalPreview
            && recoverYouTubeStartup({ ...msg.data, phase: msg.data.phase || 'provider_error' })) break;
          if (msg.data?.provider === 'bunny-hls' && activeSessionIdRef.current) {
            const phase = String(msg.data?.phase || 'unknown').slice(0, 80);
            const statusCode = Number(msg.data?.code || 0);
            void videoSessionService.reportClientEvent(activeSessionIdRef.current, {
              provider: 'bunny-hls',
              event: 'playback-error',
              phase,
              statusCode: Number.isInteger(statusCode) && statusCode >= 0 && statusCode <= 599 ? statusCode : 0,
              elapsedMs: Number.isInteger(msg.data?.elapsedMs) ? msg.data.elapsedMs : undefined,
              online: typeof msg.data?.online === 'boolean' ? msg.data.online : undefined,
              visibility: msg.data?.visibility === 'hidden' ? 'hidden' : 'visible',
            }).catch(() => {
              // Playback errors must remain visible even if diagnostic delivery fails.
            });
          }
          if (msg.data?.provider === 'bunny-hls') {
            const expired = msg.data.code === 410;
            const offline = msg.data.online === false && msg.data.code === 0;
            const time = Number(msg.data.currentTime) || currentTimeRef.current;
            if ((expired || offline) && queueBunnyRecovery(expired, msg.data.wasPlaying === true, time)) break;
          }
          if (msg.data?.provider !== 'bunny-hls' && usesRenewableHlsSource(String(msg.data?.provider ?? '')) && Number(msg.data?.code) === 410
            && String(msg.data?.phase ?? '').endsWith('source_authorization')) {
            bunnyRecoveryResumeTimeRef.current = currentTimeRef.current;
            recoveryPlaybackRateRef.current = playbackRateRef.current;
            // Only renew an expired owned session. Replaced/revoked sessions must never fight newer playback.
            if ((msg.data?.wasPlaying === true || isPlayingRef.current) && embedSessionRefreshCountRef.current < 1) {
              embedSessionRefreshCountRef.current += 1;
              reloadSessionRef.current?.();
              break;
            }
          }
          if (msg.data?.message === 'Session expired or invalid' && embedSessionRefreshCountRef.current < 1) {
            embedSessionRefreshCountRef.current += 1;
            reloadSessionRef.current?.();
            break;
          }
          if (isBunnyPlaybackError(msg.data?.provider)) {
            providerRef.current = 'bunny';
            serverCanResolveDurationRef.current = true;
            if (scheduleBunnyPlaybackRecovery()) break;
            setStatus('error');
            setErrorMessage('تعذر تشغيل فيديو Bunny بعد عدة محاولات. تحقق من الاتصال ثم اضغط «حاول مرة أخرى».');
            break;
          }
          setStatus('error');
          setErrorMessage(msg.data?.message || 'تعذر تشغيل الفيديو. اضغط «حاول مرة أخرى» للمتابعة.');
          break;
        case 'overlayClick':
          if (statusRef.current === 'ready') {
            const willPlay = !msg.data?.isPlaying; // Or rely on togglePlay state
            sendCommand(willPlay ? 'play' : 'pause');
            if (willPlay) setIsBuffering(true);
          }
          break;
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isLocalPreview, isLocalHlsPreview, localHlsPreviewEndpoint, youtubeQualityEnabled, applyStableDuration, consumeActiveSession, handlePlayerInteraction, queueBunnyRecovery, recoverYouTubeStartup, scheduleBunnyPlaybackRecovery, sendCommand, showPersistentPlayerShadows, showTimedPlayerShadows, suspendPlaybackForInspection]);

  // ── Watch tracking ──
  const [viewTracked, setViewTracked] = useState(false);
  const viewTrackedRef = useRef(false);
  const [learningWatchedSeconds, setLearningWatchedSeconds] = useState(0);
  const learningCompletedRef = useRef(false);
  useEffect(() => { viewTrackedRef.current = viewTracked; }, [viewTracked]);

  const actualWatchedSeconds = useRef(0);
  const serverTrackedSecondsRef = useRef(0);
  const watchCountRef = useRef(0);
  const [displayedWatched, setDisplayedWatched] = useState(0);
  const progressSegmentsRef = useRef<VideoProgressSegment[]>([]);
  const fixedProgressRequestsRef = useRef<SequencedVideoProgressSegment[]>([]);
  const playbackRateRef = useRef(1);
  const progressDrainPromiseRef = useRef<Promise<void> | null>(null);
  const keepaliveProgressRequestedRef = useRef(false);
  const trackingEnabledRef = useRef(true);
  const consumedSessionIdRef = useRef<string | null>(null);
  const nextProgressSequenceRef = useRef(1);
  const activeProgressRequestRef = useRef<ActiveProgressRequest | null>(null);
  const trackingInterval = useRef<NodeJS.Timeout | null>(null);
  const lastTrackingTickAtRef = useRef(0);
  const lastTrackingMediaTimeRef = useRef(0);
  const [thresholdSeconds, setThresholdSeconds] = useState(60);
  const thresholdSecondsRef = useRef(60);

  const capWatchCount = useCallback((current: number, max: number) => {
    return max > 0 ? Math.min(current, max) : current;
  }, []);

  const stopSessionTracking = useCallback((nextStatus: 'error' | 'superseded', message?: string) => {
    hasEndedRef.current = false;
    if (progressRetryTimerRef.current) clearTimeout(progressRetryTimerRef.current);
    progressRetryTimerRef.current = null;
    progressRetryAtRef.current = 0;
    activeProgressRequestRef.current = null;
    progressSegmentsRef.current = [];
    fixedProgressRequestsRef.current = [];
    keepaliveProgressRequestedRef.current = false;
    if (trackingInterval.current) clearInterval(trackingInterval.current);
    sendCommand('pause');
    isPlayingRef.current = false;
    setIsPlaying(false);
    if (message) setErrorMessage(message);
    setStatus(nextStatus);
  }, [sendCommand]);

  const getQueuedMediaSeconds = useCallback(
    () => sumVideoProgressMediaSeconds(progressSegmentsRef.current)
      + sumVideoProgressMediaSeconds(fixedProgressRequestsRef.current),
    [],
  );

  const resolveDisplayedProgress = useCallback((totalSeconds: number, currentCount: number, threshold: number) => {
    const safeThreshold = Math.max(1, threshold);
    return Math.min(safeThreshold, Math.max(0, totalSeconds - (currentCount * safeThreshold)));
  }, []);

  const applyProgressResponse = useCallback((progressResponse: WatchProgressResponse) => {
    const newThreshold = progressResponse.thresholdSeconds || 60;
    thresholdSecondsRef.current = newThreshold;
    setThresholdSeconds(newThreshold);
    const maxCount = progressResponse.maxCount ?? 0;
    const cappedCurrent = capWatchCount(progressResponse.currentCount, maxCount);
    watchCountRef.current = cappedCurrent;
    setWatchInfo(previous => ({
      current: cappedCurrent,
      max: maxCount || previous?.max || 0,
      isLocked: progressResponse.isLocked,
    }));
    const sessionHasRegisteredView = progressResponse.sessionHasRegisteredView
      ?? progressResponse.viewRegistered;
    const learningSeconds = progressResponse.learningWatchedSeconds ?? 0;
    setLearningWatchedSeconds(learningSeconds);
    const progressUserId = useAuthStore.getState().user?.id;
    if (progressUserId) {
      platformQueryClient.invalidateQueries(queryKeys.student.lessons(progressUserId));
      platformQueryClient.invalidateQueries(queryKeys.student.dashboard(progressUserId));
      platformQueryClient.invalidateQueries(['student', 'lesson-progress', progressUserId]);
    }
    if (!learningCompletedRef.current && isVideoLearningComplete({ durationSeconds: durationRef.current, learningWatchedSeconds: learningSeconds })) {
      learningCompletedRef.current = true;
      window.dispatchEvent(new Event('massar:watch-registered'));
    }
    serverTrackedSecondsRef.current = progressResponse.totalTrackedSeconds;
    const refreshedExpiry = Date.parse(progressResponse.sessionExpiresAt);
    if (Number.isFinite(refreshedExpiry)) sessionExpiresAtRef.current = refreshedExpiry;
    actualWatchedSeconds.current = progressResponse.totalTrackedSeconds + getQueuedMediaSeconds();
    setDisplayedWatched(resolveDisplayedProgress(
      actualWatchedSeconds.current,
      cappedCurrent,
      newThreshold,
    ));
    if (sessionHasRegisteredView) {
      if (!viewTrackedRef.current) window.dispatchEvent(new Event('massar:watch-registered'));
      setViewTracked(true);
      viewTrackedRef.current = true;
    }
  }, [capWatchCount, getQueuedMediaSeconds, resolveDisplayedProgress]);

  const acknowledgeProgressResponse = useCallback((
    sessionId: string,
    sequence: number,
    progressResponse: WatchProgressResponse,
  ) => {
    if (!isCurrentVideoSession(sessionId, activeSessionIdRef.current)) return;
    if (activeProgressRequestRef.current?.sequence !== sequence) return;

    acknowledgeSequencedVideoProgressRequests(
      fixedProgressRequestsRef.current,
      new Set([sequence]),
    );
    activeProgressRequestRef.current = null;
    nextProgressSequenceRef.current = Math.max(nextProgressSequenceRef.current, sequence + 1);
    applyProgressResponse(progressResponse);
  }, [applyProgressResponse]);

  useEffect(() => {
    if (duration > 0) {
      const nextThreshold = resolveWatchThresholdSeconds(
        duration,
        watchThresholdPercentageRef.current,
      );
      thresholdSecondsRef.current = nextThreshold;
      setThresholdSeconds(nextThreshold);
      setDisplayedWatched(resolveDisplayedProgress(
        actualWatchedSeconds.current,
        watchCountRef.current,
        nextThreshold,
      ));
    }
  }, [duration, resolveDisplayedProgress]);

  const appendTrackedPlayback = useCallback((wallSeconds: number, playbackRate: number) => {
    if (
      !trackingEnabledRef.current
      || !Number.isFinite(wallSeconds)
      || wallSeconds <= 0
      || !isSupportedVideoPlaybackRate(playbackRate)
    ) {
      return;
    }

    appendVideoProgressSegment(progressSegmentsRef.current, wallSeconds, playbackRate);

    actualWatchedSeconds.current += wallSeconds * playbackRate;
    setDisplayedWatched(resolveDisplayedProgress(
      actualWatchedSeconds.current,
      watchCountRef.current,
      thresholdSecondsRef.current,
    ));
  }, [resolveDisplayedProgress]);

  const accrueTrackedPlayback = useCallback((now = performance.now()) => {
    const previousTick = lastTrackingTickAtRef.current;
    const mediaDelta = currentTimeRef.current - lastTrackingMediaTimeRef.current;
    lastTrackingMediaTimeRef.current = currentTimeRef.current;
    lastTrackingTickAtRef.current = now;
    if (previousTick <= 0 || !isPlayingRef.current) return;

    const mediaClockIsAdvancing = Date.now() - lastMediaProgressAtRef.current
      <= RECENT_MEDIA_PROGRESS_WINDOW_MS;
    if (!mediaClockIsAdvancing) return;

    const elapsedSeconds = trackedPlaybackTickSeconds(
      Math.max(0, (now - previousTick) / 1000), mediaDelta, playbackRateRef.current,
    );
    appendTrackedPlayback(elapsedSeconds, playbackRateRef.current);
  }, [appendTrackedPlayback]);

  accrueTrackedPlaybackRef.current = accrueTrackedPlayback;

  notifyEndedRef.current = () => {
    const sessionId = activeSessionIdRef.current;
    if (!sessionId || !hasEndedRef.current || endedSessionNotifiedRef.current === sessionId
      || activeProgressRequestRef.current || fixedProgressRequestsRef.current.length > 0
      || progressSegmentsRef.current.length > 0) return;
    endedSessionNotifiedRef.current = sessionId;
    onEndedRef.current?.();
  };

  useEffect(() => () => {
    if (progressRetryTimerRef.current) clearTimeout(progressRetryTimerRef.current);
    progressRetryTimerRef.current = null;
    progressRetryAtRef.current = 0;
    const sessionId = activeSessionIdRef.current;
    if (sessionId) clearVideoPlaybackCookies(sessionId);
  }, [lessonVideoId]);

  const flushTrackedProgress = useCallback((options: ProgressFlushOptions = {}): Promise<void> => {
    if (!trackingEnabledRef.current) return Promise.resolve();
    if (Date.now() < progressRetryAtRef.current) return Promise.resolve();

    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return Promise.resolve();

    const totalDurationSeconds = resolveProgressReportDurationSeconds(
      durationRef.current,
      serverCanResolveDurationRef.current,
    );
    if (totalDurationSeconds === null) return Promise.resolve();

    if (options.keepalive) keepaliveProgressRequestedRef.current = true;

    const pageExitDrain = pageExitProgressPromiseRef.current;
    if (pageExitDrain) {
      if (!options.drain) return pageExitDrain;
      return pageExitDrain.then(() => {
        if (
          isCurrentVideoSession(sessionId, activeSessionIdRef.current)
          && (
            activeProgressRequestRef.current
            || fixedProgressRequestsRef.current.length > 0
            || progressSegmentsRef.current.length > 0
          )
        ) {
          return flushTrackedProgressRef.current({ keepalive: options.keepalive, drain: true });
        }
      });
    }

    const existingDrain = progressDrainPromiseRef.current;
    if (existingDrain) {
      if (!options.drain) return existingDrain;
      return existingDrain.then(() => {
        if (
          isCurrentVideoSession(sessionId, activeSessionIdRef.current)
          && (
            activeProgressRequestRef.current
            || fixedProgressRequestsRef.current.length > 0
            || progressSegmentsRef.current.length > 0
          )
        ) {
          return flushTrackedProgressRef.current({ keepalive: options.keepalive, drain: true });
        }
      });
    }

    const drain = (async () => {
      while (
        trackingEnabledRef.current
        && isCurrentVideoSession(sessionId, activeSessionIdRef.current)
        && !pageExitProgressPromiseRef.current
      ) {
        if (!activeProgressRequestRef.current) {
          if (fixedProgressRequestsRef.current.length === 0) {
            nextProgressSequenceRef.current = materializeVideoProgressRequests(
              progressSegmentsRef.current,
              fixedProgressRequestsRef.current,
              nextProgressSequenceRef.current,
              TRACKING_FLUSH_INTERVAL_SECONDS,
              1,
            );
          }

          const firstRequest = fixedProgressRequestsRef.current[0];
          if (!firstRequest) break;
          activeProgressRequestRef.current = firstRequest;
        }

        const progressRequest = activeProgressRequestRef.current;
        try {
          let res;
          for (let attempt = 1; attempt <= TRACKING_RETRY_MAX_ATTEMPTS; attempt += 1) {
            try {
              res = await videoSessionService.trackProgress({
                lessonVideoId,
                sessionId,
                progressSequence: progressRequest.sequence,
                secondsWatched: progressRequest.seconds,
                playbackRate: progressRequest.playbackRate,
                totalDurationSeconds,
              }, { keepalive: keepaliveProgressRequestedRef.current });
              break;
            } catch (error) {
              const status = (error as { response?: { status?: number } }).response?.status;
              if ((status !== undefined && status < 500) || status === 503 || attempt === TRACKING_RETRY_MAX_ATTEMPTS) {
                throw error;
              }
              await new Promise<void>((resolve) => window.setTimeout(resolve, attempt * 250));
              if (
                pageExitProgressPromiseRef.current
                || activeProgressRequestRef.current?.sequence !== progressRequest.sequence
              ) {
                return;
              }
            }
          }
          if (!res) break;
          acknowledgeProgressResponse(sessionId, progressRequest.sequence, res.data.data);
        } catch (err) {
          if (securitySuspendedRef.current || !isCurrentVideoSession(sessionId, activeSessionIdRef.current)) return;
          const retryDelay = videoProgressRetryDelayMs(err, Date.now());
          if (retryDelay > 0) {
            progressRetryAtRef.current = Date.now() + retryDelay;
            if (progressRetryTimerRef.current) clearTimeout(progressRetryTimerRef.current);
            progressRetryTimerRef.current = setTimeout(() => {
              progressRetryTimerRef.current = null;
              if (isCurrentVideoSession(sessionId, activeSessionIdRef.current)) {
                void flushTrackedProgressRef.current({ drain: true });
              }
            }, retryDelay);
          }
          const apiError = err as { response?: { data?: { errors?: string[] } } };
          const errors = apiError.response?.data?.errors ?? [];
          if (errors.includes('SESSION_SUPERSEDED')) {
            stopSessionTracking('superseded');
          } else if (errors.includes('SESSION_EXPIRED')
            && queueBunnyRecovery(true, isPlayingRef.current, currentTimeRef.current)) {
            return;
          } else if (errors.includes('SESSION_EXPIRED') || errors.includes('SESSION_INVALID')) {
            stopSessionTracking('error', 'انتهت جلسة تشغيل الفيديو. أعد تحميل الفيديو للمتابعة.');
          } else if (errors.includes('DURATION_REQUIRED')) {
            activeProgressRequestRef.current = null;
          }
          devConsole.error('Failed to sync progress:', err);
          break;
        }
      }
    })();

    progressDrainPromiseRef.current = drain;
    const releaseDrain = () => {
      if (progressDrainPromiseRef.current === drain) {
        progressDrainPromiseRef.current = null;
      }
      if (
        !activeProgressRequestRef.current
        && fixedProgressRequestsRef.current.length === 0
        && progressSegmentsRef.current.length === 0
      ) {
        keepaliveProgressRequestedRef.current = false;
        notifyEndedRef.current();
      }
    };
    void drain.then(releaseDrain, releaseDrain);
    return drain;
  }, [acknowledgeProgressResponse, lessonVideoId, queueBunnyRecovery, stopSessionTracking]);

  flushTrackedProgressRef.current = flushTrackedProgress;

  const flushProgressForPageExit = useCallback((): Promise<void> => {
    if (!trackingEnabledRef.current) return Promise.resolve();
    if (Date.now() < progressRetryAtRef.current) return Promise.resolve();

    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return Promise.resolve();

    const existingBatch = pageExitProgressPromiseRef.current;
    if (existingBatch) return existingBatch;

    accrueTrackedPlaybackRef.current();
    const totalDurationSeconds = resolveProgressReportDurationSeconds(
      durationRef.current,
      serverCanResolveDurationRef.current,
    );
    if (totalDurationSeconds === null) return Promise.resolve();

    nextProgressSequenceRef.current = materializeVideoProgressRequests(
      progressSegmentsRef.current,
      fixedProgressRequestsRef.current,
      nextProgressSequenceRef.current,
      TRACKING_FLUSH_INTERVAL_SECONDS,
      TRACKING_BATCH_MAX_SEGMENTS,
    );

    const batchRequests = fixedProgressRequestsRef.current
      .slice(0, TRACKING_BATCH_MAX_SEGMENTS)
      .map((request) => ({ ...request }));
    if (batchRequests.length === 0) return Promise.resolve();

    keepaliveProgressRequestedRef.current = true;
    const acknowledgedSequences = new Set(batchRequests.map((request) => request.sequence));
    const delivery = videoSessionService.trackProgressBatch({
      lessonVideoId,
      sessionId,
      totalDurationSeconds,
      progressSegments: batchRequests.map((request) => ({
        progressSequence: request.sequence,
        secondsWatched: request.seconds,
        playbackRate: request.playbackRate,
      })),
    }, { keepalive: true });

    const batchPromise = delivery.then((response) => {
      if (!isCurrentVideoSession(sessionId, activeSessionIdRef.current)) return;

      acknowledgeSequencedVideoProgressRequests(
        fixedProgressRequestsRef.current,
        acknowledgedSequences,
      );
      if (
        activeProgressRequestRef.current
        && acknowledgedSequences.has(activeProgressRequestRef.current.sequence)
      ) {
        activeProgressRequestRef.current = null;
      }
      applyProgressResponse(response.data.data);
    }).catch((error) => {
      devConsole.error('Failed to sync page-exit progress batch:', error);
    });

    pageExitProgressPromiseRef.current = batchPromise;
    const releaseBatch = () => {
      if (pageExitProgressPromiseRef.current !== batchPromise) return;
      pageExitProgressPromiseRef.current = null;
      if (
        typeof document !== 'undefined'
        && document.visibilityState !== 'hidden'
        && isCurrentVideoSession(sessionId, activeSessionIdRef.current)
        && (
          activeProgressRequestRef.current
          || fixedProgressRequestsRef.current.length > 0
          || progressSegmentsRef.current.length > 0
        )
      ) {
        void flushTrackedProgressRef.current();
      }
    };
    void batchPromise.then(releaseBatch, releaseBatch);
    return batchPromise;
  }, [applyProgressResponse, lessonVideoId]);

  useEffect(() => {
    if (status !== 'ready' || !trackingEnabledRef.current) return;

    if (trackingInterval.current) clearInterval(trackingInterval.current);
    lastTrackingTickAtRef.current = performance.now();

    trackingInterval.current = setInterval(() => {
      accrueTrackedPlayback();
      const targetSeconds = (watchCountRef.current + 1) * thresholdSecondsRef.current;
      const queuedWallSeconds = sumVideoProgressWallSeconds(progressSegmentsRef.current)
        + sumVideoProgressWallSeconds(fixedProgressRequestsRef.current);
      if (
        (!viewTrackedRef.current && actualWatchedSeconds.current >= targetSeconds)
        || queuedWallSeconds >= TRACKING_FLUSH_INTERVAL_SECONDS
      ) {
        void flushTrackedProgress();
      }
    }, 250);

    return () => {
      accrueTrackedPlaybackRef.current();
      if (trackingInterval.current) clearInterval(trackingInterval.current);
      trackingInterval.current = null;
      lastTrackingTickAtRef.current = 0;
    };
  }, [accrueTrackedPlayback, flushTrackedProgress, status]);

  useEffect(() => {
    if (!isPlaying) {
      void flushTrackedProgress();
    }
  }, [flushTrackedProgress, isPlaying]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        videoResumeRef.current?.save();
        void flushProgressForPageExit();
      } else {
        const pendingBatch = pageExitProgressPromiseRef.current;
        if (pendingBatch) {
          void pendingBatch.then(() => flushTrackedProgressRef.current());
        } else {
          void flushTrackedProgressRef.current();
        }
      }
    };

    const handlePageExit = () => {
      videoResumeRef.current?.save();
      void flushProgressForPageExit();
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      lastTrackingTickAtRef.current = performance.now();
      if (
        event.persisted
        && providerRef.current !== 'bunny-hls'
        && sessionExpiresAtRef.current > 0
        && sessionExpiresAtRef.current <= Date.now()
      ) {
        reloadSessionRef.current?.();
        return;
      }

      if (event.persisted) {
        const pendingBatch = pageExitProgressPromiseRef.current;
        if (pendingBatch) {
          void pendingBatch.then(() => flushTrackedProgressRef.current());
        } else {
          void flushTrackedProgressRef.current();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('beforeunload', handlePageExit);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('beforeunload', handlePageExit);
      videoResumeRef.current?.save();
      void flushProgressForPageExit();
    };
  }, [flushProgressForPageExit]);

  const onWatchStatusChangeRef = useRef(onWatchStatusChange);
  useEffect(() => {
    onWatchStatusChangeRef.current = onWatchStatusChange;
  }, [onWatchStatusChange]);

  // Sync internal watch state to the parent via onWatchStatusChange
  useEffect(() => {
    if (onWatchStatusChangeRef.current && watchInfo) {
      onWatchStatusChangeRef.current({
        learningWatchedSeconds,
        durationSeconds: duration,
        current: watchInfo.current,
        max: watchInfo.max,
        isLocked: watchInfo.isLocked,
        viewTracked,
        displayedWatched,
        thresholdSeconds
      });
    }
  }, [watchInfo, viewTracked, displayedWatched, thresholdSeconds, learningWatchedSeconds, duration]);

  const normalizedChapters = React.useMemo(() => {
    if (!chapters || chapters.length === 0) return undefined;
    const timelineDuration = duration > 0
      ? duration
      : Math.max(1, ...chapters.map((chapter) => chapter.endTime));
    return chapters.map(ch => ({
      id: ch.id,
      title: ch.title,
      summaryText: ch.summaryText,
      mindmapImageUrl: ch.mindmapImageUrl,
      startTime: ch.startTime,
      endTime: ch.endTime,
      startPercent: (Math.max(0, ch.startTime) / timelineDuration) * 100,
      endPercent: (Math.min(timelineDuration, ch.endTime) / timelineDuration) * 100
    }));
  }, [chapters, duration]);

  // ── Load video ──
  const loadVideo = async (recoverFromSessionId?: string) => {
    pendingBunnyRef.current = null;
    if (!recoverFromSessionId) restoringBunnyRef.current = null;
    if (bunnyRecoveryVideoIdRef.current !== lessonVideoId) {
      bunnyRecoveryVideoIdRef.current = lessonVideoId;
      bunnyRecoveryAttemptsRef.current = 0;
      embedSessionRefreshCountRef.current = 0;
      restoringBunnyRef.current = null;
      bunnyRecoveryResumeTimeRef.current = 0;
      currentTimeRef.current = 0;
      setCurrentTime(0);
      setProgress(0);
    }
    if (securitySuspendedRef.current) {
      setStatus('protected');
      return;
    }
    if (loadingSessionRef.current) return;
    loadingSessionRef.current = true;
    videoResumeRef.current?.save();
    videoResumeRef.current = null;
    youtubeStartupRecoveryRef.current?.cancel();
    youtubeStartupRecoveryRef.current = null;
    try {
      setStatus('loading');
      durationRef.current = 0;
      stableDurationRef.current = null;
      setDuration(0);
      thresholdSecondsRef.current = 60;
      setThresholdSeconds(60);
      lastReportedMediaTimeRef.current = 0;
      lastMediaProgressAtRef.current = 0;
      consecutiveAdvancingMediaSamplesRef.current = 0;
      lastTrackingTickAtRef.current = 0;
      playbackRateRef.current = 1;
      serverCanResolveDurationRef.current = false;
      isPlayingRef.current = false;
      setIsPlaying(false);

      if (activeSessionIdRef.current) clearVideoPlaybackCookies(activeSessionIdRef.current);
      activeSessionIdRef.current = null;
      if (isLocalPreview) {
        trackingEnabledRef.current = false;
        if (isLocalHlsPreview) {
          providerRef.current = 'youtube-hls';
          setProvider('youtube-hls');
          setQualityLevels([]);
          setCurrentQuality('auto');
        }
        setEmbedRequest({ sessionId: '' });
        return;
      }
      const student = useAuthStore.getState().user;
      const response = await createVideoSessionWithRetry(lessonVideoId, recoverFromSessionId);
      if (securitySuspendedRef.current) return;
      const session = response.data.data;
      trackingEnabledRef.current = !session.isPreview;
      activeSessionIdRef.current = session.sessionId;
      progressRetryAtRef.current = 0;
      if (progressRetryTimerRef.current) clearTimeout(progressRetryTimerRef.current);
      progressRetryTimerRef.current = null;
      const sessionExpiry = Date.parse(session.expiresAt);
      sessionExpiresAtRef.current = Number.isFinite(sessionExpiry) ? sessionExpiry : 0;
      consumedSessionIdRef.current = null;
      nextProgressSequenceRef.current = 1;
      activeProgressRequestRef.current = null;
      progressSegmentsRef.current = [];
      fixedProgressRequestsRef.current = [];
      progressDrainPromiseRef.current = null;
      pageExitProgressPromiseRef.current = null;
      keepaliveProgressRequestedRef.current = false;
      const thresholdPercentage = session.thresholdPercentage || watchThresholdPercentageRef.current;
      watchThresholdPercentageRef.current = thresholdPercentage;
      const knownDurationSeconds = resolveTrackableDurationSeconds(Number(session.durationSeconds));
      const knownThresholdSeconds = knownDurationSeconds === null
        ? 60
        : resolveWatchThresholdSeconds(knownDurationSeconds, thresholdPercentage);
      if (knownDurationSeconds !== null) {
        stableDurationRef.current = knownDurationSeconds;
        durationRef.current = knownDurationSeconds;
        setDuration(knownDurationSeconds);
        thresholdSecondsRef.current = knownThresholdSeconds;
        setThresholdSeconds(knownThresholdSeconds);
      }
      const sessionMaxCount = session.watchInfo.maxCount ?? 0;
      const sessionCurrentCount = capWatchCount(session.watchInfo.currentCount ?? 0, sessionMaxCount);
      watchCountRef.current = sessionCurrentCount;
      setWatchInfo({
        current: sessionCurrentCount,
        max: sessionMaxCount,
        isLocked: session.watchInfo.isLocked
      });
      serverTrackedSecondsRef.current = session.watchInfo.totalTrackedSeconds ?? 0;
      setLearningWatchedSeconds(session.watchInfo.learningWatchedSeconds ?? 0);
      learningCompletedRef.current = isVideoLearningComplete({ durationSeconds: knownDurationSeconds, learningWatchedSeconds: session.watchInfo.learningWatchedSeconds });
      actualWatchedSeconds.current = serverTrackedSecondsRef.current;
      setDisplayedWatched(resolveDisplayedProgress(
        actualWatchedSeconds.current,
        sessionCurrentCount,
        knownThresholdSeconds,
      ));
      setViewTracked(false);
      viewTrackedRef.current = false;

      if (session.watchInfo.isLocked) {
        setStatus('locked');
        return;
      }

      if (securitySuspendedRef.current) {
        setStatus('protected');
        return;
      }

      const providerName = session.provider?.toLowerCase() || 'youtube';
      if (!session.isPreview && student?.roles.includes('Student')
        && student.id === useAuthStore.getState().user?.id
        && ['youtube', 'youtube-hls', 'bunny', 'bunny-hls'].includes(providerName)) {
        videoResumeRef.current = openVideoResume(student.id, lessonVideoId, knownDurationSeconds);
      }
      providerRef.current = providerName;
      serverCanResolveDurationRef.current = providerName === 'bunny' || providerName === 'bunny-hls';
      setProvider(providerName);
      setQualityLevels([]);
      setCurrentQuality('auto');
      setEmbedRequest({ sessionId: session.sessionId, youTubeQualityEnabled: providerName === 'youtube' && session.youTubeQualityEnabled === true });

    } catch (err: any) {
      if (securitySuspendedRef.current) return;
      const errors = err.response?.data?.errors || [];
      if (errors.includes('SESSION_SUPERSEDED')) {
        setStatus('superseded');
        return;
      }
      if (errors.includes('WATCH_LIMIT_REACHED')) {
        setStatus('locked');
        // Use real watchInfo from the error response data (backend includes it even when locked)
        const lockData = err.response?.data?.data?.watchInfo;
        setWatchInfo(prev => ({
          current: capWatchCount(lockData?.currentCount ?? prev?.current ?? 0, lockData?.maxCount ?? prev?.max ?? 0),
          max: lockData?.maxCount ?? prev?.max ?? 0,
          isLocked: true
        }));
        return;
      }
      if (errors.includes('BUNNY_VIDEO_NOT_READY')) {
        providerRef.current = 'bunny';
        serverCanResolveDurationRef.current = true;
        if (scheduleBunnyPlaybackRecovery()) return;
      }
      
      devConsole.error(err);
      setStatus('error');
      const msg = err.response?.data?.message || err.message || 'فشل في تحميل الفيديو';
      setErrorMessage(msg);
      if (onSessionError) onSessionError(msg);
    } finally {
      loadingSessionRef.current = false;
    }
  };

  reloadSessionRef.current = (previousId) => { void loadVideo(previousId); };
  reloadActiveEmbedRef.current = () => {
    if (securitySuspendedRef.current) return;
    const sessionId = activeSessionIdRef.current;
    if (!sessionId) {
      reloadSessionRef.current?.();
      return;
    }
    setStatus('loading');
    setEmbedRequest(previous => ({ ...previous, sessionId }));
  };

  const resumeAfterInspection = () => {
    if (!securitySuspendedRef.current || !inspectionResumeRef.current) return;
    securitySuspendedRef.current = false;
    setErrorMessage('');
    setStatus('loading');
    trackingEnabledRef.current = inspectionResumeRef.current?.trackingEnabled ?? false;
    youtubeStartupRecoveryRef.current = null;
    const sessionExpired = sessionExpiresAtRef.current > 0 && sessionExpiresAtRef.current <= Date.now();
    if (!activeSessionIdRef.current || sessionExpired) {
      void loadVideo();
      return;
    }
    reloadActiveEmbedRef.current?.();
  };

  // Fast session responses can arrive before React commits the loading surface.
  // Mount after commit instead of losing the embed against a null container ref.
  useEffect(() => {
    const abortController = new AbortController();
    if (embedRequest && !isExamLocked && !securitySuspendedRef.current) {
      void loadActiveEmbed(embedRequest.sessionId, abortController.signal);
    }
    return () => abortController.abort();
  }, [embedRequest, isExamLocked, loadActiveEmbed]);

  useEffect(() => {
    if (status === 'idle' && !isExamLocked) void loadVideo();
    // A new video id creates a fresh secured session automatically.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isExamLocked, lessonVideoId, status]);

  // ── Player controls (send commands to iframe via postMessage) ──
  const togglePlay = () => {
    sendCommand(isPlayingRef.current ? 'pause' : 'play');
    if (!isPlayingRef.current) {
      setIsBuffering(true);
    }
  };

  const showSeekFeedback = (direction: SeekDirection) => {
    setSeekFeedback(direction);
    if (seekFeedbackTimerRef.current) clearTimeout(seekFeedbackTimerRef.current);
    seekFeedbackTimerRef.current = setTimeout(() => {
      setSeekFeedback(null);
      seekFeedbackTimerRef.current = null;
    }, 650);
  };

  const seekByDoubleTap = (direction: SeekDirection) => {
    accrueTrackedPlaybackRef.current();
    void flushTrackedProgressRef.current();
    const targetTime = resolveSeekTarget(currentTimeRef.current, durationRef.current, direction);
    lastSeekCommandAtRef.current = Date.now();
    lastTrackingTickAtRef.current = performance.now();
    consecutiveAdvancingMediaSamplesRef.current = 0;
    currentTimeRef.current = targetTime;
    lastReportedMediaTimeRef.current = targetTime;
    sendCommand('seekTo', { time: targetTime });
    setCurrentTime(targetTime);
    if (durationRef.current > 0) setProgress((targetTime / durationRef.current) * 100);
    showSeekFeedback(direction);
  };

  const cancelSingleTapAction = () => {
    if (!singleTapTimerRef.current) return;
    clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = null;
  };

  const queueSingleTapAction = (pointerType: string) => {
    cancelSingleTapAction();
    singleTapTimerRef.current = setTimeout(() => {
      lastSeekTapRef.current = null;
      singleTapTimerRef.current = null;
      if (pointerType === 'mouse') {
        sendCommand(isPlayingRef.current ? 'pause' : 'play');
      }
      handlePlayerInteraction();
    }, DOUBLE_TAP_WINDOW_MS);
  };

  const handleSeekTap = (
    direction: SeekDirection,
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (!event.isPrimary) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const pointerStart = seekPointerStartRef.current;
    seekPointerStartRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!pointerStart || pointerStart.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 24) return;
    event.stopPropagation();

    const currentTap = { direction, timestamp: Date.now() };
    if (isDoubleTapSeek(lastSeekTapRef.current, currentTap)) {
      cancelSingleTapAction();
      lastSeekTapRef.current = null;
      handlePlayerInteraction();
      seekByDoubleTap(direction);
      return;
    }

    lastSeekTapRef.current = currentTap;
    queueSingleTapAction(event.pointerType);
  };

  const cancelSeekTap = (event: React.PointerEvent<HTMLDivElement>) => {
    seekPointerStartRef.current = null;
    lastSeekTapRef.current = null;
    cancelSingleTapAction();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSeek = (percent: number) => {
    if (duration === 0) return;
    accrueTrackedPlaybackRef.current();
    void flushTrackedProgressRef.current();
    const targetTime = (percent / 100) * duration;
    lastSeekCommandAtRef.current = Date.now();
    lastTrackingTickAtRef.current = performance.now();
    consecutiveAdvancingMediaSamplesRef.current = 0;
    currentTimeRef.current = targetTime;
    lastReportedMediaTimeRef.current = targetTime;
    sendCommand('seekTo', { time: targetTime });
    sendCommand('play');
    setCurrentTime(targetTime);
    setProgress(percent);
    setIsBuffering(true);
  };

  const handleVolumeChange = (vol: number) => {
    if (vol > 0 && isMuted) {
      sendCommand('unmute');
      setIsMuted(false);
    }
    sendCommand('setVolume', { volume: vol });
    setVolume(vol);
  };

  const toggleMute = () => {
    if (isMuted) {
      sendCommand('unmute');
      sendCommand('setVolume', { volume });
      setIsMuted(false);
    } else {
      sendCommand('mute');
      setIsMuted(true);
    }
  };

  useEffect(() => {
    if (!isPseudoFullscreen) return;

    document.body.classList.add('secure-video-fullscreen-open');
    const fullscreenRoot = fullscreenRootRef.current;
    // Top-layer promotion keeps the same iframe mounted while escaping iOS
    // transformed/scrolling ancestors when native fullscreen is unavailable.
    if (fullscreenRoot && typeof fullscreenRoot.showPopover === 'function') {
      fullscreenRoot.setAttribute('popover', 'manual');
      fullscreenRoot.showPopover();
    }
    const adjustedAncestors: HTMLElement[] = [];
    let ancestor = fullscreenRoot?.parentElement;
    while (ancestor && ancestor !== document.body) {
      ancestor.classList.add('secure-video-fullscreen-ancestor');
      adjustedAncestors.push(ancestor);
      ancestor = ancestor.parentElement;
    }

    return () => {
      if (fullscreenRoot?.hasAttribute('popover')) {
        fullscreenRoot.hidePopover();
        fullscreenRoot.removeAttribute('popover');
      }
      document.body.classList.remove('secure-video-fullscreen-open');
      adjustedAncestors.forEach((element) => element.classList.remove('secure-video-fullscreen-ancestor'));
    };
  }, [isPseudoFullscreen]);

  const resetFullscreenState = useCallback(() => {
    nativeFullscreenCleanupRef.current?.();
    nativeFullscreenCleanupRef.current = null;
    setIsPseudoFullscreen(false);
    setIsNativeFullscreen(false);
    setRotateLandscapeFallback(false);
    unlockVideoOrientation(window.screen);
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const active = getFullscreenElement(document) === fullscreenRootRef.current;
      setIsNativeFullscreen(active);
      if (active) {
        // WebKit may resolve requestFullscreen before it exposes the active
        // element. If the fallback was already scheduled, native mode wins.
        setIsPseudoFullscreen(false);
        return;
      }
      if (!active && !isPseudoFullscreen) {
        setRotateLandscapeFallback(false);
        unlockVideoOrientation(window.screen);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isPseudoFullscreen) resetFullscreenState();
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      nativeFullscreenCleanupRef.current?.();
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown);
      unlockVideoOrientation(window.screen);
    };
  }, [isPseudoFullscreen, resetFullscreenState]);

  const enterFullscreen = useCallback(async (element: HTMLElement) => {
    // WebKit's video-only fullscreen leaves the platform quality selector behind.
    const nativeVideo = providerRef.current === 'youtube-hls' ? null : findNativeFullscreenVideo(element);
    if (nativeVideo) {
      const cleanup = enterNativeVideoFullscreen(nativeVideo, resetFullscreenState);
      if (cleanup) {
        nativeFullscreenCleanupRef.current = cleanup;
        setIsNativeFullscreen(true);
        setIsPseudoFullscreen(false);
        setRotateLandscapeFallback(false);
        return;
      }
    }
    const fullscreenRequestResolved = await requestVideoFullscreen(element);
    const enteredNativeFullscreen = fullscreenRequestResolved
      ? await waitForVideoFullscreen(document)
      : false;
    setIsNativeFullscreen(enteredNativeFullscreen);
    if (!enteredNativeFullscreen) setIsPseudoFullscreen(true);

    const landscapeLocked = enteredNativeFullscreen
      ? await lockVideoToLandscape(window.screen)
      : false;
    const viewportIsPortrait = window.matchMedia('(orientation: portrait)').matches;
    setRotateLandscapeFallback(viewportIsPortrait && !landscapeLocked);
  }, [resetFullscreenState]);

  const toggleFullscreen = async () => {
    const el = fullscreenRootRef.current;
    if (!el) return;

    if (isPseudoFullscreen) {
      resetFullscreenState();
      return;
    }

    if (!getFullscreenElement(document)) {
      await enterFullscreen(el);
    } else {
      const exitedFullscreen = await exitVideoFullscreen(document);
      if (exitedFullscreen) resetFullscreenState();
    }
  };
  useEffect(() => {
    handlePlayerInteraction();
  }, [fullscreenActive, handlePlayerInteraction]);

  const handlePlaybackRateChange = (rate: number) => {
    accrueTrackedPlaybackRef.current();
    void flushTrackedProgress();
    playbackRateRef.current = rate;
    sendCommand('setPlaybackRate', { rate });
  };

  const handleQualityChange = (quality: string) => {
    if (providerRef.current === 'youtube-hls') handlePlayerInteraction();
    setCurrentQuality(quality);
    sendCommand('setQuality', { quality });
  };

  const activeChapterDesktop = React.useMemo(() => {
    if (!normalizedChapters || normalizedChapters.length === 0 || duration <= 0) return null;
    const activeChapter = normalizedChapters.find((chapter, index) => (
      currentTime >= chapter.startTime
      && (currentTime < chapter.endTime || (index === normalizedChapters.length - 1 && currentTime <= chapter.endTime))
    ));
    if (activeChapter) return activeChapter;
    return normalizedChapters.findLast(chapter => chapter.startTime <= currentTime) ?? normalizedChapters[0];
  }, [normalizedChapters, currentTime, duration]);

  const activeMindmapChapter = React.useMemo(() => {
    if (!normalizedChapters?.length) return null;
    return activeChapterDesktop?.mindmapImageUrl ? activeChapterDesktop : null;
  }, [activeChapterDesktop, normalizedChapters]);

  const chapterKey = activeChapterDesktop?.id;
  useEffect(() => {
    if (!enableChapterAids) { setIsChapterInfoOpen(false); setIsMindmapOpen(false); return; }
    if (isLocalHlsPreview) return;
    if (status !== 'ready' || !chapterKey || /iPhone|iPod/i.test(navigator.userAgent)) return;
    setIsChapterInfoOpen(!activeChapterDesktop?.mindmapImageUrl);
    setIsMindmapOpen(Boolean(activeChapterDesktop?.mindmapImageUrl));
  }, [chapterKey, status, activeChapterDesktop?.mindmapImageUrl, enableChapterAids, isLocalHlsPreview]);

  const usesNativePlayerChrome = usesNativeProviderControls(provider);
  const dockedPlayerControls = !fullscreenActive && (youtubeQualityEnabled || provider === 'youtube-hls' || (Boolean(controls) && !usesNativePlayerChrome));
  const Controls = controls ?? PlayerControls;
  const qualityControlsVisible = !fullscreenActive || showControls || nativeQualityMenuOpen;

  // ── Render States ──
  if (isExamLocked) {
    const isSelfLocked = blockingExamId && videoExamId && blockingExamId.toLowerCase() === videoExamId.toLowerCase();
    return (
      <div className={`relative w-full aspect-video bg-black rounded-xl overflow-hidden flex flex-col items-center justify-center border border-[var(--admin-primary)]/30 p-8 text-center ${className}`}>
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-[var(--admin-primary)]/20 bg-[var(--admin-primary)]/10 text-[var(--admin-primary)] shadow-inner">
          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
        </div>
        <h3 className="text-xl font-bold text-white mb-2">هذا الفيديو مغلق</h3>
        <p className="text-gray-300 mb-6 max-w-md">
          {isSelfLocked 
            ? "الفيديو مغلق. يرجى اجتياز امتحان هذا الفيديو أولاً لفتح المشاهدة."
            : "الفيديو مغلق. يرجى اجتياز امتحان الفيديو السابق أولاً."}
        </p>
        
        {blockingExamId && (
          <div className="flex flex-wrap gap-3 justify-center">
            <button 
              type="button"
              onClick={() => router.push(`/student/exams/${blockingExamId}?packageId=${packageId}&lessonId=${lessonId}`)}
              className="px-6 py-3 bg-[var(--admin-primary)] hover:bg-[var(--admin-primary-strong)] border border-[var(--admin-primary)] text-[var(--admin-primary-contrast)] font-bold rounded-lg transition-[color,background-color,border-color,opacity,transform,box-shadow] hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-black min-w-[200px]"
            >
              اذهب للامتحان
            </button>
            <button 
              type="button"
              onClick={() => router.push(`/student/exams/${blockingExamId}?packageId=${packageId}&lessonId=${lessonId}`)}
              className="px-6 py-3 bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold rounded-lg transition-[color,background-color,border-color,opacity,transform,box-shadow] hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black min-w-[200px]"
            >
              عرض النتيجة
            </button>
          </div>
        )}
      </div>
    );
  }

  if (status === 'idle') {
    return (
      <button
        type="button"
        className={`relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl border border-[var(--secondary)]/30 bg-black text-white group focus-visible:ring-2 focus-visible:ring-[var(--secondary)] focus-visible:ring-offset-2 focus-visible:ring-offset-black ${className}`}
        onClick={() => void loadVideo()}
        aria-label="تحميل وتشغيل الفيديو"
      >
        <div className="absolute inset-0 bg-cover bg-center opacity-40 group-hover:opacity-30 transition-opacity" style={{ backgroundImage: "url('/images/lesson-placeholder.webp')" }}></div>
        <div className="absolute inset-0 bg-black/40 z-30 flex items-center justify-center transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 pointer-events-auto">
          <div className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-full bg-[#0A1D3D] text-white shadow-lg transition-transform duration-200 group-hover:scale-105 group-active:scale-95">
            <Play className="w-8 h-8 text-white ml-1" fill="currentColor" />
          </div>
        </div>
      </button>
    );
  }

  if (status === 'locked') {
    return (
      <>
        <div className={`relative w-full aspect-video bg-black rounded-xl overflow-hidden flex flex-col items-center justify-center border border-red-500/30 p-8 text-center ${className}`}>
          <AlertCircle className="w-12 h-12 text-red-500 mb-4 drop-shadow-lg" />
          <h3 className="text-xl font-bold text-white mb-2">تم الوصول للحد الأقصى للمشاهدات</h3>
          <p className="text-gray-300 mb-6">لقد استنفدت الحد المسموح به لمشاهدة هذا الفيديو ({watchInfo?.max} مرات).</p>
          
          <div className="flex flex-col gap-4 items-center justify-center">
            {lessonPrice !== undefined && lessonId && (
              <button
                type="button"
                onClick={handleRepurchaseLesson}
                disabled={isBuyingAgain}
                className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 flex items-center justify-center min-w-[200px] shadow-lg shadow-emerald-600/20 hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50"
              >
                {isBuyingAgain ? 'جاري الشراء...' : `شراء الحصة مجدداً (${lessonPrice} ج.م)`}
              </button>
            )}

            {extraWatchStatusError ? (
               <div role="alert" className="flex max-w-md flex-col items-center gap-3 rounded-xl border border-red-500/50 bg-red-500/20 px-5 py-4 text-red-100">
                  <span>{extraWatchStatusError}</span>
                  <button
                    type="button"
                    onClick={() => void loadExtraWatchStatus()}
                    className="min-h-11 rounded-lg border border-red-200/50 px-4 font-bold"
                  >
                    إعادة التحقق
                  </button>
               </div>
            ) : extraWatchReqStatus === 'Pending' ? (
               <div className="flex flex-col items-center gap-3">
                 <div className="px-6 py-3 bg-yellow-500/20 text-yellow-500 border border-yellow-500/50 rounded-lg text-sm">
                    جاري مراجعة طلبك للمشاهدة الإضافية من قبل الدعم الفني
                 </div>
                 <button
                   type="button"
                   onClick={() => void loadExtraWatchStatus()}
                   className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-lg border border-white/20 transition-colors"
                 >
                   تحديث الحالة
                 </button>
               </div>
            ) : extraWatchReqStatus === 'Rejected' ? (
               <div className="px-6 py-3 bg-red-500/20 text-red-500 border border-red-500/50 rounded-lg flex flex-col items-center gap-2 text-sm">
                  <span>تم رفض طلبك للمشاهدة الإضافية</span>
                  {extraWatchRejectionReason ? (
                    <span className="text-sm text-red-200 mb-2">{extraWatchRejectionReason}</span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void loadExtraWatchStatus()}
                    className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-lg border border-white/20 transition-colors"
                  >
                    تحديث الحالة
                  </button>
               </div>
            ) : (
               <button 
                  type="button"
                  onClick={() => {
                    setExtraWatchRequestValidationError('');
                    setShowExtraWatchRequestForm(true);
                  }}
                  disabled={requestingExtra}
                  className="px-6 py-3 bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold rounded-lg transition-colors flex items-center justify-center min-w-[200px] disabled:opacity-50"
               >
                  {requestingExtra ? 'جاري الطلب...' : 'طلب مشاهدة إضافية'}
               </button>
            )}
          </div>
        </div>

        <AnimatePresence>
          {showExtraWatchRequestForm && (
            <motion.div
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              role="presentation"
              onMouseDown={() => !requestingExtra && setShowExtraWatchRequestForm(false)}
            >
              <motion.form
                dir="rtl"
                className="w-full max-w-md rounded-2xl bg-white p-6 text-right shadow-xl"
                initial={{ opacity: 0, scale: 0.98, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98, y: 12 }}
                transition={{ duration: 0.2 }}
                onMouseDown={(event) => event.stopPropagation()}
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleRequestExtra();
                }}
              >
                <h3 className="text-lg font-bold text-slate-900">سبب طلب المشاهدة الإضافية</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  وضّح سبب احتياجك لمشاهدة إضافية، ليتمكن فريق الدعم من مراجعة طلبك.
                </p>
                <label htmlFor="extra-watch-request-reason" className="mt-5 block text-sm font-bold text-slate-800">
                  السبب <span className="text-rose-600">*</span>
                </label>
                <textarea
                  id="extra-watch-request-reason"
                  value={extraWatchRequestReason}
                  onChange={(event) => {
                    setExtraWatchRequestReason(event.target.value);
                    if (event.target.value.trim()) setExtraWatchRequestValidationError('');
                  }}
                  maxLength={1000}
                  rows={4}
                  required
                  autoFocus
                  placeholder="مثال: أحتاج مراجعة هذه الجزئية قبل الامتحان."
                  className={`mt-2 w-full resize-none rounded-xl border bg-slate-50 p-3 text-sm text-slate-900 outline-none transition focus:ring-2 ${extraWatchRequestValidationError ? 'border-rose-500 focus:ring-rose-200' : 'border-slate-300 focus:border-teal-700 focus:ring-teal-100'}`}
                />
                {extraWatchRequestValidationError && <p className="mt-2 text-xs font-semibold text-rose-600">{extraWatchRequestValidationError}</p>}
                <div className="mt-5 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setShowExtraWatchRequestForm(false)}
                    disabled={requestingExtra}
                    className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={requestingExtra}
                    className="min-h-11 rounded-xl bg-teal-700 px-5 text-sm font-bold text-white transition hover:bg-teal-800 disabled:opacity-50"
                  >
                    {requestingExtra ? 'جاري الإرسال...' : 'إرسال الطلب'}
                  </button>
                </div>
              </motion.form>
            </motion.div>
          )}
        </AnimatePresence>

        <ConfirmDialog
          open={showConfirmRepurchase}
          title="تأكيد إعادة الشراء"
          description={`هل أنت متأكد من رغبتك في شراء هذه الحصة مجدداً بسعر (${lessonPrice} ج.م)؟ سيتم خصم هذا المبلغ من محفظتك وسيعيد تعيين عدد المشاهدات للفيديوهات إلى الصفر.`}
          confirmLabel="نعم، اشترِ مجدداً"
          cancelLabel="إلغاء"
          variant="primary"
          onConfirm={executeRepurchase}
          onCancel={() => setShowConfirmRepurchase(false)}
        />
      </>
    );
  }

  if (status === 'protected') {
    return (
      <div className={`relative flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-lg border border-amber-500/30 bg-black p-8 text-center ${className}`} role="alert">
        <AlertCircle className="mb-4 h-12 w-12 text-amber-400" />
        <h3 className="mb-2 text-xl font-bold text-white">تم إيقاف تشغيل الفيديو</h3>
        <p className="max-w-md text-gray-300">{errorMessage}</p>
        <button
          type="button"
          onClick={inspectionResumeRef.current ? resumeAfterInspection : () => window.location.reload()}
          className="mt-6 min-h-11 rounded-md bg-[var(--admin-primary)] px-6 font-bold text-[var(--admin-primary-contrast)] transition-opacity hover:opacity-90"
        >
          {inspectionResumeRef.current ? 'متابعة المشاهدة' : 'إعادة تحميل الصفحة'}
        </button>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className={`relative w-full aspect-video bg-black rounded-lg overflow-hidden flex flex-col items-center justify-center border border-red-500/30 p-8 text-center ${className}`} role="alert">
        <AlertCircle className="w-12 h-12 text-red-500 mb-4 drop-shadow-lg" />
        <h3 className="text-xl font-bold text-white mb-2">عذراً، حدث خطأ</h3>
        <p className="text-gray-300">{errorMessage}</p>
        <button
          type="button"
          onClick={() => {
            bunnyRecoveryAttemptsRef.current = 0;
            void loadVideo();
          }}
          className="mt-6 min-h-11 rounded-md bg-[var(--admin-primary)] px-6 font-bold text-[var(--admin-primary-contrast)] transition-opacity hover:opacity-90"
        >
          حاول مرة أخرى
        </button>
      </div>
    );
  }

  if (status === 'superseded') {
    return (
      <div className={`relative flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-lg bg-black p-8 text-center ${className}`} role="alert">
        <AlertCircle className="mb-4 h-12 w-12 text-amber-400" />
        <h3 className="mb-2 text-xl font-bold text-white">توقفت المشاهدة هنا</h3>
        <p className="max-w-md text-gray-300">تم فتح الفيديو في تبويب أو جهاز أحدث. أعد تحميل الفيديو للمتابعة هنا.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-6 min-h-11 rounded-md bg-[var(--admin-primary)] px-6 font-bold text-[var(--admin-primary-contrast)] transition-opacity hover:opacity-90"
        >
          إعادة تحميل الفيديو
        </button>
      </div>
    );
  }

  const playerControls = (
    <Controls
            compact
            docked={dockedPlayerControls}
            isPlaying={isPlaying}
            onTogglePlay={togglePlay}
            progress={progress}
            onSeek={handleSeek}
            volume={volume}
            isMuted={isMuted}
            onVolumeChange={handleVolumeChange}
            onToggleMute={toggleMute}
            onToggleFullscreen={toggleFullscreen}
            durationFormatted={formatTime(duration)}
            durationSeconds={duration}
            currentTimeFormatted={formatTime(currentTime)}
            onPlaybackRateChange={handlePlaybackRateChange}
            qualityLevels={qualityLevels}
            currentQuality={currentQuality}
            onQualityChange={handleQualityChange}
            visible={dockedPlayerControls || showControls}
            onHide={() => setShowControls(false)}
            provider={provider}
            onControlHover={setIsHoveringControls}
            chapters={normalizedChapters}
          />
  );

  const returnToPlayerControls = () => {
    if (!nativeQualityMenuOpen) return;
    sendCommand('closeNativeQualityMenu');
    setNativeQualityMenuOpen(false);
    handlePlayerInteraction();
  };

  return (
    <div ref={fullscreenRootRef} className={`secure-video-root group flex min-h-0 w-full flex-col overflow-hidden rounded-xl border border-[var(--secondary)]/30 bg-black shadow-lg ${className} ${isPseudoFullscreen ? 'secure-video-pseudo-fullscreen' : ''} ${rotateLandscapeFallback ? 'secure-video-force-landscape' : ''}`}>
      
      {/* Video Container */}
      <div 
        className={`secure-video-fullscreen-surface relative min-h-0 w-full shrink aspect-video cursor-pointer overflow-hidden rounded-xl bg-black ${rotateLandscapeFallback ? 'secure-video-force-landscape' : ''}`}
        style={youtubeQualityEnabled && touchQualityControls && !fullscreenActive && (qualityShadowsVisible || nativeQualityMenuOpen) ? { minHeight: 360 } : undefined}
        role="region"
        aria-label="مشغل الفيديو"
        tabIndex={0}
        onMouseMove={handlePlayerInteraction}
        onFocus={handlePlayerInteraction}
        onKeyDown={(event) => {
          if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || status !== 'ready') return;
          const target = event.target as HTMLElement;
          if (target.closest('input, textarea, select, [contenteditable="true"], [role="slider"]')) return;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            if (target.closest('button, a, [role="menu"], [role="listbox"]')) return;
            event.preventDefault();
            event.stopPropagation();
            cancelSingleTapAction();
            seekByDoubleTap(event.key === 'ArrowLeft' ? 'backward' : 'forward');
            handlePlayerInteraction();
            return;
          }
          if (event.repeat) return;
          const isSpace = event.code === 'Space' || event.key === ' ';
          const isToggleKey = event.code === 'KeyK' || event.key.toLowerCase() === 'k';
          if (!isToggleKey && !(isSpace && !target.closest('button, a')) && !(event.key === 'Enter' && target === event.currentTarget)) return;
          event.preventDefault();
          event.stopPropagation();
          cancelSingleTapAction();
          togglePlay();
          handlePlayerInteraction();
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget || status !== 'ready') return;
          togglePlay();
          handlePlayerInteraction();
        }}
        onMouseLeave={() => { if(isPlaying && !youtubeQualityEnabled) setShowControls(false) }}
      >
        <div ref={containerRef} className="absolute inset-0 w-full h-full" />

        {status === 'ready' && !nativeQualityMenuOpen && (
          <div
            style={youtubeQualityEnabled && qualityPreviewStarted && qualityControlsVisible ? { clipPath: YOUTUBE_QUALITY_GEAR_CLIP, '--quality-gear-left': `${qualityGear.left}px`, '--quality-gear-top': `${qualityGear.top}px`, '--quality-gear-size': `${qualityGear.size}px` } as React.CSSProperties : undefined}
            className="pointer-events-none absolute inset-x-0 bottom-[22%] top-0 z-[var(--z-overlay-content)] flex touch-manipulation"
            aria-hidden="true"
            dir="ltr"
          >
            <div
              className={`pointer-events-auto h-full touch-manipulation select-none ${usesNativePlayerChrome ? 'w-[12.5%] min-w-11 max-w-16 [@media(pointer:fine)]:w-1/2 [@media(pointer:fine)]:max-w-none' : 'w-1/2'}`}
              onPointerDown={(event) => {
                if (!event.isPrimary) return;
                if (event.pointerType === 'mouse') {
                  event.currentTarget.closest<HTMLElement>('[aria-label="مشغل الفيديو"]')?.focus({ preventScroll: true });
                }
                event.currentTarget.setPointerCapture(event.pointerId);
                seekPointerStartRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
              }}
              onPointerUp={(event) => handleSeekTap('backward', event)}
              onPointerCancel={cancelSeekTap}
              onClick={(event) => event.stopPropagation()}
            />
            {usesNativePlayerChrome && <div className="h-full flex-1 [@media(pointer:fine)]:hidden" />}
            <div
              className={`pointer-events-auto h-full touch-manipulation select-none ${usesNativePlayerChrome ? 'w-[12.5%] min-w-11 max-w-16 [@media(pointer:fine)]:w-1/2 [@media(pointer:fine)]:max-w-none' : 'w-1/2'}`}
              onPointerDown={(event) => {
                if (!event.isPrimary) return;
                if (event.pointerType === 'mouse') {
                  event.currentTarget.closest<HTMLElement>('[aria-label="مشغل الفيديو"]')?.focus({ preventScroll: true });
                }
                event.currentTarget.setPointerCapture(event.pointerId);
                seekPointerStartRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
              }}
              onPointerUp={(event) => handleSeekTap('forward', event)}
              onPointerCancel={cancelSeekTap}
              onClick={(event) => event.stopPropagation()}
            />
          </div>
        )}

        {seekFeedback && (
          <div
            className={`pointer-events-none absolute top-1/2 z-[var(--z-floating)] -translate-y-1/2 rounded-full bg-black/70 px-4 py-3 text-center text-sm font-black text-white ${seekFeedback === 'forward' ? 'right-[12%]' : 'left-[12%]'}`}
            aria-hidden="true"
          >
            {seekFeedback === 'forward' ? '+' : '−'}{DOUBLE_TAP_SEEK_SECONDS} ث
          </div>
        )}

        {status === 'ready' && usesNativePlayerChrome && showControls && !isChapterInfoOpen && !isMindmapOpen && <select
          aria-label="سرعة التشغيل" defaultValue={1} onClick={e => e.stopPropagation()}
          onChange={e => handlePlaybackRateChange(Number(e.target.value))}
          className="absolute left-16 top-3 z-[var(--z-modal)] h-11 rounded-lg bg-black/80 px-2 text-sm text-white">
          {VIDEO_PLAYBACK_RATES.map(rate => <option key={rate} value={rate}>{rate}×</option>)}
        </select>}

        {status === 'ready' && usesNativePlayerChrome && !isChapterInfoOpen && !isMindmapOpen && (
          <>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                void toggleFullscreen();
              }}
              className="absolute left-3 top-3 z-[var(--z-modal)] flex size-11 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white shadow-lg backdrop-blur-sm transition hover:bg-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:left-4 sm:top-4"
              aria-label={fullscreenActive ? 'الخروج من ملء الشاشة' : 'عرض الفيديو بملء الشاشة أفقيًا'}
              title={fullscreenActive ? 'الخروج من ملء الشاشة' : 'ملء الشاشة أفقيًا'}
            >
              {fullscreenActive ? <Minimize2 className="size-5" /> : <Maximize2 className="size-5" />}
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                void toggleFullscreen();
              }}
              className="absolute bottom-0 right-0 z-[var(--z-modal)] size-14 bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
              aria-label={fullscreenActive ? 'الخروج من ملء الشاشة' : 'عرض الفيديو بملء الشاشة أفقيًا'}
              title={fullscreenActive ? 'الخروج من ملء الشاشة' : 'ملء الشاشة أفقيًا'}
            />
          </>
        )}

        {/* Shadow Gradient Overlay */}
        <AnimatePresence>
          {status === 'ready' && !nativeQualityMenuOpen && !usesNativePlayerChrome && showPlayerShadows && enabledShadowProviders.includes(provider.toLowerCase()) && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="pointer-events-none absolute inset-0 z-[var(--z-overlay)]"
              style={{
                background: `linear-gradient(to bottom, rgba(0,0,0,${shadowOpacity.top}) 0%, rgba(0,0,0,${shadowOpacity.top}) ${Math.min(shadowSolid.top, shadowCoverage.top)}%, transparent ${shadowCoverage.top}%, transparent ${100 - shadowCoverage.bottom}%, rgba(0,0,0,${shadowOpacity.bottom}) ${100 - Math.min(shadowSolid.bottom, shadowCoverage.bottom)}%, rgba(0,0,0,${shadowOpacity.bottom}) 100%)`
              }}
            />
          )}
        </AnimatePresence>
        
        
        {(status === 'loading' || isBuffering) && !(provider === 'bunny' && nativeProviderSurfaceLoaded) && (
          <div
            className={`absolute inset-0 z-20 flex flex-col items-center justify-center rounded-xl bg-black/40 backdrop-blur-sm ${
              status === 'loading' ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
            aria-busy={status === 'loading'}
          >
            <SpinnerLoader />
          </div>
        )}


        {status === 'ready' && showControls && !isChapterInfoOpen && !isMindmapOpen && duration > 0 && reactionDensity.length > 0 && (
          <div className="pointer-events-none absolute inset-x-14 bottom-24 z-30 flex h-3 items-end" aria-label="كثافة تفاعلات الطلاب على توقيت الفيديو" role="img" dir="ltr">
            {reactionDensity.map(point => {
              const count = point.understood + point.confused + point.example;
              return <span key={point.seconds} className="absolute bottom-0 min-w-1 rounded-t" style={{ left: `${Math.min(100, point.seconds / duration * 100)}%`, width: `${Math.max(.4, 15 / duration * 100)}%`, height: `${Math.min(100, 25 + Math.log2(1 + count) * 15)}%`, background: point.confused + point.example > point.understood ? '#fbbf24' : '#34d399', opacity: .85 }} />;
            })}
          </div>
        )}
        {status === 'ready' && !dockedPlayerControls && !usesNativePlayerChrome && !isChapterInfoOpen && !isMindmapOpen && (
          playerControls
        )}
      {youtubeQualityEnabled && status === 'ready' && qualityControlsVisible && (
        <>
          {qualityPreviewStarted ? (
            <div aria-hidden="true" style={{ left: qualityGear.left + qualityGear.size / 2 - 22, top: qualityGear.top + qualityGear.size / 2 - 22 }} className="pointer-events-none absolute z-[var(--z-modal)] flex h-[44px] w-[44px] items-center justify-center rounded-full bg-black/65 text-white"><Settings className="size-5" /></div>
          ) : (
            <button type="button" aria-label="تشغيل الفيديو لإتاحة الجودة" title="شغّل الفيديو أولًا لاختيار الجودة"
              style={{ left: qualityGear.left + qualityGear.size / 2 - 22, top: qualityGear.top + qualityGear.size / 2 - 22 }}
              className="absolute z-[var(--z-modal)] flex h-[44px] w-[44px] items-center justify-center rounded-full bg-black/65 text-white"
              onClick={event => { event.stopPropagation(); sendCommand('play'); handlePlayerInteraction(); }}>
              <Settings className="size-5" />
            </button>
          )}

          {nativeQualityMenuOpen && <button type="button" className="absolute right-2 top-2 z-[var(--z-modal)] min-h-11 rounded-lg bg-black/80 px-4 text-sm text-white" onClick={event => {
            event.stopPropagation();
            sendCommand('closeNativeQualityMenu');
            setNativeQualityMenuOpen(false);
            handlePlayerInteraction();
          }} aria-label="إغلاق إعدادات الجودة">×</button>}
          {nativeQuality && <span role="status" className="pointer-events-none absolute right-16 top-4 z-[var(--z-modal)] text-xs text-white/80">{nativeQualityLabel}</span>}
        </>
      )}
      {enableChapterAids && status === 'ready' && showControls && !isChapterInfoOpen && !isMindmapOpen && (activeChapterDesktop || activeMindmapChapter) && (
        <div className="absolute right-2 top-2 z-[var(--z-modal)] flex gap-1 text-white" dir="rtl" onClick={e => e.stopPropagation()}>
          {activeChapterDesktop && <button type="button" aria-label="معلومات الفصل" onClick={() => { setIsChapterInfoOpen(true); setIsMindmapOpen(false); }} className="flex size-11 items-center justify-center rounded-full bg-black/65"><Info className="size-4" /></button>}
          {activeMindmapChapter && <button type="button" aria-label="الخريطة الذهنية" onClick={() => { setIsMindmapOpen(true); setIsChapterInfoOpen(false); }} className="flex size-11 items-center justify-center rounded-full bg-black/65"><Map className="size-4" /></button>}
        </div>
      )}
      {enableChapterAids && (isChapterInfoOpen || isMindmapOpen) && activeChapterDesktop && normalizedChapters && <PlayerChapterPanel
        key={`${activeChapterDesktop.id}-${isMindmapOpen}`} chapter={activeChapterDesktop} chapters={normalizedChapters}
        initialTab={isMindmapOpen ? 'map' : 'summary'}
        onClose={() => { setIsChapterInfoOpen(false); setIsMindmapOpen(false); }}
        onSeek={time => { if (duration > 0) handleSeek(time / duration * 100); }} />}
      </div>
      {dockedPlayerControls && status === 'ready' && (
        <div
          data-quality-controls-dock
          className="shrink-0"
          onPointerDownCapture={returnToPlayerControls}
          onClickCapture={returnToPlayerControls}
          onKeyDownCapture={event => {
            if (event.key !== 'Tab') returnToPlayerControls();
          }}
        >
          {playerControls}
        </div>
      )}
    </div>
  );
});

SecureVideoPlayerComponent.displayName = 'SecureVideoPlayer';

export default SecureVideoPlayerComponent;
