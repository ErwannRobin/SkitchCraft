// Selection frames, transform handles and the geometry of dragging them (pure; no React).
import type { Annotation, Point, Rect } from '../lib/types';
import {
  annotationBounds, arrowPoint, roundedCornerRadius, bodyBox, boundsOfPoints, handlePoint, hasRectBounds, isRotatable, pivotOf, rectCenter, rectsIntersect, resizeRect, rotatePoint,
  rotationOf, triangleFrom, trianglePoints, type HandleId, type Measure,
} from './geometry';
import { isLinkNote } from '../viewer/pdfLinks';
import { normDeg, rotateAnnotation, scaleAnnotation, withApex, withRotation } from './transform';

/** A rectangle drawn in its own frame: `box` rotated by `rotation` degrees around `pivot`. */
export interface Frame { box: Rect; pivot: Point; rotation: number }

export type HandleKind =
  | { k: 'resize'; h: HandleId }
  | { k: 'scale'; h: 'nw' | 'ne' | 'se' | 'sw' }
  | { k: 'rotate' }
  | { k: 'end'; which: 'start' | 'end' }
  /** The bend point an arrow has (or gets); `second`: the other one of an arrow with two bends. */
  | { k: 'bend'; second?: true }
  /** The top corner of a triangle. */
  | { k: 'top' };
export interface HandleDef { kind: HandleKind; at: Point; cursor: string; round: boolean }

/** Distance of the rotate handle above the top edge, in screen px. */
export const ROTATE_OFFSET = 24;
/** Hit tolerance around a handle, in screen px. */
export const HANDLE_TOLERANCE = 6;
export const SQUARE_HANDLE = 8;
export const ROUND_HANDLE = 10;
/** A resize handle closer than this to the top corner of a triangle, in screen px, gives way to the handle of that corner. */
const TOP_CLEARANCE = 12;


export const framePoint = (f: Frame, local: Point): Point => rotatePoint(local, f.pivot, f.rotation);
export const frameCenter = (f: Frame): Point => framePoint(f, rectCenter(f.box));

/** The frame handles attach to; null for no selection and for a single arrow (which has point handles instead). */
export function selectionFrame(sel: Annotation[], measure: Measure): Frame | null {
  if (sel.length === 0) return null;
  if (sel.length === 1) {
    const a = sel[0];
    if (a.kind === 'arrow') return null;
    if (hasRectBounds(a)) return { box: a.bounds, pivot: rectCenter(a.bounds), rotation: rotationOf(a) };
    const box = bodyBox(a, measure);
    return { box, pivot: isRotatable(a) ? pivotOf(a) ?? rectCenter(box) : rectCenter(box), rotation: rotationOf(a) };
  }
  const box = boundsOfPoints(sel.flatMap((a) => { const b = annotationBounds(a, measure); return [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }]; }));
  return { box, pivot: rectCenter(box), rotation: 0 };
}

/** Center the selection rotates and scales around. */
export function selectionCenter(sel: Annotation[], measure: Measure): Point {
  const f = selectionFrame(sel, measure);
  if (f) return frameCenter(f);
  return sel.length ? rectCenter(annotationBounds(sel[0], measure)) : { x: 0, y: 0 };
}

const DIRS: Record<HandleId, [number, number]> = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
/** Resize cursor for a handle direction in a frame rotated by `rotation`. */
export function resizeCursor(h: HandleId, rotation: number): string {
  const [dx, dy] = DIRS[h];
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI + rotation;
  return CURSORS[((Math.round((((ang % 180) + 180) % 180) / 45)) % 4)];
}

