// The font of an edited PDF line (the page's own look), for measuring it and drawing it. No dependencies, so geometry
// code can use it.
import type { PdfLine } from '../lib/types';

type Look = Pick<PdfLine, 'family' | 'bold' | 'italic'> & Partial<Pick<PdfLine, 'weight' | 'tracking'>>;

/** The CSS weight of the line's text. */
export const lineWeight = (l: Look): number => l.weight ?? (l.bold ? 700 : 400);

/** The CSS `font` of the line's text at `size` px (`leading`: a line height, as a multiple of the size). */
export const lineFont = (l: Look, size: number, leading?: number): string =>
  `${l.italic ? 'italic ' : ''}${lineWeight(l)} ${size}px${leading ? `/${leading}` : ''} ${l.family}`;

/**
 * The CSS that draws text at `size` px the way the page draws the line: its font and weight, its letter spacing, and
 * what a PDF does not do when it places letters (no kerning pairs, no ligatures, no faked bold or slant: the page's
 * font is one face, already the right one). `font` comes first: it resets the others.
 */
export function lineStyle(l: Look, size: number, leading?: number): Record<string, string> {
  return {
    font: lineFont(l, size, leading), letterSpacing: `${(l.tracking ?? 0) * size}px`, fontKerning: 'none', fontVariantLigatures: 'none',
    fontSynthesis: 'none', WebkitFontSmoothing: 'subpixel-antialiased',
  };
}

let ctx: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
const context = () => {
  if (ctx === undefined) { try { ctx = document.createElement('canvas').getContext('2d'); } catch { ctx = null; } }
  return ctx;
};

let probe: HTMLSpanElement | null = null;
/** Width of `text` as the page lays it out (a hidden run with the line's own CSS); null where nothing can be laid out. */
function laidOutWidth(text: string, size: number, l: Look): number | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (!probe || !probe.isConnected) {
    probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;white-space:pre;pointer-events:none;';
    document.body.appendChild(probe);
  }
  Object.assign(probe.style, lineStyle(l, size));
  probe.textContent = text;
  const w = probe.getBoundingClientRect().width;
  return w > 0 || text === '' ? w : null;
}

/** Width of one line of text in the line's font at `size` px, its letter spacing included. */
export function lineWidth(text: string, size: number, l: Look): number {
  const key = `${lineFont(l, size)}|${l.tracking ?? 0}|${text}`;
  let w = widths.get(key);
  if (w === undefined) {
    w = laidOutWidth(text, size, l) ?? text.length * size * (0.5 + (l.tracking ?? 0));
    if (widths.size > 2000) widths.clear();
    widths.set(key, w);
  }
  return w;
}

/** Forgets measured widths (a font finished loading: what was measured with its stand-in is wrong). */
export function forgetLineWidths(): void { widths.clear(); }

/** Baseline offset of the first line inside a CSS line box of height 1.25 * `size` in the line's font. */
export function lineBaseline(size: number, l: Look): number {
  const c = context();
  const m = c && ((c.font = lineFont(l, size)), c.measureText('x'));
  const asc = m?.fontBoundingBoxAscent, desc = m?.fontBoundingBoxDescent;
  if (!asc && !desc) return 0.97 * size;
  return (1.25 * size - (asc! + desc!)) / 2 + asc!;
}
