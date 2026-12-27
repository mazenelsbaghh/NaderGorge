'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Search } from 'lucide-react';
import {
  findNextLesson,
  groupByPackage,
  lessonCount,
  useLessons,
} from './data';
import h from './hall.module.css';
import { Choices, EmptyShelf, PageTitle } from './kit';
import { Loading, Trouble } from './parts';
import { River } from './river';

const filters = [
  ['all', 'الكل'],
  ['open', 'لسه'],
  ['done', 'خلصتها'],
] as const;

export function MyLessons() {
  const { data, error, refetch } = useLessons();
  const [filter, setFilter] = useState<(typeof filters)[number][0]>('all');
  const [search, setSearch] = useState('');
  if (!data)
    return error ? (
      <Trouble onRetry={() => void refetch()}>
        حصصك ماحمّلتش. تقدّمك محفوظ زي ما هو.
      </Trouble>
    ) : (
      <Loading label="بنرتّب حصصك" />
    );
  const wanted = search.trim();
  const shown = data.filter(
    (lesson) =>
      (filter === 'all' || lesson.isCompleted === (filter === 'done')) &&
      `${lesson.title} ${lesson.packageName}`.includes(wanted)
  );
  const nextId = findNextLesson(data)?.id;
  const done = data.filter((lesson) => lesson.isCompleted).length;
  return (
    <div className={h.page}>
      <PageTitle title="دروسي">
        {done > 0 && `خلصت ${lessonCount(done)} من ${data.length}`}
      </PageTitle>
      {data.length > 0 && (
        <div className={h.filters}>
          <label>
            <Search size={20} aria-hidden />
            <input
              type="search"
              aria-label="ابحث عن حصة"
              placeholder="ابحث عن حصة"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <Choices
            label="اعرض"
            options={filters}
            value={filter}
            onChange={setFilter}
          />
        </div>
      )}
      {[...groupByPackage(shown)].map(([id, group]) => (
        <section
          key={id}
          className={h.period}
          aria-label={group[0].packageName}
        >
          <h3>
            {group[0].packageName}
            <Link href={`/student/packages/${id}`}>ادخل الجناح</Link>
          </h3>
          <River stretches={[{ key: id, lessons: group }]} nextId={nextId} />
        </section>
      ))}
      {!shown.length && (
        <EmptyShelf
          piece="nav-lessons"
          title={data.length ? 'مفيش حصة بالاسم ده' : 'لسه مفيش حصص مفتوحة'}
        >
          <p>
            {data.length
              ? 'غيّر كلمة البحث أو اختار «الكل».'
              : 'افتح باقة وحصصها هتترتب هنا.'}
          </p>
          {!data.length && (
            <Link className={h.cta} href="/student/packages">
              شوف الباقات
            </Link>
          )}
        </EmptyShelf>
      )}
    </div>
  );
}
