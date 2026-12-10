// First-page thumbnails of the PDFs listed in a folder. The Rust thumbnailer does not decode PDF, so the UI draws page 1
// with pdf.js, lazily (only for the items on screen), a couple at a time, into object URLs kept in a small LRU.
import type { Backend } from '../lib/backend';
import type { FolderEntry } from '../lib/types';

export interface PdfThumbInfo { /** Object URL of page 1 (null: it could not be drawn: protected, damaged, too big). */ url: string | null; /** Page count (0 when unknown). */ pages: number }

/** Least recently used map (a Map keeps insertion order: re-inserting on read moves an item to the back). */
export class Lru<V> {
  private m = new Map<string, V>();
  constructor(private max: number, private onEvict?: (v: V) => void) {}
  get(k: string): V | undefined {
    const v = this.m.get(k); if (v === undefined) return undefined;
    this.m.delete(k); this.m.set(k, v); return v;
  }
  set(k: string, v: V) {
    if (this.m.has(k)) this.m.delete(k);
    this.m.set(k, v);
    while (this.m.size > this.max) { const [ek, ev] = this.m.entries().next().value as [string, V]; this.m.delete(ek); this.onEvict?.(ev); }
  }
  get size() { return this.m.size; }
}

export const pdfThumbKey = (e: Pick<FolderEntry, 'path' | 'modifiedMs' | 'size'>) => `${e.path}|${e.modifiedMs}|${e.size}`;

/** PDFs larger than this are not read just for a thumbnail. */
export const MAX_THUMB_PDF_BYTES = 64 << 20;

export interface ThumbLoader { request(e: FolderEntry, cb: (i: PdfThumbInfo) => void): () => void }

/** Shares one render per PDF between askers, runs at most `concurrency` at once, and skips queued renders nobody wants any more. */
export function createThumbLoader(render: (e: FolderEntry) => Promise<PdfThumbInfo>, opts: { concurrency?: number; cache?: Lru<PdfThumbInfo> } = {}): ThumbLoader {
  const cache = opts.cache ?? new Lru<PdfThumbInfo>(300, (i) => { if (i.url) URL.revokeObjectURL(i.url); });
  const limit = opts.concurrency ?? 2;
  type Job = { entry: FolderEntry; key: string; subs: Set<(i: PdfThumbInfo) => void> };
  const jobs = new Map<string, Job>(); const queue: Job[] = []; let running = 0;
  const pump = () => {
    while (running < limit && queue.length) {
      const job = queue.shift()!;
      if (job.subs.size === 0) { jobs.delete(job.key); continue; } // everyone left while it waited
      running++;
      render(job.entry).catch((): PdfThumbInfo => ({ url: null, pages: 0 })).then((info) => {
        jobs.delete(job.key); cache.set(job.key, info);
        for (const cb of job.subs) cb(info);
      }).finally(() => { running--; pump(); });
    }
  };
  return {
    request(e, cb) {
      const key = pdfThumbKey(e), hit = cache.get(key);
      if (hit) { cb(hit); return () => {}; }
      let job = jobs.get(key);
      if (!job) { job = { entry: e, key, subs: new Set() }; jobs.set(key, job); queue.push(job); }
      job.subs.add(cb);
      pump();
      const j = job;
      return () => { j.subs.delete(cb); };
    },
  };
}

const THUMB_LONG_SIDE = 220;

async function renderFirstPage(backend: Pick<Backend, 'readPdf'>, e: FolderEntry): Promise<PdfThumbInfo> {
  if (e.size > MAX_THUMB_PDF_BYTES) return { url: null, pages: 0 };
  const { loadPdf } = await import('../lib/pdf');
  const doc = await loadPdf(await backend.readPdf(e.path)); // no password prompt for a thumbnail: a protected PDF gets the placeholder
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: THUMB_LONG_SIDE / Math.max(base.width, base.height, 1) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width)); canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('canvas unavailable');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.82));
    page.cleanup(); canvas.width = canvas.height = 0;
    return { url: blob ? URL.createObjectURL(blob) : null, pages: doc.numPages };
  } finally { void doc.loadingTask.destroy(); } // pdfjs 6: a document is freed through its loading task
}

let shared: { backend: unknown; loader: ThumbLoader } | null = null;
/** The app-wide loader (one cache for the filmstrip, the grid and the folder chip). */
export function pdfThumbLoader(backend: Backend): ThumbLoader {
  if (!shared || shared.backend !== backend) shared = { backend, loader: createThumbLoader((e) => renderFirstPage(backend, e)) };
  return shared.loader;
}
