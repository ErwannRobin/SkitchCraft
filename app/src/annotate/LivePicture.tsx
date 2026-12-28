import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { ImageSummary, Rect } from '../lib/types';
import type { AnimationPlayer } from './animationPlayer';
import { buildPatch, patchPlan, tile, useFrameIndex, type Fetch, type FetchRef, type ImageLayer, type PatchPixels, type PatchPlan, type Redaction } from './PixelatePreview';

/** What the picture in a moving magnifier is made of. */
export interface PictureSource {
  doc: ImageSummary; fetchRef: FetchRef; player?: AnimationPlayer | null;
  /** Every redaction and image layer of the picture: burned into the cells, as in a patch. */
  redactions: readonly Redaction[]; layers: readonly ImageLayer[];
}

/** Each cell reaches this far over the next ones (its own pixels), so no line shows between them when they are enlarged. */
const APRON = 2;
/** Most cells in view: a larger area is read from a coarser level. */
const CELLS_MAX = 48;
/** The cells kept ready around those in view. */
const RING = 1;

export interface Cells { level: number; /** Side of a cell, in document px. */ side: number; x0: number; y0: number; x1: number; y1: number }
/** The cells (the last excluded) that cover `region` when a document px is `px` device px large. */
export function cellsOf(doc: ImageSummary, region: Rect, px: number): Cells {
  // the level nearest to the size on screen: at most 1.4 device px for one of its own, but never finer than the picture
  let level = Math.min(doc.levels.length - 1, Math.max(0, Math.round(Math.log2(1 / Math.max(px, 1e-6)))));
  for (;; level++) {
    const side = doc.tileSize * 2 ** level, m = 2 ** level;
    const c = { level, side, x0: Math.floor((region.x - m) / side), y0: Math.floor((region.y - m) / side), x1: Math.ceil((region.x + region.width + m) / side), y1: Math.ceil((region.y + region.height + m) / side) };
    if (level >= doc.levels.length - 1 || (c.x1 - c.x0) * (c.y1 - c.y0) <= CELLS_MAX) return c;
  }
}

/** Reads ahead the tiles of the cells for `region`, so the first frame of a move has them. */
export function warmCells(fetch: Fetch, doc: ImageSummary, region: Rect, px: number): void {
  const c = cellsOf(doc, region, px), coarsest = doc.levels.length - 1;
  const read = (level: number, x0: number, y0: number, x1: number, y1: number) => {
    const lv = doc.levels[level], cols = Math.ceil(lv.width / doc.tileSize), rows = Math.ceil(lv.height / doc.tileSize);
    for (let y = Math.max(0, y0); y < Math.min(rows, y1); y++) for (let x = Math.max(0, x0); x < Math.min(cols, x1); x++) void tile(fetch, doc.docId, level, x, y);
  };
  read(coarsest, 0, 0, 4, 4);
  read(c.level, c.x0 - RING, c.y0 - RING, c.x1 + RING, c.y1 + RING);
}

const AT: CSSProperties = { position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', willChange: 'transform' };

/** One cell of the picture on a canvas of its own: drawn once, then only slid with the others. */
const Cell = memo(function Cell({ plan, level, fi, src, onMissing }: {
  plan: PatchPlan; /** Names all that is in the cell, its document too: another one is another cell. */ id: string; level: number; fi: number; src: PictureSource;
  /** Told (true) while the cell has no pixels to show. */
  onMissing?(missing: boolean): void;
}) {
  const [tick, setTick] = useState(0), ref = useRef<HTMLCanvasElement>(null);
  // Built while rendering: a redaction being moved is in the magnifier in the same frame as on the picture. While pixels
  // are missing the cell shows nothing at all, never those of before a redaction moved.
  const built = useMemo(() => {
    const f = src.fetchRef.current;
    return f ? buildPatch(f, src.doc, plan, fi >= 0 && src.player ? src.player.frame(fi) : null, fi, level) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);
  const wait = built && 'wait' in built ? built.wait : null, p: PatchPixels | null = built && !('wait' in built) ? built : null;
  useEffect(() => {
    if (!wait) return;
    let on = true;
    void wait.then(() => { if (on) setTick((n) => n + 1); });
    return () => { on = false; };
  }, [wait]);
  useLayoutEffect(() => { onMissing?.(!!wait); return () => onMissing?.(false); }, [wait, onMissing]);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !p) return;
    c.width = p.rw; c.height = p.rh;
    c.getContext('2d')?.putImageData(new ImageData(p.px as Uint8ClampedArray<ArrayBuffer>, p.rw, p.rh), 0, 0);
  }, [p]);
  // the canvas has the size of its pixels, so the page keeps no more of them than there are
  return p && <canvas ref={ref} style={{ ...AT, transform: `translate(${p.x}px, ${p.y}px) scale(${p.w / p.rw}, ${p.h / p.rh})` }} />;
}, (a, b) => a.id === b.id && a.src.doc === b.src.doc && a.onMissing === b.onMissing);

