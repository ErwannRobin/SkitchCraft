// "Capture sized window" (advanced mode): the sizes offered and the last choice, kept per viewer.

/** The largest width or height the backend accepts (sc-capture `sized::MAX_SIDE`). */
export const MAX_SIDE = 16_384;

/** Usual screenshot sizes, in pixels of the image. */
export const SIZE_PRESETS: readonly { w: number; h: number }[] = [
  { w: 1280, h: 720 }, { w: 1280, h: 800 }, { w: 1440, h: 900 }, { w: 1920, h: 1080 }, { w: 2560, h: 1600 }, { w: 2880, h: 1800 },
];

export type Orientation = 'landscape' | 'portrait';

/** The orientation of a `w` x `h` size; null when it is square. */
export function orientationOf(w: number, h: number): Orientation | null {
  return w === h ? null : w > h ? 'landscape' : 'portrait';
}

/** The size `s` turned to orientation `o` (a square size stays as it is). */
export function oriented(s: { w: number; h: number }, o: Orientation): { w: number; h: number } {
  return orientationOf(s.w, s.h) === null || orientationOf(s.w, s.h) === o ? s : { w: s.h, h: s.w };
}

export interface SizedChoice { width: number; height: number; restore: boolean }

const KEY = 'sc.sizedCapture';
const DEFAULT: SizedChoice = { width: 1280, height: 800, restore: true };

/** A side typed in a field: a whole number of pixels in range, else null. */
export function parseSide(text: string): number | null {
  const s = text.trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= MAX_SIDE ? n : null;
}

/** The last choice (the defaults when none was kept or storage is off). */
export function loadChoice(storage: Pick<Storage, 'getItem'> | null = safeStorage()): SizedChoice {
  try {
    const v = JSON.parse(storage?.getItem(KEY) ?? 'null') as Partial<SizedChoice> | null;
    if (!v) return DEFAULT;
    const side = (n: unknown, d: number) => (typeof n === 'number' && parseSide(String(n)) !== null ? n : d);
    return { width: side(v.width, DEFAULT.width), height: side(v.height, DEFAULT.height), restore: typeof v.restore === 'boolean' ? v.restore : DEFAULT.restore };
  } catch { return DEFAULT; }
}

export function saveChoice(c: SizedChoice, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try { storage?.setItem(KEY, JSON.stringify(c)); } catch { /* storage off */ }
}

function safeStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}
