// Snapping of dragged and resized elements to the others nearby (advanced mode; pure, no React).
// Texts, rectangles, ellipses, triangles, step numbers, stamps and emoji snap to one another, whatever their kind: the edges and
// centers of the moving box line up with those of the others, and guide lines show what lined up. Any element or
// selection also snaps its center or edges to the center lines of the picture. The points of the Measure tool snap to
// every kind of element.
import type { Annotation, AnnotationKind, Point, Rect } from '../lib/types';
import { annotationBounds, boundsOfPoints, frameBox, rotationOf, type HandleId, type Measure } from './geometry';

/** How close (screen px) an edge or center must come to another one to snap to it. */
export const SNAP_TOLERANCE_PX = 6;

/** The kinds that snap, and that others snap to. */
const SNAPPABLE = new Set<AnnotationKind>(['text', 'rect', 'ellipse', 'triangle', 'marker', 'stamp', 'emoji']);
const snappable = (a: Annotation) => SNAPPABLE.has(a.kind) && !rotationOf(a);

/** A guide line, in document px: `axis` 'x' is the vertical line x = `at` from y = `from` to `to`; 'y' the horizontal one. */
export interface SnapGuide { axis: 'x' | 'y'; at: number; from: number; to: number }

/** Something to snap to: the edges and center of `box`, or with `only` its lines on that axis alone. */
export interface SnapTarget { box: Rect; only?: 'x' | 'y' }

/** The center lines of the picture (`picture`: the visible area, the crop when there is one), as two targets. */
export function pictureCenter(picture: Rect): SnapTarget[] {
  const cx = picture.x + picture.width / 2, cy = picture.y + picture.height / 2;
  return [
    { box: { x: cx, y: picture.y, width: 0, height: picture.height }, only: 'x' },
    { box: { x: picture.x, y: cy, width: picture.width, height: 0 }, only: 'y' },
  ];
}

/** What the moving elements can snap to: the center lines of the picture, and, when only texts, shapes, step numbers,
 * stamps and emoji move, none of them rotated, the unrotated ones of those that do not move. */
export function snapTargets(list: Annotation[], moving: ReadonlySet<string>, measure: Measure, picture: Rect | null): SnapTarget[] {
  const mv = list.filter((a) => moving.has(a.id));
  if (!mv.length) return [];
  const center = picture ? pictureCenter(picture) : [];
  if (!mv.every(snappable)) return center;
  return [...list.filter((a) => !moving.has(a.id) && snappable(a)).map((a) => ({ box: frameBox(a, measure) })), ...center];
}

/** What a measured point can snap to: every unrotated element, whatever its kind (an arrow by its two ends and their
 * middle), and the center lines of the picture. */
export function pointTargets(list: Annotation[], measure: Measure, picture: Rect | null): SnapTarget[] {
  const box = (a: Annotation): Rect => (a.kind === 'arrow' ? boundsOfPoints([a.start, a.end]) : frameBox(a, measure));
  return [...list.filter((a) => !rotationOf(a)).map((a) => ({ box: box(a) })), ...(picture ? pictureCenter(picture) : [])];
}

/** The box around the moving elements (the upright bounds of a rotated one), or null when there are none. */
export function movingBox(list: Annotation[], moving: ReadonlySet<string>, measure: Measure): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const a of list) {
    if (!moving.has(a.id)) continue;
    const b = rotationOf(a) ? annotationBounds(a, measure) : frameBox(a, measure);
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
  }
  return x0 === Infinity ? null : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

const xs = (r: Rect) => [r.x, r.x + r.width / 2, r.x + r.width];
const ys = (r: Rect) => [r.y, r.y + r.height / 2, r.y + r.height];
const linesOf = (r: Rect, axis: 'x' | 'y') => (axis === 'x' ? xs(r) : ys(r));
const targetLines = (t: SnapTarget, axis: 'x' | 'y') => (t.only && t.only !== axis ? [] : linesOf(t.box, axis));
const allLines = (ts: SnapTarget[], axis: 'x' | 'y') => ts.flatMap((t) => targetLines(t, axis));

/** The shift (smallest in size, within `tol`) that puts one of `own` onto one of `others`; 0 when none is close. */
function nearestShift(own: number[], others: number[], tol: number): number {
  let best = 0, gap = Infinity;
  for (const o of own) for (const t of others) { const d = t - o; if (Math.abs(d) <= tol && Math.abs(d) < gap) { gap = Math.abs(d); best = d; } }
  return best;
}

/** Equal up to rounding (a snapped edge lands on its target, give or take the float error of the arithmetic). */
const same = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a));

