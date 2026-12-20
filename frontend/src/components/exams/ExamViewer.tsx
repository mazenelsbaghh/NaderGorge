'use client';

import { AnswerGradingFeedback } from '@/components/assessment/AnswerGradingFeedback';

import { useState, useEffect, useId, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  XCircle,
  RotateCcw,
  ArrowRight,
  AlertTriangle,
  ShieldCheck,
  ShieldX,
  ChevronRight,
  ChevronLeft,
  Lightbulb,
  SkipForward,
  Send,
  BookOpen,
  RefreshCw,
  Split,
} from 'lucide-react';
import {
  ActiveExamAttemptDto,
  ExamAttemptGradingStatusDto,
  ExamResultDto,
  examService,
  AnswerSubmissionDto,
} from '@/services/exam-service';
import { resolveMediaUrl } from '@/utils/resolve-media-url';
import { CountdownTimer } from '@/components/exams/CountdownTimer';
import { PartialAssessmentResultSummary } from '@/components/assessment/PartialAssessmentResultSummary';
import { normalizeQuestionRichText } from '@/lib/question-text';
import { EssayPhoto } from '@/components/assessment/EssayPhoto';
import { EssayPhotoInput } from './EssayPhotoInput';
import { photoKey } from '@/lib/exam-draft-session';
import { useExamDraft } from '@/hooks/use-exam-draft';
import { useLessonFocusStore } from '@/stores/lesson-focus-store';
import { FindTheMistakeInteract } from '@/components/exams/FindTheMistakeInteract';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { QuestionImage } from '@/components/assessment/QuestionImage';
import { QuestionCorrection } from '@/components/assessment/QuestionCorrection';
import { usePlatformEvents } from '@/hooks/usePlatformEvents';

const essayScoreExplanations = {
  NotApplicable: 'لا توجد أسئلة مقالية في هذا الامتحان.',
  Pending: 'الدرجة بدون المقالي — ستُضاف درجته بعد اكتمال التصحيح.',
  PartiallyIncluded: 'الدرجة تشمل المقالي الذي اكتمل تصحيحه فقط، وباقي المقالي قيد التصحيح.',
  Included: 'الدرجة تشمل المقالي — اكتمل تصحيح الأسئلة المقالية.',
  Excluded: 'الدرجة بدون المقالي — المقالي غير محتسب في درجة هذا الامتحان.',
};

// ─── Result Panel ───────────────────────────────────────────────────────────────

