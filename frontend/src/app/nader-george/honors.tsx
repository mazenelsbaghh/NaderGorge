'use client';

import Image from 'next/image';
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpLeft, X } from 'lucide-react';
import { useInView } from 'framer-motion';
import { students } from './honorees';
import { useSound } from './soundscape';
import s from './honors.module.css';

const photos = '/images/nader-george/honors/';
const source = '/images/nader-george/honors-cover.webp';
const years = ['الكل', ...new Set(students.map((student) => student.year))];
type Student = (typeof students)[number];

// Use only the stone above the displays. Mirror the band for seamless tiling.
function Stone() {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const image = new window.Image();
    image.onload = () => {
      const h = canvas.height / 8;
      for (let i = 0; i < 8; i++) {
        context.save();
        context.translate(0, (i + (i % 2)) * h);
        if (i % 2) context.scale(1, -1);
        context.drawImage(
          image,
          0,
          0,
          image.width,
          image.height * 0.14,
          0,
          0,
          canvas.width,
          h
        );
        context.restore();
      }
    };
    image.src = getComputedStyle(canvas)
      .getPropertyValue('--plate')
      .trim()
      .replace(/^url\(["']?|["']?\)$/g, '');
    return () => {
      image.onload = null;
    };
  }, []);
  return (
    <canvas
      ref={ref}
      className={s.stone}
      width="1752"
      height="1320"
      aria-hidden
    />
  );
}

function StudentDetails({
  student,
  wallRef,
  close,
}: {
  student: Student;
  wallRef: RefObject<HTMLUListElement | null>;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const target = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const wall = wallRef.current!;
    const slot = target.current!;
    const item = wall.querySelector<HTMLElement>('[data-selected="true"]')!;
    const stage = wall.parentElement!;

    // Measure the untransformed stage, even while reversing or resizing a zoom.
    function focusFrame() {
      const origin = stage.getBoundingClientRect();
      const box = slot.getBoundingClientRect();
      const scale = Math.min(
        box.width / item.offsetWidth,
        box.height / (item.offsetHeight * 1.4)
      );
      const x =
        box.left +
        box.width / 2 -
        origin.left -
        (item.offsetLeft + item.offsetWidth / 2) * scale;
      const y =
        box.top +
        box.height / 2 -
        origin.top -
        (item.offsetTop + item.offsetHeight * 0.4) * scale;
      wall.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    }
    focusFrame();
    const observer = new ResizeObserver(focusFrame);
    observer.observe(stage);
    observer.observe(slot);
    observer.observe(item);
    window.addEventListener('resize', focusFrame);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', focusFrame);
      wall.style.transform = '';
      dialog.close();
    };
  }, [wallRef]);
  return (
    <dialog
      ref={ref}
      className={s.detail}
      aria-labelledby="student-name"
      onClose={(e) => {
        if (!e.currentTarget.open) close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div ref={target} className={s.target} aria-hidden />
      <button
        className={s.back}
        aria-label="رجوع للقاعة"
        onClick={() => ref.current?.close()}
      >
        <X size={18} /> رجوع للقاعة
      </button>
      <article>
        <p>قاعة الأوائل</p>
        <h3 id="student-name">{student.name}</h3>
        <dl>
          <div>
            <dt>الترتيب</dt>
            <dd>{student.rank}</dd>
          </div>
          {student.area && (
            <div>
              <dt>المحافظة</dt>
              <dd>{student.area}</dd>
            </div>
          )}
          <div>
            <dt>الدفعة</dt>
            <dd>{student.year}</dd>
          </div>
        </dl>
        <a href={source} target="_blank" rel="noopener noreferrer">
          غلاف تكريم الأوائل <ArrowUpLeft size={16} />
        </a>
        {student.original && (
          <figure>
            <Image
              src={photos + student.original}
              alt="الصورة الأصلية من الغلاف"
              width={64}
              height={64}
              unoptimized
            />
            <figcaption>
              الصورة الكبيرة مرمّمة بالذكاء الاصطناعي. بعض التفاصيل قد تختلف عن
              الأصل.
            </figcaption>
          </figure>
        )}
      </article>
    </dialog>
  );
}

export function Honors() {
  const audio = useSound();
  const hall = useRef<HTMLElement>(null);
  const nearby = useInView(hall, { once: true, margin: '800px 0px' });
  const wall = useRef<HTMLUListElement>(null);
  const [year, select] = useState('الكل');
  const [selected, open] = useState<Student | null>(null);
  const items = students.filter(
    (student) => year === 'الكل' || student.year === year
  );
  return (
    <section
      ref={hall}
      data-zoomed={!!selected}
      id="honors"
      className={s.hall}
      aria-labelledby="honor-title"
    >
      {nearby && <Stone />}
      <div className={s.heading}>
        <h2 id="honor-title">الأوائل عبر السنين</h2>
        <div className={s.years} role="group" aria-label="اختار دفعة">
          {years.map((y) => (
            <button
              key={y}
              aria-pressed={year === y}
              onClick={() => {
                if (y !== year) audio.play('select');
                select(y);
              }}
            >
              {y}
            </button>
          ))}
        </div>
      </div>
      <div className={s.stage}>
        <ul ref={wall} className={s.wall} aria-label="أوائل الجمهورية">
          {items.map((student) => (
            <li key={student.image} data-selected={selected === student}>
              <button
                className={s.tile}
                aria-label={student.name}
                aria-haspopup="dialog"
                aria-describedby={
                  student.original ? 'restoration-note' : undefined
                }
                onClick={() => {
                  audio.play('award');
                  open(student);
                }}
              >
                {nearby && <span className={s.light} aria-hidden />}
                <span className={s.frame}>
                  <span className={s.photo}>
                    {nearby && (
                      <Image
                        src={photos + student.image}
                        alt=""
                        fill
                        unoptimized
                      />
                    )}
                  </span>
                  <span className={s.label}>
                    {student.name}
                    {student.original && <sup>*</sup>}
                  </span>
                  <span className={s.date}>{student.year}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className={s.foot}>
        {items.some((student) => student.original) && (
          <p id="restoration-note">
            * صورة مرمّمة بالذكاء الاصطناعي. اضغط عليها لمقارنة الأصل.
          </p>
        )}
        <a href={source} target="_blank" rel="noopener noreferrer">
          غلاف تكريم الأوائل <ArrowUpLeft size={16} />
        </a>
      </div>
      {selected && (
        <StudentDetails
          wallRef={wall}
          student={selected}
          close={() => {
            audio.play('close');
            open(null);
          }}
        />
      )}
    </section>
  );
}
