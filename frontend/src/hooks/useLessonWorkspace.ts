"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import apiClient from "@/services/api-client";
import { contentService, type LessonDetailDto, type ResourceDto } from "@/services/content-service";
import { useAuthStore } from "@/stores/auth-store";
import { useLessonFocusStore } from "@/stores/lesson-focus-store";
import { installLessonPageProtectionGuard } from "@/utils/video-page-guard";
import { canShowStudentMimGame, mimGameProgressKey, parseMimGameContent } from "@/lib/mim-game-contract";

/** What a lesson page needs besides the lesson itself: focus mode, the open video, files and the game. */
export function useLessonWorkspace(lesson: LessonDetailDto) {
  const userId = useAuthStore((state) => state.user?.id);
  const searchParams = useSearchParams();
  const { isFocusMode, setFocusMode, toggleFocusMode } = useLessonFocusStore();
  
  useEffect(() => {
    setFocusMode(true);
    return () => setFocusMode(false);
  }, [setFocusMode]);

  const hasViewableLessonVideo = !lesson.isLocked
    && lesson.videos.some((video) => video.hasAccess !== false);

  useEffect(() => {
    if (!hasViewableLessonVideo) return;

    // The extension menu is document-wide, so limiting the guard to the
    // player would leave the same download entry available elsewhere here.
    return installLessonPageProtectionGuard(document);
  }, [hasViewableLessonVideo]);

  const requestedVideoId = searchParams.get("videoId");
  const [selection, setSelection] = useState({ lessonId: lesson.id, requestedVideoId, videoId: requestedVideoId });
  const sameSelectionContext = selection.lessonId === lesson.id && selection.requestedVideoId === requestedVideoId;
  const selectedVideoId = sameSelectionContext ? selection.videoId : requestedVideoId;
  const selectedIndex = lesson.videos.findIndex(video => video.id === selectedVideoId);
  const firstPlayableIndex = lesson.videos.findIndex(video => video.hasAccess !== false);
  const activeVideoIndex = selectedIndex >= 0 ? selectedIndex : Math.max(0, firstPlayableIndex);
  const activeVideoId = lesson.videos[activeVideoIndex]?.id ?? null;

  // Reconcile by ID before rendering children: reorders/deletions must never
  // briefly mount another video, and metadata refreshes must retain selection.
  if (!sameSelectionContext || selection.videoId !== activeVideoId) {
    setSelection({ lessonId: lesson.id, requestedVideoId, videoId: activeVideoId });
  }

  const setActiveVideoIndex = (index: number) => {
    setSelection({ lessonId: lesson.id, requestedVideoId, videoId: lesson.videos[index]?.id ?? null });
  };

  const [downloadingResourceId, setDownloadingResourceId] = useState<string | null>(null);
  const [resources, setResources] = useState<ResourceDto[]>([]);
  const [loadingResources, setLoadingResources] = useState(true);
  const [resourceError, setResourceError] = useState(false);
  const [resourceRetryKey, setResourceRetryKey] = useState(0);

  useEffect(() => {
    if (lesson.id) {
      if (lesson.isVideoOnlyAccess) {
        setResources([]);
        setLoadingResources(false);
        return;
      }

      setLoadingResources(true);
      setResourceError(false);
      contentService.getLessonResources(lesson.id)
        .then((res) => {
          setResources(res.data?.data ?? []);
        })
        .catch(() => {
          setResourceError(true);
        })
        .finally(() => {
          setLoadingResources(false);
        });
    }
  }, [lesson, resourceRetryKey]);

  const openResource = async (resourceId: string) => {
    if (downloadingResourceId) return;
    setDownloadingResourceId(resourceId);
    try {
      const response = await apiClient.post<{ success: boolean; downloadUrl: string }>(
        `/content/resources/${resourceId}/sign-download`
      );
      if (response.data?.downloadUrl) {
        const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || 
          (process.env.NEXT_PUBLIC_API_URL ? process.env.NEXT_PUBLIC_API_URL.replace(/\/api$/, '') : 'http://localhost:5245');
        const fullUrl = `${backendUrl}${response.data.downloadUrl}`;
        window.open(fullUrl, '_blank');
      } else {
        toast.error('تعذر تجهيز الملف. تحقق من اتصالك ثم حاول مرة أخرى.');
      }
    } catch (err) {
      console.error("Error signing download URL:", err);
      // Error is already toasted by apiClient interceptor
    } finally {
      setDownloadingResourceId(null);
    }
  };

  const canPlayMimGame = Boolean(userId) && canShowStudentMimGame(lesson);
  const mimGameContent = canPlayMimGame ? parseMimGameContent(lesson.mimGame.contentJson) : null;
  const mimGameKey = canPlayMimGame && mimGameContent && userId
    ? mimGameProgressKey({ userId, lessonId: lesson.id, fingerprint: lesson.mimGame.fingerprint, schemaVersion: lesson.mimGame.schemaVersion, mode: 'student' })
    : null;

  return {
    isFocusMode,
    toggleFocusMode,
    activeVideoIndex,
    setActiveVideoIndex,
    resources,
    loadingResources,
    resourceError,
    retryResources: () => setResourceRetryKey((value) => value + 1),
    downloadingResourceId,
    openResource,
    mimGameContent,
    mimGameKey,
  };
}
