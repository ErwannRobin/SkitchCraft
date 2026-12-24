// Spotlights: everything but their areas is darkened. All the spotlights of a picture share ONE dim layer with a hole
// each, so two spotlights never darken each other's area and nothing is darkened twice. The layer sits where the first
// spotlight is in the list (it darkens the picture and the annotations before it; those after it stay bright) and takes
// that spotlight's strength. A spotlight that cannot be drawn (see `isDrawable`) counts for nothing. The exporter follows
// the same rules (crates/sc-annotate/src/raster.rs, `dim_layer` and `dim_layer_at`). Pure.
import type { Annotation, Rect } from '../lib/types';
import { SPOTLIGHT_DIM, type SpotlightVariant } from './toolState';

export type Spotlight = Extract<Annotation, { kind: 'spotlight' }>;
export const isSpotlight = (a: Annotation): a is Spotlight => a.kind === 'spotlight';

/** A dim strength as the layer uses it: 0..1 (anything that is not a number: the default). */
export const clampDim = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : SPOTLIGHT_DIM.default);

const numberOrAbsent = (v: unknown): boolean => v === undefined || Number.isFinite(v);
/**
 * Whether a spotlight can be drawn: bounds made of numbers with no negative size, and a strength and a rotation that
 * are numbers (absent: the default). One that cannot (a file or a clipboard written by hand) is ignored: it is no hole,
 * and neither the place nor the strength of the layer. The exporter has the same rule (`spotlight_hole`).
 */
export function isDrawable(a: Spotlight): boolean {
  const b: Rect | undefined = a.bounds;
  return !!b && [b.x, b.y, b.width, b.height].every(Number.isFinite) && b.width >= 0 && b.height >= 0
    && numberOrAbsent(a.dim) && numberOrAbsent(a.rotation);
}

export interface DimLayer {
  /** Id of the spotlight the layer is drawn in place of: the first drawable one of the list (the draft's when the list has none). */
  at: string;
  /** Opacity of the black layer, 0..1. */
  dim: number;
  /** The areas left bright: every drawable spotlight, the one being drawn included. */
  holes: Spotlight[];
}

/** The dim layer of `list` (and of the spotlight being drawn, `draft`), or null when there is no drawable spotlight. */
export function dimLayer(list: Annotation[], draft?: Annotation | null): DimLayer | null {
  const holes = list.filter(isSpotlight).filter(isDrawable);
  if (draft && isSpotlight(draft) && isDrawable(draft)) holes.push(draft);
  return holes.length ? { at: holes[0].id, dim: clampDim(holes[0].dim), holes } : null;
}

/** The strength a new spotlight gets: the layer's when the picture already has one, else the tool's (`fallback`). */
export const dimForNew = (list: Annotation[], fallback: number): number => dimLayer(list)?.dim ?? clampDim(fallback);

/**
 * `added` as it joins `list` (pasted, duplicated): its spotlights take the strength of the layer, the one `list` has or
 * else the one `added` brings, so that removing a spotlight never changes the strength of the picture. The same array
 * when nothing changes.
 */
export function joinDimLayer(list: Annotation[], added: Annotation[]): Annotation[] {
  const dim = (dimLayer(list) ?? dimLayer(added))?.dim;
  if (dim === undefined || added.every((a) => !isSpotlight(a) || a.dim === dim)) return added;
  return added.map((a) => (isSpotlight(a) && a.dim !== dim ? { ...a, dim } : a));
}

/**
 * `ordered` (paint order) with the edited lines of a PDF page's own text moved under everything drawn on the page:
 * just after the image layers and the redactions, before any other annotation. They are the page's content, so the
 * dim layer of the spotlights darkens them and a magnifier shows them, wherever they are in the list, as in the saved
 * PDF (where they are text of the page, or drawn first on a page saved as a picture: `with_baked_edits`). The same
 * array when nothing moves.
 */
export function pageTextFirst(ordered: Annotation[]): Annotation[] {
  const isLine = (a: Annotation) => a.kind === 'text' && !!a.line;
  const drawn = (a: Annotation) => a.kind !== 'image' && a.kind !== 'redaction' && !isLine(a);
  const i = ordered.findIndex(drawn);
  if (i < 0 || !ordered.slice(i + 1).some(isLine)) return ordered;
  return [...ordered.slice(0, i), ...ordered.slice(i).filter(isLine), ...ordered.slice(i).filter((a) => !isLine(a))];
}

/**
 * The range and step of the strength slider for a layer at `pct` percent: 10 to 90 in steps of 5, widened to `pct` and
 * with a step of 1 when a file has a strength outside that range or off those steps, so the slider shows the real value.
 */
export function dimSlider(pct: number): { min: number; max: number; step: number } {
  const min = Math.round(SPOTLIGHT_DIM.min * 100), max = Math.round(SPOTLIGHT_DIM.max * 100);
  return { min: Math.min(min, pct), max: Math.max(max, pct), step: pct % 5 === 0 ? 5 : 1 };
}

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
