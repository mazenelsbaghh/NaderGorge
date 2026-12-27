import type { Box } from './inscription';
import type { Panel } from './stone';

/** Reads where the page laid out its `data-carve` parts, relative to the stone. */
export function measure(stage: HTMLElement, part: string): Box[] {
  const origin = stage.getBoundingClientRect();
  return [...stage.querySelectorAll<HTMLElement>(`[data-carve="${part}"]`)]
    .map((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return { x: left - origin.left, y: top - origin.top, w: width, h: height };
    })
    .filter(({ w, h }) => w > 0 && h > 0);
}

export const panel = (box: Box, depth: number, radius: number): Panel => ({
  ...box,
  depth,
  radius,
});

export const inset = ({ x, y, w, h }: Box, dx: number, dy = dx): Box => ({
  x: x + dx,
  y: y + dy,
  w: w - dx * 2,
  h: h - dy * 2,
});

export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export const mobileNumber = /^01[0125]\d{8}$/;
