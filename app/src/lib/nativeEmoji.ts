// Emoji drawn with the platform's own emoji font (Apple Color Emoji on macOS, Segoe UI Emoji on Windows).
// Each glyph is rendered once into a square bitmap; the canvas shows that bitmap and the exporter
// receives the same PNG, so what you see is what gets exported. Falls back to the bundled artwork
// when the platform draws nothing (no colour emoji font).
import { emojiInfo, emojiUrl } from './emoji';

export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';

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
/** The probe's text colour: a colour emoji font ignores it, a plain font (or a missing-glyph box) draws in it. */
const INK: readonly [number, number, number] = [255, 0, 254];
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
    g.fillStyle = `rgb(${INK.join(', ')})`;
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
    // missing: the box U+1FFFE gets, or a glyph drawn in the text colour. Some systems draw a missing emoji as a box
    // with its code inside ("01FAEB"), different for each code: only its colour gives it away.
    let ink = 0, plain = 0, missing = true;
    for (let i = 3; i < px.length; i += 4) {
      if (px[i] > 32) {
        ink++;
        if (Math.abs(px[i - 3] - INK[0]) < 8 && Math.abs(px[i - 2] - INK[1]) < 8 && Math.abs(px[i - 1] - INK[2]) < 8) plain++;
      }
      if (px[i] !== p.missing[i]) missing = false;
    }
    ok = ink > 0 && !missing && plain < ink / 2;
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

/** Font size of Apple Color Emoji's largest bitmaps (its sbix strike): drawn at this size the glyph is copied pixel for pixel. */
const STRIKE = 160;
/** Side of the bitmap rendered from a vector emoji font (Segoe UI Emoji): sharp when zoomed, still a small PNG. */
const VECTOR_SIDE = 512;

/** Sum of squared neighbour differences: higher when edges are sharp. */
function sharpness(g: CanvasRenderingContext2D): number {
  const d = g.getImageData(0, 0, g.canvas.width, g.canvas.height).data;
  let s = 0;
  for (let i = 4; i < d.length; i += 4) s += (d[i + 3] - d[i - 1]) ** 2 + (d[i + 1] - d[i - 3]) ** 2;
  return s;
}

let vector: boolean | undefined;
/** Whether the emoji font is vector (gains detail above its bitmap size) rather than bitmaps capped at {@link STRIKE} px:
 *  draws an emoji at 3x the strike size and compares it with the strike-size drawing enlarged 3x. */
export function emojiFontIsVector(): boolean {
  if (vector !== undefined) return vector;
  vector = false;
  const draw = (fs: number) => {
    const g = canvas(fs * 1.2, fs * 1.2);
    if (g) { g.font = `${fs}px ${EMOJI_FONT}`; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText('\u{1F600}', fs * 0.6, fs * 0.6); }
    return g;
  };
  const small = draw(STRIKE), big = draw(STRIKE * 3), up = canvas(STRIKE * 3.6, STRIKE * 3.6);
  if (small && big && up) {
    up.imageSmoothingQuality = 'high';
    up.drawImage(small.canvas, 0, 0, up.canvas.width, up.canvas.height);
    const enlarged = sharpness(up);
    vector = enlarged > 0 && sharpness(big) > enlarged * 2.5;
  }
  return vector;
}

/** The glyph drawn centred in a square bitmap, filling 96% of it. Bitmap fonts are drawn at their strike size so the
 *  bitmap is as sharp as the font allows (enlarging it further adds no detail); vector fonts at {@link VECTOR_SIDE}. */
function render(char: string): Bitmap | null {
  const m0 = canvas(1, 1);
  if (!m0) return null;
  let fs = STRIKE;
  m0.font = `${fs}px ${EMOJI_FONT}`;
  let m = m0.measureText(char);
  const box = (t: TextMetrics) => Math.max((t.actualBoundingBoxLeft ?? 0) + (t.actualBoundingBoxRight ?? fs),
    (t.actualBoundingBoxAscent ?? fs * 0.8) + (t.actualBoundingBoxDescent ?? fs * 0.2));
  if (!(box(m) > 0)) return null;
  if (emojiFontIsVector()) {
    fs *= (VECTOR_SIDE * 0.96) / box(m);
    m0.font = `${fs}px ${EMOJI_FONT}`;
    m = m0.measureText(char);
  }
  const side = Math.min(1024, Math.ceil(box(m) / 0.96));
  const g = canvas(side, side);
  if (!g) return null;
  g.font = `${fs}px ${EMOJI_FONT}`;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  // whole pixels: a bitmap glyph is then copied without resampling
  const x = Math.round(side / 2 - ((m.actualBoundingBoxRight ?? fs) - (m.actualBoundingBoxLeft ?? 0)) / 2);
  const y = Math.round(side / 2 + ((m.actualBoundingBoxAscent ?? fs * 0.8) - (m.actualBoundingBoxDescent ?? fs * 0.2)) / 2);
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
