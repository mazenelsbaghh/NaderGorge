'use client';

import { useEffect, useRef, type RefObject } from 'react';
import type { Cue } from './cues';
import { createStone, type Scene, type Stone } from './stone';
import a from './auth.module.css';

interface ReliefProps {
  /** Receives the stage so it can measure what to carve around. */
  compose: (stage: HTMLElement) => Scene;
  light: boolean;
  doors?: boolean;
  glow?: number;
  stoneRef: RefObject<Stone | null>;
  play: (cue: Cue) => void;
}

/** Fills its positioned parent with lit stone. Purely decorative. */
export function Relief({ compose, light, doors = false, glow = 0, stoneRef, play }: ReliefProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ compose, play });

  useEffect(() => {
    latest.current = { compose, play };
    const stage = canvas.current?.parentElement;
    if (stage) stoneRef.current?.setScene(compose(stage));
  }, [compose, play, stoneRef]);

  useEffect(() => {
    const node = canvas.current!;
    const stage = node.parentElement!;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const current = createStone(node, {
      doors,
      still,
      onChip: () => latest.current.play('carve'),
    });
    stoneRef.current = current;
    const measure = () => {
      if (!stage.clientWidth || !stage.clientHeight) return;
      current.resize(stage.clientWidth, stage.clientHeight);
      current.setScene(latest.current.compose(stage));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    for (const part of stage.querySelectorAll('[data-carve]')) observer.observe(part);
    const sight = new IntersectionObserver(([entry]) => current.rest(!entry.isIntersecting));
    sight.observe(node);
    // Text settles once the display font arrives.
    void document.fonts.ready.then(measure);

    const follow = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const bounds = node.getBoundingClientRect();
      // Keep the torch over the stone while the pointer is elsewhere on the page.
      const within = (value: number, size: number) =>
        Math.min(size * 0.92, Math.max(size * 0.08, value));
      current.point({
        x: within(event.clientX - bounds.left, bounds.width),
        y: within(event.clientY - bounds.top, bounds.height),
      });
    };
    const release = () => current.point(null);
    window.addEventListener('pointermove', follow, { passive: true });
    document.documentElement.addEventListener('pointerleave', release);
    return () => {
      observer.disconnect();
      sight.disconnect();
      window.removeEventListener('pointermove', follow);
      document.documentElement.removeEventListener('pointerleave', release);
      current.destroy();
      if (stoneRef.current === current) stoneRef.current = null;
    };
  }, [doors, stoneRef]);

  useEffect(() => stoneRef.current?.setDay(light), [light, stoneRef]);
  useEffect(() => stoneRef.current?.setGlow(glow), [glow, stoneRef]);

  return <canvas ref={canvas} className={a.relief} aria-hidden />;
}
