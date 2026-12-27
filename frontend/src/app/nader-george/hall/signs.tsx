import type { Sign } from '../auth/glyphs';
import { outline } from '../auth/inscription';
import h from './hall.module.css';

/** A short right-to-left line of hieroglyphs. Decorative: always pair it with text. */
export function Signs({ line, className = '' }: { line: Sign[]; className?: string }) {
  return (
    <span className={`${h.signs} ${className}`} aria-hidden>
      {line.map((sign, index) => {
        const [width, height, path] = outline(sign);
        // The hoop that counts ten is drawn low; keep it legible next to the strokes.
        const size = Math.min(1, Math.max(0.72, height / 1080));
        return (
          <svg
            key={index}
            viewBox={`0 0 ${width} ${height}`}
            style={{ height: `${size}em`, width: `${(width / height) * size}em` }}
          >
            <path d={path} />
          </svg>
        );
      })}
    </span>
  );
}
