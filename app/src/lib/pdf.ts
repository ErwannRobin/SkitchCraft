// PDF pages to pictures, in the web view (pdf.js): each page becomes a PNG the image engine opens like any picture.
// Loaded on demand (only when a PDF is opened).
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Longest side of a rendered page, in pixels: sharp enough to read small print once zoomed in. */
const TARGET_LONG_SIDE = 2400;

/** The scale (pixels per point) a page of `w` x `h` points renders at. */
export const pageScale = (w: number, h: number) => Math.min(4, Math.max(1.5, TARGET_LONG_SIDE / Math.max(w, h, 1)));

export interface RenderedPage { index: number; count: number; png: Uint8Array; width: number; height: number }

/** Renders every page in order, handing each one over as soon as it is ready; stops early when `onPage` returns false. */
export async function renderPdfPages(data: ArrayBuffer, onPage: (p: RenderedPage) => Promise<boolean | void>): Promise<number> {
  const task = pdfjs.getDocument({ data: new Uint8Array(data) });
  const doc = await task.promise;
  try {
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
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('could not encode the page');
      const png = new Uint8Array(await blob.arrayBuffer());
      page.cleanup();
      canvas.width = canvas.height = 0;
      if ((await onPage({ index: i - 1, count, png, width: viewport.width, height: viewport.height })) === false) break;
    }
    return count;
  } finally {
    await doc.destroy();
  }
}
