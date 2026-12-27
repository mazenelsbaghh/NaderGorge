import s from './history.module.css';

export function Signature({ href = '#home' }: { href?: string }) {
  return (
    <a className={s.signature} href={href} aria-label="نادر جورج، الرئيسية">
      <svg
        viewBox="0 0 78 50"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden
      >
        <circle cx="39" cy="12" r="8" fill="currentColor" stroke="none" />
        <path d="M29 10a10 10 0 0 0 20 0M39 23v22m-4-20-3 17m11-17 3 17M28 39l4-12m18 12-4-12" />
        {[false, true].map((flip) => (
          <g
            key={String(flip)}
            transform={flip ? 'translate(78) scale(-1 1)' : undefined}
          >
            <path d="M35 24C21 24 24 6 2 5c6 6 10 6 16 9M3 11c11 5 17 4 22 14L7 17l3 5 17 7-13-2 4 5 10 1-6 3 4 2" />
          </g>
        ))}
      </svg>
      <span>
        نادر جورج<small lang="en">NADER GEORGE</small>
      </span>
    </a>
  );
}
