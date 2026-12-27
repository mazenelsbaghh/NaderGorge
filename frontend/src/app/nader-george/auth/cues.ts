'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

// Offsets into the landing page's effects file, 1.5s apart. See soundscape.tsx.
const offsets = { carve: 0, doors: 3, award: 7.5, light: 13.5 };
const levels = { carve: 0.16, doors: 0.5, award: 0.4, light: 0.3 };
export type Cue = keyof typeof offsets;

const key = 'nader-george:cues';
const changed = 'nader-george:cues-changed';

function subscribe(update: () => void) {
  window.addEventListener(changed, update);
  return () => window.removeEventListener(changed, update);
}

function readEnabled() {
  try {
    return localStorage.getItem(key) !== 'off';
  } catch {
    return true;
  }
}

/** Short effects only. Nothing is downloaded until the student interacts. */
class Cues {
  private context?: AudioContext;
  private effects?: Promise<AudioBuffer | null>;
  private last = 0;

  prepare() {
    if (this.context || !readEnabled()) return;
    const context = new AudioContext();
    this.context = context;
    this.effects = fetch('/audio/nader-george/movement.mp3')
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject()))
      .then((data) => context.decodeAudioData(data))
      .catch(() => null);
  }

  async play(cue: Cue) {
    if (!readEnabled() || !this.context || !this.effects) return;
    const context = this.context;
    const buffer = await this.effects;
    const now = performance.now();
    if (!buffer || context.state === 'closed' || now - this.last < 90) return;
    this.last = now;
    if (context.state === 'suspended') await context.resume().catch(() => {});
    const source = context.createBufferSource();
    const level = context.createGain();
    source.buffer = buffer;
    level.gain.value = levels[cue];
    source.connect(level).connect(context.destination);
    source.start(0, offsets[cue], 1.5);
  }

  close() {
    void this.context?.close();
    this.context = undefined;
    this.effects = undefined;
  }
}

export function useCues() {
  const [cues] = useState(() => new Cues());
  const enabled = useSyncExternalStore(subscribe, readEnabled, () => true);
  useEffect(() => {
    // Browsers only allow sound after a gesture, so wait for one.
    const wake = () => cues.prepare();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      cues.close();
    };
  }, [cues]);
  return {
    cues,
    enabled,
    toggle() {
      try {
        localStorage.setItem(key, enabled ? 'off' : 'on');
      } catch {
        /* Sound stays as it is when storage is disabled. */
      }
      window.dispatchEvent(new Event(changed));
    },
  };
}
