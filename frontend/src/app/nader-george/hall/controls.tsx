'use client';

import {
  Gauge,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useState } from 'react';
import {
  CustomSlider,
  type PlayerControlsProps,
} from '@/components/video/PlayerControls';
import { VIDEO_PLAYBACK_RATES } from '@/lib/video-player-provider';
import c from './controls.module.css';

/**
 * The brass plate under the screen. It never covers the lesson; only fullscreen
 * lays it over the picture, where it fades with the pointer.
 */
export function Controls({
  isPlaying,
  onTogglePlay,
  progress,
  onSeek,
  volume,
  isMuted,
  onVolumeChange,
  onToggleMute,
  onToggleFullscreen,
  durationFormatted,
  currentTimeFormatted,
  durationSeconds = 0,
  onPlaybackRateChange,
  visible,
  docked,
  provider = '',
  chapters,
  qualityLevels = [],
  currentQuality = 'auto',
  onQualityChange,
  onHide,
}: PlayerControlsProps) {
  const [rate, setRate] = useState(1);
  const [choosing, setChoosing] = useState(false);
  // Once pressed, the start button leaves so the loading sign behind it can be seen.
  const [asked, setAsked] = useState(false);
  if (asked && isPlaying) setAsked(false);
  // A native picker may still be open when the fullscreen plate times out.
  if (!visible && !choosing) return null;

  const at = Number.isFinite(progress) ? progress : 0;
  const skip = (seconds: number) =>
    onSeek(Math.max(0, Math.min(100, at + (seconds / durationSeconds) * 100)));
  // Hours are shown only when the lesson has them.
  const clock = (time: string) =>
    durationFormatted.startsWith('00:') ? time.replace(/^00:/, '') : time;
  const silent = isMuted || volume === 0;
  const Sound = silent ? VolumeX : volume > 50 ? Volume2 : Volume1;
  const chapter = chapters?.find(
    ({ startPercent, endPercent }) => at >= startPercent && at < endPercent
  );
  const picker = {
    onFocus: () => setChoosing(true),
    onBlur: () => setChoosing(false),
  };

  return (
    <div className={c.plate} data-docked={docked || undefined} dir="ltr">
      {/* YouTube's own frame draws its own start button. */}
      {!isPlaying && !asked && provider !== 'youtube' && (
        <button
          type="button"
          className={c.start}
          aria-label="ابدأ الفيديو"
          onClick={() => {
            setAsked(true);
            onTogglePlay();
          }}
        >
          <Play fill="currentColor" aria-hidden />
        </button>
      )}
      {!docked && onHide && (
        <button
          type="button"
          className={c.hide}
          aria-label="إخفاء عناصر التحكم"
          onClick={onHide}
        >
          <X aria-hidden />
        </button>
      )}
      <div
        className={`secure-player-controls ${c.bar}`}
        onClick={(event) => event.stopPropagation()}
      >
        <CustomSlider
          value={at}
          onChange={onSeek}
          chapters={chapters}
          ariaLabel="تقدم الفيديو"
          keyboardStepPercent={
            durationSeconds > 0 ? 1000 / durationSeconds : undefined
          }
        />
        <div className={c.row}>
          <button
            type="button"
            className={c.play}
            aria-label={isPlaying ? 'إيقاف الفيديو مؤقتًا' : 'تشغيل الفيديو'}
            onClick={onTogglePlay}
          >
            {isPlaying ? (
              <Pause fill="currentColor" aria-hidden />
            ) : (
              <Play fill="currentColor" aria-hidden />
            )}
          </button>
          <button
            type="button"
            className={c.skip}
            aria-label="ترجيع 10 ثوانٍ"
            disabled={!durationSeconds}
            onClick={() => skip(-10)}
          >
            <RotateCcw aria-hidden />
            <b aria-hidden>10</b>
          </button>
          <button
            type="button"
            className={c.skip}
            aria-label="تقديم 10 ثوانٍ"
            disabled={!durationSeconds}
            onClick={() => skip(10)}
          >
            <RotateCw aria-hidden />
            <b aria-hidden>10</b>
          </button>
          <div className={c.sound} data-silent={silent || undefined}>
            <button
              type="button"
              aria-label={silent ? 'تشغيل الصوت' : 'كتم الصوت'}
              onClick={onToggleMute}
            >
              <Sound aria-hidden />
            </button>
            <CustomSlider
              value={silent ? 0 : volume}
              onChange={onVolumeChange}
              ariaLabel="مستوى الصوت"
            />
          </div>
          <span className={c.time}>
            <b>{clock(currentTimeFormatted)}</b> / {clock(durationFormatted)}
          </span>
          {chapter?.title && (
            <span className={c.chapter} dir="rtl">
              {chapter.title}
            </span>
          )}
          <span className={c.gap} />
          {provider !== 'vk' && (
            <label className={c.pick}>
              <Gauge aria-hidden />
              <select
                aria-label="سرعة التشغيل"
                value={rate}
                {...picker}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setRate(next);
                  onPlaybackRateChange?.(next);
                }}
              >
                {VIDEO_PLAYBACK_RATES.map((value) => (
                  <option key={value} value={value}>
                    {value}×
                  </option>
                ))}
              </select>
            </label>
          )}
          {qualityLevels.length > 0 && onQualityChange && (
            <label className={c.pick}>
              <Settings2 aria-hidden />
              <select
                aria-label="جودة الفيديو"
                value={currentQuality}
                {...picker}
                onChange={(event) => onQualityChange(event.target.value)}
              >
                <option value="auto">تلقائي</option>
                {qualityLevels
                  .filter(({ id }) => id !== 'auto')
                  .map(({ id, label }) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <button
            type="button"
            aria-label={docked ? 'ملء الشاشة' : 'الخروج من ملء الشاشة'}
            onClick={onToggleFullscreen}
          >
            {docked ? <Maximize aria-hidden /> : <Minimize aria-hidden />}
          </button>
        </div>
      </div>
    </div>
  );
}
