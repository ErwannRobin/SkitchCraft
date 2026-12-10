// PDF pages to pictures, in the web view (pdf.js): each page becomes a PNG the image engine opens like any picture.
// Loaded on demand (only when a PDF is opened).
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Color } from './types';
import { ensureStreamIteration } from './streamIteration';
import { pdfItemDivs, pdfLayers, pdfRuns } from '../viewer/pdfRuns';
import type { PdfLink } from '../viewer/pdfLinks';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
// pdf.js reads a page's text with `for await` on a stream, which the macOS web view lacks (see streamIteration.ts)
ensureStreamIteration();

/** Longest side of a rendered page, in pixels: sharp enough to read small print once zoomed in. */
const TARGET_LONG_SIDE = 2400;

/** The scale (pixels per point) a page of `w` x `h` points renders at. */
export const pageScale = (w: number, h: number) => Math.min(4, Math.max(1.5, TARGET_LONG_SIDE / Math.max(w, h, 1)));

export interface RenderedPage { index: number; count: number; png: Uint8Array; width: number; height: number; /** The page has text of its own (a text layer). */ hasText: boolean; /** Picture pixels per PDF point. */ scale: number }

export type PdfDoc = pdfjs.PDFDocumentProxy;

/** The user closed the password prompt: the PDF is not opened, and that is not an error. */
export class PdfPasswordCancelled extends Error { constructor() { super('password cancelled'); this.name = 'PdfPasswordCancelled'; } }

/**
 * Opens a PDF (kept open while its pages are shown: they are drawn from it at every zoom). A protected PDF asks for its
 * password through `askPassword` (`wrong`: the last one was refused) until it opens; null from it cancels
 * (`PdfPasswordCancelled`). Without `askPassword` a protected PDF fails.
 */
export async function loadPdf(data: ArrayBuffer, askPassword?: (wrong: boolean) => Promise<string | null>): Promise<PdfDoc> {
  const task = pdfjs.getDocument({ data: new Uint8Array(data) });
  let cancelled = false;
  if (askPassword) {
    task.onPassword = (update: (password: string) => void, reason: number) => {
      void askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then((pw) => {
        if (pw == null) { cancelled = true; void task.destroy(); } else update(pw);
      });
    };
  }
  try { return await task.promise; } catch (e) { throw cancelled ? new PdfPasswordCancelled() : e; }
}

/** Why a PDF could not be opened, in a sentence for people (null: nothing sensible to say, show the raw error). */
export function pdfOpenProblem(e: unknown): string | null {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'InvalidPDFException') return 'The file is damaged or is not a PDF.';
  if (name === 'MissingPDFException') return 'The file could not be found.';
  if (name === 'PasswordException') return 'The password is needed to open it.';
  return null;
}

/**
 * Draws part of page `index` (0-based) of `doc` into `canvas`, as vectors: `scale` is device pixels per PDF point and
 * (`x`, `y`) the top-left of the drawn part in those pixels. Returns a way to stop it (a newer zoom supersedes it).
 */
export function drawPdfRegion(doc: PdfDoc, index: number, scale: number, x: number, y: number, canvas: HTMLCanvasElement): { done: Promise<void>; cancel(): void } {
  let task: { cancel(): void; promise: Promise<void> } | null = null, cancelled = false;
  const done = (async () => {
    const page = await doc.getPage(index + 1);
    if (cancelled) return;
    const viewport = page.getViewport({ scale, offsetX: -x, offsetY: -y });
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    task = page.render({ canvasContext: ctx, viewport, canvas });
    await task.promise;
  })();
  return { done, cancel: () => { cancelled = true; task?.cancel(); } };
}

/**
 * Lays out page `index`'s text as pdf.js's own DOM text layer inside `container`, once, in the pixels of a picture drawn
 * at `scale` (the container is sized to that picture; the caller moves and scales it with a CSS transform). Transparent
 * runs sit exactly on the glyphs, so the browser's own selection works on them.
 */
export function layoutPdfText(doc: PdfDoc, index: number, scale: number, container: HTMLElement): { done: Promise<void>; cancel(): void } {
  let layer: pdfjs.TextLayer | null = null, cancelled = false;
  const done = (async () => {
    const page = await doc.getPage(index + 1);
    if (cancelled) return;
    const viewport = page.getViewport({ scale });
    container.replaceChildren();
    container.style.setProperty('--total-scale-factor', String(scale));
    const content = await page.getTextContent({ includeMarkedContent: true, disableNormalization: true });
    if (cancelled) return;
    layer = new pdfjs.TextLayer({ textContentSource: content, container, viewport });
    await layer.render();
    if (cancelled) return;
    // each run's font, for editing a line (the layer's runs come in the order of the text items)
    pdfLayers.set(container, { doc, index, scale });
    pdfItemDivs.set(container, layer.textDivs.slice());
    const items = content.items.filter((i) => 'str' in i);
    layer.textDivs.forEach((div, i) => {
      const it = items[i];
      if (!it || !('str' in it) || div.textContent !== it.str) return;
      // where the PDF itself puts the run: the origin of its first glyph, on the baseline (the layer's run only comes
      // close: it is set in a stand-in font, with that font's own ascent)
      const m = pdfjs.Util.transform(viewport.transform, it.transform) as number[];
      pdfRuns.set(div, { fontName: it.fontName, fallback: content.styles[it.fontName]?.fontFamily ?? 'sans-serif', dir: it.dir, x: m[4], baseline: m[5] });
    });
    // the exact size of the page's picture (the layer rounds it down)
    container.style.width = `${viewport.width}px`;
    container.style.height = `${viewport.height}px`;
    // lets a drag that leaves the text keep selecting (see `.pdf-text-end` in styles.css)
    const end = document.createElement('div');
    end.className = 'pdf-text-end';
    container.append(end);
  })();
  return { done, cancel: () => { cancelled = true; layer?.cancel(); } };
}

