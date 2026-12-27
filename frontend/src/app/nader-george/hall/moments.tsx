'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'framer-motion';
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { MyLessonDto } from '@/services/student-service';
import { useCues } from '../auth/cues';
import type { Sign } from '../auth/glyphs';
import { groupByPackage } from './data';
import h from './hall.module.css';
import m from './moments.module.css';
import { artifactOf, finishedShare, Gate } from './parts';
import { Signs } from './signs';

const art = '/images/nader-george/hall/';

/** A dark room over the page, for a moment that deserves the whole screen. */
function Room({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const room = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = room.current;
    node?.showModal();
    // The room itself, so no control looks chosen before the student moves.
    node?.focus();
    return () => node?.close();
  }, []);
  return (
    <dialog
      ref={room}
      className={m.room}
      tabIndex={-1}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
}

/** A sealed door: the student breaks the clay to see what their code or money opened. */
export function Opening({
  name,
  imageUrl,
  note,
  action,
  onEnter,
}: {
  name: string;
  imageUrl?: string;
  note: string;
  action: string;
  onEnter: () => void;
}) {
  const { cues } = useCues();
  const [broken, setBroken] = useState(false);
  const enter = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (broken) enter.current?.focus({ preventScroll: true });
  }, [broken]);
  return (
    <Room label={note} onClose={onEnter}>
      <div className={m.door} data-broken={broken || undefined}>
        <Gate pkg={{ name, imageUrl }} open={broken} eager />
        {!broken && <i className={m.cord} aria-hidden />}
        <button
          type="button"
          className={m.seal}
          disabled={broken}
          onClick={() => {
            setBroken(true);
            void cues.play('doors');
          }}
        >
          <span className="sr-only">اكسر الختم</span>
          <Clay />
          <Clay />
        </button>
      </div>
      <div className={m.words} aria-live="polite">
        {broken ? (
          <>
            <p>{note}</p>
            <h2>{name}</h2>
            <button ref={enter} type="button" className={h.cta} onClick={onEnter}>
              {action}
            </button>
          </>
        ) : (
          <>
            <h2>الباب لسه مختوم</h2>
            <p>دوس على الختم واكسره</p>
          </>
        )}
      </div>
    </Room>
  );
}

/** Half of the clay seal. The halves share one crack, so they part along it. */
function Clay() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden>
      <defs>
        <radialGradient id="nader-clay" cx="38%" cy="28%" r="75%">
          <stop offset="0" stopColor="#d98d5c" />
          <stop offset="0.55" stopColor="#a4532f" />
          <stop offset="1" stopColor="#5f2814" />
        </radialGradient>
      </defs>
      <path
        className={m.lump}
        d="M47 3c9-3 17 2 25 6 9 5 17 10 21 20 3 8 5 16 3 25-1 9-2 17-9 24-7 8-15 14-25 17-9 3-18 2-27-1-10-3-18-9-24-18C6 68 2 60 3 50c0-9 2-18 7-26C18 13 32 6 47 3Z"
      />
      <ellipse className={m.rim} cx="50" cy="50" rx="34" ry="39" />
      <ellipse className={m.dent} cx="50" cy="50" rx="24" ry="34" />
      <path
        className={m.dent}
        d="M50 27v44M39 42c-7-5-8-10-6-14M61 42c7-5 8-10 6-14M38 53H28M62 53h10M40 64l-8 7M60 64l8 7M39 45c0-13 22-13 22 0v14c0 15-22 15-22 0ZM39 47h22"
      />
    </svg>
  );
}

const depth = Array.from({ length: 11 }, (_, i) => i * 1.6 - 8);

