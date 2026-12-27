'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useRef,
  type ReactNode,
} from 'react';
import { LoaderCircle, Volume2, VolumeX, Volume1 } from 'lucide-react';
import s from './history.module.css';

// Each cue occupies 1.5s in movement.mp3, including its reverb tail.
const cues = [
  'tap',
  'scene',
  'stone',
  'arrival',
  'return',
  'award',
  'close',
  'page',
  'select',
  'light',
  'hover',
  'reveal',
] as const;
type Cue = (typeof cues)[number];
type Playback = 'waiting' | 'loading' | 'on';
const musicLevel = 0.23;
const lessonLevel = 0.018;

async function load(ctx: AudioContext, name: string, signal: AbortSignal) {
  const read = async () => {
    const response = await fetch('/audio/nader-george/' + name + '.mp3', {
      signal,
    });
    if (!response.ok) throw new Error('Could not load ' + name);
    return ctx.decodeAudioData(await response.arrayBuffer());
  };
  try {
    return await read();
  } catch (error) {
    if (signal.aborted) throw error;
    await new Promise((resolve) => window.setTimeout(resolve, 1000));
    signal.throwIfAborted();
    return read();
  }
}

class Soundtrack {
  private context?: AudioContext;
  private pending?: AbortController;
  private music?: GainNode;
  private effects?: AudioBuffer;
  private last = new Map<Cue, number>();
  private lesson = false;
  private enabled = false;

  async start(report: (state: Playback) => void) {
    this.enabled = true;
    if (!this.context) {
      const ctx = new AudioContext({ sampleRate: 32000 });
      this.context = ctx;
      this.pending = new AbortController();
      const { signal } = this.pending;
      // A gesture may arrive while the score is still downloading.
      const sync = () => {
        if (!this.enabled || signal.aborted) return;
        if (ctx.state === 'running') {
          report(this.music ? 'on' : 'loading');
        } else {
          report('waiting');
          if (!document.hidden) this.unlock();
        }
      };
      ctx.addEventListener('statechange', sync, { signal });
      // Autoplay can leave resume() pending until a gesture. Decode independently.
      sync();
      // A slow or unavailable effects file must not block the music.
      void load(ctx, 'movement', signal)
        .then((effects) => {
          if (!signal.aborted) this.effects = effects;
        })
        .catch(() => {});
      const score = await load(ctx, 'procession', signal);
      if (signal.aborted) return;
      this.music = ctx.createGain();
      this.music.gain.value = this.lesson ? lessonLevel : musicLevel;
      this.music.connect(ctx.destination);
      const source = ctx.createBufferSource();
      source.buffer = score;
      source.loop = true;
      source.connect(this.music);
      source.start();
      sync();
      return;
    }
    this.unlock();
    report(this.context.state === 'running' ? 'on' : 'waiting');
  }

  unlock = () => {
    const ctx = this.context;
    if (
      !ctx ||
      !this.enabled ||
      ctx.state === 'running' ||
      ctx.state === 'closed'
    )
      return;
    void ctx.resume().catch(() => {
      /* Retry on the next user gesture. */
    });
  };

  setLesson(open: boolean) {
    this.lesson = open;
    if (!this.music || !this.context) return;
    const now = this.context.currentTime;
    const level = this.music.gain;
    level.cancelScheduledValues(now);
    level.setTargetAtTime(open ? lessonLevel : musicLevel, now, 0.08);
  }

  stop() {
    this.enabled = false;
    void this.context?.suspend().catch(() => {});
  }

  dispose() {
    this.pending?.abort();
    void this.context?.close();
    this.context = undefined;
    this.effects = undefined;
    this.music = undefined;
    this.last.clear();
    this.enabled = false;
  }

  play(cue: Cue) {
    const ctx = this.context;
    if (
      !ctx ||
      ctx.state !== 'running' ||
      !this.effects ||
      !this.enabled ||
      this.lesson ||
      document.hidden
    )
      return;
    const now = ctx.currentTime;
    const interval = cue === 'hover' ? 0.24 : 0.12;
    if (now - (this.last.get(cue) ?? -1) < interval) return;
    this.last.set(cue, now);
    const source = ctx.createBufferSource();
    source.buffer = this.effects;
    const level = ctx.createGain();
    level.gain.value = 0.4;
    source.connect(level).connect(ctx.destination);
    source.start(now, cues.indexOf(cue) * 1.5, 1.5);
    const bed = this.music?.gain;
    if (bed && cue !== 'hover' && cue !== 'tap') {
      bed.cancelScheduledValues(now);
      bed.setTargetAtTime(0.135, now, 0.035);
      bed.setTargetAtTime(musicLevel, now + 0.28, 0.15);
    }
  }
}

