// Live preview of an obscured area (pixelated squares, the same blurred, or "removed": a blend of the colors around it), computed from
// the image's own tiles so it matches the export. Tiles are cached and shared, so once they are loaded the preview
// follows the pointer frame by frame; while the first tiles load, the last preview stays (stretched) instead of a
// placeholder.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { Annotation, ImageSummary, Rect } from '../lib/types';
import { annotationBounds, pivotOf, snapRect } from './geometry';
import { blockAverages, blockSizeFor, blurBlocks, eraseFill, eraseFillRound, pickLevel } from './pixelate';
import { burnRedactions, hiddenArea, spread, type Burn, type Fill } from './patch';
import { patchLoading, patchWaiting } from './patchPending';
import { pngDataUrl, storedPng } from './storedPng';
import type { AnimationPlayer, FrameData } from './animationPlayer';

export type Fetch = (docId: number, level: number, col: number, row: number, signal?: AbortSignal) => Promise<ArrayBuffer>;
export type FetchRef = MutableRefObject<Fetch | undefined>;
export type RedactMode = 'pixelate' | 'blur' | 'erase';
/** A blurred area is made of this many pixels for each block, on each side, and at most BLUR_MAX across; the browser smooths between them. */
const BLUR_SUB = 8, BLUR_MAX = 4096;
export type ImageLayer = Extract<Annotation, { kind: 'image' }>;
export type Redaction = Extract<Annotation, { kind: 'redaction' }>;
/** What an obscured area shows, and the same as a picture (`url`). */
interface Preview extends Fill { key: string; url: string; smooth: boolean }

