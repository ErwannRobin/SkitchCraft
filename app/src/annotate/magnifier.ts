// Magnifiers: a bubble that shows an area of the picture (the source) enlarged. The bubble is `zoom` times the size of
// the source, around `center`; it shows the picture as it is under the magnifier in the list (redactions applied, the
// annotations before it; never those after it). The exporter follows the same geometry
// (crates/sc-annotate/src/magnifier.rs); both sides are tested on crates/sc-annotate/tests/fixtures/magnifier_geometry.json.
// Pure.
import type { Annotation, Point, Rect } from '../lib/types';
import type { HandleId } from './geometry';

export type Magnifier = Extract<Annotation, { kind: 'magnifier' }>;
export type MagnifierShape = Magnifier['shape'];
export const isMagnifier = (a: Annotation): a is Magnifier => a.kind === 'magnifier';

/** Zoom of a new magnifier, the range the slider offers, and the largest zoom drawn (`limit`; a larger one is drawn as it). */
export const MAGNIFIER_ZOOM = { default: 2, min: 1.5, max: 6, step: 0.5, limit: 16 } as const;
/** Corner radius of a rectangular bubble (and of the mark around its source), as a part of its shorter side. */
const CORNER = 0.12;

/** The zoom a magnifier is drawn with: 1 to the limit (anything that is not a number: the default). */
export const clampZoom = (z: number): number => (Number.isFinite(z) ? Math.min(MAGNIFIER_ZOOM.limit, Math.max(1, z)) : MAGNIFIER_ZOOM.default);
/** Width of the mark around the source and of the line to it, for a bubble border `width` wide. */
export const detailWidth = (width: number): number => Math.max(1, width / 2);

/** A magnifier ready to draw. */
export interface Lens { source: Rect; bubble: Rect; zoom: number; shape: MagnifierShape }

/**
 * The lens of a magnifier, or why there is none: `invalid` (a source, a centre, a zoom or a border width that is not a
 * finite number, or a negative size: a file or a clipboard written by hand) or `empty` (a source without area: nothing
 * to show). Neither is drawn, on screen or by the exporter (`magnifier_lens`).
 *
 * What a file written by hand leaves out is read as the exporter reads it (crates/sc-annotate, `Annotation::Magnifier`;
 * both sides are tested on the `handWritten` cases of the shared fixture): no `zoom` is the default zoom, no `shape` or
 * an unknown one is the round one.
 */
export function lensOf(m: Pick<Magnifier, 'source' | 'center' | 'shape'> & { zoom?: number; stroke?: Magnifier['stroke'] }): Lens | 'invalid' | 'empty' {
  const s: Rect | undefined = m.source, c: Point | undefined = m.center, z = m.zoom === undefined ? MAGNIFIER_ZOOM.default : m.zoom;
  if (!s || !c || ![s.x, s.y, s.width, s.height, c.x, c.y, z].every(Number.isFinite) || s.width < 0 || s.height < 0) return 'invalid';
  if (m.stroke !== undefined && !Number.isFinite(m.stroke?.width)) return 'invalid';
  if (s.width === 0 || s.height === 0) return 'empty';
  const zoom = clampZoom(z), w = s.width * zoom, h = s.height * zoom;
  return { source: s, bubble: { x: c.x - w / 2, y: c.y - h / 2, width: w, height: h }, zoom, shape: m.shape === 'rect' ? 'rect' : 'ellipse' };
}
/** The lens when the magnifier can be drawn, else null. A magnifier needs its border (`stroke`, a colour and a width):
 * one without is not drawn, here or by the exporter. */
export function drawableLens(m: Magnifier): Lens | null {
  const st = m.stroke as Magnifier['stroke'] | undefined | null, k = st?.color as Magnifier['stroke']['color'] | undefined | null;
  const channel = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 255;
  if (!st || !k || !Number.isFinite(st.width) || ![k.r, k.g, k.b, k.a].every(channel)) return null;
  const l = lensOf(m);
  return typeof l === 'string' ? null : l;
}

const centreOf = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** The bubble of a magnifier (a box without area around its centre when it has no lens). */
export function bubbleRect(m: Magnifier): Rect {
  return drawableLens(m)?.bubble ?? { x: m.center.x, y: m.center.y, width: 0, height: 0 };
}

/** The point of the picture shown at the point `p` of the bubble. */
export function sourcePoint(l: Lens, p: Point): Point {
  const cs = centreOf(l.source), cb = centreOf(l.bubble);
  return { x: cs.x + (p.x - cb.x) / l.zoom, y: cs.y + (p.y - cb.y) / l.zoom };
}

/** Corner radius of the outline of `r` (the bubble or the source): 0 for an ellipse. */
export const cornerRadius = (l: Lens, r: Rect): number => (l.shape === 'rect' ? CORNER * Math.min(r.width, r.height) : 0);

