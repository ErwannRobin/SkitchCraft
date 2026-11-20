// Colour helpers for the custom colour picker and the pipette: hex, HSV, equality and the shared "recent custom colours".
import { useSyncExternalStore } from 'react';
import type { Color } from '../lib/types';
import { loadJson, pushRecent, saveJson } from './storage';

export interface Hsv { h: number; s: number; v: number }

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const byte = (n: number) => clamp(Math.round(n), 0, 255);

export const sameColor = (a: Color | null | undefined, b: Color | null | undefined): boolean =>
  !!a && !!b && a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;

/** `#rgb` / `#rrggbb`, case-insensitive, `#` optional, surrounding spaces ignored. Always opaque. Null when it is not a colour. */
export function parseHex(text: string): Color | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 255 };
}

/** `#rrggbb`, lower case. */
export function formatHex(c: Color): string {
  return `#${[c.r, c.g, c.b].map((v) => byte(v).toString(16).padStart(2, '0')).join('')}`;
}

/** h in [0, 360), s and v in [0, 1]. */
export function rgbToHsv(c: Color): Hsv {
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** Opaque colour for a hue (any angle), saturation and value (both clamped to [0, 1]). */
export function hsvToRgb({ h, s, v }: Hsv): Color {
  const hh = ((h % 360) + 360) % 360, ss = clamp(s, 0, 1), vv = clamp(v, 0, 1);
  const f = (n: number) => { const k = (n + hh / 60) % 6; return vv - vv * ss * Math.max(0, Math.min(k, 4 - k, 1)); };
  return { r: byte(f(5) * 255), g: byte(f(3) * 255), b: byte(f(1) * 255), a: 255 };
}

// ---- recent custom colours: one list shared by every picker, persisted per viewer

export const CUSTOM_COLOURS_KEY = 'skitch.customColours';
export const MAX_CUSTOM_COLOURS = 8;

const isHexList = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');
const fromHexes = (list: string[]): Color[] => {
  const out: Color[] = [];
  for (const s of list) { const c = parseHex(s); if (c && !out.some((o) => sameColor(o, c))) out.push(c); }
  return out.slice(0, MAX_CUSTOM_COLOURS);
};

let recents: Color[] | null = null;
const listeners = new Set<() => void>();

function current(): Color[] {
  if (!recents) recents = fromHexes(loadJson<string[]>(CUSTOM_COLOURS_KEY, [], isHexList));
  return recents;
}

/** Most recent first, at most 8, no duplicates. The array identity changes only when the list does. */
export const getCustomColours = (): readonly Color[] => current();

export function addCustomColour(c: Color): void {
  const hex = formatHex(c);
  const next = fromHexes(pushRecent(current().map(formatHex), hex, MAX_CUSTOM_COLOURS));
  recents = next;
  saveJson(CUSTOM_COLOURS_KEY, next.map(formatHex));
  listeners.forEach((l) => l());
}

export function subscribeCustomColours(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** Test hook: forget the cached list so the next read goes back to storage. */
export function resetCustomColours(): void { recents = null; listeners.forEach((l) => l()); }

export function useCustomColours(): readonly Color[] {
  return useSyncExternalStore(subscribeCustomColours, getCustomColours);
}
