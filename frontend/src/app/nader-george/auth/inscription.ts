import { signs, type Sign } from './glyphs';

/** The Egyptian one-consonant sign closest to each Arabic letter. */
const letters: Record<string, Sign> = {
  ا: '𓄿', آ: '𓄿', ى: '𓄿', أ: '𓇋', إ: '𓇋', ء: '𓇋', ئ: '𓇋', ي: '𓇌',
  و: '𓅱', ؤ: '𓅱', ب: '𓃀', ت: '𓏏', ة: '𓏏', ط: '𓏏', ث: '𓍿', ج: '𓎼',
  غ: '𓎼', ح: '𓎛', خ: '𓐍', د: '𓂧', ض: '𓂧', ذ: '𓆓', ر: '𓂋', ز: '𓊃',
  ظ: '𓊃', س: '𓋴', ص: '𓋴', ش: '𓈙', ع: '𓂝', ف: '𓆑', ق: '𓈎', ك: '𓎡',
  ل: '𓃭', م: '𓅓', ن: '𓈖', ه: '𓉔',
};

const tally: Sign[] = ['𓏺', '𓏻', '𓏼', '𓏽', '𓏾', '𓏿', '𓐀', '𓐁', '𓐂'];

export function firstName(fullName: string) {
  const [first = '', second] = fullName.trim().split(/\s+/);
  return first === 'عبد' && second ? `${first} ${second}` : first;
}

/** Names closed with a seated man or woman, as scribes wrote them. */
export function spell(name: string, gender: string): Sign[] {
  const word = [...name].flatMap((letter) => letters[letter] ?? []).slice(0, 12);
  if (!word.length || !gender) return word;
  return [...word, gender === 'Female' ? '𓁐' : '𓀀'];
}

// Scribes had no digit for zero, but wrote nfr (𓄤) when nothing was left over.
export function digits(phone: string): Sign[] {
  return [...phone.replace(/\D/g, '')]
    .slice(0, 11)
    .map((digit) => (digit === '0' ? '𓄤' : tally[Number(digit) - 1]));
}

/** Additive numerals: a lotus for each thousand, a coil per hundred, a hobble per ten. */
export function numeral(value: number): Sign[] {
  const place = (sign: Sign, size: number) =>
    Array<Sign>(Math.floor(value / size) % 10).fill(sign);
  const units = value % 10;
  return [
    ...place('𓆼', 1000),
    ...place('𓍢', 100),
    ...place('𓎆', 10),
    ...(units ? [tally[units - 1]] : []),
  ];
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Carving {
  key: string;
  path: Path2D;
  /** Position of the path's origin and its horizontal/vertical scale. */
  x: number;
  y: number;
  sx: number;
  sy: number;
  /** Line width for outlines. Filled when omitted. */
  stroke?: number;
  gold?: boolean;
  /** Cut before the panels, so they cover it. */
  behind?: boolean;
  /** Where chips fall from. Outlines don't shed any. */
  center?: { x: number; y: number };
}

// The font draws tally strokes as hairlines, too fine to carve. These are cut wider,
// in the rows scribes stacked them in.
const rows = [[1], [2], [3], [4], [3, 2], [3, 3], [4, 3], [4, 4], [3, 3, 3]];
function strokes(count: number): readonly [number, number, string] {
  const pitch = 140;
  const cut = 76;
  const lines = rows[count - 1];
  const height = (1000 - (lines.length - 1) * 90) / lines.length;
  return [
    (lines[0] - 1) * pitch + cut,
    1000,
    lines
      .flatMap((amount, row) =>
        Array.from(
          { length: amount },
          (_, i) => `M${i * pitch},${row * (height + 90)}h${cut}v${height}h${-cut}z`
        )
      )
      .join(''),
  ];
}

/** Width, height and path of a sign, with tally strokes thick enough to read. */
export function outline(sign: Sign): readonly [number, number, string] {
  const count = tally.indexOf(sign) + 1;
  return count ? strokes(count) : signs[sign];
}

const shapes = new Map<Sign, { width: number; height: number; path: Path2D }>();
function shape(sign: Sign) {
  let found = shapes.get(sign);
  if (!found) {
    const [width, height, path] = outline(sign);
    shapes.set(sign, (found = { width, height, path: new Path2D(path) }));
  }
  return found;
}

const flat = (sign: Sign) => shape(sign).height < 480 && shape(sign).width > 480;

/** Low signs share a square, one above the other, the way scribes grouped them. */
function group(line: Sign[]) {
  const groups: { sign: Sign; index: number }[][] = [];
  line.forEach((sign, index) => {
    const last = groups.at(-1);
    if (last?.length === 1 && flat(last[0].sign) && flat(sign))
      last.push({ sign, index });
    else groups.push([{ sign, index }]);
  });
  return groups;
}

interface LineOptions {
  id: string;
  gold?: boolean;
  align?: 'center' | 'start';
  /** Space between signs, as a share of the line's height. */
  spacing?: number;
  /** Signs face the start of the line, so a right-to-left line is mirrored. */
  mirrored?: boolean;
}

/** Fits a right-to-left line of signs in a box. */
export function carveLine(
  line: Sign[],
  box: Box,
  { id, gold, align = 'center', mirrored = true, spacing = 0.13 }: LineOptions
): Carving[] {
  const groups = group(line);
  if (!groups.length) return [];
  const gap = box.h * spacing;
  const size = box.h / 1080;
  const widths = groups.map((items) =>
    Math.min(
      Math.max(...items.map(({ sign }) => shape(sign).width)) * size,
      box.h * 1.02
    )
  );
  const total = widths.reduce((sum, w) => sum + w, 0) + gap * (groups.length - 1);
  const fit = Math.min(1, box.w / total);
  let right =
    align === 'start' ? box.x + box.w : box.x + (box.w + total * fit) / 2;
  return groups.flatMap((items, column) => {
    const width = widths[column] * fit;
    const left = right - width;
    right = left - gap * fit;
    return items.map(({ sign, index }, row) => {
      const { width: w, height: h, path } = shape(sign);
      const scale = Math.min(size * fit, width / w);
      const middle =
        box.y + box.h / 2 + (row - (items.length - 1) / 2) * box.h * 0.5 * fit;
      const drawn = w * scale;
      const x = left + (width - drawn) / 2;
      return {
        key: `${id}:${index}:${sign}`,
        path,
        x: mirrored ? x + drawn : x,
        y: middle - (h * scale) / 2,
        sx: mirrored ? -scale : scale,
        sy: scale,
        gold,
        center: { x: x + drawn / 2, y: middle },
      };
    });
  });
}

/** A repeating vertical band. */
export function carveColumn(
  pattern: Sign[],
  { x, y, w, h }: Box,
  mirrored: boolean,
  id: string
): Carving[] {
  const cell = w * 1.42;
  const count = Math.floor(h / cell);
  const start = y + (h - count * cell) / 2;
  return Array.from({ length: count }, (_, i) =>
    carveLine(
      [pattern[i % pattern.length]],
      { x: x + w * 0.1, y: start + i * cell + cell * 0.12, w: w * 0.8, h: cell * 0.76 },
      { id: `${id}${i}`, mirrored }
    ).map((carving) => ({ ...carving, center: undefined }))
  ).flat();
}

function line(key: string, path: Path2D, stroke: number, gold = false): Carving {
  return { key, path, x: 0, y: 0, sx: 1, sy: 1, stroke, gold };
}

/** The royal name ring. Its knot closes the end of the name, on the left. */
export function carveCartouche({ x, y, w, h }: Box, gold: boolean): Carving[] {
  const ring = new Path2D();
  const inner = new Path2D();
  const knot = new Path2D();
  const inset = Math.max(4, h * 0.075);
  ring.roundRect(x, y, w, h, h / 2);
  inner.roundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, h / 2 - inset);
  knot.moveTo(x - inset * 0.9, y + h * 0.06);
  knot.lineTo(x - inset * 0.9, y + h * 0.94);
  return [
    line('ring', ring, Math.max(2.4, h * 0.042), gold),
    line('inner', inner, 1.2, gold),
    line('knot', knot, Math.max(3, h * 0.055), gold),
  ];
}

