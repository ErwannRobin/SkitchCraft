// Magnifiers: rectangles and ellipses with a `magnify` zoom. The shape shows what is behind it (the picture with its
// redactions, and the annotations before it in the list; never those after it) enlarged about its own center. The exporter
// follows the same geometry (crates/sc-annotate/src/magnifier.rs); both sides are tested on
// crates/sc-annotate/tests/fixtures/magnifier_geometry.json. Pure.
import type { Annotation, Point, Rect } from '../lib/types';

export type Magnifier = Extract<Annotation, { kind: 'rect' | 'ellipse' }> & { magnify: number };
export const isMagnifier = (a: Annotation): a is Magnifier => (a.kind === 'rect' || a.kind === 'ellipse') && a.magnify != null;

/** Zoom of a new magnifier, the range the slider offers, and the largest zoom drawn (`limit`; a larger one is drawn as it). */
export const MAGNIFIER_ZOOM = { default: 2, min: 1.5, max: 6, step: 0.5, limit: 16 } as const;

/** The zoom a magnifier is drawn with: 1 to the limit (anything that is not a number: the default). */
export const clampZoom = (z: number): number => (Number.isFinite(z) ? Math.min(MAGNIFIER_ZOOM.limit, Math.max(1, z)) : MAGNIFIER_ZOOM.default);

/** The look of a magnifier: the light on its glass and the shadow it casts (annotate/glass.ts). */
export interface MagnifierLook { glass: boolean; shadow: boolean }
/** `a` with the parts of `look` that are given; an absent field in the document is off. */
export function withLook<T extends Magnifier>(a: T, look: Partial<MagnifierLook>): T {
  const { glass = !!a.glass, shadow = !!a.castShadow } = look, { glass: _, castShadow: __, ...rest } = a;
  return { ...rest, ...(glass ? { glass } : {}), ...(shadow ? { castShadow: shadow } : {}) } as T;
}

export interface Lens {
  /** Center of the shape: the point that stays in place. */
  center: Point;
  zoom: number;
  /** The box around the shape as it is turned. */
  area: Rect;
  /** The part of the picture it shows: `area` made `zoom` times smaller about the center. */
  source: Rect;
}

/** The lens of a magnifier, or null when there is nothing to enlarge or it cannot be drawn: an empty or negative size, or
 * a value that is not a number (a file or a clipboard written by hand). The exporter has the same rule (`magnifier_lens`). */
export function lensOf(a: { bounds: Rect; rotation?: number; magnify?: number }): Lens | null {
  const b: Rect | undefined = a.bounds, rot = a.rotation ?? 0;
  if (!b || a.magnify === undefined || ![b.x, b.y, b.width, b.height, rot, a.magnify].every(Number.isFinite) || b.width <= 0 || b.height <= 0) return null;
  const zoom = clampZoom(a.magnify), center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const t = (rot * Math.PI) / 180, sin = Math.abs(Math.sin(t)), cos = Math.abs(Math.cos(t));
  const w = b.width * cos + b.height * sin, h = b.width * sin + b.height * cos;
  const around = (rw: number, rh: number): Rect => ({ x: center.x - rw / 2, y: center.y - rh / 2, width: rw, height: rh });
  return { center, zoom, area: around(w, h), source: around(w / zoom, h / zoom) };
}

/** The point of the picture shown at the point `p` of the shape. The picture stays upright in a turned shape. */
export const sourcePoint = (l: Lens, p: Point): Point => ({ x: l.center.x + (p.x - l.center.x) / l.zoom, y: l.center.y + (p.y - l.center.y) / l.zoom });

/**
 * The range and step of the zoom slider for magnifiers at `zooms`: 1.5× to 6× in steps of 0.5, widened to every zoom and
 * with a finer step when a file has another value, so the slider shows the real ones.
 */
export function zoomSlider(zooms: number[]): { min: number; max: number; step: number } {
  const { min, max, step } = MAGNIFIER_ZOOM, onStep = zooms.every((z) => Number.isInteger(z / step));
  return { min: Math.min(min, ...zooms), max: Math.max(max, ...zooms), step: onStep ? step : 0.05 };
}
const zoomLabel = (zoom: number): string => `${Math.round(zoom * 100) / 100}×`;
/** The zooms of a selection as the interface shows them: the one they share ("2.5×"), or from the smallest to the
 * largest ("2× – 4×"). */
export function zoomsLabel(zooms: number[]): string {
  const lo = Math.min(...zooms), hi = Math.max(...zooms);
  return lo === hi ? zoomLabel(lo) : `${zoomLabel(lo)} – ${zoomLabel(hi)}`;
}

/** `list` with the zoom `zoom` on the magnifiers of `ids`. The same list when nothing changes. */
export function setMagnifierZoom(list: Annotation[], ids: ReadonlySet<string>, zoom: number): Annotation[] {
  const magnify = clampZoom(zoom), changes = (a: Annotation): a is Magnifier => isMagnifier(a) && ids.has(a.id) && a.magnify !== magnify;
  return list.some(changes) ? list.map((a) => (changes(a) ? { ...a, magnify } : a)) : list;
}