/** A piece lifted out of its case. It turns under the finger and fills with gold. */
function Lifted({
  piece,
  from,
  to,
  title,
  note,
  packageId,
  onClose,
}: {
  piece: string;
  from: number;
  to: number;
  title: string;
  note: string;
  packageId: string;
  onClose: () => void;
}) {
  const still = useReducedMotion();
  const { cues } = useCues();
  const turn = useMotionValue(still ? 0 : -150);
  const level = useMotionValue(still ? to : from);
  const clipPath = useTransform(level, (value) => `inset(${100 - value}% 0 0)`);
  const shine = useTransform(turn, (value) => `${50 + Math.sin((value * Math.PI) / 180) * 45}%`);
  const src = `url(${art}${piece}.webp)`;

  useEffect(() => {
    if (still) return;
    const runs = [
      animate(turn, -18, { duration: 1.5, ease: [0.16, 1, 0.3, 1] }),
      animate(level, to, { duration: 1.3, delay: 0.9, ease: [0.4, 0, 0.2, 1] }),
    ];
    const chime = setTimeout(() => void cues.play('award'), 1100);
    return () => {
      clearTimeout(chime);
      runs.forEach((run) => run.stop());
    };
  }, [cues, level, still, to, turn]);

  return (
    <Room label={title} onClose={onClose}>
      <motion.div
        className={m.plinth}
        role="slider"
        tabIndex={0}
        aria-label="لفّ القطعة"
        aria-valuemin={-180}
        aria-valuemax={180}
        aria-valuenow={0}
        aria-valuetext="استخدم السهمين يمين وشمال"
        onKeyDown={(event) => {
          const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (!way) return;
          event.preventDefault();
          animate(turn, turn.get() + way * 30, { duration: still ? 0 : 0.35 });
        }}
        onPan={(_, info) => turn.set(turn.get() + info.delta.x * 0.7)}
        onPanEnd={(_, info) => {
          if (!still)
            animate(turn, turn.get() + info.velocity.x * 0.18, {
              duration: 1.3,
              ease: [0.16, 1, 0.3, 1],
            });
        }}
      >
        <i className={m.beam} />
        <motion.span
          className={m.solid}
          style={{ rotateY: turn, ['--art' as string]: src, ['--shine' as string]: shine }}
        >
          {depth.map((z, i) => (
            <i
              key={z}
              data-face={i === 0 || i === depth.length - 1 || undefined}
              style={{ transform: `translateZ(${z}px)` }}
            >
              <motion.b style={{ clipPath }} />
            </i>
          ))}
        </motion.span>
        <i className={m.shadow} />
      </motion.div>
      <div className={m.words}>
        <h2>{title}</h2>
        <p>{note}</p>
        <div className={m.ways}>
          <Link className={h.cta} href={`/student/packages/${packageId}`}>
            ادخل الجناح
          </Link>
          <button type="button" className={m.back} onClick={onClose}>
            رجّعها مكانها
          </button>
        </div>
      </div>
    </Room>
  );
}

/** A finished piece can be taken out of its case. */
export function Keepsake({
  index,
  lessons,
  children,
  className,
}: {
  index: number;
  lessons: MyLessonDto[];
  children: ReactNode;
  className: string;
}) {
  const [lifted, setLifted] = useState(false);
  const { packageId, packageName } = lessons[0];
  return (
    <>
      <button type="button" className={className} data-done onClick={() => setLifted(true)}>
        {children}
      </button>
      {lifted && (
        <Lifted
          piece={artifactOf(index)}
          from={100}
          to={100}
          title={packageName}
          note="القطعة دي بقت بتاعتك. لفّها بإيدك"
          packageId={packageId}
          onClose={() => setLifted(false)}
        />
      )}
    </>
  );
}

const memory = (userId: string) => `nader:gilded:${userId}`;

/** The piece that gained the most since the last visit. A first visit has nothing to compare. */
function findGrown(userId: string, groups: MyLessonDto[][]) {
  try {
    const seen = JSON.parse(localStorage.getItem(memory(userId)) ?? 'null') as Record<
      string,
      number
    > | null;
    if (!seen) return null;
    const grown = groups
      .map((lessons, index) => {
        const to = finishedShare(lessons);
        const from = Math.min(seen[lessons[0].packageId] ?? to, 100);
        return { index, lessons, from, to };
      })
      .filter(({ from, to }) => to > from)
      .sort((a, b) => b.to - b.from - (a.to - a.from));
    return grown[0] ?? null;
  } catch {
    return null;
  }
}

/** Shown once on the way home, after lessons were finished since the last visit. */
export function Homecoming({ userId, lessons }: { userId: string; lessons: MyLessonDto[] }) {
  const groups = [...groupByPackage(lessons).values()];
  const [grown, setGrown] = useState(() => findGrown(userId, groups));
  const shares = JSON.stringify(
    Object.fromEntries(groups.map((group) => [group[0].packageId, finishedShare(group)]))
  );
  useEffect(() => {
    try {
      localStorage.setItem(memory(userId), shares);
    } catch {
      /* Without storage the moment is simply skipped. */
    }
  }, [shares, userId]);
  if (!grown) return null;
  const whole = grown.to === 100;
  return (
    <Lifted
      piece={artifactOf(grown.index)}
      from={grown.from}
      to={grown.to}
      title={whole ? 'القطعة كملت، وبقت بتاعتك' : 'قطعتك نوّرت أكتر'}
      note={
        whole
          ? `خلصت كل حصص «${grown.lessons[0].packageName}». لفّها بإيدك`
          : `«${grown.lessons[0].packageName}» وصلت ${grown.to}%`
      }
      packageId={grown.lessons[0].packageId}
      onClose={() => setGrown(null)}
    />
  );
}