/** All handles of a selection at the given zoom (`scale` = screen px per document px). */
export function selectionHandles(sel: Annotation[], scale: number, measure: Measure): HandleDef[] {
  if (sel.length === 0) return [];
  if (sel.length === 1 && sel[0].kind === 'arrow') {
    const a = sel[0];
    return [
      { kind: { k: 'end', which: 'start' }, at: a.start, cursor: 'move', round: true },
      { kind: { k: 'end', which: 'end' }, at: a.end, cursor: 'move', round: true },
      { kind: { k: 'bend' }, at: a.via ?? arrowPoint(a.start, a.end, null, 0.5), cursor: 'grab', round: true },
      ...(a.via && a.via2 ? [{ kind: { k: 'bend', second: true }, at: a.via2, cursor: 'grab', round: true } as const] : []),
    ];
  }
  const f = selectionFrame(sel, measure);
  if (!f) return [];
  const out: HandleDef[] = [];
  const boxed = sel.length === 1 && hasRectBounds(sel[0]);
  if (boxed) {
    const a = sel[0], top = a.kind === 'triangle' ? framePoint(f, trianglePoints(a.bounds, a.apex)[0]) : null;
    const covered = (p: Point) => !!top && Math.hypot(p.x - top.x, p.y - top.y) * scale < TOP_CLEARANCE;
    for (const h of Object.keys(DIRS) as HandleId[]) if (!covered(framePoint(f, handlePoint(f.box, h)))) out.push({ kind: { k: 'resize', h }, at: framePoint(f, handlePoint(f.box, h)), cursor: resizeCursor(h, f.rotation), round: false });
    if (top) out.push({ kind: { k: 'top' }, at: top, cursor: 'move', round: true });
  } else {
    for (const h of ['nw', 'ne', 'se', 'sw'] as const) out.push({ kind: { k: 'scale', h }, at: framePoint(f, handlePoint(f.box, h)), cursor: resizeCursor(h, f.rotation), round: false });
  }
  if (!(sel.length === 1 && sel[0].kind === 'redaction')) {
    out.push({ kind: { k: 'rotate' }, at: framePoint(f, { x: f.box.x + f.box.width / 2, y: f.box.y - ROTATE_OFFSET / scale }), cursor: 'grab', round: true });
  }
  return out;
}

/** Nearest handle within its size + tolerance of p (document px). */
export function hitSelectionHandle(handles: HandleDef[], p: Point, scale: number): HandleDef | null {
  let best: HandleDef | null = null, bestD = Infinity;
  for (const h of handles) {
    const d = Math.hypot(h.at.x - p.x, h.at.y - p.y), reach = ((h.round ? ROUND_HANDLE : SQUARE_HANDLE) / 2 + HANDLE_TOLERANCE) / scale;
    if (d <= reach && d < bestD) { best = h; bestD = d; }
  }
  return best;
}

/** Annotations whose axis-aligned bounds intersect the marquee. */
export function marqueeIds(list: Annotation[], marquee: Rect, measure: Measure): string[] {
  return list.filter((a) => !isLinkNote(a) && rectsIntersect(annotationBounds(a, measure), marquee)).map((a) => a.id);
}

/** Moves one end of an arrow, keeping its bends at the same place relative to the chord. */
export function moveArrowEnd(a: Extract<Annotation, { kind: 'arrow' }>, which: 'start' | 'end', p: Point): Annotation {
  const { start, end } = a;
  const moved = { ...a, [which]: p };
  if (!a.via) return moved;
  const ux = end.x - start.x, uy = end.y - start.y, l2 = ux * ux + uy * uy;
  if (l2 < 1e-12) return moved;
  const s = which === 'start' ? p : start, e = which === 'end' ? p : end;
  const nx = e.x - s.x, ny = e.y - s.y;
  const carry = (v: Point): Point => {
    const vx = v.x - start.x, vy = v.y - start.y;
    const al = (vx * ux + vy * uy) / l2, be = (vx * -uy + vy * ux) / l2;
    return { x: s.x + al * nx + be * -ny, y: s.y + al * ny + be * nx };
  };
  return { ...moved, via: carry(a.via), ...(a.via2 ? { via2: carry(a.via2) } : {}) };
}

const snap15 = (d: number) => Math.round(d / 15) * 15;

