// PDF pages to pictures, in the web view (pdf.js): each page becomes a PNG the image engine opens like any picture.
// Loaded on demand (only when a PDF is opened).
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Color, TextLine, TextWord } from './types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Longest side of a rendered page, in pixels: sharp enough to read small print once zoomed in. */
const TARGET_LONG_SIDE = 2400;

/** The scale (pixels per point) a page of `w` x `h` points renders at. */
export const pageScale = (w: number, h: number) => Math.min(4, Math.max(1.5, TARGET_LONG_SIDE / Math.max(w, h, 1)));

export interface RenderedPage { index: number; count: number; png: Uint8Array; width: number; height: number; text: TextLine[]; /** Picture pixels per PDF point. */ scale: number }

export type PdfDoc = pdfjs.PDFDocumentProxy;

/** Opens a PDF (kept open while its pages are shown: they are drawn from it at every zoom). */
export async function loadPdf(data: ArrayBuffer): Promise<PdfDoc> {
  return pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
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
    layer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent({ includeMarkedContent: true, disableNormalization: true }), container, viewport });
    await layer.render();
    if (cancelled) return;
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
      const text = await pageText(page, viewport, ctx).catch(() => [] as TextLine[]);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('could not encode the page');
      const png = new Uint8Array(await blob.arrayBuffer());
      page.cleanup();
      canvas.width = canvas.height = 0;
      if ((await onPage({ index: i - 1, count, png, width: viewport.width, height: viewport.height, text, scale: viewport.scale })) === false) break;
    }
    return count;
  }
}

const lum = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/** The page's text runs as lines (pixels of the rendered page), with the colours around and of the text. */
async function pageText(page: pdfjs.PDFPageProxy, viewport: pdfjs.PageViewport, ctx: CanvasRenderingContext2D): Promise<TextLine[]> {
  const content = await page.getTextContent();
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const out: TextLine[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const tx = pdfjs.Util.transform(viewport.transform, item.transform) as number[];
    // upright text only (turned text can still be copied once recognised, not edited)
    if (Math.abs(tx[1]) > 0.01 || Math.abs(tx[2]) > 0.01) continue;
    const size = Math.hypot(tx[2], tx[3]);
    const ascent = (content.styles[item.fontName] as { ascent?: number } | undefined)?.ascent ?? 0.8;
    const x = tx[0] < 0 ? tx[4] - item.width * viewport.scale : tx[4];
    const w = item.width * viewport.scale;
    const y = tx[5] - size * Math.min(1, Math.max(0.6, ascent));
    const h = size * 1.2;
    if (w < 1 || h < 1 || x > W || y > H) continue;
    // words share the run's width by length
    const words: TextWord[] = [];
    const total = item.str.length;
    for (const m of item.str.matchAll(/\S+/g)) {
      const s0 = m.index ?? 0, s1 = s0 + m[0].length;
      words.push({ text: m[0], x: x + (w * s0) / total, y, w: (w * (s1 - s0)) / total, h });
    }
    // paper: the pixels just around the run; ink: the one inside it farthest from the paper
    const bx = Math.max(0, Math.floor(x) - 2), by = Math.max(0, Math.floor(y) - 2);
    const bw = Math.min(W - bx, Math.ceil(w) + 4), bh = Math.min(H - by, Math.ceil(h) + 4);
    let paper: Color = { r: 255, g: 255, b: 255, a: 255 }, ink: Color = { r: 0, g: 0, b: 0, a: 255 };
    if (bw > 2 && bh > 2) {
      const d = ctx.getImageData(bx, by, bw, bh).data;
      const px = (i: number): Color => ({ r: d[i], g: d[i + 1], b: d[i + 2], a: 255 });
      const edge: Color[] = [];
      for (let xx = 0; xx < bw; xx++) { edge.push(px(xx * 4), px(((bh - 1) * bw + xx) * 4)); }
      for (let yy = 0; yy < bh; yy++) { edge.push(px(yy * bw * 4), px((yy * bw + bw - 1) * 4)); }
      // the brightest half of the edge is the paper (glyphs may touch the edge)
      edge.sort((a, b) => lum(b) - lum(a));
      const half = edge.slice(0, Math.max(1, edge.length >> 1));
      paper = { r: Math.round(half.reduce((s1, c) => s1 + c.r, 0) / half.length), g: Math.round(half.reduce((s1, c) => s1 + c.g, 0) / half.length), b: Math.round(half.reduce((s1, c) => s1 + c.b, 0) / half.length), a: 255 };
      let best = -1;
      for (let i = 0; i < d.length; i += 4) {
        const c = px(i), dist = Math.abs(c.r - paper.r) + Math.abs(c.g - paper.g) + Math.abs(c.b - paper.b);
        if (dist > best) { best = dist; ink = c; }
      }
    }
    out.push({ text: item.str, x, y, w, h, words, edit: { size, ink, paper } });
  }
  return out;
}