/** Guides for every edge or center of `box` that lines up with one of `targets`, spanning the boxes that line up. */
export function snapGuides(box: Rect, targets: SnapTarget[]): SnapGuide[] {
  const out: SnapGuide[] = [];
  for (const axis of ['x', 'y'] as const) {
    const lines = linesOf(box, axis);
    for (const at of lines) {
      let from = Infinity, to = -Infinity;
      for (const t of targets) {
        if (!targetLines(t, axis).some((l) => same(l, at))) continue;
        // a vertical guide spans the boxes vertically, a horizontal one horizontally
        const b = t.box, [a0, a1] = axis === 'x' ? [b.y, b.y + b.height] : [b.x, b.x + b.width];
        from = Math.min(from, a0); to = Math.max(to, a1);
      }
      if (from === Infinity) continue;
      const [b0, b1] = axis === 'x' ? [box.y, box.y + box.height] : [box.x, box.x + box.width];
      out.push({ axis, at, from: Math.min(from, b0), to: Math.max(to, b1) });
    }
  }
  return out;
}

const shifted = (r: Rect, dx: number, dy: number): Rect => ({ ...r, x: r.x + dx, y: r.y + dy });

/** A move of `box` by (dx, dy), changed so its edges or center line up with the targets when they come within `tol`. */
export function snapMove(box: Rect, dx: number, dy: number, targets: SnapTarget[], tol: number): { dx: number; dy: number; guides: SnapGuide[] } {
  if (!targets.length) return { dx, dy, guides: [] };
  const moved = shifted(box, dx, dy);
  const sx = nearestShift(xs(moved), allLines(targets, 'x'), tol), sy = nearestShift(ys(moved), allLines(targets, 'y'), tol);
  const ndx = dx + sx, ndy = dy + sy;
  return { dx: ndx, dy: ndy, guides: snapGuides(shifted(box, ndx, ndy), targets) };
}

/** The pointer `p` dragging handle `h` of the unrotated `box`, moved so the edges it drags line up with the targets
 * (edges or centers) when they come within `tol`. */
export function snapResize(box: Rect, h: HandleId, p: Point, targets: SnapTarget[], tol: number): { p: Point; guides: SnapGuide[] } {
  if (!targets.length) return { p, guides: [] };
  const q = { ...p };
  if (h.includes('w') || h.includes('e')) q.x += nearestShift([p.x], allLines(targets, 'x'), tol);
  if (h.includes('n') || h.includes('s')) q.y += nearestShift([p.y], allLines(targets, 'y'), tol);
  let x0 = box.x, y0 = box.y, x1 = box.x + box.width, y1 = box.y + box.height;
  if (h.includes('w')) x0 = q.x; if (h.includes('e')) x1 = q.x;
  if (h.includes('n')) y0 = q.y; if (h.includes('s')) y1 = q.y;
  const nb = { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
  // only the dragged edges get guides: the others did not move
  const dragged = (g: SnapGuide) => (g.axis === 'x' ? same(g.at, q.x) && (h.includes('w') || h.includes('e'))
    : same(g.at, q.y) && (h.includes('n') || h.includes('s')));
  return { p: q, guides: snapGuides(nb, targets).filter(dragged) };
}

/** The point `p`, moved onto the edges and center lines of the targets that come within `tol`; with `only`, along that
 * axis alone. The guides are those of the lines it snapped to. */
export function snapPoint(p: Point, targets: SnapTarget[], tol: number, only?: 'x' | 'y'): { p: Point; guides: SnapGuide[] } {
  const q = { ...p }, guides: SnapGuide[] = [];
  for (const axis of ['x', 'y'] as const) if (!only || only === axis) q[axis] += nearestShift([p[axis]], allLines(targets, axis), tol);
  for (const g of snapGuides({ ...q, width: 0, height: 0 }, targets)) {
    // a point has one line per axis, not two edges and a center
    if ((!only || only === g.axis) && !guides.some((o) => o.axis === g.axis)) guides.push(g);
  }
  return { p: q, guides };
}

/** `box` scaled by `k` around `c`. */
export const scaleBox = (box: Rect, c: Point, k: number): Rect => ({
  x: c.x + (box.x - c.x) * k, y: c.y + (box.y - c.y) * k, width: box.width * k, height: box.height * k,
});

/** A scale `k` of the unrotated `box` around `c`, changed so one of its edges lines up with the targets (edges or
 * centers) when it comes within `tol`. */
export function snapScale(box: Rect, c: Point, k: number, targets: SnapTarget[], tol: number): { k: number; guides: SnapGuide[] } {
  if (!targets.length) return { k, guides: [] };
  const cur = scaleBox(box, c, k);
  let best = k, gap = Infinity;
  const tx = allLines(targets, 'x'), ty = allLines(targets, 'y');
  // [edge at k = 1, edge at k, center on that axis, target lines on that axis]
  const edges: [number, number, number, number[]][] = [
    [box.x, cur.x, c.x, tx], [box.x + box.width, cur.x + cur.width, c.x, tx],
    [box.y, cur.y, c.y, ty], [box.y + box.height, cur.y + cur.height, c.y, ty],
  ];
  for (const [e0, ek, c0, lines] of edges) {
    if (Math.abs(e0 - c0) < 1e-9) continue; // an edge on the center does not move
    for (const t of lines) {
      const d = Math.abs(t - ek), nk = (t - c0) / (e0 - c0);
      if (d <= tol && d < gap && nk > 0) { gap = d; best = nk; }
    }
  }
  return { k: best, guides: best === k ? [] : snapGuides(scaleBox(box, c, best), targets) };
}
