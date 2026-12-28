import type { Annotation, Point } from '../lib/types';
import { translateAnnotation } from './geometry';

/** The first point of an annotation: it moves with it. */
function anchor(a: Annotation): Point | undefined {
  if ('bounds' in a) return a.bounds;
  if ('position' in a) return a.position;
  if ('center' in a) return a.center;
  return 'points' in a ? a.points[0] : 'start' in a ? a.start : undefined;
}
/** The same values, but for the last digits a move leaves different. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const u = a as Record<string, unknown>, v = b as Record<string, unknown>, keys = Object.keys(u);
  return keys.length === Object.keys(v).length && keys.every((k) => k in v && same(u[k], v[k]));
}
/** How far `b` is from `a` when only its place differs (for a magnifier: or its zoom), else null: it looks otherwise too. */
export function movedBy(a: Annotation, b: Annotation): Point | null {
  if (a === b) return { x: 0, y: 0 };
  const p = anchor(a), q = anchor(b);
  if (!p || !q || a.kind !== b.kind) return null;
  const d = { x: q.x - p.x, y: q.y - p.y };
  const from = 'magnify' in a && 'magnify' in b && a.magnify != null && b.magnify != null ? { ...a, magnify: b.magnify } as Annotation : a;
  return same(d.x || d.y ? translateAnnotation(from, d.x, d.y) : from, b) ? d : null;
}
