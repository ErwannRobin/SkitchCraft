// Live preview of an obscured area (pixelated squares, or "removed": a blend of the colours around it), computed from
// the image's own tiles so it matches the export. Tiles are cached and shared, so once they are loaded the preview
// follows the pointer frame by frame; while the first tiles load, the last preview stays (stretched) instead of a
// placeholder.
import { memo, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { ImageSummary, Rect } from '../lib/types';
import { snapRect } from './geometry';
import { blockAverages, blockSizeFor, eraseFill, pickLevel } from './pixelate';

export type Fetch = (docId: number, level: number, col: number, row: number, signal?: AbortSignal) => Promise<ArrayBuffer>;
export type FetchRef = MutableRefObject<Fetch | undefined>;
export type RedactMode = 'pixelate' | 'erase';
interface Preview { key: string; url: string; x: number; y: number; w: number; h: number; smooth: boolean }

// ---- shared tile cache (raw RGBA per tile), with in-flight requests deduplicated
const TILE_MAX = 96;
const tiles = new Map<string, Uint8ClampedArray>();
const pending = new Map<string, Promise<Uint8ClampedArray | null>>();
function tile(fetch: Fetch, docId: number, level: number, col: number, row: number): Uint8ClampedArray | Promise<Uint8ClampedArray | null> {
  const k = `${docId}:${level}:${col}:${row}`;
  const hit = tiles.get(k);
  if (hit) { tiles.delete(k); tiles.set(k, hit); return hit; }
  let p = pending.get(k);
  if (!p) {
    p = fetch(docId, level, col, row).then((buf) => {
      const t = new Uint8ClampedArray(buf);
      tiles.set(k, t);
      while (tiles.size > TILE_MAX) tiles.delete(tiles.keys().next().value as string);
      return t;
    }).catch(() => null).finally(() => pending.delete(k));
    pending.set(k, p);
  }
  return p;
}

interface Job { doc: ImageSummary; region: Rect; mode: RedactMode; block: number }
/** Level pixels of `region` grown by `pad`, or the tile requests still missing. */
function gather(fetch: Fetch, { doc, region, mode, block }: Job): { ready: true; L: number; s: number; lx0: number; ly0: number; rw: number; rh: number; px: Uint8ClampedArray } | { ready: false; wait: Promise<unknown> } {
  // "remove" is smooth: a level about 128 px across the area is plenty
  const want = mode === 'erase' ? Math.max(1, Math.max(region.width, region.height) / 128) : block;
  const L = pickLevel(doc.levels, doc.width, doc.tileSize, region, want);
  const lv = doc.levels[L], T = doc.tileSize, s = lv.width / doc.width, pad = mode === 'erase' ? 1 : 0;
  const lx0 = Math.max(0, Math.floor(region.x * s) - pad), ly0 = Math.max(0, Math.floor(region.y * s) - pad);
  const lx1 = Math.min(lv.width, Math.max(lx0 + 1, Math.ceil((region.x + region.width) * s) + pad));
  const ly1 = Math.min(lv.height, Math.max(ly0 + 1, Math.ceil((region.y + region.height) * s) + pad));
  const rw = lx1 - lx0, rh = ly1 - ly0;
  const px = new Uint8ClampedArray(rw * rh * 4);
  const missing: Promise<unknown>[] = [];
  for (let row = Math.floor(ly0 / T); row <= Math.floor((ly1 - 1) / T); row++) {
    for (let col = Math.floor(lx0 / T); col <= Math.floor((lx1 - 1) / T); col++) {
      const t = tile(fetch, doc.docId, L, col, row);
      if (t instanceof Promise) { missing.push(t); continue; }
      const tw = Math.min(T, lv.width - col * T);
      const x0 = Math.max(lx0, col * T), x1 = Math.min(lx1, col * T + tw);
      const y0 = Math.max(ly0, row * T), y1 = Math.min(ly1, row * T + T);
      for (let y = y0; y < y1; y++) {
        const so = ((y - row * T) * tw + (x0 - col * T)) * 4;
        if (so + (x1 - x0) * 4 > t.length) break;
        px.set(t.subarray(so, so + (x1 - x0) * 4), ((y - ly0) * rw + (x0 - lx0)) * 4);
      }
    }
  }
  if (missing.length) return { ready: false, wait: Promise.all(missing) };
  return { ready: true, L, s, lx0, ly0, rw, rh, px };
}

const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
function toUrl(data: Uint8ClampedArray, w: number, h: number): string | null {
  if (!canvas || w < 1 || h < 1) return null;
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d'); if (!g) return null;
  g.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  return canvas.toDataURL();
}

/** The preview now, when every tile is cached; otherwise the tiles still to come. */
function build(fetch: Fetch, job: Job, key: string): Preview | { wait: Promise<unknown> } | null {
  const g = gather(fetch, job);
  if (!g.ready) return { wait: g.wait };
  const { region, mode, block, doc } = job;
  if (mode === 'pixelate') {
    const { bw, bh, data } = blockAverages(g.px, g.rw, g.rh, g.lx0, g.ly0, g.s, region, block);
    const url = toUrl(data, bw, bh);
    return url ? { key, url, x: region.x, y: region.y, w: bw * block, h: bh * block, smooth: false } : null;
  }
  // erase: the area in level pixels, framed by the row / column just outside it when the image has one
  const lv = doc.levels[g.L];
  const ax0 = Math.max(0, Math.floor(region.x * g.s)), ay0 = Math.max(0, Math.floor(region.y * g.s));
  const ax1 = Math.min(lv.width, Math.max(ax0 + 1, Math.ceil((region.x + region.width) * g.s)));
  const ay1 = Math.min(lv.height, Math.max(ay0 + 1, Math.ceil((region.y + region.height) * g.s)));
  const w = ax1 - ax0, h = ay1 - ay0;
  const at = (x: number, y: number): [number, number, number, number] => {
    const gx = Math.min(g.rw - 1, Math.max(0, ax0 + x - g.lx0)), gy = Math.min(g.rh - 1, Math.max(0, ay0 + y - g.ly0)), o = (gy * g.rw + gx) * 4;
    return [g.px[o], g.px[o + 1], g.px[o + 2], g.px[o + 3]];
  };
  const data = eraseFill(w, h, at, { top: ay0 > 0, bottom: ay1 < lv.height, left: ax0 > 0, right: ax1 < lv.width });
  const url = toUrl(data, w, h);
  return url ? { key, url, x: ax0 / g.s, y: ay0 / g.s, w: w / g.s, h: h / g.s, smooth: true } : null;
}

const done = new Map<string, Preview>();

export const PixelatePreview = memo(function PixelatePreview({ id, bounds, doc, fetchRef, round = false, mode = 'pixelate' }: {
  id: string; bounds: Rect; doc: ImageSummary | null; fetchRef: FetchRef; scale: number; live?: boolean;
  /** Only the inscribed ellipse (matches the exporter's pixel-centre test). */
  round?: boolean;
  mode?: RedactMode;
}) {
  const r = doc ? snapRect(bounds, doc.width, doc.height) : bounds;
  const block = blockSizeFor(bounds.width, bounds.height);
  const key = doc ? `${doc.docId}:${mode}:${r.x},${r.y},${r.width},${r.height}:${block}` : '';
  const [pv, setPv] = useState<Preview | null>(() => done.get(key) ?? null);
  const latest = useRef({ doc, r, block, key, mode });
  latest.current = { doc, r, block, key, mode };
  const frame = useRef(0);
  // bumped when tiles this preview waited for have arrived: the effect runs again and builds from the cache
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const run = () => {
      frame.current = 0;
      const { doc: d, r: rr, block: bl, key: k, mode: m } = latest.current;
      const f = fetchRef.current;
      if (!d || !f || rr.width < 1 || rr.height < 1) return;
      const cached = done.get(k);
      if (cached) { setPv(cached); return; }
      const res = build(f, { doc: d, region: rr, mode: m, block: bl }, k);
      if (!res) return;
      if ('wait' in res) { void res.wait.then(() => setTick((n) => n + 1)); return; }
      if (done.size > 96) done.delete(done.keys().next().value as string);
      done.set(k, res);
      setPv(res);
    };
    // coalesced: one build per burst of changes while dragging
    if (!frame.current) frame.current = window.setTimeout(run, 0);
    return () => { if (frame.current) window.clearTimeout(frame.current); frame.current = 0; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);

  const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2, rx = Math.abs(bounds.width) / 2, ry = Math.abs(bounds.height) / 2;
  return (
    <g>
      <clipPath id={`cp-${id}`}>{round ? <ellipse cx={cx} cy={cy} rx={rx} ry={ry} /> : <rect x={r.x} y={r.y} width={r.width} height={r.height} />}</clipPath>
      {/* the latest preview, kept (stretched to the new area) until the next one is ready: never an empty placeholder */}
      {pv && (pv.key === key
        ? <image href={pv.url} x={pv.x} y={pv.y} width={pv.w} height={pv.h} preserveAspectRatio="none" clipPath={`url(#cp-${id})`} style={{ imageRendering: pv.smooth ? 'auto' : 'pixelated' }} />
        : <image href={pv.url} x={r.x} y={r.y} width={r.width} height={r.height} preserveAspectRatio="none" clipPath={`url(#cp-${id})`} style={{ imageRendering: pv.smooth ? 'auto' : 'pixelated' }} />)}
      <rect x={r.x} y={r.y} width={r.width} height={r.height} fill="none" pointerEvents="all" />
    </g>
  );
});
