import type { NormView } from '../viewer/viewport';

const EPS = 1e-6;
export function sameNormView(a: NormView, b: NormView, eps = EPS): boolean {
  return Math.abs(a.zoom - b.zoom) <= eps * Math.max(1, a.zoom) && Math.abs(a.fx - b.fx) <= eps && Math.abs(a.fy - b.fy) <= eps;
}

/**
 * The view to apply to the other side after the source changed, or null for "do nothing".
 * Null when sync is off, the source is invalid, or the target already shows that view (no echo).
 * Zoom is relative to each image's fit scale, so differently sized images stay proportionally aligned.
 */
export function syncTargetView(source: NormView, target: NormView | null, enabled: boolean): NormView | null {
  if (!enabled) return null;
  if (!(source.zoom > 0) || !Number.isFinite(source.zoom) || !Number.isFinite(source.fx) || !Number.isFinite(source.fy)) return null;
  if (target && sameNormView(source, target)) return null;
  return { zoom: source.zoom, fx: source.fx, fy: source.fy };
}
