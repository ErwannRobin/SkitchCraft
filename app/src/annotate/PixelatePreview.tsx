import { memo, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { ImageSummary, Rect } from '../lib/types';
import { snapRect } from './geometry';
import { blockAverages, blockSizeFor, pickLevel } from './pixelate';

export type Fetch = (docId: number, level: number, col: number, row: number, signal?: AbortSignal) => Promise<ArrayBuffer>;
export type FetchRef = MutableRefObject<Fetch | undefined>;
interface Preview { url: string; w: number; h: number }
const cache = new Map<string, Preview>();

async function build(doc: ImageSummary, region: Rect, block: number, fetchTile: Fetch, signal: AbortSignal): Promise<Preview | null> {
  const L = pickLevel(doc.levels, doc.width, doc.tileSize, region, block);
  const lv = doc.levels[L], T = doc.tileSize;
  const s = lv.width / doc.width;
  const lx0 = Math.max(0, Math.floor(region.x * s)), ly0 = Math.max(0, Math.floor(region.y * s));
  const lx1 = Math.min(lv.width, Math.max(lx0 + 1, Math.ceil((region.x + region.width) * s)));
  const ly1 = Math.min(lv.height, Math.max(ly0 + 1, Math.ceil((region.y + region.height) * s)));
  const rw = lx1 - lx0, rh = ly1 - ly0;
  const region4 = new Uint8ClampedArray(rw * rh * 4);
  const jobs: Promise<void>[] = [];
  for (let row = Math.floor(ly0 / T); row <= Math.floor((ly1 - 1) / T); row++) {
    for (let col = Math.floor(lx0 / T); col <= Math.floor((lx1 - 1) / T); col++) {
      jobs.push(fetchTile(doc.docId, L, col, row, signal).then((buf) => {
        const tw = Math.min(T, lv.width - col * T);
        const src = new Uint8ClampedArray(buf);
        const x0 = Math.max(lx0, col * T), x1 = Math.min(lx1, col * T + tw);
        const y0 = Math.max(ly0, row * T), y1 = Math.min(ly1, row * T + T);
        for (let y = y0; y < y1; y++) {
          const so = ((y - row * T) * tw + (x0 - col * T)) * 4;
          if (so + (x1 - x0) * 4 > src.length) break;
          region4.set(src.subarray(so, so + (x1 - x0) * 4), ((y - ly0) * rw + (x0 - lx0)) * 4);
        }
      }));
    }
  }
  await Promise.all(jobs);
  if (signal.aborted) return null;
  const { bw, bh, data } = blockAverages(region4, rw, rh, lx0, ly0, s, region, block);
  const c = document.createElement('canvas'); c.width = bw; c.height = bh;
  const g = c.getContext('2d'); if (!g) return null;
  g.putImageData(new ImageData(new Uint8ClampedArray(data), bw, bh), 0, 0);
  return { url: c.toDataURL(), w: bw * block, h: bh * block };
}

const LIVE_INTERVAL_MS = 120;

export const PixelatePreview = memo(function PixelatePreview({ id, bounds, doc, fetchRef, scale, live = false, round = false }: {
  id: string; bounds: Rect; doc: ImageSummary | null; fetchRef: FetchRef; scale: number; live?: boolean;
  /** Pixelate only the inscribed ellipse (matches the exporter's pixel-centre test). */
  round?: boolean;
}) {
  const r = doc ? snapRect(bounds, doc.width, doc.height) : bounds;
  const block = blockSizeFor(bounds.width, bounds.height);
  const key = doc ? `${doc.docId}:${r.x},${r.y},${r.width},${r.height}:${block}` : '';
  const [pv, setPv] = useState<Preview | null>(() => cache.get(key) ?? null);
  const [hover, setHover] = useState(false);
  const latest = useRef({ doc, r, block, key });
  latest.current = { doc, r, block, key };
  const lastRun = useRef(0);
  const timer = useRef(0);
  const abort = useRef<AbortController | null>(null);

  const run = () => {
    const { doc: d, r: rr, block: bl, key: k } = latest.current;
    if (!d || !fetchRef.current || rr.width < 1 || rr.height < 1) { setPv(null); return; }
    abort.current?.abort();
    const ac = new AbortController(); abort.current = ac;
    lastRun.current = performance.now();
    build(d, rr, bl, fetchRef.current, ac.signal).then((p) => {
      if (!p || ac.signal.aborted) return;
      if (!live) { if (cache.size > 64) cache.delete(cache.keys().next().value as string); cache.set(k, p); }
      setPv(p);
    }).catch(() => { /* aborted or tile failure: keep what is shown */ });
  };

  useEffect(() => {
    if (!live) {
      const hit = cache.get(key);
      if (hit) { setPv(hit); return; }
      setPv(null);
      const t = window.setTimeout(run, 60);
      return () => { window.clearTimeout(t); abort.current?.abort(); };
    }
    // Live (dragging): throttle, never cancelling a pending refresh so the preview keeps up with the pointer.
    if (!timer.current) {
      timer.current = window.setTimeout(() => { timer.current = 0; run(); }, Math.max(0, LIVE_INTERVAL_MS - (performance.now() - lastRun.current)));
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, live]);
  useEffect(() => () => { window.clearTimeout(timer.current); timer.current = 0; abort.current?.abort(); }, []);

  const fs = 14 / scale;
  return (
    <g onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
      <clipPath id={`cp-${id}`}>{round
        ? <ellipse cx={bounds.x + bounds.width / 2} cy={bounds.y + bounds.height / 2} rx={Math.abs(bounds.width) / 2} ry={Math.abs(bounds.height) / 2} />
        : <rect x={r.x} y={r.y} width={r.width} height={r.height} />}</clipPath>
      {(live || !pv) && (round
        ? <ellipse cx={bounds.x + bounds.width / 2} cy={bounds.y + bounds.height / 2} rx={Math.abs(bounds.width) / 2} ry={Math.abs(bounds.height) / 2} fill="url(#hatch)" stroke="#555" strokeWidth={1 / scale} />
        : <rect x={r.x} y={r.y} width={r.width} height={r.height} fill="url(#hatch)" stroke="#555" strokeWidth={1 / scale} />)}
      {pv
        && <image href={pv.url} x={r.x} y={r.y} width={pv.w} height={pv.h} preserveAspectRatio="none" clipPath={`url(#cp-${id})`} style={{ imageRendering: 'pixelated' }} />}
      <rect x={r.x} y={r.y} width={r.width} height={r.height} fill="none" pointerEvents="all" />
      {hover && r.height > fs * 1.4 && r.width > fs * 3.5 && (
        <text x={r.x + r.width / 2} y={r.y + r.height / 2 + fs * 0.35} fontSize={fs} textAnchor="middle" fill="#fff" stroke="#000" strokeWidth={fs * 0.14}
          paintOrder="stroke" fontWeight="bold" fontFamily="sans-serif" pointerEvents="none">obscure</text>
      )}
    </g>
  );
});
