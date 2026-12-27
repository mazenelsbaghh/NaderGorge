export const modeKey = 'nader-george:theme';

const lightQuery = '(prefers-color-scheme: light)';

export function subscribeMode(update: () => void) {
  const media = window.matchMedia(lightQuery);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

export function readMode() {
  try {
    const saved = localStorage.getItem(modeKey);
    if (saved) return saved === 'light';
  } catch {
    /* Storage can be disabled. */
  }
  return window.matchMedia(lightQuery).matches;
}
