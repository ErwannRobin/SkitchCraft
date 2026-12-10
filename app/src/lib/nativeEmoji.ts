// Emoji drawn with the platform's own emoji font (Apple Color Emoji on macOS, Segoe UI Emoji on Windows).
// Each glyph is rendered once into a square bitmap; the canvas shows that bitmap and the exporter
// receives the same PNG, so what you see is what gets exported. Falls back to the bundled artwork
// when the platform draws nothing (no colour emoji font).
import { emojiInfo, emojiUrl } from './emoji';

export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';
const SIZE = 160;

interface Bitmap { url: string; png: Uint8Array }
const cache = new Map<string, Bitmap | null>();

function canvas(w: number, h: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c.getContext('2d', { willReadFrequently: true });
}

/** Small canvas used to test which emoji the system font draws. */
const PROBE = 24;
let probe: { g: CanvasRenderingContext2D; missing: Uint8ClampedArray; width: number } | null | undefined;
function probeDraw(g: CanvasRenderingContext2D, char: string): Uint8ClampedArray {
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  g.fillText(char, 0, PROBE);
  return g.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
}
function getProbe() {
  if (probe !== undefined) return probe;
  const g = canvas(PROBE * 3, PROBE * 2);
  if (g) {
    g.font = `${PROBE}px ${EMOJI_FONT}`;
    g.textBaseline = 'middle';
    // U+1FFFE is a noncharacter (never assigned): every font draws its "missing glyph" box for it.
    probe = { g, missing: probeDraw(g, '\u{1FFFE}'), width: g.measureText('\u{1F600}').width };
  } else probe = null;
  return probe;
}

const drawn = new Map<string, boolean>();
/** Whether the system font draws `char` as one emoji: not the missing-glyph box (an emoji newer than the system),
 *  nor a sequence split into several glyphs (a ZWJ sequence or flag the font does not join). */
export function systemDrawsEmoji(char: string): boolean {
  const known = drawn.get(char);
  if (known !== undefined) return known;
  const p = getProbe();
  let ok = false;
  if (p && p.width > 0 && p.g.measureText(char).width <= p.width * 1.4) {
    const px = probeDraw(p.g, char);
    let ink = false, missing = true;
    for (let i = 3; i < px.length; i += 4) {
      if (px[i] > 32) ink = true;
      if (px[i] !== p.missing[i]) missing = false;
      if (ink && !missing) break;
    }
    ok = ink && !missing;
  }
  drawn.set(char, ok);
  return ok;
}

let colour: boolean | undefined;
/** Whether the platform has a colour emoji font; without one the pickers offer only the emoji with bundled artwork. */
export function hasColourEmoji(): boolean {
  if (colour !== undefined) return colour;
  const g = canvas(PROBE * 2, PROBE * 2);
  colour = false;
  if (g) {
    g.font = `${PROBE}px ${EMOJI_FONT}`;
    g.textBaseline = 'middle';
    g.fillText('\u{1F600}', 0, PROBE);
    const px = g.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
    let ink = 0, tinted = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] > 32) { ink++; if (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 24) tinted++; }
    }
    colour = ink >= 20 && tinted >= ink * 0.05;
  }
  return colour;
}

/** Whether emoji `id` can be shown: drawn by the system's colour emoji font, else by its bundled artwork. */
export function emojiAvailable(id: string): boolean {
  if (!hasColourEmoji()) return emojiUrl(id) != null;
  const info = emojiInfo(id);
  return info != null && systemDrawsEmoji(info.char);
}

function render(char: string): Bitmap | null {
  const g = canvas(SIZE, SIZE);
  if (!g) return null;
  const probe = 100;
  g.font = `${probe}px ${EMOJI_FONT}`;
  const m = g.measureText(char);
  const w = (m.actualBoundingBoxLeft ?? 0) + (m.actualBoundingBoxRight ?? probe);
  const h = (m.actualBoundingBoxAscent ?? probe * 0.8) + (m.actualBoundingBoxDescent ?? probe * 0.2);
  if (!(w > 0 && h > 0)) return null;
  const k = (SIZE * 0.96) / Math.max(w, h), fs = probe * k;
  g.font = `${fs}px ${EMOJI_FONT}`;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const x = SIZE / 2 - ((m.actualBoundingBoxRight ?? probe) - (m.actualBoundingBoxLeft ?? 0)) * k / 2;
  const y = SIZE / 2 + ((m.actualBoundingBoxAscent ?? probe * 0.8) - (m.actualBoundingBoxDescent ?? probe * 0.2)) * k / 2;
  g.fillText(char, x, y);
  const url = g.canvas.toDataURL('image/png');
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const png = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) png[i] = bin.charCodeAt(i);
  return { url, png };
}

/** The platform rendering of emoji `id` (cached), or null when the platform has no colour emoji or cannot draw this one. */
export function nativeEmoji(id: string): Bitmap | null {
  if (cache.has(id)) return cache.get(id)!;
  const info = emojiInfo(id);
  const b = info && hasColourEmoji() && systemDrawsEmoji(info.char) ? render(info.char) : null;
  cache.set(id, b);
  return b;
}

/** Image URL for an emoji sticker: the platform's rendering, else the bundled artwork. */
export function emojiImage(id: string): string | null { return nativeEmoji(id)?.url ?? emojiUrl(id); }

/** Glyph ids used by emoji annotations whose platform bitmap has not been sent to the exporter yet. */
const sent = new Set<string>();
export function pendingNativeEmoji(annotations: readonly { kind: string; glyph?: string }[]): { glyph: string; png: number[] }[] {
  const out: { glyph: string; png: number[] }[] = [];
  for (const a of annotations) {
    if (a.kind !== 'emoji' || !a.glyph || sent.has(a.glyph)) continue;
    const b = nativeEmoji(a.glyph);
    sent.add(a.glyph);
    if (b) out.push({ glyph: a.glyph, png: Array.from(b.png) });
  }
  return out;
}
/** Forget what was sent (the exporter lost it, e.g. a failed registration). */
export function resetNativeEmoji(glyphs: string[]) { for (const g of glyphs) sent.delete(g); }
