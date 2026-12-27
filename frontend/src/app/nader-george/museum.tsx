'use client';

import Image from 'next/image';
import { useLayoutEffect, useRef } from 'react';
import {
  motion,
  useMotionValueEvent,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'framer-motion';
import { ArrowUpLeft, Feather, Landmark, ScrollText } from 'lucide-react';
import { teacher, type Course } from './catalog';
import { useSound } from './soundscape';
import s from './museum.module.css';

export function Entrance({ children }: { children: React.ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const { scrollYProgress: scroll } = useScroll({
    target: track,
    offset: ['start start', 'end end'],
  });
  // Keep the mask, camera and caption on the same scroll timeline.
  const scrollYProgress = useTransform(() => scroll.get());
  const audio = useSound();
  const stage = useRef(0);
  useMotionValueEvent(scrollYProgress, 'change', (progress) => {
    // Different thresholds on the way back prevent retriggers from scroll jitter.
    if (progress >= 0.79 && stage.current < 2) {
      stage.current = 2;
      audio.play('arrival');
    } else if (progress >= 0.12 && stage.current === 0) {
      stage.current = 1;
      audio.play('stone');
    } else if (progress < 0.68 && stage.current === 2) {
      stage.current = progress < 0.06 ? 0 : 1;
      audio.play('return');
    } else if (progress < 0.06) stage.current = 0;
  });
  const wall = useRef<HTMLDivElement>(null);
  const sitter = useRef<HTMLDivElement>(null);
  const start = useMotionValue({ scale: 1, x: 0, y: 0 });
  useLayoutEffect(() => {
    const scene = wall.current!;
    const portrait = sitter.current!;
    const frame = portrait.offsetParent as HTMLElement;
    const hero = track.current!.querySelector<HTMLElement>(
      '[data-hero-portrait]'
    )!;
    // Match the two portraits before pulling back. Layout offsets exclude the
    // camera transform, so resizing halfway through a pullback is safe.
    function measure() {
      if (!portrait.offsetWidth) return;
      const scale = hero.offsetWidth / portrait.offsetWidth;
      const x =
        hero.offsetLeft -
        scene.offsetLeft -
        (frame.offsetLeft + portrait.offsetLeft) * scale;
      const y =
        hero.offsetTop -
        scene.offsetTop -
        (frame.offsetTop + portrait.offsetTop) * scale;
      start.set({ scale, x, y });
    }
    measure();
    const observer = new ResizeObserver(measure);
    for (const el of [scene, portrait, hero, scene.parentElement!])
      observer.observe(el);
    return () => observer.disconnect();
  }, [start]);
  const pullback = useTransform(scrollYProgress, [0.16, 0.86], [1, 0], {
    ease: (t) => t * t * (3 - 2 * t),
  });
  const transform = useTransform(() => {
    const { x, y, scale } = start.get();
    const t = pullback.get();
    return `translate(${x * t}px, ${y * t}px) scale(${1 + (scale - 1) * t})`;
  });
  const maskPosition = useTransform(
    scrollYProgress,
    [0.01, 0.24],
    ['100% 50%', '0% 50%']
  );
  const hidden = useTransform(scrollYProgress, (v) =>
    v > 0.25 ? 'hidden' : 'visible'
  );
  const reveal = useTransform(scrollYProgress, [0.58, 0.84], [0, 1]);
  const y = useTransform(scrollYProgress, [0.58, 0.84], [40, 0]);
  const reduced = useReducedMotion();
  return (
    <div className={s.track} ref={track} id="home">
      <div className={s.sticky}>
        <motion.div
          className={s.welcome}
          style={{ visibility: reduced ? 'visible' : hidden }}
        >
          {children}
        </motion.div>
        <motion.div className={s.exhibit} aria-hidden style={{ maskPosition }}>
          <motion.div ref={wall} className={s.wall} style={{ transform }}>
            <picture>
              <source
                media="(max-aspect-ratio: 11/10)"
                srcSet="/images/nader-george/gallery-upright.webp"
                width={941}
                height={1672}
              />
              <Image
                src="/images/nader-george/gallery-hall.webp"
                fetchPriority="low"
                alt=""
                width={1672}
                height={940}
                unoptimized
              />
            </picture>
            <div className={s.painting}>
              <Image
                src="/images/nader-george/giza.webp"
                fill
                alt=""
                unoptimized
              />
              <div className={s.sitter} ref={sitter}>
                <Image
                  src="/images/nader-george/nader-pharaonic.webp"
                  alt=""
                  fill
                  unoptimized
                />
              </div>
            </div>
            <span className={s.plaque}>نادر جورج</span>
          </motion.div>
          <motion.p style={{ opacity: reveal, y }}>متحف التاريخ</motion.p>
        </motion.div>
      </div>
    </div>
  );
}

const icons = [Landmark, Feather, ScrollText];
export function Courses({ courses }: { courses: Course[] }) {
  const audio = useSound();
  const reduced = useReducedMotion();
  return (
    <section id="courses" aria-labelledby="course-title" className={s.library}>
      <div className={s.ornament}>مكتبة التاريخ</div>
      <h2 id="course-title">أحدث الكورسات</h2>
      {courses.length ? (
        <div className={s.shelf}>
          {courses.map((course, i) => {
            const Icon = icons[i];
            return (
              <motion.a
                key={course.id}
                onViewportEnter={() => {
                  if (i === 0) audio.play('reveal');
                }}
                href={'/packages/' + course.id}
                className={s.book}
                initial={false}
                whileInView={
                  reduced ? undefined : { y: [32, 0], rotateY: [-20, 0] }
                }
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.7, delay: i * 0.12 }}
              >
                <div>
                  <Icon strokeWidth={1.1} size={44} />
                  <strong>{course.name}</strong>
                  <span>
                    تفاصيل الكورس <ArrowUpLeft size={18} />
                  </span>
                </div>
              </motion.a>
            );
          })}
        </div>
      ) : (
        <p>لا توجد كورسات متاحة حاليًا.</p>
      )}
      <a
        className={s.link}
        href={'/teachers/' + teacher}
      >
        كل كورسات نادر جورج <ArrowUpLeft size={18} />
      </a>
    </section>
  );
}