export function ExamResultPanel({
  result,
  packageId,
  lessonId,
  onRestart,
  onResultRefresh,
  returnHref,
  returnLabel,
}: {
  result: ExamResultDto;
  packageId?: string;
  lessonId?: string;
  onRestart?: () => Promise<void> | void;
  onResultRefresh?: (result: ExamResultDto) => void;
  returnHref?: string;
  returnLabel?: string;
}) {
  const router = useRouter();
  const answersVisible = result.answersVisible !== false;
  const scoreExplanation = result.essayScoreStatus ? essayScoreExplanations[result.essayScoreStatus] : undefined;
  const reviewedQuestions = answersVisible ? result.questions ?? [] : [];
  const resolvedPackageId = packageId ?? result.packageId;
  const resolvedLessonId = lessonId ?? result.lessonId;
  const answeredCount = reviewedQuestions.filter((q) => q.isAnswered).length;
  const skippedCount = reviewedQuestions.filter((q) => !q.isAnswered).length;
  const scoreVisible = result.scoreVisible !== false && result.scoreAchieved != null && result.totalScore != null;
  const accuracy = result.totalScore != null && result.totalScore > 0 && result.scoreAchieved != null
    ? Math.round((result.scoreAchieved / result.totalScore) * 100) : 0;
  const hasReviewData = reviewedQuestions.length > 0;
  const [gradingStatus, setGradingStatus] = useState<ExamAttemptGradingStatusDto | null>(null);
  const [gradingError, setGradingError] = useState('');
  const [gradingRefreshVersion, setGradingRefreshVersion] = useState(0);
  const [answerRefreshVersion, setAnswerRefreshVersion] = useState(0);
  usePlatformEvents({
    onExamResultReady: ({ attemptId, examId }) => {
      if (attemptId !== result.attemptId && examId !== result.examId) return;
      setAnswerRefreshVersion(version => version + 1);
      if (result.resultState !== 'Completed')
        setGradingRefreshVersion(version => version + 1);
    },
  });

  useEffect(() => {
    if (answerRefreshVersion === 0) return;
    let cancelled = false;
    examService.getAttemptResult(result.attemptId).then(response => {
      if (!cancelled) {
        onResultRefresh?.(response.data.data);
        setGradingError('');
      }
    }).catch(() => {
      if (!cancelled) setGradingError('تعذر تحديث ظهور الإجابات. حاول تحديث النتيجة.');
    });
    return () => { cancelled = true; };
  }, [answerRefreshVersion, onResultRefresh, result.attemptId]);

  useEffect(() => {
    if (result.resultState === 'Completed') {
      setGradingStatus(null);
      setGradingError('');
      return;
    }
    let isCancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const loadGradingStatus = async () => {
      try {
        const response = await examService.getGradingStatus(result.attemptId);
        if (isCancelled) return;
        setGradingStatus(response.data.data);
        setGradingError('');
        if (response.data.data.resultState === 'Completed' && result.resultState !== 'Completed') {
          const resultResponse = await examService.getAttemptResult(result.attemptId);
          if (!isCancelled) {
            onResultRefresh?.(resultResponse.data.data);
          }
        } else if (response.data.data.resultState !== 'Completed' && response.data.data.resultState !== 'RequiresCompletion') {
          timeoutId = setTimeout(() => { void loadGradingStatus(); }, 5000);
        }
      } catch {
        if (isCancelled) return;
        setGradingError('تعذر تحديث حالة تصحيح الأسئلة المقالية الآن.');
        timeoutId = setTimeout(() => { void loadGradingStatus(); }, 10000);
      }
    };
    void loadGradingStatus();
    return () => {
      isCancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [onResultRefresh, result.attemptId, result.resultState, gradingRefreshVersion]);

  const effectiveResultState = gradingStatus?.resultState ?? result.resultState;
  const essayStatusLabels: Record<string, string> = {
    WaitAI: 'بانتظار الذكاء الاصطناعي',
    AIScored: 'تم التقييم المبدئي',
    WaitTeacher: 'بانتظار المعلم',
    TeacherGraded: 'اكتمل التصحيح',
  };
  const isFinalResult = result.resultState === 'Completed';
  const needsTeacherReview = effectiveResultState === 'PartiallyGraded';
  const pendingEssayCount = gradingStatus?.essays.filter((essay) => essay.status !== 'TeacherGraded').length ?? 0;
  const wrongQuestions = isFinalResult
    ? reviewedQuestions.filter((q) => !q.isExcludedFromScore && q.isAnswered && !q.isCorrect)
    : [];

  if (effectiveResultState === 'RequiresCompletion') {
    return (
      <section className="mx-auto max-w-2xl space-y-4 rounded-xl border border-border bg-card p-6 text-start" dir="rtl" aria-live="polite">
        <h2 className="text-xl font-bold text-foreground">فيه أسئلة مضافة تحتاج استكمالها</h2>
        <p className="text-sm leading-7 text-muted-foreground">إجاباتك السابقة محفوظة. استكمل الأسئلة الجديدة علشان تظهر النتيجة المحدثة.</p>
        <button type="button" onClick={() => onRestart ? void onRestart() : router.refresh()}
          className="min-h-11 rounded-xl bg-primary px-5 py-3 font-bold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
          استكمال الأسئلة
        </button>
      </section>
    );
  }

  if (!isFinalResult && !result.partialResult) {
    return (
      <section className="mx-auto flex min-h-[420px] max-w-2xl flex-col items-center justify-center rounded-3xl border border-amber-200/70 bg-amber-50/70 p-8 text-center dark:border-amber-800/40 dark:bg-amber-950/20" dir="rtl" aria-live="polite">
        <div className="flex h-20 w-20 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400">
          <RefreshCw className={`h-10 w-10 ${needsTeacherReview ? '' : 'animate-spin'}`} aria-hidden="true" />
        </div>
        <p className="mt-6 text-xs font-black uppercase tracking-widest text-amber-700 dark:text-amber-400">{needsTeacherReview ? 'بانتظار مراجعة المدرس' : 'جاري التصحيح بالذكاء الاصطناعي'}</p>
        <h2 className="mt-3 text-2xl font-black text-foreground">{needsTeacherReview ? 'إجاباتك المقالية محفوظة للمراجعة' : 'بنراجع إجاباتك المقالية الآن'}</h2>
        <p className="mt-3 max-w-md text-sm font-bold leading-7 text-muted-foreground">
          {needsTeacherReview
            ? 'بعض الإجابات محتاجة مراجعة المدرس. النتيجة النهائية هتظهر تلقائيًا بعد اكتمال التصحيح.'
            : 'النتيجة النهائية هتظهر تلقائيًا فور الانتهاء. لو التصحيح اتعطل، النظام هيعيد المحاولة تلقائيًا. تقدر تخرج وترجع في أي وقت.'}
        </p>
        <p className="mt-4 rounded-full bg-background/70 px-4 py-2 text-sm font-black text-amber-700 dark:text-amber-400">
          {pendingEssayCount > 0 ? `${needsTeacherReview ? 'بانتظار مراجعة' : 'جاري تصحيح'} ${pendingEssayCount} سؤال مقالي` : 'جاري تجهيز النتيجة'}
        </p>
        {!result.blocksNextLesson && resolvedLessonId && resolvedPackageId && (
          <p className="mt-4 max-w-md text-sm font-bold leading-7 text-muted-foreground">
            تقدر ترجع للحصة وتكمل التعلم أثناء انتظار التصحيح. إجاباتك محفوظة.
          </p>
        )}
        {gradingError && <p className="mt-4 text-sm font-bold text-destructive">{gradingError}</p>}
        <button
          type="button"
          onClick={() => router.push(returnHref ?? (resolvedLessonId && resolvedPackageId ? `/student/packages/${resolvedPackageId}/lessons/${resolvedLessonId}` : resolvedPackageId ? `/student/packages/${resolvedPackageId}` : '/student'))}
          className="mt-8 inline-flex min-h-12 items-center gap-2 rounded-2xl border border-border bg-background px-6 py-3 text-sm font-black text-foreground transition hover:bg-muted"
        >
          {returnLabel ?? (resolvedLessonId && resolvedPackageId ? 'العودة للحصة' : 'العودة الآن')}
          <ArrowRight className="h-4 w-4" />
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6 pb-16" dir="rtl">
      {result.partialResult && !isFinalResult ? (
        <PartialAssessmentResultSummary partial={result.partialResult} error={gradingError}
          answersVisible={answersVisible} scoreExplanation={scoreExplanation}
          canContinue={!result.blocksNextLesson}
          returnHref={returnHref ?? (resolvedLessonId && resolvedPackageId
            ? `/student/packages/${resolvedPackageId}/lessons/${resolvedLessonId}` : '/student')}
          returnLabel={returnLabel ?? (resolvedLessonId ? 'العودة للحصة' : 'العودة للتعلم')} />
      ) : <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        className={`relative overflow-hidden rounded-3xl border p-8 sm:p-10 ${
          result.isPassed
            ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800/40'
            : 'bg-destructive/5 border-destructive/20'
        }`}
      >
        {/* Decorative circle */}
        <div
          className={`absolute -left-10 -top-10 h-48 w-48 rounded-full opacity-20 ${
            result.isPassed ? 'bg-emerald-400' : 'bg-destructive'
          }`}
          style={{ filter: 'blur(40px)' }}
        />

        <div className="relative z-10 flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-3">
            <div
              className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-black tracking-widest uppercase ${
                result.isPassed
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-400'
                  : 'bg-destructive/10 text-destructive'
              }`}
            >
              {result.isPassed ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : (
                <ShieldX className="h-3.5 w-3.5" />
              )}
              {result.isPassed ? 'اجتزت الاختبار' : 'محاولة تحتاج مراجعة'}
            </div>

            <h2 className="text-4xl font-black text-foreground sm:text-5xl">
              {result.isPassed ? 'ممتاز!' : result.allowRetake === false ? 'راجع نتيجتك' : 'حاول مرة أخرى'}
            </h2>

            <p className="max-w-lg text-sm leading-relaxed text-muted-foreground">
              {!answersVisible ? 'درجتك محفوظة. سنقوم بإبلاغك عند ظهور الإجابات.' : result.isPassed
                ? 'أجدت في هذا الامتحان. راجع ورقتك بالتفاصيل واعرف نقاط قوتك.'
                : 'إجاباتك وأماكن الخطأ ظاهرة أدناه مع الإجابات الصحيحة.'}
            </p>
            {scoreExplanation && <p className="text-sm font-bold leading-7 text-foreground">{scoreExplanation}</p>}
          </div>

          <div
            className={`flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-2xl ${
              result.isPassed
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-400'
                : 'bg-destructive/10 text-destructive'
            }`}
          >
            {result.isPassed ? (
              <CheckCircle2 className="h-10 w-10" />
            ) : (
              <XCircle className="h-10 w-10" />
            )}
            {scoreVisible && <span className="mt-1 text-xs font-black">{accuracy}%</span>}
          </div>
        </div>

        {/* Stats row */}
        <div className="relative z-10 mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            ...(scoreVisible ? [{ label: 'الدرجة', value: `${result.scoreAchieved} / ${result.totalScore}` }] : []),
            ...(scoreVisible ? [{ label: 'الدقة', value: `${accuracy}%` }] : []),
            { label: 'التقييم', value: result.evaluation },
            { label: 'الإجابات', value: hasReviewData ? `${answeredCount}` : '—' },
            { label: 'تم تخطيها', value: hasReviewData ? `${skippedCount}` : '—' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl bg-background/60 px-4 py-3 backdrop-blur-sm border border-border/50"
            >
              <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">{stat.label}</p>
              <p className="mt-0.5 text-lg font-black text-foreground">{stat.value}</p>
            </div>
          ))}
        </div>

        {/* Alerts */}
        {result.isTimeExpired && (
          <div className="relative z-10 mt-4 flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm font-bold text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            انتهى الوقت وتم حفظ ورقتك تلقائيًا.
          </div>
        )}

        {effectiveResultState !== 'Completed' && (
          <div className="relative z-10 mt-4 flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm font-bold text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            النتيجة غير نهائية — هناك أسئلة مقالية قيد التصحيح. يتم التحديث تلقائيًا.
          </div>
        )}

        {gradingError && effectiveResultState !== 'Completed' && (
          <div className="relative z-10 mt-4 rounded-xl bg-destructive/10 px-4 py-3 text-sm font-bold text-destructive">
            {gradingError}
          </div>
        )}

        {/* Essay status */}
        {gradingStatus && gradingStatus.essays.length > 0 && effectiveResultState !== 'Completed' && (
          <div className="relative z-10 mt-4 rounded-xl bg-background/60 p-4 backdrop-blur-sm border border-border/50">
            <p className="mb-3 text-xs font-black uppercase tracking-widest text-muted-foreground">
              حالة الأسئلة المقالية
            </p>
            <div className="space-y-2">
              {gradingStatus.essays.map((essay, idx) => (
                <div
                  key={essay.essaySubmissionId}
                  className="flex items-center justify-between rounded-lg bg-background/70 px-3 py-2 border border-border/30"
                >
                  <span className="text-sm font-bold text-foreground">سؤال مقالي {idx + 1}</span>
                  <span className="rounded-full bg-amber-100 dark:bg-amber-900/40 px-3 py-0.5 text-xs font-black text-amber-700 dark:text-amber-400">
                    {essayStatusLabels[essay.status] ?? essay.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CTA buttons */}
        <div className="relative z-10 mt-6 flex flex-wrap gap-3">
          {isFinalResult && !result.isPassed && result.allowRetake !== false && onRestart && (
            <button
              type="button"
              onClick={() => { void onRestart?.(); }}
              className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-foreground px-6 py-3 text-sm font-black text-background transition hover:opacity-90 focus-visible:ring-2 focus-visible:ring-primary"
            >
              <RotateCcw className="h-4 w-4" />
              إعادة الامتحان
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              router.push(
                returnHref ??
                (resolvedLessonId && resolvedPackageId
                  ? `/student/packages/${resolvedPackageId}/lessons/${resolvedLessonId}`
                  : resolvedPackageId
                    ? `/student/packages/${resolvedPackageId}`
                    : '/student')
              )
            }
            className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-primary px-6 py-3 text-sm font-black text-primary-foreground shadow-sm transition hover:opacity-90 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-primary"
          >
            {returnLabel ?? 'العودة للحصة'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </motion.div>}

      {/* ─── Wrong answers summary ─── */}
      {wrongQuestions.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-3xl border border-border bg-card p-6 sm:p-8"
        >
          <h3 className="text-xl font-black text-foreground">نقاط الضعف في هذه المحاولة</h3>
          <p className="mt-1 text-sm text-muted-foreground">راجع الأجزاء الناقصة وسبب خصم الدرجة في هذه الأسئلة.</p>

          <div className="mt-5 space-y-3">
            {wrongQuestions.map((q) => (
              <article
                key={`wrong-${q.examQuestionId}`}
                className="rounded-2xl border border-destructive/20 bg-destructive/5 p-5"
              >
                <div className="mb-3 flex items-center justify-between gap-4">
                  <span className="rounded-full bg-destructive/10 px-3 py-1 text-xs font-black text-destructive">
                    سؤال {q.order}
                  </span>
                  <span className="text-xs font-black text-muted-foreground">{q.pointsAwarded}{q.maximumPoints != null ? ` من ${q.maximumPoints}` : ''} نقطة</span>
                </div>
                <div
                  className="text-base font-bold leading-8 text-foreground"
                  dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(q.questionText) }}
                />
                <div className="mt-3">
                  <QuestionImage imageUrl={q.imageUrl} alt={`صورة سؤال الامتحان ${q.order}`} />
                </div>
                <p className="mt-3 text-sm font-bold text-muted-foreground">
                  إجابتك:{' '}
                  {q.studentAudioUrl ? (
                    <span className="block mt-1">
                      <audio controls className="h-9 w-full" preload="none">
                        <source src={resolveMediaUrl(q.studentAudioUrl)} />
                      </audio>
                    </span>
                  ) : (
                    <span className="font-black text-foreground" dir="auto" dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(q.selectedOptionText || (q.photoId ? 'إجابة مصوّرة' : 'لم تُجب')) }} />
                  )}
                </p>
                {q.photoId && <EssayPhoto path={`/exams/attempts/${result.attemptId}/photos/${q.photoId}`} />}
                {q.correctOptionText && (
                  <p className="mt-1 text-sm font-bold text-emerald-600 dark:text-emerald-400">
                    الصحيح: <span dir="auto" dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(q.correctOptionText) }} />
                  </p>
                )}
                <QuestionCorrection writtenCorrection={q.writtenCorrection} audioUrl={q.audioUrl} />
                <AnswerGradingFeedback feedback={q.gradingFeedback} />
              </article>
            ))}
          </div>
        </motion.section>
      )}

      {/* ─── Full review ─── */}
      {!answersVisible && (
        <section className="space-y-3 rounded-3xl border border-border bg-card p-6" aria-live="polite">
          <h3 className="text-xl font-black text-foreground">الدرجة متاحة، والإجابات لم تُفتح بعد</h3>
          <p className="text-sm leading-7 text-muted-foreground">سنقوم بإبلاغك عند ظهور الإجابات. ستتمكن من مراجعة إجاباتك والتصحيح من نفس النتيجة دون إعادة الامتحان.</p>
          {gradingError && <p role="alert" className="text-sm text-destructive">{gradingError}</p>}
          <button type="button" onClick={() => setAnswerRefreshVersion(version => version + 1)}
            className="min-h-11 rounded-xl border border-border px-4 py-2 font-bold text-foreground">تحديث النتيجة</button>
        </section>
      )}
      {answersVisible && (isFinalResult || result.partialResult) && (
        <motion.section
          initial={result.partialResult ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-3xl border border-border bg-card p-6 sm:p-8"
        >
          <h3 className="text-xl font-black text-foreground">مراجعة الورقة كاملة</h3>
          <p className="mt-1 text-sm text-muted-foreground">كل سؤال بإجابتك وحالة تصحيحه.</p>

          {hasReviewData ? (
            <div className="mt-5 space-y-3">
              {reviewedQuestions.map((q) => {
                const hasPartialCredit = q.isAnswered && !q.isCorrect && q.pointsAwarded > 0;
                return (
                  <article
                    key={q.examQuestionId}
                    className={`rounded-2xl border p-5 transition-colors ${
                      q.isPendingGrading
                        ? 'border-amber-200/60 bg-amber-50/40 dark:border-amber-800/40 dark:bg-amber-950/20'
                        : q.isExcludedFromScore
                        ? 'border-border bg-muted/20'
                        : q.isAnswered
                        ? q.isCorrect
                          ? 'border-emerald-200/60 bg-emerald-50/40 dark:border-emerald-800/40 dark:bg-emerald-950/20'
                          : hasPartialCredit
                            ? 'border-amber-200/60 bg-amber-50/40 dark:border-amber-800/40 dark:bg-amber-950/20'
                            : 'border-destructive/20 bg-destructive/5'
                        : 'border-amber-200/60 bg-amber-50/40 dark:border-amber-800/40 dark:bg-amber-950/20'
                    }`}
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                      <span className="rounded-full bg-background/70 px-3 py-1 text-xs font-black text-muted-foreground border border-border/50">
                        سؤال {q.order}
                      </span>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-black ${
                          q.isPendingGrading
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-400'
                            : q.isExcludedFromScore
                            ? 'bg-muted text-muted-foreground'
                            : !q.isAnswered
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-400'
                            : q.isCorrect
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-400'
                              : hasPartialCredit
                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-400'
                                : 'bg-destructive/10 text-destructive'
                        }`}
                      >
                        {q.isPendingGrading ? 'قيد التصحيح' : q.isExcludedFromScore ? 'بدون تصحيح' : !q.isAnswered ? 'عديت السؤال ده' : q.isCorrect ? 'صحيحة ✓' : hasPartialCredit ? 'صحيحة جزئيًا' : 'خاطئة ✗'}
                      </span>
                    </div>

                    <p className="mb-3 text-xs font-black text-muted-foreground">
                      {q.isPendingGrading ? 'درجة المقالي تُضاف بعد التصحيح' : q.isExcludedFromScore ? 'المقالي مستبعد من حساب الدرجة النهائية' : <>{q.pointsAwarded}{q.maximumPoints != null ? ` من ${q.maximumPoints}` : ''} نقطة</>}
                    </p>

                    <div
                      className="text-base font-bold leading-8 text-foreground"
                      dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(q.questionText) }}
                    />
                    <div className="mt-3">
                      <QuestionImage imageUrl={q.imageUrl} alt={`صورة سؤال الامتحان ${q.order}`} />
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl bg-background/60 border border-border/40 p-4">
                        <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">{q.isAnswered ? 'إجابتك' : 'حالة السؤال'}</p>
                        {q.photoId && <EssayPhoto path={`/exams/attempts/${result.attemptId}/photos/${q.photoId}`} />}
                        {q.isAnswered ? (
                          q.studentAudioUrl ? (
                            <div className="mt-2">
                              <audio controls className="h-9 w-full" preload="none">
                                <source src={resolveMediaUrl(q.studentAudioUrl)} />
                              </audio>
                              {q.selectedOptionText && (
                                <p className="mt-2 text-sm font-bold leading-6 text-foreground" dir="auto" dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(q.selectedOptionText) }} />
                              )}
                            </div>
                          ) : (
                            <p className="mt-1.5 text-sm font-bold leading-6 text-foreground" dir="auto" dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(q.selectedOptionText || (q.photoId ? 'إجابة مصوّرة' : 'لم تختر إجابة.')) }} />
                          )
                        ) : (
                          <p className="mt-1.5 text-sm font-bold leading-6 text-amber-600 dark:text-amber-400">عديت السؤال ده</p>
                        )}
                      </div>

                      {q.correctOptionText ? (
                        <div className="rounded-xl bg-background/60 border border-border/40 p-4">
                          <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                            {q.isPendingGrading ? 'الإجابة النموذجية' : 'الإجابة الصحيحة'}
                          </p>
                          <p className="mt-1.5 text-sm font-bold leading-6 text-emerald-600 dark:text-emerald-400" dir="auto" dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(q.correctOptionText) }} />
                          <QuestionCorrection writtenCorrection={q.writtenCorrection} audioUrl={q.audioUrl} />
                        </div>
                      ) : (
                        <div className="rounded-xl bg-muted/30 border border-border/30 p-4">
                          <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                            ملاحظات
                          </p>
                          {q.writtenCorrection || q.audioUrl ? (
                            <QuestionCorrection writtenCorrection={q.writtenCorrection} audioUrl={q.audioUrl} />
                          ) : (
                            <p className="mt-1.5 text-sm font-bold leading-6 text-muted-foreground">
                              لا توجد ملاحظات.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                    <AnswerGradingFeedback feedback={q.gradingFeedback} />
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="mt-5 rounded-2xl border border-dashed border-border bg-muted/30 px-5 py-10 text-center">
              <BookOpen className="mx-auto mb-3 h-8 w-8 text-primary/40" />
              <p className="text-sm font-bold text-muted-foreground">لا توجد تفاصيل أسئلة متاحة لهذه النتيجة بعد.</p>
            </div>
          )}
        </motion.section>
      )}
    </div>
  );
}