// ---- shared tile cache (raw RGBA per tile), with in-flight requests deduplicated
const TILE_MAX = 96;
const tiles = new Map<string, Uint8ClampedArray>();
const pending = new Map<string, Promise<Uint8ClampedArray | null>>();
/** A tile's raw RGBA from the shared cache, or the request for it (null when it fails). Also read by the Measure tool. */
export function tile(fetch: Fetch, docId: number, level: number, col: number, row: number): Uint8ClampedArray | Promise<Uint8ClampedArray | null> {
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

interface Job {
  doc: ImageSummary; region: Rect; mode: RedactMode; block: number; layers: ImageLayer[]; round: boolean;
  /** Most tiles read (default 12). */
  maxTiles?: number;
  /** For a magnifier's patch: the scale the copy was really made with, on each axis (a level halves to ceil(w / 2) each
   * time, so its pixels are a power of two wide whatever its width; a reduced frame rounds its width and its height
   * apart). The burn of the redactions needs to know which picture px a pixel of the copy is made of. */
  exact?: boolean;
  /** The level to read, in place of the one that suits the region. */
  level?: number;
}
/** `s`, `sy`: the copy's scale across and down the picture (the same, but for an `exact` job). */
type Gathered = { ready: true; s: number; sy: number; lvW: number; lvH: number; lx0: number; ly0: number; rw: number; rh: number; px: Uint8ClampedArray };
/** Level pixels of `region` grown by `pad`, or the tile requests still missing. */
function gather(fetch: Fetch, { doc, region, mode, block, maxTiles, exact, level }: Job): Gathered | { ready: false; wait: Promise<unknown> } {
  // "remove" is smooth: a level about 128 px across the area is plenty
  const want = mode === 'erase' ? Math.max(1, Math.max(region.width, region.height) / 128) : block;
  const L = level ?? pickLevel(doc.levels, doc.width, doc.tileSize, region, want, maxTiles);
  const lv = doc.levels[L], T = doc.tileSize, s = exact ? 1 / 2 ** L : lv.width / doc.width, pad = mode === 'erase' ? 1 : 0;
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
  return { ready: true, s, sy: s, lvW: lv.width, lvH: lv.height, lx0, ly0, rw, rh, px };
}

/** The same pixels taken from one frame of an animation (the frame on screen), at the frame's own scale. */
function gatherFrame(f: FrameData, { doc, region, mode, exact }: Job): Gathered {
  const s = f.w / doc.width, sy = exact ? f.h / doc.height : s, pad = mode === 'erase' ? 1 : 0;
  const lx0 = Math.max(0, Math.floor(region.x * s) - pad), ly0 = Math.max(0, Math.floor(region.y * sy) - pad);
  const lx1 = Math.min(f.w, Math.max(lx0 + 1, Math.ceil((region.x + region.width) * s) + pad));
  const ly1 = Math.min(f.h, Math.max(ly0 + 1, Math.ceil((region.y + region.height) * sy) + pad));
  const rw = Math.max(0, lx1 - lx0), rh = Math.max(0, ly1 - ly0);
  const px = new Uint8ClampedArray(rw * rh * 4);
  for (let y = 0; y < rh; y++) px.set(f.data.subarray(((ly0 + y) * f.w + lx0) * 4, ((ly0 + y) * f.w + lx0 + rw) * 4), y * rw * 4);
  return { ready: true, s, sy, lvW: f.w, lvH: f.h, lx0, ly0, rw, rh, px };
}

// ---- image layers (pasted or lifted pictures): decoded once, drawn over the picture's pixels before they are obscured
const decoded = new Map<string, HTMLImageElement | Promise<unknown>>();
function layerImage(src: string): HTMLImageElement | Promise<unknown> {
  const hit = decoded.get(src);
  if (hit) return hit;
  const img = new Image();
  const p = new Promise((done) => { img.onload = done; img.onerror = done; }).then(() => { decoded.set(src, img); });
  img.src = src;
  decoded.set(src, p);
  while (decoded.size > 64) decoded.delete(decoded.keys().next().value as string);
  return p;
}
/** Short ids of layer sources, for the preview keys (a source is a long data URL). */
const srcIds = new Map<string, number>();
const srcId = (src: string) => { let n = srcIds.get(src); if (n === undefined) srcIds.set(src, n = srcIds.size); return n; };
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/** The layers that reach `region` (their turned box), and a key that changes whenever one of them does. */
export function layersOver(layers: readonly ImageLayer[] | undefined, region: Rect): { list: ImageLayer[]; key: string } {
  const list = (layers ?? []).filter((l) => l.src && l.bounds.width > 0 && l.bounds.height > 0 && overlaps(annotationBounds(l), region));
  const key = list.map((l) => `${srcId(l.src)}@${l.bounds.x},${l.bounds.y},${l.bounds.width},${l.bounds.height},${l.rotation ?? 0},${l.opacity ?? 1}`).join(';');
  return { list, key };
}
/** Draws `layers` over the gathered pixels (straight RGBA, at the level's scale), or the decodes still to come. */
function withLayers(g: Gathered, layers: ImageLayer[]): Gathered | { ready: false; wait: Promise<unknown> } {
  if (!layers.length || !canvas || g.rw < 1 || g.rh < 1) return g;
  const imgs = layers.map((l) => layerImage(l.src));
  const waits = imgs.filter((i): i is Promise<unknown> => i instanceof Promise);
  if (waits.length) return { ready: false, wait: Promise.all(waits) };
  canvas.width = g.rw; canvas.height = g.rh;
  const c = canvas.getContext('2d', { willReadFrequently: true }); if (!c) return g;
  c.putImageData(new ImageData(new Uint8ClampedArray(g.px), g.rw, g.rh), 0, 0);
  layers.forEach((l, i) => {
    const b = l.bounds, p = pivotOf(l)!;
    c.setTransform(g.s, 0, 0, g.sy, -g.lx0, -g.ly0);
    if (l.rotation) { c.translate(p.x, p.y); c.rotate((l.rotation * Math.PI) / 180); c.translate(-p.x, -p.y); }
    c.globalAlpha = l.opacity != null && l.opacity < 1 ? l.opacity : 1;
    c.drawImage(imgs[i] as HTMLImageElement, b.x, b.y, b.width, b.height);
  });
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
  return { ...g, px: c.getImageData(0, 0, g.rw, g.rh).data };
}

const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
function toUrl(data: Uint8ClampedArray, w: number, h: number): string | null {
  if (!canvas || w < 1 || h < 1) return null;
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true }); if (!g) return null;
  g.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  return canvas.toDataURL();
}

