// Light / dark chrome. The light theme is the default; dark keeps the earlier dark palette.
// The choice lives in localStorage so it applies before the first paint (no flash).
export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

const KEY = 'vw.theme';
const EVENT = 'vw-theme';

export function themePref(): ThemePref {
  try { const v = localStorage.getItem(KEY); if (v === 'light' || v === 'dark' || v === 'system') return v; } catch { /* storage off */ }
  return 'system';
}

const systemDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

export function effectiveTheme(pref: ThemePref = themePref()): Theme {
  return pref === 'dark' || (pref === 'system' && systemDark()) ? 'dark' : 'light';
}

/** Applies the current preference to <html data-theme> and tells listeners. */
export function applyTheme(): Theme {
  const t = effectiveTheme();
  document.documentElement.dataset.theme = t;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: t }));
  return t;
}

export function setThemePref(p: ThemePref): void {
  try { localStorage.setItem(KEY, p); } catch { /* storage off */ }
  applyTheme();
}

/** Follows the system setting while the preference is "system". Call once at start-up. */
export function watchSystemTheme(): void {
  if (typeof matchMedia !== 'function') return;
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (themePref() === 'system') applyTheme(); });
}

export function onThemeChange(fn: (t: Theme) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<Theme>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

/** The canvas backdrop colour (--canvas) as 0..1 RGB, for the WebGL clear colour. */
export function canvasRgb(): [number, number, number] {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim();
  const m = /^#?([0-9a-f]{6})$/i.exec(v);
  if (!m) return [0.576, 0.576, 0.588];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
