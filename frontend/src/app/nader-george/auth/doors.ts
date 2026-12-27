import type { Sign } from './glyphs';
import {
  carveCartouche,
  carveColumn,
  carveLine,
  carveOutline,
  carveSun,
  digits,
  type Carving,
} from './inscription';
import { inset, measure, panel } from './stage';
import type { Scene } from './stone';

// "Life, stability, power", the blessing repeated along temple walls.
const blessing: Sign[] = ['𓋹', '𓊽', '𓌀'];
const guardians: Sign[] = ['𓇳', '𓅃', '𓆣', '𓂀', '𓎟'];

/** The closed temple doors, with the phone number carved in the ring above the form. */
export function composeDoors(stage: HTMLElement, phone: string, ready: boolean): Scene {
  const { clientWidth: width, clientHeight: height } = stage;
  const [niche] = measure(stage, 'niche');
  const [ring] = measure(stage, 'cartouche');
  const [sun] = measure(stage, 'sun');
  if (!niche || !ring || !sun) return { carvings: [], panels: [] };

  const frame = new Path2D();
  const margin = width > 900 ? 26 : 9;
  for (const x of [margin, width / 2 + margin / 2]) {
    const leaf = width / 2 - margin * 1.5;
    frame.rect(x, margin, leaf, height - margin * 2);
    frame.rect(x + 7, margin + 7, leaf - 14, height - margin * 2 - 14);
  }
  // A false door: each jamb steps further into the wall.
  const jambs = new Path2D();
  for (const step of [8, 16]) {
    const { x, y, w, h } = inset(niche, -step);
    jambs.roundRect(x, y, w, h, 6 + step / 2);
  }

  const carvings: Carving[] = [
    { ...carveOutline('frame', frame, 1.6), behind: true },
    carveOutline('jambs', jambs, 1.8),
    ...carveSun(sun, ready),
    ...carveCartouche(ring, ready),
    ...carveLine(digits(phone), inset(ring, ring.h * 0.3, ring.h * 0.22), {
      id: 'phone',
      spacing: 0.25,
      gold: ready,
    }),
  ];

  const side = niche.x - 30;
  if (side > 190) {
    const size = Math.min(78, side * 0.24);
    const top = 124;
    const bottom = height - 64;
    const rules = new Path2D();
    [
      { x: margin + (side - margin) * 0.3, pattern: guardians },
      { x: margin + (side - margin) * 0.72, pattern: blessing },
    ].forEach(({ x, pattern }, i) => {
      const box = { x: x - size / 2, y: top, w: size, h: bottom - top };
      // Both leaves face the doorway.
      carvings.push(
        ...carveColumn(pattern, box, true, `left${i}-`),
        ...carveColumn(pattern, { ...box, x: width - x - size / 2 }, false, `right${i}-`)
      );
      for (const edge of [x - size * 0.72, x + size * 0.72])
        for (const at of [edge, width - edge]) {
          rules.moveTo(at, top - 8);
          rules.lineTo(at, bottom + 8);
        }
    });
    carvings.push(carveOutline('rules', rules, 1.5));
  }

  return {
    carvings,
    panels: [
      panel(niche, 0.8, 6),
      ...measure(stage, 'field').map((box) => panel(box, 1, 5)),
    ],
  };
}