/** Where the outline of `r` is met when leaving its centre in the direction (dx, dy), a unit vector. */
function edge(l: Lens, r: Rect, dx: number, dy: number): Point {
  const c = centreOf(r), hw = r.width / 2, hh = r.height / 2;
  let t: number;
  if (l.shape === 'ellipse') t = 1 / Math.hypot(dx / hw, dy / hh);
  else {
    t = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
    // in a corner: the rounded part is met before the straight sides would be
    const radius = cornerRadius(l, r), kx = hw - radius, ky = hh - radius;
    if (Math.abs(t * dx) > kx && Math.abs(t * dy) > ky) {
      const sx = dx < 0 ? -kx : kx, sy = dy < 0 ? -ky : ky, along = dx * sx + dy * sy;
      const disc = along * along - (sx * sx + sy * sy - radius * radius);
      if (disc >= 0) t = along + Math.sqrt(disc);
    }
  }
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/**
 * The line from the outline of the bubble to the mark around the source, along the line through their centres. Null
 * when they touch or overlap along it (or share a centre): there is nothing to join.
 */
export function connectorLine(l: Lens): [Point, Point] | null {
  const cs = centreOf(l.source), cb = centreOf(l.bubble), vx = cs.x - cb.x, vy = cs.y - cb.y, len = Math.hypot(vx, vy);
  if (len < 1e-9) return null;
  const dx = vx / len, dy = vy / len, from = edge(l, l.bubble, dx, dy), to = edge(l, l.source, -dx, -dy);
  return (to.x - from.x) * dx + (to.y - from.y) * dy > 1e-9 ? [from, to] : null;
}

/** What the magnifier covers: the bubble with its border, and the source with its mark (the line lies between them). */
export function magnifierBounds(m: Magnifier): Rect {
  const l = drawableLens(m), w = Number.isFinite(m.stroke?.width) ? Math.max(0, m.stroke.width) : 0;
  if (!l) return { x: m.center?.x ?? 0, y: m.center?.y ?? 0, width: 0, height: 0 };
  const pb = w / 2, ps = w > 0 ? detailWidth(w) / 2 : 0, b = l.bubble, s = l.source;
  const x0 = Math.min(b.x - pb, s.x - ps), y0 = Math.min(b.y - pb, s.y - ps);
  const x1 = Math.max(b.x + b.width + pb, s.x + s.width + ps), y1 = Math.max(b.y + b.height + pb, s.y + s.height + ps);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// ---------------------------------------------------------------- picking and editing

const inShape = (l: Lens, r: Rect, p: Point, tol: number): boolean => {
  const c = centreOf(r), hw = r.width / 2 + tol, hh = r.height / 2 + tol;
  if (hw <= 0 || hh <= 0) return false;
  const dx = Math.abs(p.x - c.x), dy = Math.abs(p.y - c.y);
  if (l.shape === 'ellipse') return (dx / hw) ** 2 + (dy / hh) ** 2 <= 1;
  if (dx > hw || dy > hh) return false;
  const radius = cornerRadius(l, r) + tol, kx = hw - radius, ky = hh - radius;
  return dx <= kx || dy <= ky || Math.hypot(dx - kx, dy - ky) <= radius;
};
const distToSegment = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/** The part of a magnifier a press moves: the bubble, the source, or both (the line that joins them). */
export type MagnifierPart = 'bubble' | 'source' | 'both';

/**
 * The part of the magnifier at `p`, within `tol`: the bubble (anywhere in it), the source (the mark around it only, so
 * what is inside stays free to draw on and to pick) or the line between them (`both`). Null: not on the magnifier.
 */
export function magnifierPartAt(m: Magnifier, p: Point, tol: number): MagnifierPart | null {
  const l = drawableLens(m);
  if (!l) return null;
  if (inShape(l, l.bubble, p, tol)) return 'bubble';
  const w = Math.max(0, m.stroke.width), reach = tol + (w > 0 ? detailWidth(w) / 2 : 0);
  if (inShape(l, l.source, p, reach) && !inShape(l, l.source, p, -reach)) return 'source';
  const line = m.connector === false || w <= 0 ? null : connectorLine(l);
  return line && distToSegment(p, line[0], line[1]) <= reach ? 'both' : null;
}

/** The magnifier with one of its parts moved by (dx, dy): the other one stays where it is. */
export function moveMagnifierPart(m: Magnifier, part: MagnifierPart, dx: number, dy: number): Magnifier {
  const source = part === 'bubble' ? m.source : { ...m.source, x: m.source.x + dx, y: m.source.y + dy };
  const center = part === 'source' ? m.center : { x: m.center.x + dx, y: m.center.y + dy };
  return { ...m, source, center };
}

/** The zoom that brings a corner of the bubble to `p`: the bubble keeps its centre and its shape, the source does not change. */
export function zoomToPoint(m: Magnifier, p: Point): number {
  const hw = m.source.width / 2, hh = m.source.height / 2, l2 = hw * hw + hh * hh;
  if (!(l2 > 0)) return clampZoom(m.zoom);
  // the pointer projected on the diagonal of the bubble: the corner follows it along that line
  const z = (Math.abs(p.x - m.center.x) * hw + Math.abs(p.y - m.center.y) * hh) / l2;
  return clampZoom(z);
}

/** Smallest side of a source, in document px: a smaller one has nothing left to show. */
export const MIN_SOURCE = 1;

/** The magnifier with the handle `h` of its source dragged to `p` (the bubble keeps its centre and its zoom, so its size follows). */
export function resizeSource(m: Magnifier, h: HandleId, p: Point): Magnifier {
  const s = m.source;
  let x0 = s.x, y0 = s.y, x1 = s.x + s.width, y1 = s.y + s.height;
  // a side stops at the opposite one: the source never turns inside out
  if (h.includes('w')) x0 = Math.min(p.x, x1 - MIN_SOURCE); if (h.includes('e')) x1 = Math.max(p.x, x0 + MIN_SOURCE);
  if (h.includes('n')) y0 = Math.min(p.y, y1 - MIN_SOURCE); if (h.includes('s')) y1 = Math.max(p.y, y0 + MIN_SOURCE);
  return { ...m, source: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } };
}

/**
 * Where the bubble of a new magnifier goes: beside its source, `gap` away, on the first side where it fits in the
 * picture (right, left, below, above); when it fits on none, on the side with the most room, kept inside the picture
 * as far as its size allows.
 */
export function placeBubble(source: Rect, zoom: number, picture: { width: number; height: number } | null, gap: number): Point {
  const z = clampZoom(zoom), w = source.width * z, h = source.height * z, c = centreOf(source);
  const sides: Point[] = [
    { x: source.x + source.width + gap + w / 2, y: c.y }, { x: source.x - gap - w / 2, y: c.y },
    { x: c.x, y: source.y + source.height + gap + h / 2 }, { x: c.x, y: source.y - gap - h / 2 },
  ];
  if (!picture) return sides[0];
  // kept inside along the side: only the distance to the source decides whether it fits
  const slide = (v: number, half: number, max: number) => (2 * half >= max ? max / 2 : Math.min(Math.max(v, half), max - half));
  const along = sides.map((p, i) => (i < 2 ? { x: p.x, y: slide(p.y, h / 2, picture.height) } : { x: slide(p.x, w / 2, picture.width), y: p.y }));
  const fits = (p: Point) => p.x - w / 2 >= 0 && p.y - h / 2 >= 0 && p.x + w / 2 <= picture.width && p.y + h / 2 <= picture.height;
  const hit = along.find(fits);
  if (hit) return hit;
  const room = [picture.width - (source.x + source.width), source.x, picture.height - (source.y + source.height), source.y];
  const best = room.indexOf(Math.max(...room));
  return { x: slide(along[best].x, w / 2, picture.width), y: slide(along[best].y, h / 2, picture.height) };
}

/**
 * The range and step of the zoom slider for a magnifier at `zoom` (and the `others` selected with it): 1.5× to 6× in
 * steps of 0.5, widened to every zoom and with a finer step when a corner drag (or a file) gave another value, so the
 * slider shows the real ones.
 */
export function zoomSlider(zoom: number, ...others: number[]): { min: number; max: number; step: number } {
  const { min, max, step } = MAGNIFIER_ZOOM, all = [zoom, ...others], onStep = all.every((z) => Math.abs(z / step - Math.round(z / step)) < 1e-9);
  return { min: Math.min(min, ...all), max: Math.max(max, ...all), step: onStep ? step : 0.05 };
}
/** A zoom as the interface shows it: "2×", "2.5×", "3.25×". */
export const zoomLabel = (zoom: number): string => `${Math.round(zoom * 100) / 100}×`;
/** The zooms of a selection as the interface shows them: the one they share, or from the smallest to the largest
 * ("2× – 4×") when they differ. */
export function zoomsLabel(zooms: number[]): string {
  const lo = Math.min(...zooms), hi = Math.max(...zooms);
  return lo === hi ? zoomLabel(lo) : `${zoomLabel(lo)} – ${zoomLabel(hi)}`;
}

/** `list` with `patch` on the magnifiers of `ids`. The same list when nothing changes. */
export function restyleMagnifiers(list: Annotation[], ids: ReadonlySet<string>, patch: { shape?: MagnifierShape; zoom?: number; connector?: boolean; pixelated?: boolean }): Annotation[] {
  let changed = false;
  const out = list.map((a) => {
    if (!isMagnifier(a) || !ids.has(a.id)) return a;
    const next: Magnifier = { ...a, shape: patch.shape ?? a.shape, zoom: patch.zoom === undefined ? a.zoom : clampZoom(patch.zoom) };
    // absent means the default (a line, smoothed pixels): the field is only written when it says otherwise
    if (patch.connector !== undefined) { if (patch.connector) delete next.connector; else next.connector = false; }
    if (patch.pixelated !== undefined) { if (patch.pixelated) next.pixelated = true; else delete next.pixelated; }
    if (next.shape === a.shape && next.zoom === a.zoom && (next.connector ?? true) === (a.connector ?? true) && !!next.pixelated === !!a.pixelated) return a;
    changed = true;
    return next;
  });
  return changed ? out : list;
}
