import type { WatchStatus } from '@/components/video/SecureVideoPlayer';
import { formatWatchDuration } from '@/lib/watch-duration';
import v from './vitrine.module.css';

/** How many of the allowed views are used, and how close this one is to counting. */
export function Views({ status }: { status: WatchStatus | null }) {
  if (!status) return <p className={v.views}>بنجهّز الفيديو…</p>;
  const { current, max, isLocked, viewTracked, displayedWatched, thresholdSeconds } = status;
  const used = max > 0 ? Math.min(current, max) : current;
  return (
    <div className={v.views}>
      <strong>
        شفت الفيديو {used} من {max}
      </strong>
      {max <= 12 && (
        <span aria-hidden>
          {Array.from({ length: max }, (_, i) => (
            <i key={i} data-used={i < used || undefined} />
          ))}
        </span>
      )}
      <span>
        {isLocked
          ? 'خلصت مرات المشاهدة'
          : viewTracked
            ? 'المشاهدة دي اتحسبت'
            : `المشاهدة بتتحسب بعد ${formatWatchDuration(thresholdSeconds)}، اتفرجت ${formatWatchDuration(Math.min(displayedWatched, Math.max(0, thresholdSeconds)))}`}
      </span>
    </div>
  );
}
