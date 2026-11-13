// The text of PDF pages for finding, from the open pdf.js document (no page has to have been shown), kept per page.
import type { PdfDoc } from '../lib/pdf';
import { pageScale } from '../lib/pdf';
import type { FindItem } from './pdfFind';

type M = number[];
/** `a` applied after `b` (pdf.js's `Util.transform`). */
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];

const cache = new WeakMap<object, Map<number, Promise<FindItem[]>>>();

/**
 * The text items of page `index` (0-based) in the pixels of its picture, in the order the text layer lays them out
 * (so item `i` is the layer's `i`-th run). Read once per page and kept.
 */
export function pageFindItems(doc: PdfDoc, index: number): Promise<FindItem[]> {
  let pages = cache.get(doc);
  if (!pages) cache.set(doc, pages = new Map());
  let p = pages.get(index);
  if (!p) {
    p = (async () => {
      const page = await doc.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: pageScale(base.width, base.height) });
      const content = await page.getTextContent({ includeMarkedContent: true, disableNormalization: true });
      const out: FindItem[] = [];
      for (const it of content.items) {
        if (!('str' in it)) continue;
        const m = mul(viewport.transform as M, it.transform as M);
        out.push({ str: it.str, x: m[4], baseline: m[5], size: Math.hypot(m[2], m[3]) || 1, w: it.width * viewport.scale });
      }
      return out;
    })();
    pages.set(index, p);
    p.catch(() => pages!.delete(index));
  }
  return p;
}