/** Renders every page in order, handing each one over as soon as it is ready; stops early when `onPage` returns false. */
export async function renderPdfPages(doc: PdfDoc, onPage: (p: RenderedPage) => Promise<boolean | void>): Promise<number> {
  {
    const count = doc.numPages;
    for (let i = 1; i <= count; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: pageScale(base.width, base.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas unavailable');
      // paper is white where the PDF draws nothing
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      // (a failed read is said, not swallowed: the page would pass for a scan, with recognised text only)
      const hasText = await page.getTextContent().then((c) => c.items.some((i) => 'str' in i && i.str.trim() !== ''), (e) => { console.error('PDF text could not be read', e); return false; });
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('could not encode the page');
      const png = new Uint8Array(await blob.arrayBuffer());
      page.cleanup();
      canvas.width = canvas.height = 0;
      if ((await onPage({ index: i - 1, count, png, width: viewport.width, height: viewport.height, hasText, scale: viewport.scale })) === false) break;
    }
    return count;
  }
}

const lum = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/** The paper (the colour most of the box's edge has) and the ink (the colour farthest from it) of drawn pixels. */
export function inkAndPaper(d: Uint8ClampedArray, w: number, h: number): { ink: Color; paper: Color } {
  const px = (i: number): Color => ({ r: d[i], g: d[i + 1], b: d[i + 2], a: 255 });
  const buckets = new Map<number, Color[]>();
  const add = (i: number) => {
    const c = px(i), k = ((c.r >> 4) << 8) | ((c.g >> 4) << 4) | (c.b >> 4);
    (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(c);
  };
  for (let x = 0; x < w; x++) { add(x * 4); add(((h - 1) * w + x) * 4); }
  for (let y = 0; y < h; y++) { add(y * w * 4); add((y * w + w - 1) * 4); }
  let best: Color[] = [];
  for (const b of buckets.values()) if (b.length > best.length) best = b;
  const n = Math.max(1, best.length);
  const paper: Color = best.length
    ? { r: Math.round(best.reduce((a, c) => a + c.r, 0) / n), g: Math.round(best.reduce((a, c) => a + c.g, 0) / n), b: Math.round(best.reduce((a, c) => a + c.b, 0) / n), a: 255 }
    : { r: 255, g: 255, b: 255, a: 255 };
  let far = -1, ink: Color = lum(paper) > 128 ? { r: 0, g: 0, b: 0, a: 255 } : { r: 255, g: 255, b: 255, a: 255 };
  for (let i = 0; i < d.length; i += 4) {
    const c = px(i), dist = Math.abs(c.r - paper.r) + Math.abs(c.g - paper.g) + Math.abs(c.b - paper.b);
    if (dist > far) { far = dist; ink = c; }
  }
  return { ink, paper };
}

/** The ink and paper colours of the part of page `index` in `box` (the picture's pixels at `scale`), read off a fresh drawing of it. */
export async function samplePdfInk(doc: PdfDoc, index: number, scale: number, box: { x: number; y: number; width: number; height: number }): Promise<{ ink: Color; paper: Color }> {
  const canvas = document.createElement('canvas');
  const x = Math.max(0, Math.floor(box.x)), y = Math.max(0, Math.floor(box.y));
  canvas.width = Math.min(4000, Math.max(3, Math.ceil(box.x + box.width) - x));
  canvas.height = Math.min(1000, Math.max(3, Math.ceil(box.y + box.height) - y));
  await drawPdfRegion(doc, index, scale, x, y, canvas).done;
  const ctx = canvas.getContext('2d');
  const out = ctx ? inkAndPaper(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height) : { ink: { r: 0, g: 0, b: 0, a: 255 }, paper: { r: 255, g: 255, b: 255, a: 255 } };
  canvas.width = canvas.height = 0;
  return out;
}

/** The links of page `index`, boxes in the pixels of a picture drawn at `scale`. Links that go nowhere the app can follow are left out. */
export async function loadPdfLinks(doc: PdfDoc, index: number, scale: number): Promise<PdfLink[]> {
  const page = await doc.getPage(index + 1), viewport = page.getViewport({ scale });
  const anns = (await page.getAnnotations({ intent: 'display' })) as Array<{ id?: unknown; subtype?: string; rect?: number[]; url?: unknown; unsafeUrl?: unknown; dest?: unknown }>;
  const out: PdfLink[] = [];
  for (const a of anns) {
    // each link on its own: a broken one is skipped, it never fails the page
    try {
      if (a.subtype !== 'Link' || !a.rect) continue;
      const [x1, y1] = viewport.convertToViewportPoint(a.rect[0], a.rect[1]), [x2, y2] = viewport.convertToViewportPoint(a.rect[2], a.rect[3]);
      const box = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
      if (box.w < 1 || box.h < 1) continue;
      const id = typeof a.id === 'string' ? { id: a.id } : {};
      const url = typeof a.url === 'string' ? a.url : typeof a.unsafeUrl === 'string' ? a.unsafeUrl : undefined;
      if (url) { out.push({ ...box, ...id, url }); continue; }
      // a destination is a name (looked up first) or an explicit array whose first item is the page: a reference or, already, its index
      const dest = typeof a.dest === 'string' ? await doc.getDestination(a.dest) : a.dest;
      const head = Array.isArray(dest) ? dest[0] : null;
      const target = Number.isInteger(head) ? (head as number) : head && typeof head === 'object' ? await doc.getPageIndex(head as { num: number; gen: number }) : -1;
      if (target >= 0 && target < doc.numPages) out.push({ ...box, ...id, page: target });
    } catch { /* skipped */ }
  }
  return out;
}
