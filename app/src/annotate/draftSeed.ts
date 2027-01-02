// Which annotations can be in the Draft style, and which are. Pure.
import type { Annotation } from '../lib/types';
import { isHighlight } from './highlight';

export type Draftable = Extract<Annotation, { draft?: number }>;
/** Whether the Draft style changes how `a` looks. An edited line of a PDF page keeps the page's font. */
export const canBeDraft = (a: Annotation): a is Draftable => a.kind === 'arrow' || ((a.kind === 'rect' || a.kind === 'ellipse' || a.kind === 'triangle') && !isHighlight(a)) || a.kind === 'marker' || a.kind === 'stamp'
  || (a.kind === 'pen' && !a.highlighter) || (a.kind === 'text' && !a.line);

/** The seed of an annotation in the Draft style; null for a clean one (and for a value that is no seed: a file edited by hand). */
export function draftSeed(a: Annotation): number | null {
  const v = canBeDraft(a) ? a.draft : undefined;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffffff ? v : null;
}
/** Whether what is written in `a` is in the handwriting of the Draft style. */
export const byHand = (a: Annotation): boolean => draftSeed(a) !== null;
