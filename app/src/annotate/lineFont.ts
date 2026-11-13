// The font of an edited PDF line (the page's own look), for measuring it and drawing it. No dependencies, so geometry
// code can use it.
import type { PdfLine } from '../lib/types';

type Look = Pick<PdfLine, 'family' | 'bold' | 'italic'>;

/** The CSS `font` of the line's text at `size` px. */
export const lineFont = (l: Look, size: number): string => `${l.italic ? 'italic ' : ''}${l.bold ? 'bold ' : ''}${size}px ${l.family}`;

let ctx: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
const context = () => {
  if (ctx === undefined) { try { ctx = document.createElement('canvas').getContext('2d'); } catch { ctx = null; } }
  return ctx;
};

/** Width of one line of text in the line's font at `size` px. */
export function lineWidth(text: string, size: number, l: Look): number {
  const c = context();
  if (!c) return text.length * size * 0.5;
  const font = lineFont(l, size), key = `${font}|${text}`;
  let w = widths.get(key);
  if (w === undefined) {
    c.font = font;
    w = c.measureText(text).width;
    if (widths.size > 2000) widths.clear();
    widths.set(key, w);
  }
  return w;
}

/** Baseline offset of the first line inside a CSS line box of height 1.25 * `size` in the line's font. */
export function lineBaseline(size: number, l: Look): number {
  const c = context();
  const m = c && ((c.font = lineFont(l, size)), c.measureText('x'));
  const asc = m?.fontBoundingBoxAscent, desc = m?.fontBoundingBoxDescent;
  if (!asc && !desc) return 0.97 * size;
  return (1.25 * size - (asc! + desc!)) / 2 + asc!;
}
