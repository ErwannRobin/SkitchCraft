// Mouse wheel vs trackpad detection and wheel-to-zoom conversion (spec: "Pointer, wheel and gestures").

export type WheelMode = 'auto' | 'zoom' | 'pan';
export interface WheelLike { deltaMode: number; deltaX: number; deltaY: number; wheelDeltaY?: number }

/** Zoom factor of one mouse-wheel notch. */
export const NOTCH_ZOOM = 1.2;
const PIXELS_PER_NOTCH = 100;
const LINES_PER_NOTCH = 3;
const MAX_NOTCHES_PER_EVENT = 3;

/**
 * Per event: line/page deltas, whole-number deltas of 50+ px with no horizontal component, or `wheelDeltaY`
 * multiples of 120 mean a mouse wheel; anything else (small or fractional pixel deltas) is a trackpad.
 */
export function isMouseWheel(e: WheelLike): boolean {
  if (e.deltaMode !== 0) return true;
  if (e.wheelDeltaY !== undefined && e.wheelDeltaY !== 0 && e.wheelDeltaY % 120 === 0) return true;
  return e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50;
}

/** What a plain (no ctrl/meta) wheel event does under `mode`. */
export function wheelAction(e: WheelLike, mode: WheelMode): 'zoom' | 'pan' {
  if (mode !== 'auto') return mode;
  return isMouseWheel(e) ? 'zoom' : 'pan';
}

/** Signed notches (positive = scroll down = zoom out), capped per event. */
export function wheelNotches(e: WheelLike): number {
  const n = e.deltaMode === 0 ? e.deltaY / PIXELS_PER_NOTCH : e.deltaMode === 1 ? e.deltaY / LINES_PER_NOTCH : e.deltaY;
  return Math.max(-MAX_NOTCHES_PER_EVENT, Math.min(MAX_NOTCHES_PER_EVENT, n));
}
export const notchZoomFactor = (e: WheelLike) => Math.pow(NOTCH_ZOOM, -wheelNotches(e));

/** Trackpad scroll (px) that makes one size step under Shift + wheel. */
export const SIZE_STEP_PX = 60;

/**
 * Size steps of one Shift + wheel event (positive = bigger: scroll up), given the trackpad scroll carried over from the
 * previous events (`acc`, px). A mouse wheel moves one step per notch; a trackpad one step per SIZE_STEP_PX of scroll.
 * Shift turns a mouse wheel's vertical scroll into a horizontal one on macOS, so the larger axis counts.
 */
export function sizeWheelSteps(e: WheelLike, acc: number): { steps: number; acc: number } {
  const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (d === 0) return { steps: 0, acc };
  if (isMouseWheel({ deltaMode: e.deltaMode, deltaX: 0, deltaY: d, wheelDeltaY: d === e.deltaY ? e.wheelDeltaY : undefined })) return { steps: -Math.sign(d), acc: 0 };
  // a scroll the other way starts over
  const a = (Math.sign(acc) === -Math.sign(d) ? 0 : acc) + d;
  const n = Math.trunc(a / SIZE_STEP_PX);
  return { steps: n === 0 ? 0 : -n, acc: a - n * SIZE_STEP_PX };
}

/** Zoom factor of a pinch delivered as ctrl+wheel (trackpad pinch on Chromium, ctrl + wheel on a mouse). */
export function pinchWheelFactor(e: WheelLike): number {
  const dy = Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode === 1 ? 16 : 1)));
  return Math.exp(-dy * 0.01);
}

/** Dead zone of the view rotation gesture, degrees. */
export const ROTATE_DEAD_ZONE = 10;
/** Angle shown while rotating the view: nothing inside the dead zone, then continuous. */
export const displayedRotation = (deg: number) => (Math.abs(deg) <= ROTATE_DEAD_ZONE ? 0 : deg - Math.sign(deg) * ROTATE_DEAD_ZONE);
/** Quarter turns (clockwise, 0..3) a released rotation gesture snaps to; 0 inside the dead zone. */
export function snapQuarterTurns(deg: number): 0 | 1 | 2 | 3 {
  if (Math.abs(deg) <= ROTATE_DEAD_ZONE) return 0;
  return ((((Math.round(deg / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3);
}

/** Angles a released rotation gesture snaps to (both ways): multiples of 30° and of 45°. */
export const SNAP_ANGLES = [0, 30, 45, 60, 90, 120, 135, 150, 180];
/** While rotating, the picture sticks to a snap angle this close (degrees). */
export const SNAP_MAGNET = 4;
/** `deg` folded into (-180, 180]. */
export const foldAngle = (deg: number) => { const r = ((deg % 360) + 360) % 360; return r > 180 ? r - 360 : r; };
/** The snap angle nearest to `deg` (folded into (-180, 180]); 0 inside the dead zone. */
export function snapAngle(deg: number): number {
  const d = foldAngle(deg);
  if (Math.abs(d) <= ROTATE_DEAD_ZONE) return 0;
  let best = 0;
  for (const a of SNAP_ANGLES) for (const v of [a, -a]) if (Math.abs(d - v) < Math.abs(d - best)) best = v;
  return best === -180 ? 180 : best;
}
/** Angle shown while rotating: still inside the dead zone, then continuous but sticking to the snap angles. */
export function magnetRotation(deg: number): number {
  if (Math.abs(deg) <= ROTATE_DEAD_ZONE) return 0;
  const turns = Math.round(deg / 360) * 360, snap = snapAngle(deg);
  const near = turns + snap;
  const alt = [near, near - 360, near + 360].reduce((a, b) => (Math.abs(b - deg) < Math.abs(a - deg) ? b : a));
  return Math.abs(alt - deg) <= SNAP_MAGNET ? alt : deg;
}
