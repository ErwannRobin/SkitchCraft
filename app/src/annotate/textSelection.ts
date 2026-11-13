// Selecting text found in a picture (PDF text or recognised text): words in reading order, a selection between two
// of them, and the text it covers. Pure: no React.
import type { Point, TextLine } from '../lib/types';

export interface FlatWord { line: number; x: number; y: number; w: number; h: number; text: string }

/** Lines in reading order: top to bottom, left to right within a row. */
export function readingOrder(lines: TextLine[]): TextLine[] {
  return [...lines].sort((a, b) => (Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.5 ? a.x - b.x : a.y - b.y));
}

/** Every word of the (ordered) lines; a line without word boxes counts as one word. */
export function flatWords(lines: TextLine[]): FlatWord[] {
  const out: FlatWord[] = [];
  lines.forEach((l, i) => {
    if (l.words.length) for (const w of l.words) out.push({ line: i, ...w });
    else out.push({ line: i, x: l.x, y: l.y, w: l.w, h: l.h, text: l.text });
  });
  return out;
}

const inBox = (p: Point, b: { x: number; y: number; w: number; h: number }, pad: number) =>
  p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;

/** The line under `p`, or -1. */
export function lineAt(lines: TextLine[], p: Point, pad = 2): number {
  return lines.findIndex((l) => inBox(p, l, pad));
}

/** The word under `p`, else the closest one (for dragging past the ends of lines); -1 when there is no text. */
export function wordAt(words: FlatWord[], p: Point, exact = false): number {
  let best = -1, bestD = Infinity;
  words.forEach((w, i) => {
    const dx = p.x < w.x ? w.x - p.x : p.x > w.x + w.w ? p.x - w.x - w.w : 0;
    const dy = p.y < w.y ? w.y - p.y : p.y > w.y + w.h ? p.y - w.y - w.h : 0;
    // rows matter more than columns: stay on the line the pointer is on
    const d = dy * 4 + dx;
    if (d < bestD) { bestD = d; best = i; }
  });
  if (exact && best >= 0 && !inBox(p, words[best], 2)) return -1;
  return best;
}

/** The text from word `a` to word `b` (either order): spaces within a line, line breaks between lines. */
export function selectedText(words: FlatWord[], a: number, b: number): string {
  const [s, e] = a <= b ? [a, b] : [b, a];
  let out = '';
  for (let i = s; i <= e && i < words.length; i++) {
    if (i > s) out += words[i].line === words[i - 1].line ? ' ' : '\n';
    out += words[i].text;
  }
  return out;
}
