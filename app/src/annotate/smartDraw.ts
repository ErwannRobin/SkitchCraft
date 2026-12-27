// Smart draw in the history: the free drawing is one step, its clean shape the next, so the first undo brings the drawing
// back. The scores are kept in memory only, never in the document.
import type { Annotation } from '../lib/types';
import { historyPush, type History } from './history';
import { MIN_SUGGESTED, recognizeShape, smartAnnotation, type ShapeMatch } from './recognize';

type PenDrawing = Extract<Annotation, { kind: 'pen' }>;
/** The shapes the free drawing `id` can become, best first. */
export interface ShapeSuggestion { id: string; matches: ShapeMatch[] }
/** The shapes of each drawing that was recognized, by the drawing itself (the history keeps the same objects). */
export type SmartScores = WeakMap<Annotation, ShapeMatch[]>;

/** Adds `pen`; when its shape is recognized, a second step replaces it by the clean shape. */
export function pushSmartDrawing(h: History, pen: PenDrawing, scores: SmartScores): History {
  const drawn = historyPush(h, [...h.list, pen]), { matches, best } = recognizeShape(pen.points);
  if (!best) return drawn;
  scores.set(pen, matches);
  return historyPush(drawn, [...h.list, smartAnnotation(pen, best)]);
}

/** What to suggest at this step: the shapes of a free drawing that the next step (the one just undone) replaced; else null. */
export function suggestionAt(h: History, scores: SmartScores): ShapeSuggestion | null {
  const next = h.future[0];
  if (!next) return null;
  for (const a of h.list) {
    const matches = scores.get(a)?.filter((m) => m.score >= MIN_SUGGESTED);
    if (matches?.length && next.some((b) => b.id === a.id && b.kind !== 'pen')) return { id: a.id, matches };
  }
  return null;
}