// ─── Question Card ──────────────────────────────────────────────────────────────

function QuestionCard({
  q,
  qIndex,
  totalCount,
  answers,
  skipped,
  hiddenOptions,
  hasUsedFiftyFifty,
  hasUsedHint,
  revealedHintId,
  examId,
  attemptId,
  loading,
  onAnswer,
  photoInput,
  onSkip,
  onUseFiftyFifty,
  onUseHint,
  hasUsedSwap,
  onUseSwap,
}: {
  q: ActiveExamAttemptDto['questions'][number];
  qIndex: number;
  totalCount: number;
  answers: Record<string, string>;
  skipped: Set<string>;
  hiddenOptions: Set<string>;
  hasUsedFiftyFifty: boolean;
  hasUsedHint: boolean;
  revealedHintId: string | null;
  examId: string;
  attemptId: string;
  loading: boolean;
  photoInput?: React.ReactNode;
  onAnswer: (qId: string, value: string) => void;
  onSkip: () => void;
  onUseFiftyFifty: (hiddenIds: string[]) => void;
  onUseHint: (qId: string) => void;
  hasUsedSwap: boolean;
  onUseSwap: (qId: string) => void;
}) {
  const isSkipped = skipped.has(q.id);
  const hasAnswer = !!(answers[q.id] || answers[photoKey(q.id)]);
  const hintRevealed = revealedHintId === q.id;
  const essayAnswerId = useId();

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
              {q.points} {q.points === 1 ? 'نقطة' : 'نقاط'}
            </span>
            {hasAnswer && (
              <span className="rounded-full bg-emerald-100 dark:bg-emerald-900/40 px-3 py-1 text-xs font-black text-emerald-700 dark:text-emerald-400">
                تمت الإجابة ✓
              </span>
            )}
            {isSkipped && !hasAnswer && (
              <span className="rounded-full bg-amber-100 dark:bg-amber-900/40 px-3 py-1 text-xs font-black text-amber-700 dark:text-amber-400">
                متخطى
              </span>
            )}
          </div>
          <div
            className="text-xl font-black leading-8 text-foreground sm:text-2xl"
            dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(q.text) }}
          />
          <div className="mt-4">
            <QuestionImage imageUrl={q.imageUrl} alt={`صورة سؤال الامتحان ${qIndex + 1}`} />
          </div>
        </div>
      </div>

      {/* Lifeline toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        {q.type !== 'Essay' && q.type !== 'FindTheMistake' && (q.options?.length ?? 0) > 2 && (
          <button
            type="button"
            disabled={hasUsedFiftyFifty || loading}
            onClick={async () => {
              if (hasUsedFiftyFifty) return;
              try {
                const res = await examService.useFiftyFifty(examId, attemptId, q.id);
                if (res.data.data) onUseFiftyFifty(res.data.data);
              } catch { /* ignore */ }
            }}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${
              hasUsedFiftyFifty
                ? 'cursor-not-allowed border-border bg-muted/50 text-muted-foreground/50'
                : 'border-amber-300/50 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/30 dark:text-amber-400 dark:hover:bg-amber-900/40'
            }`}
          >
            <Split className="h-3.5 w-3.5" />
            حذف إجابتين
          </button>
        )}

        {q.hintText && (
          <button
            type="button"
            disabled={(hasUsedHint && !hintRevealed) || loading}
            onClick={() => { if (!hasUsedHint) onUseHint(q.id); }}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${
              hasUsedHint && !hintRevealed
                ? 'cursor-not-allowed border-border bg-muted/50 text-muted-foreground/50'
                : 'border-primary/30 bg-primary/5 text-primary hover:bg-primary/10'
            }`}
          >
            <Lightbulb className="h-3.5 w-3.5" />
            تلميح
          </button>
        )}

        <button
          type="button"
          disabled={hasUsedSwap || loading || hasAnswer}
          onClick={() => { if (!hasUsedSwap) onUseSwap(q.id); }}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${
            hasUsedSwap || hasAnswer
              ? 'cursor-not-allowed border-border bg-muted/50 text-muted-foreground/50'
              : 'border-blue-300/50 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40'
          }`}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          تغيير السؤال
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={onSkip}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-transparent px-3.5 py-2 text-sm font-bold text-muted-foreground transition hover:bg-muted"
        >
          <SkipForward className="h-3.5 w-3.5" />
          تخطي
        </button>
      </div>

      {/* Hint block */}
      <AnimatePresence>
        {hintRevealed && q.hintText && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="rounded-2xl border border-primary/20 bg-primary/5 px-5 py-4 text-sm leading-7 text-foreground">
              <span className="font-black text-primary">تلميح: </span>
              {q.hintText}
            </div>
          </motion.div>
        )}
      </AnimatePresence>


      {/* ─── Answer area ─── */}
      <div className="border-t border-border/50 pt-5">
        {q.type === 'FindTheMistake' && q.baseText ? (
          <FindTheMistakeInteract
            baseText={q.baseText}
            selectedText={answers[q.id] || null}
            onSelect={(selectedText) => {
              if (!selectedText) {
                onAnswer(q.id, '');
              } else {
                onAnswer(q.id, selectedText);
              }
            }}
            disabled={loading}
          />
        ) : q.type === 'Essay' ? (
          <div>
            <label htmlFor={essayAnswerId} className="mb-2 block text-sm font-black text-foreground">
              إجابتك المقالية
            </label>
            <textarea
              id={essayAnswerId}
              className="w-full rounded-2xl border border-border bg-background/70 px-5 py-4 text-base font-bold text-foreground outline-none placeholder:text-muted-foreground/50 focus:border-primary focus:ring-2 focus:ring-primary/20 min-h-[160px] resize-none"
              placeholder="اكتب إجابتك هنا..."
              value={answers[q.id] || ''}
              disabled={loading}
              onChange={(e) => onAnswer(q.id, e.target.value)}
            />
            {photoInput}
          </div>
        ) : (
          <div className="space-y-3">
            {q.options.map((opt, optIdx) => {
              if (hiddenOptions.has(opt.id)) return null;
              const isSelected = answers[q.id] === opt.id;
              return (
                <label
                  key={opt.id}
                  className={`group flex cursor-pointer items-start gap-4 rounded-2xl border p-5 transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 hover:border-primary/40 hover:bg-primary/5 ${
                    isSelected
                      ? 'border-primary bg-primary/8 shadow-sm'
                      : 'border-border bg-background/50'
                  }`}
                >
                  <input
                    type="radio"
                    name={`q-${q.id}`}
                    value={opt.id}
                    checked={isSelected}
                    disabled={loading}
                    onChange={() => onAnswer(q.id, opt.id)}
                    className="sr-only"
                    aria-label={opt.text}
                  />
                  {/* Option letter indicator */}
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-black transition-colors duration-200 mt-[-2px] ${
                      isSelected
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground group-hover:bg-primary/15 group-hover:text-primary'
                    }`}
                  >
                    {String.fromCharCode(0x0627 + optIdx) /* أ ب ج د */}
                  </span>
                  <span className="flex-1 text-base font-bold leading-7 text-foreground" dir="auto" dangerouslySetInnerHTML={{ __html: normalizeQuestionRichText(opt.text) }} />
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

