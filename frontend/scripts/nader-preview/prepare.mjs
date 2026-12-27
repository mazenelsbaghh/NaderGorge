import { build } from 'esbuild';
import sharp from 'sharp';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  latestCourses,
  latestLessons,
  teacher,
} from '../../src/app/nader-george/catalog.ts';

const app = resolve('../../src/app/nader-george');
const site = resolve('../../../previews/nader-george/site');
const [courses, lessons] = await Promise.all([
  latestCourses(),
  latestLessons(),
]);
// Only the public catalog snapshot travels with the demo. No API, app shell or environment files.
const snapshot = {
  courses: courses.map(({ id, name }) => ({ id, name })),
  lessons,
};
const adapters = {
  'next/font/local': "export default () => ({variable:'ruqaa'})",
  'next/image': `export default function Image({fill,preload,unoptimized,style,src,fetchPriority,...props}){
    const embedded = typeof media !== 'undefined';
    const portrait = !embedded && src === '/images/nader-george/nader-pharaonic.webp';
    return <img {...props} fetchPriority={preload?'high':fetchPriority}
      decoding="async"
      sizes={portrait ? '(max-width: 740px) 98vw, min(82vh, 54vw)' : undefined}
      srcSet={portrait ? '/images/nader-george/nader-800.webp 800w, ' + src + ' 1152w' : undefined}
      src={embedded ? media[src] : src}
      style={fill?{position:'absolute',inset:0,height:'100%',width:'100%',...style}:style}/>;
  }`,
  'next/link': `export default function Link({href,...props}){
    return <a {...props} href={new URL(href,'https://massar-academy.net').href}/>;
  }`,
};
await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'jsx',
    contents: `
      import './base.css';
      import { createRoot } from 'react-dom/client';
      import Page from '../../src/app/nader-george/page';
      const root=createRoot(document.getElementById('landing'));
      root.render(await Page());
    `,
  },
  format: 'esm',
  bundle: true,
  jsx: 'automatic',
  minify: true,
  entryNames: 'landing',
  outdir: site,
  define: { 'process.env.NODE_ENV': '"production"' },
  external: ['/images/*'],
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' },
  plugins: [
    {
      name: 'static-landing',
      setup(b) {
        b.onResolve({ filter: /^next\// }, ({ path }) => ({
          path,
          namespace: 'adapter',
        }));
        b.onLoad({ filter: /.*/, namespace: 'adapter' }, ({ path }) => ({
          contents: adapters[path],
          loader: 'jsx',
          resolveDir: process.cwd(),
        }));
        b.onLoad({ filter: /\/catalog\.ts$/ }, () => ({
          contents: `export const teacher=${JSON.stringify(teacher)};
            const data=${JSON.stringify(snapshot)};
            export const latestCourses=()=>data.courses;
            export const latestLessons=()=>data.lessons;`,
        }));
      },
    },
  ],
});
async function asset(from, to) {
  await mkdir(resolve(site, to, '..'), { recursive: true });
  await copyFile(from, join(site, to));
}
const images = [
  'giza.webp',
  'alexandria.webp',
  'cairo.webp',
  'poster-original.webp',
  'classroom.webp',
  'costume.webp',
  'studio.webp',
  'gallery-hall.webp',
  'gallery-upright.webp',
  'nader-pharaonic.webp',
  'nader-polo.webp',
  'ink.svg',
  'honors-cover.webp',
];
const people = await readFile(join(app, 'honorees.ts'), 'utf8');
for (const [, file] of people.matchAll(/(?:image|original): '([\w.-]+)'/g))
  images.push('honors/' + file);
// Encode only the published copies. Keep the original faces and the full
// resolution honors cover untouched for zoom and direct downloads.
const original = resolve('../../public/images/nader-george');
const output = join(site, 'images/nader-george');
await mkdir(output, { recursive: true });
const portrait = 'nader-pharaonic.webp';
async function encode(name, target, width, quality) {
  await sharp(join(original, name))
    .resize({ width, withoutEnlargement: true })
    .webp({ quality, effort: 5 })
    .toFile(join(output, target));
}
await encode(portrait, 'nader-800.webp', 800, 85);
await encode(portrait, 'icon.webp', 64, 78);
for (const name of images) {
  if (name === portrait) await encode(name, name, 1152, 86);
  else if (name === 'nader-polo.webp') await encode(name, name, 600, 84);
  else if (name.startsWith('gallery-')) await encode(name, name, undefined, 82);
  else if (['giza.webp', 'cairo.webp', 'alexandria.webp'].includes(name))
    await encode(name, name, undefined, 80);
  else await asset(join(original, name), 'images/nader-george/' + name);
}
for (const name of ['movement', 'procession'])
  await asset(
    '../../public/audio/nader-george/' + name + '.mp3',
    'audio/nader-george/' + name + '.mp3'
  );
await asset(join(app, 'OFL.txt'), 'aref-license.txt');
await asset('node_modules/@fontsource/tajawal/LICENSE', 'tajawal-license.txt');
for (const file of ['index.html', '_headers', '_redirects'])
  await asset(file, file);