/** Angles (degrees) a straight line snaps to with ⇧: every multiple of 30° and of 45° (0, 30, 45, 60, 90, 120, 135, 150, 180…). */
const LINE_SNAP_DEG = [0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330];
/** `p` moved onto the nearest snap angle seen from `from` (⇧ while drawing or dragging an end of a line or arrow); the length follows the pointer. */
/** Width ÷ height ratios a box snaps to with ⇧: square, then the common photo and screen ratios, both ways. */
const BOX_SNAP_RATIOS = [1, 4 / 3, 3 / 2, 16 / 9, 2].flatMap((r) => (r === 1 ? [1] : [r, 1 / r]));
/** `p` moved so the box from `from` to `p` takes the nearest snap ratio (⇧ while drawing a rectangle or ellipse); the box grows to reach the pointer. */
export function snapBoxRatio(from: Point, p: Point): Point {
  const w = Math.abs(p.x - from.x), h = Math.abs(p.y - from.y);
  if (w < 1e-9 && h < 1e-9) return p;
  const cur = Math.log(Math.max(w, 1e-9) / Math.max(h, 1e-9));
  let r = 1, gap = Infinity;
  for (const c of BOX_SNAP_RATIOS) { const g = Math.abs(Math.log(c) - cur); if (g < gap) { gap = g; r = c; } }
  const [nw, nh] = w / h > r ? [w, w / r] : [h * r, h];
  return { x: from.x + (p.x < from.x ? -nw : nw), y: from.y + (p.y < from.y ? -nh : nh) };
}

export function snapLineAngle(from: Point, p: Point): Point {
  const dx = p.x - from.x, dy = p.y - from.y;
  if (Math.hypot(dx, dy) < 1e-9) return p;
  const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  let best = 0, gap = Infinity;
  for (const a of [...LINE_SNAP_DEG, 360]) { const g = Math.abs(deg - a); if (g < gap) { gap = g; best = a; } }
  const r = (best * Math.PI) / 180, ux = Math.cos(r), uy = Math.sin(r);
  const len = dx * ux + dy * uy; // projection: the end stays under the pointer's distance along the snapped direction
  // exact zeros on the axes, so a snapped horizontal or vertical line is truly flat
  const sx = Math.abs(ux) < 1e-12 ? 0 : ux, sy = Math.abs(uy) < 1e-12 ? 0 : uy;
  return { x: from.x + sx * len, y: from.y + sy * len };
}
const angleOf = (c: Point, p: Point) => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;
const OPPOSITE: Record<HandleId, HandleId> = { nw: 'se', n: 's', ne: 'sw', e: 'w', se: 'nw', s: 'n', sw: 'ne', w: 'e' };

/** What a handle drag needs besides the pointer: the state when the drag began. */
export interface HandleDrag {
  base: Annotation[]; ids: ReadonlySet<string>; frame: Frame | null; center: Point; start: Point; shift: boolean;
  /** ⌥ held: a corner scales about the center instead of the opposite corner. */
  alt?: boolean;
}

/** The point a corner scale keeps fixed: the opposite corner of the frame, or the center with ⌥ (or without a frame). */
export function scaleAnchor(h: 'nw' | 'ne' | 'se' | 'sw', d: HandleDrag): Point {
  return d.alt || !d.frame ? d.center : framePoint(d.frame, handlePoint(d.frame.box, OPPOSITE[h]));
}

/** Scale factor of a corner dragged from `start` to `p` about `anchor`: the pointer projected on the anchor-to-corner
 *  line, so the corner follows the pointer along the diagonal. Null when the corner sits on the anchor. */
export function scaleFactor(anchor: Point, start: Point, p: Point): number | null {
  const vx = start.x - anchor.x, vy = start.y - anchor.y, l2 = vx * vx + vy * vy;
  if (l2 < 1e-18) return null;
  return ((p.x - anchor.x) * vx + (p.y - anchor.y) * vy) / l2;
}

