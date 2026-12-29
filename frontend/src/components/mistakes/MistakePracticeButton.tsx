'use client';

import { useRef, useState } from 'react';
import { ClipboardPenLine, X } from 'lucide-react';
import { QuestionImage } from '@/components/assessment/QuestionImage';
import { FindTheMistakeInteract } from '@/components/exams/FindTheMistakeInteract';
import { sanitizeRichHtml } from '@/lib/sanitize-html';
import {
  studentService,
  type MistakePractice,
  type MistakeTerm,
  type PracticeQuestion,
} from '@/services/student-service';

const primary =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--admin-primary)] px-5 py-2 font-bold text-[var(--admin-primary-contrast)] disabled:opacity-50';
const secondary =
  'min-h-12 rounded-xl border border-[var(--admin-border)] px-4 py-2 font-bold disabled:opacity-40';

function Prompt({ question }: { question: PracticeQuestion }) {
  return (
    <>
      <p className="text-sm text-[var(--admin-muted)]">{question.source}</p>
      <div
        className="text-lg font-bold leading-8"
        dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(question.text) }}
      />
      <QuestionImage imageUrl={question.imageUrl} alt="صورة السؤال" />
    </>
  );
}

export function MistakePracticeButton({ termId, terms }: { termId: string; terms: MistakeTerm[] }) {
  const [open, setOpen] = useState(false);
  const term = terms.find((item) => item.termId === termId);
  return (
    <div>
      <button type="button" className={primary} onClick={() => setOpen(true)}>
        <ClipboardPenLine size={20} aria-hidden />
        امتحن نفسك في أخطائك
      </button>
      {open && (
        <PracticeDialog
          termId={termId}
          scope={term ? `${term.packageName} — ${term.termTitle}` : 'كل أخطائي'}
          close={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function PracticeDialog({ termId, scope, close }: { termId: string; scope: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [count, setCount] = useState(10);
  const [practice, setPractice] = useState<MistakePractice | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const questions = practice?.questions ?? [];
  const current = questions[index];
  const graded = practice?.score != null;
  const wrong = questions.filter((q) => q.isCorrect === false);

  function exit() {
    if (
      !graded &&
      Object.keys(answers).length &&
      !window.confirm('لو خرجت دلوقتي هتفقد إجابات التدريب. تخرج؟')
    )
      return;
    dialog.current?.close();
    close();
  }

  function move(next: number) {
    setIndex(next);
    dialog.current?.scrollTo(0, 0);
    dialog.current?.focus();
  }

  function reset(next: MistakePractice | null) {
    setPractice(next);
    setAnswers({});
    setError('');
    move(0);
  }

  async function load(submit: boolean) {
    setBusy(true);
    setError('');
    try {
      const result = await studentService.practiceMistakes(termId, count, submit ? answers : undefined);
      setPractice(result);
      move(0);
    } catch (cause) {
      const message = (cause as { response?: { data?: { message?: string } } }).response?.data?.message;
      setError(message || 'تعذر الاتصال. جرّب تاني، إجاباتك لسه موجودة.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={(node) => {
        dialog.current = node;
        if (node && !node.open) node.showModal();
      }}
      dir="rtl"
      aria-labelledby="practice-heading"
      onCancel={(event) => {
        event.preventDefault();
        exit();
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(42rem,94vw)] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-5 text-[var(--admin-text)] backdrop:bg-black/70 sm:p-8"
    >
      <div className="space-y-5 break-words">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 id="practice-heading" className="text-2xl font-black">
              امتحان أخطائي
            </h2>
            <p className="text-sm text-[var(--admin-muted)]">{scope}</p>
          </div>
          <button
            type="button"
            aria-label="إغلاق الامتحان"
            onClick={exit}
            className="grid size-11 shrink-0 place-items-center"
          >
            <X />
          </button>
        </header>
        {!practice ? (
          <>
            <p className="leading-7">
              هنختار أسئلة عشوائية من أخطائك في الامتحانات والواجبات المتاحة للمراجعة. التدريب مش هيغيّر
              درجاتك أو عدد محاولاتك.
            </p>
            <label className="grid gap-2 font-bold">
              عدد الأسئلة
              <select
                value={count}
                disabled={busy}
                onChange={(event) => setCount(Number(event.target.value))}
                className="min-h-12 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card-soft)] px-3"
              >
                {[5, 10, 20, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-sm leading-6 text-[var(--admin-muted)]">
              اختيار من متعدد و«اكتشف الخطأ». لو المتاح أقل من العدد اللي اخترته، هتحل كل الأسئلة المتاحة من
              غير تكرار.
            </p>
            <button type="button" className={primary} disabled={busy} onClick={() => void load(false)}>
              {busy ? 'بنجهّز الأسئلة…' : 'ابدأ الامتحان'}
            </button>
          </>
        ) : !questions.length ? (
          <p role="status">
            مفيش أسئلة متاحة للتدريب هنا دلوقتي. أسئلة الامتحانات بتظهر بعد النجاح لو المدرس سمح بالمراجعة،
            والواجبات بعد التصحيح.
          </p>
        ) : graded ? (
          <>
            <p role="status" className="text-xl font-black">
              نتيجتك {practice.score} من {questions.length}
            </p>
            <div className="flex flex-wrap gap-3">
              {wrong.length > 0 && (
                <button
                  type="button"
                  className={primary}
                  onClick={() =>
                    reset({
                      questions: wrong.map(({ id, source, text, imageUrl, options, baseText }) => ({
                        id,
                        source,
                        text,
                        imageUrl,
                        options,
                        baseText,
                      })),
                    })
                  }
                >
                  أعد الأسئلة اللي غلطت فيها
                </button>
              )}
              <button type="button" className={secondary} onClick={() => reset(null)}>
                امتحان جديد
              </button>
            </div>
            {questions.map((q, i) => (
              <article key={q.id} className="space-y-2 border-t border-[var(--admin-border)] pt-4">
                <strong>
                  {i + 1} · {q.isCorrect ? 'إجابة صحيحة' : 'إجابة غلط'}
                </strong>
                <Prompt question={q} />
                {q.baseText && <p>{q.baseText}</p>}
                <p>إجابتك كانت «{answers[q.id]}»</p>
                {!q.isCorrect && <p className="font-bold">الإجابة الصح «{q.correctAnswer}»</p>}
              </article>
            ))}
          </>
        ) : (
          <>
            <div className="space-y-2" aria-live="polite">
              <p className="font-bold">
                السؤال {index + 1} من {questions.length}
              </p>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--admin-card-strong)]">
                <div
                  className="h-full bg-[var(--admin-primary)]"
                  style={{ width: `${(100 * (index + 1)) / questions.length}%` }}
                />
              </div>
              <Prompt question={current} />
            </div>
            {current.baseText ? (
              <FindTheMistakeInteract
                key={current.id}
                baseText={current.baseText}
                selectedText={answers[current.id] ?? null}
                disabled={busy}
                onSelect={(value) => setAnswers({ ...answers, [current.id]: value })}
              />
            ) : (
              <fieldset disabled={busy} className="grid min-w-0 gap-2">
                <legend className="sr-only">اختار إجابتك</legend>
                {current.options.map((option) => (
                  <label
                    key={option}
                    className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-[var(--admin-border)] px-4 py-3 has-checked:border-[var(--admin-primary)] has-checked:bg-[var(--admin-primary-10)]"
                  >
                    <input
                      type="radio"
                      className="size-5 shrink-0 accent-[var(--admin-primary)]"
                      name="practice-choice"
                      checked={answers[current.id] === option}
                      onChange={() => setAnswers({ ...answers, [current.id]: option })}
                    />
                    <span dir="auto" className="min-w-0">
                      {option}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                className={secondary}
                disabled={busy || index === 0}
                onClick={() => move(index - 1)}
              >
                السابق
              </button>
              {index + 1 < questions.length ? (
                <button
                  type="button"
                  className={primary}
                  disabled={!answers[current.id] || busy}
                  onClick={() => move(index + 1)}
                >
                  التالي
                </button>
              ) : (
                <button
                  type="button"
                  className={primary}
                  disabled={!answers[current.id] || busy}
                  onClick={() => void load(true)}
                >
                  {busy ? 'بنصحّح…' : 'سلّم الامتحان'}
                </button>
              )}
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </dialog>
  );
}
