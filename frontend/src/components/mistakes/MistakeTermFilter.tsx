'use client';

import { useCallback, useState } from 'react';
import { usePlatformQuery } from '@/components/providers/QueryProvider';
import { studentService, type MistakeTerm } from '@/services/student-service';
import { useAuthStore } from '@/stores/auth-store';

const loadOverview = ({ signal }: { signal: AbortSignal }) =>
  studentService.getMistakes(0, undefined, signal);

export function useStudentMistakes() {
  const userId = useAuthStore((state) => state.user?.id);
  const [page, setPage] = useState(1);
  const [termId, setTermId] = useState('');
  const overview = !termId && page === 1;
  const key = ['student', 'mistakes', userId ?? 'pending'];

  // Keep the full course list mounted while individual result pages load.
  const first = usePlatformQuery({
    queryKey: [...key, '', 1],
    queryFn: loadOverview,
    enabled: Boolean(userId) && overview,
    staleTime: 15_000,
  });
  const loadPage = useCallback(
    ({ signal }: { signal: AbortSignal }) =>
      studentService.getMistakes((page - 1) * 10, termId || undefined, signal),
    [page, termId]
  );
  const results = usePlatformQuery({
    queryKey: [...key, termId, page],
    queryFn: loadPage,
    enabled: Boolean(userId) && !overview,
    staleTime: 15_000,
  });

  return {
    ...(overview ? first : results),
    page,
    setPage,
    termId,
    filter: {
      terms: first.data?.terms ?? [],
      termId,
      onChange: (id: string) => {
        setTermId(id);
        setPage(1);
      },
    },
  };
}

export function MistakeTermFilter({
  terms,
  termId,
  onChange,
  className,
  selectClassName,
}: {
  terms: MistakeTerm[];
  termId: string;
  onChange: (id: string) => void;
  className?: string;
  selectClassName?: string;
}) {
  if (!terms.length) return null;
  return (
    <label className={className}>
      <strong>أخطاء الترم كامل</strong>
      <select
        className={selectClassName ?? 'min-w-0'}
        value={termId}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">كل أخطائي</option>
        {terms.map((term) => (
          <option key={term.termId} value={term.termId}>
            {term.packageName} — {term.termTitle}
          </option>
        ))}
      </select>
    </label>
  );
}