/** The job of the preview of an obscured area with `bounds`, and the key of its result. */
function redactionJob(doc: ImageSummary, bounds: Rect, mode: RedactMode, round: boolean, layers: readonly ImageLayer[] | undefined, fi: number): { job: Job; key: string } {
  const r = snapRect(bounds, doc.width, doc.height), block = blockSizeFor(bounds.width, bounds.height), over = layersOver(layers, r);
  const key = `${doc.docId}:${mode}${round ? 'o' : ''}:${r.x},${r.y},${r.width},${r.height}:${block}${fi >= 0 ? `:f${fi}` : ''}${over.key ? `:${over.key}` : ''}`;
  return { job: { doc, region: r, mode, block, layers: over.list, round }, key };
}

/** The preview now, when every tile is cached; otherwise the tiles still to come. */
function build(fetch: Fetch, job: Job, key: string, frame: FrameData | null): Preview | { wait: Promise<unknown> } | null {
  const f = compute(fetch, job, frame);
  if (!f || 'wait' in f) return f;
  const url = toUrl(f.data, f.dw, f.dh);
  return url ? { key, url, ...f } : null;
}

/** The pixels an obscured area shows (never those it hides), when every tile is cached; otherwise the tiles still to come. */
function compute(fetch: Fetch, job: Job, frame: FrameData | null): (Fill & { smooth: boolean }) | { wait: Promise<unknown> } | null {
  const raw = frame ? gatherFrame(frame, job) : gather(fetch, job);
  const g = raw.ready ? withLayers(raw, job.layers) : raw;
  if (!g.ready) return { wait: g.wait };
  const { region, mode, block } = job;
  if (mode !== 'erase') {
    const blocks = blockAverages(g.px, g.rw, g.rh, g.lx0, g.ly0, g.s, region, block), { bw, bh, data } = blocks;
    if (mode === 'blur') {
      const b = blurBlocks(blocks, Math.max(1, Math.min(BLUR_SUB, block, Math.floor(BLUR_MAX / Math.max(bw, bh)))));
      return { data: b.data, dw: b.w, dh: b.h, x: region.x, y: region.y, w: bw * block, h: bh * block, smooth: true };
    }
    return { data, dw: bw, dh: bh, x: region.x, y: region.y, w: bw * block, h: bh * block, smooth: false };
  }
  // erase: the area in level pixels, framed by the row / column just outside it when the image has one
  const lv = { width: g.lvW, height: g.lvH };
  const ax0 = Math.max(0, Math.floor(region.x * g.s)), ay0 = Math.max(0, Math.floor(region.y * g.s));
  const ax1 = Math.min(lv.width, Math.max(ax0 + 1, Math.ceil((region.x + region.width) * g.s)));
  const ay1 = Math.min(lv.height, Math.max(ay0 + 1, Math.ceil((region.y + region.height) * g.s)));
  const w = ax1 - ax0, h = ay1 - ay0;
  const at = (x: number, y: number): [number, number, number, number] => {
    const gx = Math.min(g.rw - 1, Math.max(0, ax0 + x - g.lx0)), gy = Math.min(g.rh - 1, Math.max(0, ay0 + y - g.ly0)), o = (gy * g.rw + gx) * 4;
    return [g.px[o], g.px[o + 1], g.px[o + 2], g.px[o + 3]];
  };
  const data = job.round
    // the ellipse in the area's level pixels; a pixel outside the image is never read
    ? eraseFillRound(w, h, (region.x + region.width / 2) * g.s - ax0, (region.y + region.height / 2) * g.s - ay0, (region.width / 2) * g.s, (region.height / 2) * g.s,
      (x, y) => (ax0 + x < 0 || ay0 + y < 0 || ax0 + x >= lv.width || ay0 + y >= lv.height ? null : at(x, y)))
    : eraseFill(w, h, at, { top: ay0 > 0, bottom: ay1 < lv.height, left: ax0 > 0, right: ax1 < lv.width });
  return w < 1 || h < 1 ? null : { data, dw: w, dh: h, x: ax0 / g.s, y: ay0 / g.s, w: w / g.s, h: h / g.s, smooth: true };
}