/**
 * The picture in a magnifier while things move, in document px: what `PicturePatch` shows, cut in cells of one tile. A move
 * only slides them, and adds those that come into view; the ones around are made ahead, one per frame. Under them, while
 * one has no pixels yet, the whole picture from its coarsest level.
 */
export const LivePicture = memo(function LivePicture({ region, px, src }: {
  /** The part shown (document px), and how many device px one of them takes. */
  region: Rect; px: number; src: PictureSource;
}) {
  const { doc, redactions, layers } = src, fi = useFrameIndex(src.player);
  const c = cellsOf(doc, region, px), kept = useRef({ level: -1, cells: new Set<string>() }), [, more] = useState(0);
  if (kept.current.level !== c.level) kept.current = { level: c.level, cells: new Set() };
  const cells = kept.current.cells;
  // those that are far now go; those in view come at once
  for (const k of cells) {
    const [x, y] = k.split(',').map(Number);
    if (x < c.x0 - RING - 1 || x > c.x1 + RING || y < c.y0 - RING - 1 || y > c.y1 + RING) cells.delete(k);
  }
  for (let y = c.y0; y < c.y1; y++) for (let x = c.x0; x < c.x1; x++) cells.add(`${x},${y}`);
  // the ring around them, one at a time. An animation has none: its next frame draws every cell again
  let next = '';
  if (fi < 0) for (let y = c.y0 - RING; y < c.y1 + RING && !next; y++) for (let x = c.x0 - RING; x < c.x1 + RING && !next; x++) if (!cells.has(`${x},${y}`)) next = `${x},${y}`;
  const nextRef = useRef(next); nextRef.current = next;
  useEffect(() => {
    if (!next) return;
    const raf = requestAnimationFrame(() => { if (nextRef.current) { kept.current.cells.add(nextRef.current); more((n) => n + 1); } });
    return () => cancelAnimationFrame(raf);
  }, [next]);

  const [missing, setMissing] = useState(0), count = useRef(new Map<string, (m: boolean) => void>()), gone = useRef(new Set<string>());
  const tell = (k: string) => {
    let f = count.current.get(k);
    if (!f) count.current.set(k, f = (m) => { if (m) gone.current.add(k); else gone.current.delete(k); setMissing(gone.current.size); });
    return f;
  };
  const planOf = (r: Rect) => patchPlan(doc, r, redactions, layers), some = (p: PatchPlan) => p.r.width >= 1 && p.r.height >= 1;
  const apron = APRON * 2 ** c.level, coarsest = doc.levels.length - 1;
  const whole = planOf({ x: 0, y: 0, width: doc.width, height: doc.height }), wholeId = `${doc.docId}|${whole.mask}`;
  return (
    <>
      {coarsest > c.level && fi < 0 && (
        <div style={{ ...AT, visibility: missing ? undefined : 'hidden' }}><Cell key={wholeId} id={wholeId} plan={whole} level={coarsest} fi={fi} src={src} /></div>
      )}
      {[...cells].map((k) => {
        const [x, y] = k.split(',').map(Number);
        const plan = planOf({ x: x * c.side - apron, y: y * c.side - apron, width: c.side + 2 * apron, height: c.side + 2 * apron });
        if (!some(plan)) return null;
        const id = `${doc.docId}:${c.level}:${k}:${fi}|${plan.mask}`;
        return <Cell key={id} id={id} plan={plan} level={c.level} fi={fi} src={src} onMissing={tell(k)} />;
      })}
    </>
  );
});
