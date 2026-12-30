// The text of a PDF page as lines of words with their boxes, in the pixels of the page's picture: the same form as
// recognized text (types.ts `TextLine`), read from the PDF itself.
import type { PdfDoc } from '../lib/pdf';
import type { TextLine, TextWord } from '../lib/types';

/** A run of text of a page: `transform` maps its own space (1 = the font size) to the pixels of the picture. */
export interface PageRun { str: string; transform: number[]; /** Its length, px. */ width: number; rtl: boolean; /** The CSS family closest to its font. */ family: string }

/** Above and below the baseline, in font sizes: accents and tails of letters are inside, with the margin of the finds. */
const ASCENT = 0.82, DESCENT = 0.24;
/** Room beside a word measured inside a run: a part of the distance to the closest end of the run, where the place is exact. */
const DRIFT = 0.04;

/**
 * A run as a line of words. The words are placed with the closest standard font (`measure`: the width of a text in it),
 * stretched to the real length of the run, so their boxes get some room for the difference. A turned or right-to-left
 * run is one word: all of it.
 */
export function runLine(r: PageRun, measure: (text: string, family: string) => number): TextLine | null {
  if (!r.str.trim() || !(r.width > 0)) return null;
  const [a, b, c, d, e, f] = r.transform, along = Math.hypot(a, b) || 1, size = Math.hypot(c, d) || 1;
  if (![a, b, c, d, e, f].every(Number.isFinite)) return null;
  // the four corners: along the baseline, and across it
  const ux = a / along, uy = b / along, vx = c / size, vy = d / size;
  const xs: number[] = [], ys: number[] = [];
  for (const s of [0, r.width]) for (const t of [size * ASCENT, -size * DESCENT]) { xs.push(e + ux * s + vx * t); ys.push(f + uy * s + vy * t); }
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  const line: TextLine = { text: r.str, x, y, w, h, words: [] };
  const total = measure(r.str, r.family);
  if (r.rtl || Math.abs(uy) > 0.01 || ux < 0 || !(total > 0)) return { ...line, words: [{ text: r.str, x, y, w, h }] };
  const k = r.width / total, words: TextWord[] = [];
  for (const m of r.str.matchAll(/\S+/g)) {
    const from = measure(r.str.slice(0, m.index), r.family) * k, to = measure(r.str.slice(0, m.index + m[0].length), r.family) * k;
    const left = Math.max(0, from - DRIFT * Math.min(from, r.width - from)), right = Math.min(r.width, to + DRIFT * Math.min(to, r.width - to));
    words.push({ text: m[0], x: x + left, y, w: right - left, h });
  }
  // blanks at the ends of a run are no part of its line: the next run may touch its last word
  const first = words[0], last = words[words.length - 1];
  return { ...line, x: first.x, w: last.x + last.w - first.x, words };
}

/** The lines of text of page `index` (0-based); `scale`: picture pixels per PDF point. */
export async function pdfTextLines(doc: PdfDoc, index: number, scale: number): Promise<TextLine[]> {
  const page = await doc.getPage(index + 1), viewport = page.getViewport({ scale });
  const content = await page.getTextContent({ includeMarkedContent: false, disableNormalization: true });
  const g = document.createElement('canvas').getContext('2d');
  const measure = (text: string, family: string) => { if (!g) return text.length; g.font = `100px ${family}`; return g.measureText(text).width; };
  const v = viewport.transform as number[], out: TextLine[] = [];
  for (const it of content.items) {
    if (!('str' in it)) continue;
    const m = it.transform as number[];
    const line = runLine({
      str: it.str, width: it.width * scale, rtl: it.dir === 'rtl', family: content.styles[it.fontName]?.fontFamily || 'sans-serif',
      transform: [v[0] * m[0] + v[2] * m[1], v[1] * m[0] + v[3] * m[1], v[0] * m[2] + v[2] * m[3], v[1] * m[2] + v[3] * m[3], v[0] * m[4] + v[2] * m[5] + v[4], v[1] * m[4] + v[3] * m[5] + v[5]],
    }, measure);
    if (line) out.push(line);
  }
  return out;
}
