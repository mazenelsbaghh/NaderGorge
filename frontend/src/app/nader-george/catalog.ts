import { naderTeacherId } from '@/packages/surface-runtime/teacher-site';

export type Course = { id: string; name: string; createdAt?: string };
export type Lesson = {
  id: string;
  title: string;
  grade: string;
  topic: string;
};
export { naderTeacherId as teacher };
const feed =
  'https://www.youtube.com/feeds/videos.xml?channel_id=UCO6k7bAvJB0_HV9Gbi-argw';

// Public catalog snapshot, 21 December 2026. Earlier APIs omit creation dates.
const featured: Course[] = [
  {
    id: '14b1df1f-5d83-4c45-a120-78ccdb473fbf',
    name: 'المراجعة النهائية للصف الأول الثانوي · الترم الأول',
  },
  {
    id: 'dd6b47b5-754e-412f-bfe5-4eb511169dfd',
    name: 'حل الواجبات لطلاب السنتر · القاهرة والجيزة والإسكندرية',
  },
  {
    id: '52beb8de-081a-49e7-ac0f-f91b61b4f53b',
    name: 'الكورس التكميلي بعد مراجعة الوحدة الأولى · شهران',
  },
];
const recent: Lesson[] = [
  {
    id: 'kLVth3PhCy0',
    grade: 'الأول',
    title: 'مراجعة التاريخ · اليوم الثاني',
    topic: '٢٠ ديسمبر ٢٠٢٦',
  },
  {
    id: 'KmaA4luJql0',
    grade: 'الأول',
    title: 'مراجعة التاريخ · اليوم الأول',
    topic: '١٨ ديسمبر ٢٠٢٦',
  },
  {
    id: 'SITSxV15YH0',
    grade: 'الأول',
    title: 'الحياة الثقافية والفكرية في مصر الفرعونية',
    topic: '١ ديسمبر ٢٠٢٦',
  },
];

export async function latestCourses(): Promise<Course[]> {
  try {
    const api =
      process.env.INTERNAL_API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      'https://api.massar-academy.net/api';
    const response = await fetch(api + '/public/teachers/' + naderTeacherId, {
      next: { revalidate: 1800 },
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return featured;
    const { data } = await response.json();
    if (!Array.isArray(data?.packages)) return featured;
    const courses: Course[] = data.packages.filter(
      (p: Course & { isActive: boolean }) => p.isActive && p.id && p.name
    );
    return courses
      .reverse()
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 3)
      .map(({ id, name }) => ({
        id,
        name: featured.find((item) => item.id === id)?.name || name,
      }));
  } catch {
    return featured;
  }
}

export async function latestLessons(): Promise<Lesson[]> {
  try {
    const response = await fetch(feed, {
      next: { revalidate: 1800 },
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) return recent;
    const entries = (await response.text()).split('<entry>').slice(1);
    const result: Lesson[] = [];
    for (const entry of entries) {
      const id = entry.match(
        /<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/
      )?.[1];
      const date = entry.match(/<published>([^<]+)<\/published>/)?.[1];
      const name = entry
        .match(/<title>([^<]+)<\/title>/)?.[1]
        ?.replaceAll('&amp;', '&')
        .trim();
      if (
        !id ||
        !date ||
        !name ||
        entry.includes('href="https://www.youtube.com/shorts/') ||
        !/(تاريخ|الحضار|الفرعوني)/.test(name)
      )
        continue;
      const grade = /(?:تاني[هة]|الثاني|ثاني[هة])\s+(?:بكالوريا|ثانوي)/.test(
        name
      )
        ? 'الثاني'
        : /(?:تالت[هة]|الثالث|ثالث[هة])\s+(?:بكالوريا|ثانوي)/.test(name)
          ? 'الثالث'
          : /(?:اول[ىىي]|أول[يى]|الأول)\s+(?:بكالوريا|ثانوي)/.test(name)
            ? 'الأول'
            : '';
      result.push(
        recent.find((video) => video.id === id) || {
          id,
          grade,
          title: name.replace(/\s*[|–-]\s*نادر جورج.*$/, '').trim(),
          topic: new Date(date).toLocaleDateString('ar-EG', {
            dateStyle: 'long',
            timeZone: 'Africa/Cairo',
          }),
        }
      );
      if (result.length === 3) break;
    }
    return [
      ...result,
      ...recent.filter((video) => !result.some((item) => item.id === video.id)),
    ].slice(0, 3);
  } catch {
    return recent;
  }
}
