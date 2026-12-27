import fs from 'node:fs';
import path from 'node:path';
const dir =
  path.resolve(import.meta.dirname, '../../../previews/nader-george/site') +
  '/';
const mime = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
};
function load(name) {
  return fs.readFileSync(dir + name, 'utf8');
}
const entries = {};
for (const file of fs.readdirSync(dir, { recursive: true })) {
  const t = mime[file.split('.').pop()];
  if (!t) continue;
  entries['/' + file] =
    'data:' + t + ';base64,' + fs.readFileSync(dir + file).toString('base64');
}
const script = load('landing.js').replace(
  /srcSet:"(\/images\/[^"]+)"/g,
  'srcSet:media["$1"]'
);
if (!script.includes('media[') || !script.includes('srcSet:media['))
  throw Error('unexpected output');
const css = load('landing.css').replace(/url\("?\.?\/(.*?)"?\)/g, (m, f) => {
  if (!entries['/' + f]) throw Error(f);
  return 'url("' + entries['/' + f] + '")';
});
const code =
  'const media=' +
  JSON.stringify(entries) +
  ';const fetch=(url,opts)=>window.fetch(media[url]||url,opts);\n' +
  script;
let html = load('index.html')
  .replace(/<link\s+rel="(?:icon|preload)"[^>]*>/g, '')
  .replace(/<link rel="stylesheet".*\/>/, () => '<style>' + css + '</style>')
  .replace(
    /<script type="module".*<\/script>/,
    () => '<script type="module">' + code + '\n</script>'
  );
html +=
  '\n<!--\n' +
  load('aref-license.txt') +
  '\n' +
  load('tajawal-license.txt') +
  '\n-->';
fs.writeFileSync(dir + '../Nader-George-Interactive.html', html);
