// Step numbers (marker annotations) of one picture always run without a gap: start, start + 1, … The start may be any
// number from 1. Every change of the list keeps that rule (useAnnotator applies `normalizeSteps` to each change).
import type { Annotation } from '../lib/types';

type Marker = Extract<Annotation, { kind: 'marker' }>;

export const MIN_STEP = 1;
export const MAX_STEP = 999;

const isMarker = (a: Annotation): a is Marker => a.kind === 'marker';
const clampStep = (v: number) => Math.min(MAX_STEP, Math.max(MIN_STEP, Math.round(v)));

/** The markers of `list` in step order: by number, then by place in the list. */
export function stepOrder(list: readonly Annotation[]): Marker[] {
  return list.filter(isMarker).map((m, i) => ({ m, i })).sort((a, b) => a.m.number - b.m.number || a.i - b.i).map((x) => x.m);
}

/** Gives the markers of `order` the numbers start, start + 1, … in that order (other markers keep theirs); the list is returned as is when nothing changes. */
function renumber(list: Annotation[], order: Marker[], start: number): Annotation[] {
  const first = Math.min(clampStep(start), MAX_STEP - order.length + 1);
  const num = new Map(order.map((m, i) => [m.id, Math.max(MIN_STEP, first + i)]));
  const of = (m: Marker) => num.get(m.id) ?? m.number;
  if (list.every((a) => !isMarker(a) || a.number === of(a))) return list;
  return list.map((a) => (isMarker(a) && a.number !== of(a) ? { ...a, number: of(a) } : a));
}

/**
 * Keeps the steps of `next` (the list after a change of `prev`) consecutive:
 * - a deleted step closes its gap (the start stays);
 * - new steps (a placed marker, pasted or duplicated copies) come after the others, in their own order;
 * - steps renumbered on purpose (their numbers changed) keep their order, from their lowest number.
 * Returns `next` itself when no marker was added, removed or renumbered (moving or restyling changes nothing).
 *
 * `faded`: the highest number of a step that faded out by itself (the live drawing; 0: none). It was seen, so its number is
 * not used again: the steps up to it keep theirs, the others run from the one after it.
 */
export function normalizeSteps(prev: readonly Annotation[], next: Annotation[], faded = 0): Annotation[] {
  if (prev === next || !next.some(isMarker)) return next;
  if (faded > 0) {
    const known = new Set(prev.map((a) => a.id)), all = stepOrder(next);
    return renumber(next, [...all.filter((m) => known.has(m.id) && m.number > faded), ...all.filter((m) => !known.has(m.id))], faded + 1);
  }
  const before = new Map(prev.filter(isMarker).map((m) => [m.id, m.number]));
  const order = stepOrder(next);
  const kept = order.filter((m) => before.has(m.id)), added = order.filter((m) => !before.has(m.id));
  const renumbered = kept.some((m) => before.get(m.id) !== m.number);
  if (!renumbered && !added.length && kept.length === before.size) return next;
  const start = renumbered ? Math.min(...order.map((m) => m.number))
    : before.size ? Math.min(...before.values()) : Math.min(...added.map((m) => m.number));
  return renumber(next, renumbered ? order : [...kept, ...added], start);
}

/** Number the next placed marker gets: after the last step (a faded one too, see `normalizeSteps`), or `start` when there was none. */
export function nextStepNumber(list: readonly Annotation[], start: number, faded = 0): number {
  const order = stepOrder(list), last = Math.max(faded, order.length ? order[order.length - 1].number : 0);
  return last ? last + 1 : clampStep(start);
}

/**
 * Sets the number of marker `id` to `v`, the others making room:
 * - the last step raised (or the first one lowered) moves every step by the same amount;
 * - otherwise the marker moves to that place in the sequence (to its end when `v` is past it).
 */
export function setStepNumber(list: Annotation[], id: string, v: number): Annotation[] {
  const order = stepOrder(list), i = order.findIndex((m) => m.id === id);
  if (i < 0) return list;
  const start = order[0].number, end = order[order.length - 1].number, n = clampStep(v);
  if ((i === order.length - 1 && n > end) || (i === 0 && n < start)) return renumber(list, order, start + n - order[i].number);
  const at = Math.min(Math.max(n, start), end) - start;
  const moved = order.filter((m) => m.id !== id);
  moved.splice(at, 0, order[i]);
  return renumber(list, moved, start);
}

/** Moves every step so that the next placed marker gets `v` (the last step becomes v − 1). */
export function setNextStep(list: Annotation[], v: number): Annotation[] {
  const order = stepOrder(list);
  if (!order.length) return list;
  return renumber(list, order, clampStep(v) - order.length);
}
