import { fontStack, handFontReady } from './handFont';

let ctx: CanvasRenderingContext2D | null | undefined;
const cache = new Map<string, number>();

/** Width of one line of bold text at `size` document px; `hand`: in the handwriting of the Draft style. */
export function measureText(line: string, size: number, hand = false): number {
  if (ctx === undefined) { try { ctx = document.createElement('canvas').getContext('2d'); } catch { ctx = null; } }
  if (!ctx) return line.length * size * 0.58;
  // the width in the usual font stands in until the handwriting is there: not kept
  const final = !hand || handFontReady();
  const key = `${hand ? 'h' : ''}${size}|${line}`;
  let w = cache.get(key);
  if (w === undefined) {
    ctx.font = `bold ${size}px ${fontStack(hand)}`;
    w = ctx.measureText(line).width;
    if (cache.size > 2000) cache.clear();
    if (final) cache.set(key, w);
  }
  return w;
}

/** Baseline offset of the first line inside a CSS line box of height 1.25*size. */
export function cssBaseline(size: number, hand = false): number {
  const lh = 1.25 * size;
  if (!ctx) measureText('x', size);
  if (!ctx) return 0.97 * size;
  ctx.font = `bold ${size}px ${fontStack(hand)}`;
  const m = ctx.measureText('x');
  const asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
  if (!asc && !desc) return 0.97 * size;
  return (lh - (asc + desc)) / 2 + asc;
}