function resizeBox(a: Annotation, d: HandleDrag, h: HandleId, p: Point): Annotation {
  const f = d.frame;
  if (!f || !hasRectBounds(a)) return a;
  let local = rotatePoint(p, f.pivot, -f.rotation);
  // a picture keeps its proportions by default (Shift frees it); every other box is free (Shift keeps the proportions)
  const keepRatio = a.kind === 'image' ? !d.shift : d.shift;
  if (keepRatio && h.length === 2 && f.box.width > 0 && f.box.height > 0) {
    const o = handlePoint(f.box, OPPOSITE[h]);
    let dx = local.x - o.x, dy = local.y - o.y;
    if (Math.abs(dx) / f.box.width >= Math.abs(dy) / f.box.height) dy = (dy < 0 ? -1 : 1) * Math.abs(dx) * (f.box.height / f.box.width);
    else dx = (dx < 0 ? -1 : 1) * Math.abs(dy) * (f.box.width / f.box.height);
    local = { x: o.x + dx, y: o.y + dy };
  }
  const nb = resizeRect(f.box, h, local);
  const c = rotatePoint(rectCenter(nb), f.pivot, f.rotation);
  const bounds = { x: c.x - nb.width / 2, y: c.y - nb.height / 2, width: nb.width, height: nb.height };
  // a rounded rectangle keeps corners in proportion with its new size
  if (a.kind === 'rect' && a.cornerRadius > 0) return { ...a, bounds, cornerRadius: roundedCornerRadius(nb.width, nb.height, a.stroke?.width ?? 0) };
  return { ...a, bounds };
}

/** Where the top corner of a triangle goes for the pointer `p`: there, or with ⇧ at the height it had, so it only slides along the base. */
export function topCornerAt(f: Frame, p: Point, shift: boolean): Point {
  return shift ? framePoint(f, { x: rotatePoint(p, f.pivot, -f.rotation).x, y: f.box.y }) : p;
}

/** Moves the top corner of a triangle, the two others staying in place. Past an end of the base, the longest side becomes the base. */
export function moveTopCorner(a: Extract<Annotation, { kind: 'triangle' }>, p: Point): Annotation {
  const c = rectCenter(a.bounds), [, r, l] = trianglePoints(a.bounds, a.apex).map((q) => rotatePoint(q, c, rotationOf(a)));
  const { bounds, rotation, apex } = triangleFrom(p, l, r);
  return withApex(withRotation({ ...a, bounds }, normDeg(rotation)), apex);
}

/** The annotation list after dragging `kind` to p, computed from the drag's base list (no drift). */
export function applyHandleDrag(kind: HandleKind, d: HandleDrag, p: Point): Annotation[] {
  const sel = (fn: (a: Annotation) => Annotation) => d.base.map((a) => (d.ids.has(a.id) ? fn(a) : a));
  switch (kind.k) {
    case 'resize': return sel((a) => resizeBox(a, d, kind.h, p));
    case 'scale': {
      const anchor = scaleAnchor(kind.h, d), f = scaleFactor(anchor, d.start, p);
      if (f == null) return d.base;
      const k = Math.min(Math.max(f, 0.02), 50);
      return sel((a) => scaleAnnotation(a, k, anchor));
    }
    case 'rotate': {
      let delta = angleOf(d.center, p) - angleOf(d.center, d.start);
      if (d.shift) {
        const only = d.base.filter((a) => d.ids.has(a.id));
        const r0 = only.length === 1 ? rotationOf(only[0]) : 0;
        delta = snap15(r0 + delta) - r0;
      }
      return sel((a) => rotateAnnotation(a, delta, d.center));
    }
    case 'end': return sel((a) => (a.kind === 'arrow' ? moveArrowEnd(a, kind.which, d.shift ? snapLineAngle(kind.which === 'start' ? a.end : a.start, p) : p) : a));
    case 'bend': return sel((a) => (a.kind === 'arrow' ? { ...a, [kind.second ? 'via2' : 'via']: p } : a));
    case 'top': return sel((a) => (a.kind === 'triangle' && d.frame ? moveTopCorner(a, topCornerAt(d.frame, p, d.shift)) : a));
  }
}
