// Spotlights: everything but their areas is darkened. All the spotlights of a picture share ONE dim layer with a hole
// each, so two spotlights never darken each other's area and nothing is darkened twice. The layer sits where the first
// spotlight is in the list (it darkens the picture and the annotations before it; those after it stay bright) and takes
// that spotlight's strength. The exporter follows the same rules (crates/sc-annotate/src/raster.rs, `dim_layer`). Pure.
import type { Annotation } from '../lib/types';
import { SPOTLIGHT_DIM, type SpotlightVariant } from './toolState';

export type Spotlight = Extract<Annotation, { kind: 'spotlight' }>;
export const isSpotlight = (a: Annotation): a is Spotlight => a.kind === 'spotlight';

/** A dim strength as the layer uses it: 0..1 (anything that is not a number: the default). */
export const clampDim = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : SPOTLIGHT_DIM.default);

export interface DimLayer {
  /** Id of the spotlight the layer is drawn in place of: the first of the list (the draft's when the list has none). */
  at: string;
  /** Opacity of the black layer, 0..1. */
  dim: number;
  /** The areas left bright: every spotlight, the one being drawn included. */
  holes: Spotlight[];
}

/** The dim layer of `list` (and of the spotlight being drawn, `draft`), or null when there is no spotlight. */
export function dimLayer(list: Annotation[], draft?: Annotation | null): DimLayer | null {
  const holes = list.filter(isSpotlight);
  if (draft && isSpotlight(draft)) holes.push(draft);
  return holes.length ? { at: holes[0].id, dim: clampDim(holes[0].dim), holes } : null;
}

/** The strength a new spotlight gets: the layer's when the picture already has one, else the tool's (`fallback`). */
export const dimForNew = (list: Annotation[], fallback: number): number => dimLayer(list)?.dim ?? clampDim(fallback);

/**
 * `list` with the strength `dim` on every spotlight (one layer, one strength) and the shape `shape` on the spotlights
 * of `ids`. The same list when nothing changes.
 */
export function restyleSpotlights(list: Annotation[], ids: ReadonlySet<string>, patch: { shape?: SpotlightVariant; dim?: number }): Annotation[] {
  const dim = patch.dim === undefined ? undefined : clampDim(patch.dim);
  let changed = false;
  const out = list.map((a) => {
    if (!isSpotlight(a)) return a;
    const shape = patch.shape !== undefined && ids.has(a.id) ? patch.shape : a.shape;
    const d = dim ?? a.dim;
    if (shape === a.shape && d === a.dim) return a;
    changed = true;
    return { ...a, shape, dim: d };
  });
  return changed ? out : list;
}

/** `ids`, with every spotlight added when one of them is a spotlight: they are one layer and move in the stack together. */
export function withLayerMates(list: Annotation[], ids: ReadonlySet<string>): ReadonlySet<string> {
  if (!list.some((a) => isSpotlight(a) && ids.has(a.id))) return ids;
  return new Set([...ids, ...list.filter(isSpotlight).map((a) => a.id)]);
}