/** A ticket whose stub tears off on the way in. */
export function Ticket({ href, onClick, ...link }: ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter();
  const still = useReducedMotion();
  const [torn, setTorn] = useState(false);
  useEffect(() => {
    if (!torn) return;
    const timer = setTimeout(() => router.push(href), 430);
    return () => clearTimeout(timer);
  }, [href, router, torn]);
  return (
    <Link
      {...link}
      href={href}
      data-torn={torn || undefined}
      onClick={(event) => {
        onClick?.(event);
        if (still || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        setTorn(true);
      }}
    />
  );
}

/** Sand over a buried piece. A finger or the mouse brushes it away. */
export function Dig({ size = 180, children }: { size?: number; children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const brushed = useRef(0);
  const [found, setFound] = useState(false);
  const wide = size * 1.7;

  useEffect(() => {
    const node = canvas.current;
    const pen = node?.getContext('2d');
    if (!node || !pen) return;
    const scale = Math.min(devicePixelRatio, 2);
    node.width = wide * scale;
    node.height = size * scale;
    pen.scale(scale, scale);
    // A drift with a lopsided crest, so the top of the piece shows.
    const crest = (x: number) => {
      const t = x / wide;
      return size * (1 - Math.sin(Math.PI * t) ** 1.4 * (0.68 + 0.07 * Math.sin(t * 9)));
    };
    pen.beginPath();
    pen.moveTo(0, size);
    for (let x = 0; x <= wide; x += 3) pen.lineTo(x, crest(x));
    pen.lineTo(wide, size);
    pen.closePath();
    const lit = pen.createLinearGradient(0, size * 0.25, wide * 0.3, size);
    lit.addColorStop(0, '#dcb67c');
    lit.addColorStop(1, '#a87842');
    pen.fillStyle = lit;
    pen.fill();
    pen.globalCompositeOperation = 'source-atop';
    const tones = ['#f0d3a0', '#8f6233', '#c99b5f', '#e4c08a'];
    for (let i = 0; i < 7000; i++) {
      pen.globalAlpha = 0.25 + Math.random() * 0.5;
      pen.fillStyle = tones[i % 4];
      pen.fillRect(Math.random() * wide, Math.random() * size, 1.2, 1.2);
    }
    pen.globalAlpha = 1;
    pen.globalCompositeOperation = 'destination-out';
  }, [size, wide]);

  const brush = (event: PointerEvent<HTMLCanvasElement>) => {
    const pen = canvas.current?.getContext('2d');
    if (!pen || found) return;
    const { left, top } = event.currentTarget.getBoundingClientRect();
    const to = { x: event.clientX - left, y: event.clientY - top };
    const from = last.current ?? to;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    // Bristles, so the edge breaks into grains instead of a clean line.
    for (let i = 0; i < 26 + length * 3; i++) {
      const t = Math.random();
      const angle = Math.random() * Math.PI * 2;
      const reach = Math.sqrt(Math.random()) * 24;
      pen.beginPath();
      pen.arc(
        from.x + (to.x - from.x) * t + Math.cos(angle) * reach,
        from.y + (to.y - from.y) * t + Math.sin(angle) * reach,
        1.5 + Math.random() * 5,
        0,
        7
      );
      pen.fill();
    }
    last.current = to;
    brushed.current += length;
    if (brushed.current > size * 3.4) setFound(true);
  };

  return (
    <div className={m.dig} style={{ width: wide, height: size }}>
      {children}
      <canvas
        ref={canvas}
        aria-hidden
        data-found={found || undefined}
        onPointerMove={brush}
        onPointerDown={(event) => {
          last.current = null;
          brush(event);
        }}
        onPointerLeave={() => (last.current = null)}
      />
    </div>
  );
}

const wall: Sign[] = ['𓆣', '𓋹', '𓂀', '𓅃', '𓊽', '𓇳', '𓆼', '𓅱', '𓃭', '𓌀', '𓅓', '𓆑'];

/** A dark chamber where the pointer is the torch. */
export function Torch({ children }: { children: ReactNode }) {
  const room = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={room}
      className={m.chamber}
      onPointerMove={(event) => {
        const { left, top } = event.currentTarget.getBoundingClientRect();
        room.current?.style.setProperty('--x', `${event.clientX - left}px`);
        room.current?.style.setProperty('--y', `${event.clientY - top}px`);
      }}
    >
      <div className={m.signs} aria-hidden>
        {Array.from({ length: 160 }, (_, i) => (
          <Signs key={i} line={[wall[(i * 5 + Math.floor(i / 12) * 3) % 12]]} />
        ))}
      </div>
      <div className={m.words}>{children}</div>
    </div>
  );
}
