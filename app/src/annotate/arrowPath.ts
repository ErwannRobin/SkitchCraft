// Turns the path the pointer drew with the arrow tool into a clean arrow: straight, one bend or two bends. Pure.
import type { Point } from '../lib/types';

export type BendCount = 0 | 1 | 2;
/** The bend points of a new arrow (`via` and `via2` of the model); none = straight. */
export interface ArrowBends { via?: Point; via2?: Point }
export const bendCount = (b: ArrowBends): BendCount => (b.via2 ? 2 : b.via ? 1 : 0);

/**
 * How far a path must bow to bend the arrow. `ratio` is the height of the bow over the distance from start to end, `px` the
 * same height in screen px (so a short arrow is not bent by a shaky hand). Neither depends on the zoom or on the
 * picture's size. Every limit is lower for a shape already shown (`keep`), so the preview does not flicker.
 */
export const BEND_LIMITS = {
  /** One bend: the height of the arc. */
  one: { ratio: 0.11, keep: 0.085, px: 8, keepPx: 6 },
  /** Two bends: the height of each of the two bows. */
  two: { ratio: 0.1, keep: 0.075, px: 8, keepPx: 6 },
  /** Two bends: the smaller bow over the larger one; under it the path is one curve with a hook, not an S. */
  balance: { ratio: 0.35, keep: 0.25 },
} as const;

const SAMPLES = 64;

/** `path` as SAMPLES + 1 points evenly spaced along it, lightly smoothed; the ends stay in place. Null when it has no length. */
function resample(path: readonly Point[]): Point[] | null {
  const len = [0];
  for (let i = 1; i < path.length; i++) len.push(len[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const total = len[len.length - 1];
  if (!(total > 0) || !Number.isFinite(total)) return null;
  const pts: Point[] = [];
  for (let k = 0, i = 1; k <= SAMPLES; k++) {
    const s = (k / SAMPLES) * total;
    while (i < path.length - 1 && len[i] < s) i++;
    const seg = len[i] - len[i - 1], f = seg > 0 ? Math.min((s - len[i - 1]) / seg, 1) : 0;
    pts.push({ x: path[i - 1].x + f * (path[i].x - path[i - 1].x), y: path[i - 1].y + f * (path[i].y - path[i - 1].y) });
  }
  return pts.map((p, k) => {
    const r = Math.min(2, k, SAMPLES - k);
    if (r === 0) return p;
    let x = 0, y = 0;
    for (let j = k - r; j <= k + r; j++) { x += pts[j].x; y += pts[j].y; }
    return { x: x / (2 * r + 1), y: y / (2 * r + 1) };
  });
}

/** Height of the circular arc over a chord `c` that encloses `area` with it, at most `max`. */
function arcHeight(c: number, area: number, max: number): number {
  const enclosed = (s: number) => { const r = (c * c / 4 + s * s) / (2 * s), th = 4 * Math.atan2(2 * s, c); return (r * r * (th - Math.sin(th))) / 2; };
  if (!(max > 0) || enclosed(max) <= area) return Math.max(max, 0);
  let lo = 0, hi = max;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (enclosed(m) < area) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

/**
 * The bends of the arrow that follows `path` (document px, from the press to the pointer): the closest of a straight
 * arrow, one arc, and a two-bend curve. `scale`: screen px per document px. `shown`: the bends of the arrow drawn so far.
 *
 * One bend keeps the area between the path and the straight line, not its farthest point: a start in the wrong
 * direction or a hook at the end weighs little. Two bends are for a path with a clear bow on each side of that line.
 */
export function arrowBends(path: readonly Point[], scale: number, shown: BendCount = 0): ArrowBends {
  if (path.length < 3) return {};
  const start = path[0], end = path[path.length - 1];
  const c = Math.hypot(end.x - start.x, end.y - start.y);
  const pts = c > 0 ? resample(path) : null;
  if (!pts) return {};
  const ux = (end.x - start.x) / c, uy = (end.y - start.y) / c;
  /** Distance to the straight line, signed by side. */
  const d = pts.map((p) => (p.y - start.y) * ux - (p.x - start.x) * uy);
  const along = pts.map((p) => (p.x - start.x) * ux + (p.y - start.y) * uy);
  /** Signed area between the line and the path up to each sample. */
  const area = [0];
  for (let k = 1; k <= SAMPLES; k++) area.push(area[k - 1] + ((d[k] + d[k - 1]) / 2) * (along[k] - along[k - 1]));
  const total = area[SAMPLES];
  const tall = (h: number, limit: { ratio: number; keep: number; px: number; keepPx: number }, keep: boolean) =>
    h >= (keep ? limit.keep : limit.ratio) * c && h * scale >= (keep ? limit.keepPx : limit.px);

  // two bends: cut the path where the areas on each side are the largest and of opposite signs
  let cut = 0, best = 0;
  for (let k = 1; k < SAMPLES; k++) {
    const a = area[k], b = total - area[k];
    if (a * b < 0 && Math.abs(a) + Math.abs(b) > best) { best = Math.abs(a) + Math.abs(b); cut = k; }
  }
  if (cut) {
    const side = Math.sign(area[cut]), keep = shown === 2;
    const h1 = Math.max(...d.slice(0, cut + 1).map((v) => v * side)), h2 = Math.max(...d.slice(cut).map((v) => -v * side));
    const low = Math.min(h1, h2), high = Math.max(h1, h2);
    if (tall(low, BEND_LIMITS.two, keep) && low >= high * (keep ? BEND_LIMITS.balance.keep : BEND_LIMITS.balance.ratio)) {
      // the middle of the top of each bow: steadier than its farthest point
      const top = (from: number, to: number, sg: number, h: number): Point => {
        let sum = 0, n = 0;
        for (let k = from; k <= to; k++) if (d[k] * sg >= 0.9 * h) { sum += k; n++; }
        const at = sum / n, i = Math.min(Math.floor(at), SAMPLES - 1), f = at - i;
        return { x: pts[i].x + f * (pts[i + 1].x - pts[i].x), y: pts[i].y + f * (pts[i + 1].y - pts[i].y) };
      };
      return { via: top(0, cut, side, h1), via2: top(cut, SAMPLES, -side, h2) };
    }
  }

  const sg = Math.sign(total);
  const h = arcHeight(c, Math.abs(total), Math.max(...d.map((v) => v * sg)));
  if (!tall(h, BEND_LIMITS.one, shown > 0)) return {};
  return { via: { x: (start.x + end.x) / 2 - uy * h * sg, y: (start.y + end.y) / 2 + ux * h * sg } };
}
