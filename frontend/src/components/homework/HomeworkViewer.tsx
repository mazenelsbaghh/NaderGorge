'use client';

import { EssayPhotoInput } from '@/components/exams/EssayPhotoInput';
import { useState, useRef, useCallback, useId, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  Send,
  AlertTriangle,
} from 'lucide-react';
import {
  homeworkService,
  type StartHomeworkAttemptDto,
  type StartHomeworkQuestionDto,
  type AnswerSubmissionDto,
  type HomeworkResultDto,
} from '@/services/homework-service';
import { resolveMediaUrl } from '@/utils/resolve-media-url';
import { HomeworkResultPanel } from '@/components/homework/HomeworkResultPanel';
import { FindTheMistakeInteract } from '@/components/exams/FindTheMistakeInteract';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { normalizeQuestionRichText } from '@/lib/question-text';
import { useLessonFocusStore } from '@/stores/lesson-focus-store';
import { CountdownTimer } from '@/components/exams/CountdownTimer';
import { QuestionImage } from '@/components/assessment/QuestionImage';

function isLegacyAudioAnswer(answer: string) {
  const reference = answer.trim().replaceAll('\\', '/');
  if (/^(data:audio\/|blob:|\/uploads\/audio\/)/i.test(reference)) return true;
  if (!/^[a-z][a-z\d+.-]*:/i.test(reference)) return false;
  try {
    return /^\/uploads\/audio\//i.test(decodeURIComponent(new URL(reference).pathname));
  } catch {
    return false;
  }
}

// ─── Question Card ──────────────────────────────────────────────────────────────