// ─── Main Exam Viewer ───────────────────────────────────────────────────────────

export function ExamViewer({
  examId,
  examTitle,
  examDescription,
  attempt,
  packageId,
  lessonId,
  onRestart,
  resultReturnHref,
  resultReturnLabel,
}: {
  examId: string;
  examTitle: string;
  examDescription: string;
  attempt: ActiveExamAttemptDto;
  packageId?: string;
  lessonId?: string;
  onRestart?: () => Promise<void> | void;
  resultReturnHref?: string;
  resultReturnLabel?: string;
}) {
  const draft = useExamDraft(examId, attempt);
  const answers = draft.answers;
  const draftRestored = draft.ready;
  const draftId = `${attempt.attemptId}${attempt.revisionId ? `_${attempt.revisionId}` : ''}`;
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);
  const uploadRef = useRef<Promise<void> | null>(null);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState('');

  const changePhoto = (questionId: string, file: File | null) => {
    if (uploadRef.current || submittingRef.current) return;
    setPhotoError('');
    if (!file) {
      draft.edit(photoKey(questionId), '');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setPhotoError('اختر صورة لا يزيد حجمها عن ١٠ ميجابايت.');
      return;
    }
    setUploading(true);
    uploadRef.current = examService.uploadPhoto(examId, attempt, questionId, file)
      .then(id => { draft.edit(photoKey(questionId), id); })
      .catch((failure: { response?: { data?: { message?: string } } }) => {
        setPhotoError(failure.response?.data?.message || 'تعذر رفع الصورة. راجع الاتصال وحاول مرة أخرى.');
      })
      .finally(() => { uploadRef.current = null; setUploading(false); });
  };
  const [result, setResult] = useState<ExamResultDto | null>(null);
  const [error, setError] = useState('');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [totalScore, setTotalScore] = useState(attempt.totalScore);
  // Lifelines
  const [hasUsedFiftyFifty, setHasUsedFiftyFifty] = useState(false);
  const [hasUsedHint, setHasUsedHint] = useState(false);
  const [hiddenOptions, setHiddenOptions] = useState<Set<string>>(new Set());
  const [revealedHintId, setRevealedHintId] = useState<string | null>(null);
  const [hasUsedSwap, setHasUsedSwap] = useState(false);

  // Confirm submit dialog state
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingMissing, setPendingMissing] = useState(0);

  const { setFocusMode } = useLessonFocusStore();
  useEffect(() => {
    setFocusMode(true);
    return () => setFocusMode(false);
  }, [setFocusMode]);

  useEffect(() => {
    setSkipped(new Set());
    setHiddenOptions(new Set());
    setHasUsedFiftyFifty(false);
    setHasUsedHint(false);
    setRevealedHintId(null);
    setHasUsedSwap(false);
    setCurrentIdx(0);
    setTotalScore(attempt.totalScore);
    setError('');
    setResult(null);
  }, [attempt.totalScore, draftId]);

  const [orderedQuestions, setOrderedQuestions] = useState<ActiveExamAttemptDto['questions']>([]);
  useEffect(() => {
    if (attempt.questions?.length > 0) {
      setOrderedQuestions(attempt.questions);
    }
  }, [attempt.questions]);

  const handleAnswer = (questionId: string, answer: string) => {
    if (!submittingRef.current && !loading) draft.edit(questionId, answer);
  };

  const handleSwap = async (qId: string) => {
    if (hasUsedSwap) return;
    try {
      setLoading(true);
      setError('');
      await draft.flush();
      const res = await examService.swapQuestion(examId, attempt.attemptId, qId);
      if (res.data.data) {
        setHasUsedSwap(true);
        setTotalScore(res.data.data.totalScore);
        const newQuestion = res.data.data.question;
        
        setOrderedQuestions(prev => {
           const next = [...prev];
           const idx = next.findIndex(x => x.id === qId);
           if (idx !== -1) next[idx] = newQuestion;
           return next;
        });

        draft.edit(qId, '');
        if (answers[photoKey(qId)]) draft.edit(photoKey(qId), '');
        setSkipped(prev => { const next = new Set(prev); next.delete(qId); return next; });
      }
    } catch (err: unknown) {
      const apiError = err as { response?: { data?: { message?: string } } };
      setError(apiError.response?.data?.message || 'تعذر تبديل السؤال. قد لا يوجد أسئلة بديلة.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (isTimeout = false) => {
    if (!draftRestored || submittingRef.current) return;
    if (!isTimeout) {
      const answeredCount = orderedQuestions.filter(q => answers[q.id] || answers[photoKey(q.id)]).length;
      const missing = orderedQuestions.length - answeredCount;
      if (missing > 0) {
        setPendingMissing(missing);
        setShowConfirm(true);
        return;
      }
    }
    submittingRef.current = true;
    setLoading(true);
    setError('');
    setShowConfirm(false);

    const submissions: AnswerSubmissionDto[] = orderedQuestions.filter(q => answers[q.id] || answers[photoKey(q.id)]).map((q) => {
      const qId = q.id;
      if (q.type === 'Essay') {
        return {
          examQuestionId: qId,
          answerText: answers[qId] || '',
          photoId: answers[photoKey(qId)]
        };
      }
      if (q.type === 'FindTheMistake') return { examQuestionId: qId, selectedText: answers[qId] };
      return { examQuestionId: qId, selectedOptionId: answers[qId] };
    });

    try {
      // If the timer expires during upload, flush the new reference before submitting the saved version.
      await uploadRef.current;
      const savedVersion = await draft.flush();
      const res = await examService.submitExam(examId, attempt.attemptId, submissions, attempt.revisionId, savedVersion);
      draft.finish();
      setResult(res.data.data);
    } catch (err: unknown) {
      const apiError = err as { response?: { data?: { message?: string; errors?: string[] } } };
      if (apiError.response?.data?.errors?.includes('EXAM_DRAFT_CONFLICT')) {
        // Refresh publishes its own recovery state while preserving any unsaved local edits.
        await draft.refresh().catch(() => {});
      }
      setError(apiError.response?.data?.message || 'تعذر تأكيد تسليم الامتحان. إجاباتك ما زالت موجودة؛ تحقق من اتصالك ثم حاول مرة أخرى.');
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const navigateTo = (idx: number) => {
    setPhotoError('');
    setCurrentIdx(idx);
  };


  if (result) {
    return (
      <ExamResultPanel
        result={result}
        packageId={packageId ?? attempt.packageId}
        lessonId={lessonId ?? attempt.lessonId}
        onRestart={onRestart}
        onResultRefresh={setResult}
        returnHref={resultReturnHref}
        returnLabel={resultReturnLabel}
      />
    );
  }

  const totalQ = orderedQuestions.length;
  const answeredCount = orderedQuestions.filter(q => answers[q.id] || answers[photoKey(q.id)]).length;
  const progress = totalQ > 0 ? Math.round((answeredCount / totalQ) * 100) : 0;
  const currentQ = orderedQuestions[currentIdx];

  return (
    <div className="relative mx-auto max-w-3xl pb-16" role="form" aria-label={`امتحان: ${examTitle}`} dir="rtl">

      {/* ─── Countdown ─── */}
      {draftRestored && attempt.durationMinutes && (
        <div className="mb-4 flex justify-start">
          <CountdownTimer
            startedAt={attempt.startedAt}
            durationMinutes={attempt.durationMinutes}
            remainingSeconds={attempt.remainingSeconds}
            onTimeExpired={() => handleSubmit(true)}
          />
        </div>
      )}

      <div className="mb-4 rounded-2xl border border-border bg-card p-4 text-sm" role="status" aria-live="polite">
        {draft.status === 'loading' && 'جارٍ استرجاع إجاباتك المحفوظة…'}
        {draft.status === 'pending' && 'إجاباتك تنتظر الحفظ…'}
        {draft.status === 'saving' && 'جارٍ حفظ إجاباتك على السيرفر…'}
        {draft.status === 'saved' && (draft.savedAt ? 'تم حفظ إجاباتك على السيرفر' : 'الحفظ التلقائي جاهز؛ ابدأ الحل')}
        {draft.status === 'offline' && (draft.message || 'تعذر تأكيد الحفظ. سنعيد المحاولة عند عودة الاتصال.')}
        {draft.status === 'closed' && (draft.message || 'هذه المحاولة أُغلقت. أعد فتح الامتحان لمراجعة حالتها.')}
        {draft.status === 'conflict' && (
          <div className="space-y-3">
            <p>توجد إجابات أحدث من صفحة أو جهاز آخر. اختر النسخة التي تريد المتابعة بها.</p>
            <button type="button" className="min-h-11 rounded-xl border px-3" onClick={draft.useServerAnswers}>استخدم المحفوظ على السيرفر</button>{' '}
            <button type="button" className="min-h-11 rounded-xl border px-3" onClick={draft.keepPageAnswers}>احفظ إجابات هذه الصفحة</button>
          </div>
        )}
        {draft.status === 'offline' && <button type="button" onClick={draft.retry} className="ms-3 min-h-11 underline">إعادة محاولة الحفظ</button>}
        {draft.localWarning && <p className="mt-2">تعذر حفظ نسخة على هذا الجهاز؛ تأكد من ظهور تأكيد الحفظ على السيرفر قبل المغادرة.</p>}
      </div>

      {/* ─── Exam header ─── */}
      <div className="mb-6 rounded-3xl border border-border bg-card px-6 py-5">
        <h1 className="text-2xl font-black text-foreground">{examTitle}</h1>
        {attempt.revisionId && (
          <p role="status" className="mt-3 rounded-xl bg-muted p-3 text-sm leading-7 text-foreground">
            استكمال الأسئلة المضافة فقط. إجاباتك السابقة محفوظة، والدرجة النهائية تشمل المحاولة كاملة.
          </p>
        )}
        {examDescription && (
          <p className="mt-1.5 text-sm leading-7 text-muted-foreground">{examDescription}</p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-4 text-sm font-black text-primary">
          <span>الدرجة الكلية: {totalScore} نقطة</span>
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
          <span>تقدمك في الامتحان</span>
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
            <span>! متخطى</span>
            <span>○ بدون إجابة</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {orderedQuestions.map((q, idx) => {
              const isCurrent = idx === currentIdx;
              const hasAns = !!(answers[q.id] || answers[photoKey(q.id)]);
              const isSkip = skipped.has(q.id) && !hasAns;
              const stateLabel = isCurrent
                ? 'السؤال الحالي'
                : hasAns
                  ? 'تمت الإجابة'
                  : isSkip
                    ? 'متخطى'
                    : 'بدون إجابة';
              const stateMark = isCurrent ? '●' : hasAns ? '✓' : isSkip ? '!' : '○';

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => navigateTo(idx)}
                  disabled={loading || uploading}
                  title={`سؤال ${idx + 1}: ${stateLabel}`}
                  aria-label={`سؤال ${idx + 1}: ${stateLabel}`}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`relative flex h-11 w-11 items-center justify-center rounded-xl text-xs font-black transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-primary ${
                    isCurrent
                      ? 'scale-110 bg-primary text-primary-foreground shadow-[0_4px_12px_color-mix(in_srgb,var(--primary)_30%,transparent)]'
                      : hasAns
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400'
                        : isSkip
                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400'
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
        {currentQ && (
          <div key={currentQ.id}>
            <QuestionCard
              q={currentQ}
              qIndex={currentIdx}
              totalCount={totalQ}
              answers={answers}
              skipped={skipped}
              hiddenOptions={hiddenOptions}
              hasUsedFiftyFifty={hasUsedFiftyFifty}
              hasUsedHint={hasUsedHint}
              revealedHintId={revealedHintId}
              examId={examId}
              attemptId={attempt.attemptId}
              photoInput={attempt.allowEssayPhotos && currentQ.type === 'Essay' && (
                <>
                  <EssayPhotoInput attemptId={attempt.attemptId} photoId={answers[photoKey(currentQ.id)]}
                    busy={uploading} disabled={loading || !draftRestored || draft.status === 'closed'}
                    onChange={file => changePhoto(currentQ.id, file)} />
                  {photoError && <p role="alert" className="mt-2 text-sm font-bold text-destructive">{photoError}</p>}
                </>
              )}
              loading={loading || uploading || !draftRestored || draft.status === 'closed'}
              onAnswer={handleAnswer}
              onSkip={() => {
                setSkipped((prev) => new Set([...prev, currentQ.id]));
                if (currentIdx < totalQ - 1) navigateTo(currentIdx + 1);
              }}
              onUseFiftyFifty={(hiddenIds) => {
                setHiddenOptions((prev) => new Set([...prev, ...hiddenIds]));
                setHasUsedFiftyFifty(true);
              }}
              onUseHint={(qId) => {
                setHasUsedHint(true);
                setRevealedHintId(qId);
              }}
              hasUsedSwap={hasUsedSwap}
              onUseSwap={handleSwap}
            />
          </div>
        )}
      </div>

      {/* ─── Navigation footer ─── */}
      <div className="mt-4 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigateTo(currentIdx - 1)}
          disabled={currentIdx === 0 || loading || uploading}
          className="flex min-h-11 items-center gap-2 rounded-2xl border border-border bg-card px-5 py-3 text-sm font-black text-muted-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight className="h-4 w-4" />
          السابق
        </button>

        {currentIdx < totalQ - 1 ? (
          <button
            type="button"
            onClick={() => navigateTo(currentIdx + 1)}
            disabled={loading || uploading}
            className="flex min-h-11 items-center gap-2 rounded-2xl bg-primary px-6 py-3 text-sm font-black text-primary-foreground shadow-sm transition hover:opacity-90 hover:-translate-y-0.5 disabled:opacity-50"
          >
            التالي
            <ChevronLeft className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleSubmit(false)}
            disabled={loading || uploading}
            className="flex min-h-11 items-center gap-2 rounded-2xl bg-foreground px-7 py-3 text-sm font-black text-background shadow-sm transition hover:opacity-90 hover:-translate-y-0.5 disabled:opacity-60"
          >
            {loading ? (
              'جاري التسليم...'
            ) : (
              <>
                تسليم وإنهاء
                <Send className="h-4 w-4" />
              </>
            )}
          </button>
        )}
      </div>

      {/* ─── Confirm submit — uses shared ConfirmDialog ─── */}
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