/** The frame of the animation on screen, -1 without one (rendered again as it plays). */
export function useFrameIndex(player: AnimationPlayer | null | undefined): number {
  const [fi, setFi] = useState(() => (player?.info() ? player.index() : -1));
  useEffect(() => {
    if (!player) { setFi(-1); return; }
    const on = () => setFi(player.info() ? player.index() : -1);
    on();
    return player.subscribe(on);
  }, [player]);
  return fi;
}

const done = new Map<string, Preview>();
/** Enough for every frame of a few obscured areas of an animation. */
const DONE_MAX = 512;

export const PixelatePreview = memo(function PixelatePreview({ id, bounds, doc, fetchRef, round = false, mode = 'pixelate', player, layers }: {
  id: string; bounds: Rect; doc: ImageSummary | null; fetchRef: FetchRef; scale: number; live?: boolean;
  /** Only the inscribed ellipse (matches the exporter's pixel-center test). */
  round?: boolean;
  mode?: RedactMode;
  /** When the picture is an animation the app plays: the preview follows the frame on screen. */
  player?: AnimationPlayer | null;
  /** Image layers: drawn into the picture before it is obscured. */
  layers?: ImageLayer[];
}) {
  const fi = useFrameIndex(player);
  const planned = doc ? redactionJob(doc, bounds, mode, round, layers, fi) : null;
  const r = planned?.job.region ?? bounds, block = planned?.job.block ?? blockSizeFor(bounds.width, bounds.height);
  const over = { list: planned?.job.layers ?? [] }, key = planned?.key ?? '';
  const [pv, setPv] = useState<Preview | null>(() => done.get(key) ?? null);
  const latest = useRef({ doc, r, block, key, mode, round, frame: null as FrameData | null, layers: over.list });
  latest.current = { doc, r, block, key, mode, round, frame: fi >= 0 && player ? player.frame(fi) : null, layers: over.list };
  const frame = useRef(0);
  // bumped when tiles this preview waited for have arrived: the effect runs again and builds from the cache
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const run = () => {
      frame.current = 0;
      const { doc: d, r: rr, block: bl, key: k, mode: m, round: ro, frame: fr, layers: ls } = latest.current;
      const f = fetchRef.current;
      if (!d || !f || rr.width < 1 || rr.height < 1) return;
      const cached = done.get(k);
      if (cached) { setPv(cached); return; }
      const res = build(f, { doc: d, region: rr, mode: m, block: bl, layers: ls, round: ro }, k, fr);
      if (!res) return;
      if ('wait' in res) { void res.wait.then(() => setTick((n) => n + 1)); return; }
      if (done.size > DONE_MAX) done.delete(done.keys().next().value as string);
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

// ---- the picture itself, for a magnifier

/** Side of the grid the patch is cut on (document px): a source that moves a little keeps its patch. */
const PATCH_GRID = 64;
/** Tiles read for one patch at most; a larger source is read from a coarser level. */
const PATCH_TILES = 24;
/** A patch as a picture, and what it was made with (`mask`: the image layers and the redactions in it). */
interface Patch { key: string; mask: string; url: string; x: number; y: number; w: number; h: number }
const patches = new Map<string, Patch>();
const PATCH_MAX = 48;
const NO_REDACTIONS: readonly Redaction[] = [];
const outward = (r: Rect): Rect => { const x = Math.floor(r.x), y = Math.floor(r.y); return { x, y, width: Math.ceil(r.x + r.width) - x, height: Math.ceil(r.y + r.height) - y }; };

/**
 * What the patch for the grid cells `grown` is made of: its box `r` (the picture's part of `grown`, and where image
 * layers reach past the picture, their part too), the image layers and the redactions that touch it, and a `mask` that
 * changes whenever one of those does. A pixelate or "remove" redaction shows a blend of all it covers, so the image
 * layers anywhere under it count too, also those outside `grown`.
 */
export function patchPlan(doc: ImageSummary, grown: Rect, redactions: readonly Redaction[], layers: readonly ImageLayer[] | undefined) {
  const inside = snapRect(grown, doc.width, doc.height), over = layersOver(layers, grown);
  // the box of the picture's part and of the layers, cut to the grid cells
  let box = inside.width > 0 && inside.height > 0 ? [inside.x, inside.y, inside.x + inside.width, inside.y + inside.height] : null;
  for (const l of over.list) {
    const b = outward(annotationBounds(l)), lb = [b.x, b.y, b.x + b.width, b.y + b.height];
    if (!lb.every(Number.isFinite)) continue;
    box = box ? [Math.min(box[0], lb[0]), Math.min(box[1], lb[1]), Math.max(box[2], lb[2]), Math.max(box[3], lb[3])] : lb;
  }
  const bx0 = Math.max(grown.x, box?.[0] ?? 0), by0 = Math.max(grown.y, box?.[1] ?? 0);
  const bx1 = Math.min(grown.x + grown.width, box?.[2] ?? 0), by1 = Math.min(grown.y + grown.height, box?.[3] ?? 0);
  const r: Rect = box ? { x: bx0, y: by0, width: Math.max(0, bx1 - bx0), height: Math.max(0, by1 - by0) } : inside;
  const hidden = redactions.filter((a) => { const h = hiddenArea(a.bounds); return !!h && h.x0 < r.x + r.width && r.x < h.x1 && h.y0 < r.y + r.height && r.y < h.y1; });
  // as the key of the redaction's own preview (`redactionJob`) names them
  const under = (a: Redaction) => (a.method === 'solid' ? '' : layersOver(layers, snapRect(a.bounds, doc.width, doc.height)).key);
  const mask = `${over.key}|${hidden.map((a) => `${a.method}${a.shape === 'ellipse' ? 'o' : ''}@${a.bounds.x},${a.bounds.y},${a.bounds.width},${a.bounds.height}<${under(a)}>`).join(';')}`;
  return { r, layers: over.list, all: layers, hidden, mask };
}

export type PatchPlan = ReturnType<typeof patchPlan>;
/** The pixels of a patch (rw x rh, straight RGBA) and the box they fill, in document px. */
export interface PatchPixels { px: Uint8ClampedArray; rw: number; rh: number; x: number; y: number; w: number; h: number }

/**
 * The patch now, when every tile is cached; otherwise what is still to come. The picture (or the frame on screen), the
 * image layers over it, then every redaction that touches it burned in (annotate/patch.ts), whatever their place in
 * the list: the picture a magnifier enlarges never holds a pixel a redaction hides.
 */
export function buildPatch(fetch: Fetch, doc: ImageSummary, plan: PatchPlan, frame: FrameData | null, fi: number, level?: number): PatchPixels | { wait: Promise<unknown> } | null {
  const inside = snapRect(plan.r, doc.width, doc.height);
  const job: Job = { doc, region: inside, mode: 'pixelate', block: 1, layers: plan.layers, round: false, maxTiles: PATCH_TILES, exact: true, level };
  let raw: Gathered = { ready: true, s: 1, sy: 1, lvW: doc.width, lvH: doc.height, lx0: 0, ly0: 0, rw: 0, rh: 0, px: new Uint8ClampedArray(0) };
  if (inside.width >= 1 && inside.height >= 1) {
    const got = frame ? gatherFrame(frame, job) : gather(fetch, job);
    if (!got.ready) return { wait: got.wait };
    raw = got;
  }
  const g = withLayers({ ...raw, ...spread(raw, plan.r) }, plan.layers);
  if (!g.ready) return { wait: g.wait };
  const burns: Burn[] = [], waits: Promise<unknown>[] = [];
  for (const a of plan.hidden) {
    if (a.method === 'solid') { burns.push({ bounds: a.bounds, method: 'solid' }); continue; }
    const { job: j, key } = redactionJob(doc, a.bounds, a.method, a.shape === 'ellipse', plan.all, fi);
    // what the redaction itself shows on the picture (its own preview, when it is built already)
    const fill = done.get(key) ?? (j.region.width >= 1 && j.region.height >= 1 ? compute(fetch, j, frame) : null);
    if (fill && 'wait' in fill) { waits.push(fill.wait); continue; }
    burns.push({ bounds: a.bounds, method: a.method, round: a.shape === 'ellipse', fill });
  }
  if (waits.length) return { wait: Promise.all(waits) };
  burnRedactions(g, burns);
  return g.rw < 1 || g.rh < 1 ? null : { px: g.px, rw: g.rw, rh: g.rh, x: g.lx0 / g.s, y: g.ly0 / g.sy, w: g.rw / g.s, h: g.rh / g.sy };
}

/**
 * The picture around `region`, as an image in document px: what a magnifier enlarges
 * (annotate/MagnifierItem.tsx). The picture's pixels with the image layers (`layers`) and every redaction
 * (`redactions`) already in them, so no part of a magnifier holds what a redaction hides. Read from the picture's tiles at
 * full size (from a coarser level when the area is large), on a coarse grid so a small move does not read it again.
 * Outside the picture and its image layers there is nothing to show.
 */
export const PicturePatch = memo(function PicturePatch({ region, doc, fetchRef, player, redactions = NO_REDACTIONS, layers }: {
  region: Rect; doc: ImageSummary | null; fetchRef: FetchRef;
  player?: AnimationPlayer | null;
  /** Every redaction of the picture (the one being drawn too): burned into the patch. */
  redactions?: readonly Redaction[];
  /** Image layers: part of the picture, drawn into the patch before the redactions. */
  layers?: readonly ImageLayer[];
}) {
  const fi = useFrameIndex(player);
  // bumped when tiles this patch waited for have arrived
  const [tick, setTick] = useState(0);
  // a pixel more on each side (smoothing reads the neighbors), then out to the grid, then cut to the picture
  const g = PATCH_GRID, x0 = Math.floor((region.x - 1) / g) * g, y0 = Math.floor((region.y - 1) / g) * g;
  const grown = { x: x0, y: y0, width: Math.ceil((region.x + region.width + 1) / g) * g - x0, height: Math.ceil((region.y + region.height + 1) / g) * g - y0 };
  const plan = doc && [grown.x, grown.y, grown.width, grown.height].every(Number.isFinite) ? patchPlan(doc, grown, redactions, layers) : null;
  const r = plan?.r, mask = plan?.mask ?? '';
  const key = doc && r && r.width >= 1 && r.height >= 1 ? `${doc.docId}:${r.x},${r.y},${r.width},${r.height}${fi >= 0 ? `:f${fi}` : ''}|${mask}` : '';
  // built while rendering (from cached tiles), not after it: a redaction is in the magnifier in the same frame as on the picture
  const { built, waiting } = useMemo((): { built: Patch | null; waiting: boolean } => {
    const f = fetchRef.current;
    if (!doc || !plan || !key) return { built: null, waiting: false };
    const cached = patches.get(key);
    if (cached || !f) return { built: cached ?? null, waiting: false };
    const res = buildPatch(f, doc, plan, fi >= 0 && player ? player.frame(fi) : null, fi);
    if (!res) return { built: null, waiting: false };
    if ('wait' in res) { void res.wait.then(() => setTick((n) => n + 1)); return { built: null, waiting: true }; }
    const { px, rw, rh, ...at } = res, patch: Patch = { key, mask, url: pngDataUrl(storedPng(px, rw, rh)), ...at };
    if (patches.size > PATCH_MAX) patches.delete(patches.keys().next().value as string);
    patches.set(key, patch);
    return { built: patch, waiting: false };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  // while its tiles are still to come, an export of the page's annotation layer waits for this patch (lib/web/canvas.ts)
  useEffect(() => (waiting ? patchWaiting() : undefined), [waiting]);
  const last = useRef<Patch | null>(null);
  if (built) last.current = built;
  // until the next patch is ready the last one stays where its pixels are, but only one made with the same layers and
  // redactions: a patch from before a redaction was added or moved is never shown
  const pv = built ?? (key && last.current?.mask === mask ? last.current : null);
  // the page's own layer takes the place of the moving one once its pictures are loaded (annotate/useLiveScene.ts)
  const url = pv?.url, loaded = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!url) return;
    const end = patchLoading();
    loaded.current = end;
    return end;
  }, [url]);
  if (!pv) return null;
  const onLoad = () => loaded.current?.();
  return <image href={pv.url} onLoad={onLoad} onError={onLoad} x={pv.x} y={pv.y} width={pv.w} height={pv.h} preserveAspectRatio="none" style={{ imageRendering: 'auto' }} />;
});
