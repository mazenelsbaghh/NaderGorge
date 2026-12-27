'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type TouchEvent,
} from 'react';
import {
  AnimatePresence,
  motion,
  useInView,
  useMotionTemplate,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import {
  ArrowLeft,
  ArrowUpLeft,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Menu,
  Moon,
  Sun,
  Pause,
  Play,
  UserRound,
  X,
} from 'lucide-react';
import type { Lesson } from './catalog';
import { modeKey, readMode, subscribeMode } from './mode';
import { Signature } from './signature';
import { SoundButton, useSound } from './soundscape';
import s from './history.module.css';

const images = '/images/nader-george/';
const scenes = [
  { image: 'giza', title: 'مصر القديمة', place: 'أهرامات الجيزة' },
  { image: 'cairo', title: 'العصر المملوكي', place: 'القاهرة التاريخية' },
  { image: 'alexandria', title: 'الحملة الفرنسية', place: 'ساحل الإسكندرية' },
];
const lessons = [
  {
    id: 'pggD6fRJVq8',
    grade: 'الأول',
    title: 'فضّ اشتباك',
    topic: 'مراجعة الترم الثاني',
  },
  {
    id: 'x1tTRZ_4J0o',
    grade: 'الثاني',
    title: 'مراجعة شهر أكتوبر',
    topic: 'شرح وحل أسئلة',
  },
  {
    id: 'yODtM9u1IvU',
    grade: 'الثالث',
    title: 'مراجعة ليلة الامتحان',
    topic: 'شرح وحل أسئلة ٢٠٢٥',
  },
];
const photos = [
  ['poster-original', 'نادر جورج من صورة الإعلان الأصلية'],
  ['studio', 'نادر جورج في مشهد تاريخي'],
  ['costume', 'نادر جورج بالزي التاريخي'],
  ['classroom', 'صورة أصلية لنادر جورج في الاستوديو'],
];

function ThemeToggle() {
  const audio = useSound();
  const preferred = useSyncExternalStore(subscribeMode, readMode, () => false);
  const [selection, setSelection] = useState<boolean | null>(null);
  const light = selection ?? preferred;
  function switchMode() {
    audio.play(light ? 'close' : 'light');
    setSelection(!light);
    try {
      localStorage.setItem(modeKey, light ? 'dark' : 'light');
    } catch {
      /* Keep the selection for this visit. */
    }
  }

  return (
    <button
      className={s.theme}
      aria-label="الوضع الفاتح"
      aria-pressed={light}
      onClick={switchMode}
    >
      <Sun size={21} aria-hidden />
      <Moon size={20} aria-hidden />
    </button>
  );
}

const sections = [
  ['home', 'الرئيسية'],
  ['honors', 'الأوائل'],
  ['courses', 'الكورسات'],
  ['lessons', 'الحصص'],
  ['about', 'عن الأستاذ'],
  ['faq', 'الأسئلة الشائعة'],
] as const;

export function Navigation() {
  const [compact, setCompact] = useState(false);
  const [current, setCurrent] = useState('home');
  useEffect(() => {
    const targets = sections.map(([id]) => document.getElementById(id));
    function update() {
      setCompact(window.scrollY > 32);
      const atEnd =
        window.scrollY + window.innerHeight >=
        document.documentElement.scrollHeight - 2;
      const next = targets.findIndex(
        (el) => el && el.getBoundingClientRect().top > window.innerHeight * 0.32
      );
      const index =
        atEnd || next === -1 ? sections.length - 1 : Math.max(0, next - 1);
      setCurrent(sections[index][0]);
    }
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <header className={s.navbar} data-compact={compact}>
      <div
        className={`${s.wrap} ${s.header}`}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            setOpen(false);
            toggle.current?.focus();
          }
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
      >
        <Signature />
        <button
          className={s.toggle}
          ref={toggle}
          aria-expanded={open}
          aria-controls="site-links"
          aria-label="القائمة"
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav
          id="site-links"
          className={open ? s.open : ''}
          aria-label="أقسام الصفحة"
        >
          {sections.map(([id, label]) => (
            <a
              key={id}
              href={'#' + id}
              aria-current={id === current ? 'location' : undefined}
              onClick={() => setOpen(false)}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className={s.tools}>
          <ThemeToggle />
          <Link className={s.login} href="/nader-george/login" aria-label="تسجيل الدخول">
            <UserRound size={18} />
            <span>تسجيل الدخول</span>
          </Link>
          <SoundButton />
        </div>
      </div>
    </header>
  );
}

// In RTL the next item enters from the left, with a rightward swipe.
function useSwipe(change: (step: number) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart(e: TouchEvent) {
      const t = e.touches[0];
      start.current =
        e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchEnd(e: TouchEvent) {
      if (!start.current) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.current.x;
      const dy = t.clientY - start.current.y;
      start.current = null;
      if (Math.abs(dx) > Math.max(45, Math.abs(dy) * 1.5))
        change(Math.sign(dx));
    },
  };
}

function Arrows({
  change,
  label,
}: {
  change: (step: number) => void;
  label: string;
}) {
  return (
    <div className={s.arrows}>
      <button
        aria-label={label + ' السابق'}
        className={s.circle}
        onClick={() => change(-1)}
      >
        <ChevronRight size={22} />
      </button>
      <button
        aria-label={label + ' التالي'}
        className={s.circle}
        onClick={() => change(1)}
      >
        <ChevronLeft size={22} />
      </button>
    </div>
  );
}

function Portrait() {
  return (
    <div className={s.portrait} data-hero-portrait>
      <div className={s.astrolabe} aria-hidden>
        <i />
      </div>
      <Image
        src={images + 'nader-pharaonic.webp'}
        alt="الأستاذ نادر جورج"
        fill
        preload
        unoptimized
        draggable={false}
      />
    </div>
  );
}

function ScrollDial({ turn }: { turn: number }) {
  const reduced = useReducedMotion();
  return (
    <a className={s.dial} href="#honors" aria-label="استكشف قاعة الأوائل">
      <motion.svg
        viewBox="0 0 60 60"
        fill="none"
        stroke="currentColor"
        aria-hidden
        animate={{ rotate: reduced ? 0 : turn * 120 }}
        transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
      >
        <circle
          cx="30"
          cy="30"
          r="24"
          strokeDasharray="1 3.19"
          strokeWidth="3"
        />
        <circle cx="30" cy="30" r="29" opacity=".45" />
        <path d="m30 0 4 6-4 6-4-6z" fill="currentColor" />
      </motion.svg>
      <ChevronDown size={20} />
    </a>
  );
}

export function Hero() {
  const audio = useSound();
  const [turn, setTurn] = useState(0);
  const index = ((turn % scenes.length) + scenes.length) % scenes.length;
  const [paused, setPaused] = useState(false);
  const change = (step: number) => {
    if (step) audio.play('scene');
    setPaused(true);
    setTurn((t) => t + step);
  };
  const swipe = useSwipe(change);
  const hero = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const visible = useInView(hero, { amount: 0.5 });
  const { scrollY } = useScroll();
  const depth = useTransform(scrollY, [0, 900], [0, 160]);
  const inkX = useSpring(0, { stiffness: 115, damping: 23 });
  const inkY = useSpring(0, { stiffness: 115, damping: 23 });
  const inkPosition = useMotionTemplate`calc(${inkX}px - min(26vw, 380px)) calc(${inkY}px - min(26vw, 380px))`;
  const drift = useSpring(0, { stiffness: 70, damping: 22 });
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (reduced || paused || playing || !visible) return;
    const timer = window.setInterval(() => {
      if (
        !document.hidden &&
        hero.current &&
        getComputedStyle(hero.current).visibility === 'visible'
      ) {
        audio.play('scene');
        setTurn((t) => t + 1);
      }
    }, 8500);
    return () => window.clearInterval(timer);
  }, [audio, paused, playing, reduced, visible]);

  return (
    <section
      id="intro"
      ref={hero}
      className={`${s.hero} ${paused ? s.paused : ''}`}
      aria-label="التاريخ مع نادر جورج"
      onPointerMove={(e) => {
        if (reduced || e.pointerType !== 'mouse') return;
        const bounds = e.currentTarget.getBoundingClientRect();
        const x = (e.clientX - bounds.left) / bounds.width;
        drift.set((0.5 - x) * 20);
        inkX.set(e.clientX - bounds.left + 11);
        inkY.set(e.clientY - bounds.top);
      }}
      onPointerLeave={() => drift.set(0)}
      onKeyDown={(e) => {
        if (playing) return;
        if (e.key === 'ArrowLeft') change(1);
        if (e.key === 'ArrowRight') change(-1);
      }}
      {...swipe}
    >
      <motion.div
        className={s.backdrop}
        aria-hidden
        style={{ y: reduced ? 0 : depth, x: reduced ? 0 : drift }}
      >
        {scenes.map(({ image }, i) => (
          <Image
            key={image}
            alt=""
            fill
            unoptimized
            draggable={false}
            preload={i === 0}
            fetchPriority={i === 0 ? undefined : 'low'}
            src={images + image + '.webp'}
            className={i === index ? s.current : ''}
          />
        ))}
        <motion.div className={s.ink} style={{ maskPosition: inkPosition }}>
          <Image
            fill
            alt=""
            unoptimized
            draggable={false}
            src={images + scenes[index].image + '.webp'}
          />
        </motion.div>
      </motion.div>
      <Portrait />
      <div className={s.shade} />
      <div className={s.dust} aria-hidden>
        {Array.from({ length: 32 }, (_, i) => (
          <i
            key={i}
            style={{
              left: ((i * 37) % 99) + '%',
              bottom: ((i * 13) % 67) + '%',
              animationDelay: -i * 0.63 + 's',
              animationDuration: 6 + (i % 6) + 's',
            }}
          />
        ))}
      </div>
      <div className={s.intro}>
        <div className={s.eyebrow}>
          <i />
          شيخ المتحف
          <i />
        </div>
        <h1>نادر جورج</h1>
        <p className={s.subtitle}>مُدرّس التاريخ للمرحلة الثانوية</p>
        <p className={s.lead}>
          عِش أحداث التاريخ، وافهم أسبابها، واتدرّب على أسئلة الامتحان.
        </p>
        <div className={s.actions}>
          <Link className={s.primary} href="/nader-george/register">
            ابدأ رحلتك <ArrowLeft size={21} />
          </Link>
          <button className={s.watch} onClick={() => setPlaying(true)}>
            <Play size={17} fill="currentColor" />
            شاهد محاضرة
          </button>
        </div>
      </div>
      <div className={`${s.wrap} ${s.sceneBar}`}>
        <div
          className={s.sceneName}
          aria-live={paused ? 'polite' : 'off'}
          aria-atomic
        >
          <span dir="ltr">0{index + 1}</span>
          <div key={index}>
            <strong>{scenes[index].title}</strong>
            <small>{scenes[index].place}</small>
          </div>
        </div>
        <ScrollDial turn={turn} />
        <div className={s.sceneControls}>
          <Arrows change={change} label="المشهد" />
          <button
            className={s.pause}
            data-tap
            aria-label={
              paused ? 'تشغيل العرض التلقائي' : 'إيقاف العرض التلقائي'
            }
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? (
              <Play size={15} fill="currentColor" />
            ) : (
              <Pause size={15} fill="currentColor" />
            )}
          </button>
          <div className={s.steps}>
            {scenes.map(({ title }, i) => (
              <button
                aria-label={title}
                aria-pressed={i === index}
                key={title}
                onClick={() => change(i - index)}
              />
            ))}
          </div>
        </div>
      </div>
      {playing && (
        <Player lesson={lessons[index]} close={() => setPlaying(false)} />
      )}
    </section>
  );
}

function Player({
  lesson,
  close,
}: {
  lesson: (typeof lessons)[number];
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const audio = useSound();
  useLayoutEffect(() => {
    const node = dialog.current!;
    const position = window.scrollY;
    node.showModal();
    audio.setLesson(true);
    return () => {
      node.close();
      audio.setLesson(false);
      // Cancel focus-driven scrolling before the pinned museum takes over.
      window.scrollTo({ top: position, behavior: 'instant' });
    };
  }, [audio]);
  return (
    <dialog
      ref={dialog}
      className={s.player}
      aria-label={lesson.title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <header>
          <strong>
            {lesson.title}{' '}
            {lesson.grade && ' · الصف ' + lesson.grade + ' الثانوي'}
          </strong>
          <button
            onClick={close}
            className={s.circle}
            aria-label="إغلاق الفيديو"
          >
            <X size={20} />
          </button>
        </header>
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${lesson.id}?autoplay=1&rel=0`}
          title={lesson.title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
        <a
          className={s.textLink}
          href={'https://www.youtube.com/watch?v=' + lesson.id}
          target="_blank"
          rel="noopener noreferrer"
        >
          افتح على يوتيوب <ArrowUpLeft size={16} />
        </a>
      </div>
    </dialog>
  );
}

export function Lessons({ videos }: { videos: Lesson[] }) {
  const audio = useSound();
  const [mode, setMode] = useState('الأحدث');
  const list = mode === 'الأحدث' ? videos : lessons;

  const [selected, setSelected] = useState<(typeof lessons)[number] | null>(
    null
  );
  const reduced = useReducedMotion();
  return (
    <section
      id="lessons"
      className={`${s.wrap} ${s.lessons}`}
      aria-labelledby="lessons-title"
    >
      <span className={s.kicker}>قاعة العرض</span>
      <h2 id="lessons-title">
        {mode === 'الأحدث' ? 'أحدث الحصص' : 'حصص لكل صف'}
      </h2>
      <div className={s.tabs} role="group" aria-label="عرض الحصص">
        {['الأحدث', 'حسب الصف'].map((item) => (
          <button
            key={item}
            onClick={() => {
              if (item !== mode) audio.play('select');
              setMode(item);
            }}
            aria-pressed={item === mode}
          >
            {item}
          </button>
        ))}
      </div>
      <div className={s.cards}>
        {list.map((lesson, i) => (
          <motion.button
            key={lesson.id}
            onViewportEnter={() => {
              if (i === 0) audio.play('reveal');
            }}
            onClick={() => setSelected(lesson)}
            initial={false}
            whileInView={
              reduced ? undefined : { y: [38, 0], opacity: [0.3, 1] }
            }
            viewport={{ once: true, amount: 0.1 }}
            transition={{ duration: 0.6, delay: 0.11 * i, ease: 'easeOut' }}
          >
            <Image
              fill
              unoptimized
              alt=""
              loading="lazy"
              src={images + scenes[i].image + '.webp'}
            />
            <Image
              fill
              className={s.lecturer}
              loading="lazy"
              alt=""
              src={images + 'nader-polo.webp'}
              unoptimized
            />
            <span>
              {lesson.grade ? 'الصف ' + lesson.grade + ' الثانوي' : 'التاريخ'}
            </span>
            <i className={s.circle}>
              <Play size={18} fill="currentColor" />
            </i>
            <strong>{lesson.title}</strong>
            <small>{lesson.topic}</small>
          </motion.button>
        ))}
      </div>
      {selected && <Player lesson={selected} close={() => setSelected(null)} />}
    </section>
  );
}

export function Gallery() {
  const audio = useSound();
  const [front, setFront] = useState(0);
  const reduced = useReducedMotion();
  const change = (step: number) => {
    audio.play('page');
    setFront((current) => (current + step + photos.length) % photos.length);
  };
  const swipe = useSwipe(change);
  return (
    <div className={s.gallery}>
      <button
        className={s.deck}
        {...swipe}
        onClick={() => change(1)}
        aria-label="عرض الصورة التالية"
      >
        <AnimatePresence initial={false}>
          {[0, 1, 2].map((level) => {
            const [name, alt] = photos[(front + level) % photos.length];
            return (
              <motion.span
                key={name}
                initial={{ opacity: 0 }}
                animate={{
                  opacity: 1,
                  zIndex: 3 - level,
                  rotate: [0, -7, 7][level],
                  scale: 1 - 0.04 * level,
                  y: -level * 10,
                }}
                exit={
                  reduced
                    ? { opacity: 0 }
                    : {
                        y: -95,
                        x: 45,
                        rotate: 12,
                        scale: 1.05,
                        opacity: 0,
                        zIndex: 4,
                        transition: { duration: 0.35 },
                      }
                }
                transition={
                  reduced
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 215, damping: 23 }
                }
              >
                <Image
                  src={images + name + '.webp'}
                  loading="lazy"
                  alt={level === 0 ? alt : ''}
                  fill
                  unoptimized
                  draggable={false}
                />
              </motion.span>
            );
          })}
        </AnimatePresence>
      </button>
      <div>
        <Arrows change={change} label="الكادر" />
        <span dir="ltr" aria-live="polite">
          0{front + 1} / 0{photos.length}
        </span>
      </div>
    </div>
  );
}