/** The winged sun carved over temple doorways. */
export function carveSun({ x, y, w, h }: Box, gold: boolean): Carving[] {
  const cx = x + w / 2;
  const cy = y + h * 0.42;
  const r = h * 0.29;
  const disc = new Path2D();
  disc.arc(cx, cy, r, 0, Math.PI * 2);
  const rim = new Path2D();
  rim.arc(cx, cy, r * 1.26, 0, Math.PI * 2);
  const feathers = new Path2D();
  const arms = new Path2D();
  for (const side of [-1, 1]) {
    const reach = w / 2 - r * 1.5;
    const at = (t: number) => ({
      x: cx + side * (r * 1.5 + reach * t),
      y: cy - h * 0.16 * Math.sin(t * Math.PI * 0.8),
    });
    // Three tiers of feathers, each longer than the one above it.
    for (const [from, to, start, end] of [
      [0.0, 0.62, 0.05, 0.15],
      [0.0, 0.8, 0.19, 0.34],
      [0.01, 1, 0.38, 0.64],
    ]) {
      const count = Math.round(((to - from) * reach) / Math.max(5, h * 0.072));
      for (let i = 0; i <= count; i++) {
        const t = from + ((to - from) * i) / count;
        const top = at(t);
        const taper = 1 - t * 0.62;
        const lean = side * (0.06 + t * t * 0.95);
        feathers.moveTo(top.x + lean * h * start * taper, top.y + h * start * taper);
        feathers.lineTo(top.x + lean * h * end * taper, top.y + h * end * taper);
      }
    }
    arms.moveTo(at(0).x, at(0).y);
    for (let t = 0.05; t <= 1.001; t += 0.05) arms.lineTo(at(t).x, at(t).y);
  }
  return [
    { ...line('sun', disc, 0, gold), stroke: undefined },
    line('rim', rim, Math.max(1.2, h * 0.016), gold),
    line('arms', arms, Math.max(2, h * 0.03), gold),
    line('feathers', feathers, Math.max(2.6, h * 0.038), gold),
  ];
}

export { line as carveOutline };
