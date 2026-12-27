'use client';

import { useState, useSyncExternalStore } from 'react';
import { Moon, Sun, Volume2, VolumeX } from 'lucide-react';
import s from '../history.module.css';
import { modeKey, readMode, subscribeMode } from '../mode';
import { Signature } from '../signature';
import type { useCues } from './cues';
import a from './auth.module.css';

/** The landing page's theme choice, shared through the same storage key. */
export function useMode() {
  const preferred = useSyncExternalStore(subscribeMode, readMode, () => false);
  const [selection, setSelection] = useState<boolean | null>(null);
  const light = selection ?? preferred;
  return {
    light,
    toggle() {
      setSelection(!light);
      try {
        localStorage.setItem(modeKey, light ? 'dark' : 'light');
      } catch {
        /* Keep the selection for this visit. */
      }
    },
  };
}

export function TopBar({
  mode,
  sound,
}: {
  mode: ReturnType<typeof useMode>;
  sound: ReturnType<typeof useCues>;
}) {
  return (
    <header className={a.bar}>
      <Signature href="/nader-george" />
      <div>
        <button
          type="button"
          className={a.round}
          aria-label="المؤثرات الصوتية"
          aria-pressed={sound.enabled}
          onClick={sound.toggle}
        >
          {sound.enabled ? <Volume2 size={20} aria-hidden /> : <VolumeX size={20} aria-hidden />}
        </button>
        <button
          type="button"
          className={s.theme}
          aria-label="الوضع الفاتح"
          aria-pressed={mode.light}
          onClick={() => {
            void sound.cues.play('light');
            mode.toggle();
          }}
        >
          <Sun size={21} aria-hidden />
          <Moon size={20} aria-hidden />
        </button>
      </div>
    </header>
  );
}