const Audio = createContext<Soundtrack | null>(null);
export function useSound() {
  return useContext(Audio)!;
}

export function SoundButton() {
  const audio = useSound();
  const button = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<Playback | 'off' | 'failed'>('loading');

  const begin = useCallback(async () => {
    setState('loading');
    try {
      await audio.start(setState);
    } catch {
      audio.dispose();
      setState('failed');
    }
  }, [audio]);

  useEffect(() => {
    let alive = true;
    const unlock = (event: Event) => {
      if (
        event.target instanceof Node &&
        button.current?.contains(event.target)
      )
        return;
      audio.unlock();
    };
    // Defer one microtask so Strict Mode's first cleanup won't double-fetch.
    queueMicrotask(() => {
      if (alive) begin();
    });
    const gestures = [
      'pointerdown',
      'pointerup',
      'click',
      'keydown',
      'touchend',
    ];
    for (const event of gestures)
      document.addEventListener(event, unlock, true);
    const recover = () => {
      if (!document.hidden) audio.unlock();
    };
    document.addEventListener('visibilitychange', recover);
    window.addEventListener('pageshow', recover);
    window.addEventListener('focus', recover);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', recover);
      window.removeEventListener('pageshow', recover);
      window.removeEventListener('focus', recover);
      for (const event of gestures)
        document.removeEventListener(event, unlock, true);
      audio.dispose();
    };
  }, [audio, begin]);

  useEffect(() => {
    if (state !== 'failed') return;
    window.addEventListener('online', begin);
    return () => window.removeEventListener('online', begin);
  }, [begin, state]);

  function toggle() {
    if (state === 'waiting' || state === 'loading') {
      audio.unlock();
      return;
    }
    if (state === 'on') {
      audio.stop();
      setState('off');
      return;
    }
    void begin();
  }
  const [label, Icon] = (
    {
      loading: ['تحميل الصوت', LoaderCircle],
      waiting: ['ابدأ بالصوت', Volume1],
      failed: ['إعادة تشغيل الصوت', VolumeX],
      on: ['كتم الصوت', Volume2],
      off: ['شغّل الصوت', VolumeX],
    } as const
  )[state];
  return (
    <>
      <button
        ref={button}
        type="button"
        className={s.sound}
        data-playback={state}
        aria-label="الموسيقى والمؤثرات الصوتية"
        aria-describedby={state === 'waiting' ? 'sound-hint' : undefined}
        aria-pressed={state === 'on'}
        title={label}
        onClick={toggle}
      >
        <Icon aria-hidden size={20} />
        <span>{label}</span>
        {state === 'waiting' && (
          <span id="sound-hint" className={s.soundHint}>
            اضغط في أي مكان لتشغيل الصوت
          </span>
        )}
      </button>
      {state === 'failed' && (
        <span role="status" className={s.soundError}>
          تعذّر تشغيل الصوت. اضغط للمحاولة تاني.
        </span>
      )}
    </>
  );
}

export function Soundscape({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
}) {
  const [audio] = useState(() => new Soundtrack());
  return (
    <Audio.Provider value={audio}>
      <main
        className={className}
        onClickCapture={(e) => {
          const target = e.target;
          if (!(target instanceof Element)) return;
          if (target.closest('summary')) audio.play('page');
          else if (target.closest('a,button[aria-controls],button[data-tap]'))
            audio.play('tap');
        }}
        onPointerOver={(e) => {
          if (e.pointerType !== 'mouse' || !(e.target instanceof Element))
            return;
          const card = e.target.closest(
            'nav a, #courses a, #lessons button, #honors li button, summary'
          );
          if (
            card &&
            !(e.relatedTarget instanceof Node && card.contains(e.relatedTarget))
          )
            audio.play('hover');
        }}
      >
        {children}
      </main>
    </Audio.Provider>
  );
}