function HomeworkQuestionCard({
  q,
  qIndex,
  totalCount,
  answer,
  photoId,
  onAnswer,
}: {
  q: StartHomeworkQuestionDto;
  qIndex: number;
  totalCount: number;
  answer: string;
  photoId?: string;
  onAnswer: (qId: string, value: string) => void;
}) {
  const essayAnswerId = useId();
  const hasLegacyAudio = isLegacyAudioAnswer(answer);
  const writtenAnswer = hasLegacyAudio ? '' : answer;
  const qType = q.questionType; // 0=MCQ, 1=Essay, 2=FindTheMistake

  return (
    <div className="space-y-5" dir="rtl">
      {/* Question header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-black text-primary">
              سؤال {qIndex + 1} من {totalCount}
            </span>
            <span className="rounded-full bg-muted px-3 py-1 text-xs font-black text-muted-foreground">
              {q.maxPoints} {q.maxPoints === 1 ? 'نقطة' : 'نقاط'}
            </span>
            {(writtenAnswer.trim() || photoId) && (
              <span className="rounded-full bg-emerald-100 dark:bg-emerald-900/40 px-3 py-1 text-xs font-black text-emerald-700 dark:text-emerald-400">
                تمت الإجابة ✓
              </span>
            )}
          </div>
          <div
            className="text-xl font-black leading-8 text-foreground sm:text-2xl"
            dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(q.text) }}
          />
          <div className="mt-4">
            <QuestionImage imageUrl={q.imageUrl} alt={`صورة سؤال الواجب ${qIndex + 1}`} />
          </div>
        </div>
      </div>

      {/* ─── Answer area ─── */}
      <div className="border-t border-border/50 pt-5">
        {qType === 2 && q.baseText ? (
          <FindTheMistakeInteract
            baseText={q.baseText}
            selectedText={writtenAnswer || null}
            onSelect={(selectedText) => {
              onAnswer(q.id, selectedText || '');
            }}
            disabled={false}
          />
        ) : qType === 1 ? (
          <div>
            <label htmlFor={essayAnswerId} className="mb-2 block text-sm font-black text-foreground">
              إجابتك المقالية
            </label>
            {hasLegacyAudio && (
              <div className="mb-3 flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
                <p id={`${essayAnswerId}-legacy-audio`} className="text-sm text-foreground">
                  التسجيل القديم للاستماع فقط. اكتب إجابة بديلة أو اترك السؤال فارغًا وسلّم باقي الإجابات.
                </p>
                <audio src={resolveMediaUrl(answer)} controls preload="none" className="h-9 w-full" />
              </div>
            )}
            <textarea
              id={essayAnswerId}
              aria-describedby={hasLegacyAudio ? `${essayAnswerId}-legacy-audio` : undefined}
              className="w-full rounded-2xl border border-border bg-background/70 px-5 py-4 text-base font-bold text-foreground outline-none placeholder:text-muted-foreground/50 focus:border-primary focus:ring-2 focus:ring-primary/20 min-h-[160px] resize-none"
              placeholder="اكتب إجابتك هنا..."
              value={writtenAnswer}
              onChange={(e) => onAnswer(q.id, e.target.value)}
            />
          </div>
        ) : (
          /* MCQ - qType === 0 */
          <div className="space-y-3">
            {q.possibleAnswers?.map((opt, optIdx) => {
              const isSelected = writtenAnswer === opt;
              return (
                <label
                  key={optIdx}
                  className={`group flex cursor-pointer items-start gap-4 rounded-2xl border p-5 transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 hover:border-primary/40 hover:bg-primary/5 ${
                    isSelected
                      ? 'border-primary bg-primary/8 shadow-sm'
                      : 'border-border bg-background/50'
                  }`}
                >
                  <input
                    type="radio"
                    name={`q-${q.id}`}
                    value={opt}
                    checked={isSelected}
                    onChange={() => onAnswer(q.id, opt)}
                    className="sr-only"
                    aria-label={opt}
                  />
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-black transition-colors duration-200 mt-[-2px] ${
                      isSelected
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground group-hover:bg-primary/15 group-hover:text-primary'
                    }`}
                  >
                    {String.fromCharCode(0x0627 + optIdx)}
                  </span>
                  <span
                    className="flex-1 text-base font-bold leading-7 text-foreground"
                    dir="auto"
                    dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(opt) }}
                  />
                  {isSelected && (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-primary mt-1.5" />
                  )}
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Main Homework Viewer ───────────────────────────────────────────────────────

export function HomeworkViewer({
  homeworkId,
  attempt,
  packageId,
  lessonId,
  onRestart,
}: {
  homeworkId: string;
  attempt: StartHomeworkAttemptDto;
  packageId?: string;
  lessonId?: string;
  onRestart?: () => Promise<void> | void;
}) {
  const { setFocusMode } = useLessonFocusStore();

  useEffect(() => {
    setFocusMode(true);
    return () => setFocusMode(false);
  }, [setFocusMode]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const pendingUpload = useRef<Promise<Record<string, string>> | null>(null);
  const [restoredDraftKey, setRestoredDraftKey] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<HomeworkResultDto | null>(null);
  const [error, setError] = useState('');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [direction, setDirection] = useState(1);

  // Confirm submit dialog
  const [showConfirm, setShowConfirm] = useState(false);

  const questions = attempt.questions;
  const answerStorageKey = `homework_answers_${attempt.submissionId}${attempt.revisionId ? `_${attempt.revisionId}` : ''}`;
  const totalQ = questions.length;
  const draftReady = restoredDraftKey === answerStorageKey;
  const photoStorageKey = `${answerStorageKey}_photos`;
  const buildSubmissions = (selected: Record<string, string>): AnswerSubmissionDto[] =>
    questions.flatMap(({ id, questionType }) => {
      const value = answers[id];
      const text = typeof value === 'string' && value.trim() && !isLegacyAudioAnswer(value) ? value : '';
      const photoId = attempt.allowEssayPhotos && questionType === 1 ? selected[id] : undefined;
      return text || photoId ? [{ questionId: id, providedAnswer: text, ...(photoId ? { photoId } : {}) }] : [];
    });
  const submissions = buildSubmissions(photos);
  const answeredQuestionIds = new Set(submissions.map(({ questionId }) => questionId));
  const answeredCount = submissions.length;
  const pendingMissing = totalQ - answeredCount;
  const progress = totalQ > 0 ? Math.round((answeredCount / totalQ) * 100) : 0;
  const currentQ = questions[currentIdx];

  // Restore answers from localStorage on mount
  useEffect(() => {
    const key = answerStorageKey;
    setAnswers({});
    setPhotos({});
    setCurrentIdx(0);
    setResult(null);
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const draft: unknown = JSON.parse(saved);
        if (draft && typeof draft === 'object' && !Array.isArray(draft)) setAnswers(draft as Record<string, string>);
      }
      if (attempt.allowEssayPhotos) {
        const savedPhotos = JSON.parse(localStorage.getItem(photoStorageKey) || '{}');
        if (savedPhotos && typeof savedPhotos === 'object') {
          setPhotos(Object.fromEntries(Object.entries(savedPhotos).filter((entry): entry is [string, string] =>
            typeof entry[1] === 'string' && /^[a-z0-9-]+$/i.test(entry[1]))));
        }
      }
    } catch {
      // A corrupt or inaccessible draft cannot be restored.
    } finally {
      setRestoredDraftKey(key);
    }
  }, [answerStorageKey, attempt.allowEssayPhotos, photoStorageKey]);

  const handlePhoto = async (id: string, file: File | null) => {
    if (pendingUpload.current || loading || !draftReady) return;
    setError('');
    if (file && file.size > 10 * 1024 * 1024) {
      setError('اختر صورة لا يزيد حجمها عن ١٠ ميجابايت.');
      return;
    }
    const next = { ...photos };
    const update = async () => {
      if (file) next[id] = await homeworkService.uploadPhoto(attempt, id, file);
      else delete next[id];
      setPhotos(next);
      try { localStorage.setItem(photoStorageKey, JSON.stringify(next)); }
      catch { setError('تعذّر حفظ الصورة على الجهاز. سلّم الواجب قبل إغلاق الصفحة.'); }
      return next;
    };
    setUploading(true);
    pendingUpload.current = update().catch((failure: unknown) => {
      const apiError = failure as { response?: { data?: { message?: string } } };
      setError(apiError.response?.data?.message || 'تعذّر رفع الصورة. حاول مرة أخرى.');
      return photos;
    });
    try { await pendingUpload.current; }
    finally { pendingUpload.current = null; setUploading(false); }
  };

  const handleAnswer = useCallback((qId: string, value: string) => {
    setAnswers((prev) => {
      const next = { ...prev };
      if (!value) {
        delete next[qId];
      } else {
        next[qId] = value;
      }
      const key = answerStorageKey;
      localStorage.setItem(key, JSON.stringify(next));
      return next;
    });
  }, [answerStorageKey]);

  const navigateTo = (idx: number) => {
    setDirection(idx > currentIdx ? 1 : -1);
    setCurrentIdx(idx);
  };

  const handleSubmit = async (force = false) => {
    if (!draftReady || loading) return;
    if (!force && pendingMissing > 0) {
      setShowConfirm(true);
      return;
    }
    setLoading(true);
    setError('');
    setShowConfirm(false);

    try {
      // If time expires during upload, include the finished attachment in the timed submission.
      const finalAnswers = pendingUpload.current ? buildSubmissions(await pendingUpload.current) : submissions;
      await homeworkService.submitHomework(homeworkId, finalAnswers, attempt.revisionId);
      
      // Clear localStorage answers and timer on success
      const key = answerStorageKey;
      localStorage.removeItem(key);
      localStorage.removeItem(photoStorageKey);
      localStorage.removeItem(`homework_attempt_${homeworkId}_start_time`);

      const res = await homeworkService.getHomeworkResult(homeworkId);
      setResult(res.data.data);
    } catch (err: unknown) {
      const apiError = err as { response?: { data?: { message?: string } } };
      setError(apiError.response?.data?.message || 'فشل في إرسال الواجب. حاول مرة أخرى.');
    } finally {
      setLoading(false);
    }
  };

  if (result) {
    return (
      <HomeworkResultPanel
        result={result}
        packageId={packageId}
        lessonId={lessonId}
        onRestart={onRestart}
      />
    );
  }

  const slideVariants = {
    initial: (d: number) => ({ x: d > 0 ? '40%' : '-40%', opacity: 0 }),
    active: { x: 0, opacity: 1, transition: { duration: 0.38, ease: 'easeOut' as const } },
    exit: (d: number) => ({ x: d < 0 ? '40%' : '-40%', opacity: 0, transition: { duration: 0.28, ease: 'easeIn' as const } }),
  };

  return (
    <div className="relative mx-auto max-w-3xl pb-16" role="form" aria-label={`واجب: ${attempt.title}`} dir="rtl">

      {/* ─── Countdown ─── */}
      {attempt.durationMinutes && draftReady && (
        <div className="mb-4 flex justify-start">
          <CountdownTimer
            startedAt={attempt.startedAt}
            durationMinutes={attempt.durationMinutes}
            remainingSeconds={attempt.remainingSeconds}
            onTimeExpired={() => handleSubmit(true)}
          />
        </div>
      )}

      {/* ─── Homework header ─── */}
      <div className="mb-6 rounded-3xl border border-border bg-card px-6 py-5">
        <h1 className="text-2xl font-black text-foreground">{attempt.title}</h1>
        {attempt.revisionId && (
          <p role="status" className="mt-3 rounded-xl bg-muted p-3 text-sm leading-7 text-foreground">
            استكمال الأسئلة المضافة فقط. إجاباتك السابقة محفوظة، والدرجة النهائية تشمل المحاولة كاملة.
          </p>
        )}
        {attempt.instructions && (
          <p className="mt-1.5 text-sm leading-7 text-muted-foreground">{attempt.instructions}</p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-4 text-sm font-black text-primary">
          {attempt.totalScore != null && <span>الدرجة الكلية: {attempt.totalScore} نقطة</span>}
          {attempt.passingScore && <span>درجة النجاح: {attempt.passingScore} نقطة</span>}
          {attempt.durationMinutes && <span>الزمن: {attempt.durationMinutes} دقيقة</span>}
        </div>
      </div>

      {/* ─── Error ─── */}
      {error && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 px-5 py-4 text-sm font-bold text-destructive"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {/* ─── Progress ─── */}
      <div className="mb-4 space-y-2">
        <div className="flex items-center justify-between text-xs font-black text-muted-foreground">
          <span>تقدمك في الواجب</span>
          <span>{answeredCount} من {totalQ} أسئلة</span>
        </div>
        <div
          className="h-2 rounded-full bg-muted"
          role="progressbar"
          aria-label="نسبة الأسئلة التي تمت الإجابة عنها"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          aria-valuetext={`${answeredCount} من ${totalQ} أسئلة تمت الإجابة عنها`}
        >
          <div
            className="h-full rounded-full bg-primary transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {/* ─── Question nav bubbles ─── */}
      {totalQ > 0 && (
        <div className="mb-5">
          <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold text-muted-foreground" aria-label="دليل حالات الأسئلة">
            <span>● الحالي</span>
            <span>✓ تمت الإجابة</span>
            <span>○ بدون إجابة</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {questions.map((q, idx) => {
              const isCurrent = idx === currentIdx;
              const hasAns = answeredQuestionIds.has(q.id);
              const stateLabel = isCurrent
                ? 'السؤال الحالي'
                : hasAns
                  ? 'تمت الإجابة'
                  : 'بدون إجابة';
              const stateMark = isCurrent ? '●' : hasAns ? '✓' : '○';

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => navigateTo(idx)}
                  disabled={loading}
                  title={`سؤال ${idx + 1}: ${stateLabel}`}
                  aria-label={`سؤال ${idx + 1}: ${stateLabel}`}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`relative flex h-11 w-11 items-center justify-center rounded-xl text-xs font-black transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-primary ${
                    isCurrent
                      ? 'scale-110 bg-primary text-primary-foreground shadow-[0_4px_12px_color-mix(in_srgb,var(--primary)_30%,transparent)]'
                      : hasAns
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400'
                        : 'bg-muted text-muted-foreground hover:bg-muted/80'
                  }`}
                >
                  <span aria-hidden="true" className="absolute left-1 top-0.5 text-xs leading-none">{stateMark}</span>
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ─── Question content ─── */}
      <div className="overflow-hidden rounded-3xl border border-border bg-card p-6 sm:p-8">
        <AnimatePresence mode="wait" custom={direction}>
          {currentQ && (
            <motion.div
              key={currentIdx}
              custom={direction}
              variants={slideVariants}
              initial="initial"
              animate="active"
              exit="exit"
            >
              <HomeworkQuestionCard
                q={currentQ}
                qIndex={currentIdx}
                totalCount={totalQ}
                answer={typeof answers[currentQ.id] === 'string' ? answers[currentQ.id] : ''}
                photoId={photos[currentQ.id]}
                onAnswer={handleAnswer}
              />
              {attempt.allowEssayPhotos && currentQ.questionType === 1 && (
                <EssayPhotoInput kind="homework" attemptId={attempt.submissionId} photoId={photos[currentQ.id]}
                  busy={uploading} disabled={loading || !draftReady} onChange={file => void handlePhoto(currentQ.id, file)} />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ─── Navigation footer ─── */}
      <div className="mt-4 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigateTo(currentIdx - 1)}
          disabled={currentIdx === 0 || loading}
          className="flex min-h-11 items-center gap-2 rounded-2xl border border-border bg-card px-5 py-3 text-sm font-black text-muted-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight className="h-4 w-4" />
          السابق
        </button>

        {currentIdx < totalQ - 1 ? (
          <button
            type="button"
            onClick={() => navigateTo(currentIdx + 1)}
            disabled={loading}
            className="flex min-h-11 items-center gap-2 rounded-2xl bg-primary px-6 py-3 text-sm font-black text-primary-foreground shadow-sm transition hover:opacity-90 hover:-translate-y-0.5 disabled:opacity-50"
          >
            التالي
            <ChevronLeft className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleSubmit(false)}
            disabled={loading || uploading || !draftReady}
            className="flex min-h-11 items-center gap-2 rounded-2xl bg-foreground px-7 py-3 text-sm font-black text-background shadow-sm transition hover:opacity-90 hover:-translate-y-0.5 disabled:opacity-60"
          >
            {loading ? (
              'جاري التسليم...'
            ) : (
              <>
                تسليم الواجب
                <Send className="h-4 w-4" />
              </>
            )}
          </button>
        )}
      </div>

      {/* ─── Confirm submit dialog ─── */}
      <ConfirmDialog
        open={showConfirm}
        variant="warning"
        title="أسئلة بدون إجابة"
        description={`هناك ${pendingMissing} ${pendingMissing === 1 ? 'سؤال لم تُجب عليه' : 'أسئلة لم تُجب عليها'} بعد. هل تريد التسليم على أي حال؟`}
        confirmLabel="نعم، سلّم الآن"
        cancelLabel="إكمال الأسئلة أولاً"
        onConfirm={() => { void handleSubmit(true); }}
        onCancel={() => setShowConfirm(false)}
      />
    </div>
  );
}
