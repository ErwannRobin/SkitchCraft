// Emoji drawn with the platform's own emoji font (Apple Color Emoji on macOS, Segoe UI Emoji on Windows).
// Each glyph is rendered once into a square bitmap; the canvas shows that bitmap and the exporter
// receives the same PNG, so what you see is what gets exported. Falls back to the bundled artwork
// when the platform draws nothing (no colour emoji font).
import { emojiInfo, emojiUrl } from './emoji';

export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';
const SIZE = 160;

interface Bitmap { url: string; png: Uint8Array }
const cache = new Map<string, Bitmap | null>();

function render(char: string): Bitmap | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d');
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
  // A platform without a colour emoji font draws nothing (or a monochrome box): use the bundled art then.
  const px = g.getImageData(0, 0, SIZE, SIZE).data;
  let ink = 0, colour = 0;
  for (let i = 0; i < px.length; i += 16) {
    if (px[i + 3] > 32) { ink++; if (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 24) colour++; }
  }
  if (ink < 20 || colour < ink * 0.05) return null;
  const url = c.toDataURL('image/png');
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const png = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) png[i] = bin.charCodeAt(i);
  return { url, png };
}

/** The platform rendering of emoji `id` (cached), or null when the platform has no colour emoji. */
export function nativeEmoji(id: string): Bitmap | null {
  if (cache.has(id)) return cache.get(id)!;
  const info = emojiInfo(id);
  const b = info ? render(info.char) : null;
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
