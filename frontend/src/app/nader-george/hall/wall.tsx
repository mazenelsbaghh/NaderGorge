'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useStudentTheme } from '@/hooks/useStudentTheme';
import type { Sign } from '../auth/glyphs';
import {
  carveCartouche,
  carveColumn,
  carveLine,
  carveOutline,
  carveSun,
  firstName,
  spell,
  type Box,
  type Carving,
} from '../auth/inscription';
import { Relief } from '../auth/relief';
import { inset, measure, panel } from '../auth/stage';
import type { Scene, Stone } from '../auth/stone';
import h from './hall.module.css';

const silent = () => undefined;
const blessing: Sign[] = ['𓋹', '𓊽', '𓌀'];
// One sign for each lesson on the student's wall, repeated along the row.
const story: Sign[] = ['𓆣', '𓋹', '𓂀', '𓅃', '𓊽', '𓇳', '𓆼', '𓅱', '𓃭', '𓌀', '𓅓', '𓆑'];

/** The largest cells that hold every sign inside the box. */
function layRows({ x, y, w, h: height }: Box, amount: number) {
  let columns = amount;
  let rows = 1;
  while (rows < 6) {
    columns = Math.ceil(amount / rows);
    if (w / columns >= (height / rows) * 0.8) break;
    rows++;
  }
  const cell = Math.min(w / columns, height / rows, 62);
  const right = x + (w + columns * cell) / 2;
  return Array.from({ length: amount }, (_, i) => ({
    x: right - ((i % columns) + 1) * cell,
    y: y + Math.floor(i / columns) * cell,
    w: cell,
    h: cell,
  }));
}

function composeWall(stage: HTMLElement, name: string, finished: boolean[], gilded: number): Scene {
  const { clientWidth: width, clientHeight: height } = stage;
  const [ring] = measure(stage, 'cartouche');
  const [sun] = measure(stage, 'sun');
  const [journey] = measure(stage, 'journey');
  const [niche] = measure(stage, 'niche');
  const [plaque] = measure(stage, 'plaque');
  if (!ring) return { carvings: [], panels: [] };

  const frame = new Path2D();
  const margin = width > 700 ? 16 : 8;
  frame.rect(margin, margin, width - margin * 2, height - margin * 2);
  frame.rect(margin + 7, margin + 7, width - margin * 2 - 14, height - margin * 2 - 14);

  const carvings: Carving[] = [
    { ...carveOutline('frame', frame, 1.5), behind: true },
    ...(sun ? carveSun(sun, true) : []),
    ...carveCartouche(ring, true),
    ...carveLine(spell(name, ''), inset(ring, ring.h * 0.42, ring.h * 0.2), {
      id: 'name',
      gold: true,
    }),
  ];

  if (journey && finished.length) {
    let turn = 0;
    layRows(journey, finished.length).forEach((cell, i) => {
      const gold = finished[i] && turn++ < gilded;
      carvings.push(
        ...carveLine([story[i % story.length]], inset(cell, cell.w * 0.1), {
          id: `lesson${i}`,
          gold,
        })
      );
    });
  }

  if (niche) {
    const jambs = new Path2D();
    for (const step of [7, 14]) {
      const { x, y, w, h: tall } = inset(niche, -step);
      jambs.roundRect(x, y, w, tall, 5 + step / 2);
    }
    carvings.push(carveOutline('jambs', jambs, 1.7));
    // A blessing runs down the wall when there is room beside the niche.
    const gap = niche.x - margin - 14;
    if (gap > 90) {
      const w = Math.min(46, gap * 0.4);
      const box = { x: margin + gap / 2 - w / 2, y: 44, w, h: height - 88 };
      carvings.push(...carveColumn(blessing, box, true, 'blessing'));
    }
  }

  return {
    carvings,
    // Text sits on polished panels, where the moving light can't wash it out.
    panels: [...(plaque ? [panel(plaque, 0.45, 6)] : []), ...(niche ? [panel(niche, 0.8, 6)] : [])],
  };
}

interface WallProps {
  fullName: string;
  /** Whether each lesson is finished, in order. */
  finished: boolean[];
  greeting: ReactNode;
  children: ReactNode;
}

/** The student's own wall: a name ring, and a sign per lesson that turns to gold when finished. */
export function Wall({ fullName, finished, greeting, children }: WallProps) {
  const { isDark } = useStudentTheme();
  const stone = useRef<Stone | null>(null);
  const name = firstName(fullName);
  const total = finished.filter(Boolean).length;
  const states = finished.map(Number).join('');
  const [gilded, setGilded] = useState(0);

  // Gild the finished signs a few at a time, then rest.
  useEffect(() => {
    if (gilded >= total) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(
      () => setGilded(still ? total : Math.min(total, gilded + Math.ceil(total / 9))),
      still ? 0 : gilded ? 130 : 650
    );
    return () => clearTimeout(timer);
  }, [gilded, total]);

  const compose = useCallback(
    (stage: HTMLElement) =>
      composeWall(stage, name, [...states].map((state) => state === '1'), gilded),
    [name, states, gilded]
  );

  return (
    <section className={h.wall} aria-labelledby="hall-title">
      <Relief compose={compose} light={!isDark} stoneRef={stone} play={silent} />
      <div className={h.nameStone}>
        <div className={h.sun} data-carve="sun" />
        <div className={h.ring} data-carve="cartouche" />
        <div className={h.plaque} data-carve="plaque">
          <h1 id="hall-title">أهلاً يا {name || 'بطل'}</h1>
          {greeting}
        </div>
        {finished.length > 0 && <div className={h.journey} data-carve="journey" />}
      </div>
      <div className={h.niche} data-carve="niche">
        {children}
      </div>
    </section>
  );
}
