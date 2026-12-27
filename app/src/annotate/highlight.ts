// Highlights: rectangles, ellipses and triangles with `highlight`. The shape is its area alone, in its own color, translucent: no line, no border, no
// shadow, no Draft style. The line, the border and the wobble it has as an outline stay in it, so that turning the choice off brings them back.
// The exporter follows the same rule (crates/sc-annotate/src/raster.rs, `draw_highlight`). Pure.
import type { Annotation, Color } from '../lib/types';

export type Highlight = Extract<Annotation, { kind: 'rect' | 'ellipse' | 'triangle' }> & { highlight: true };
export const isHighlight = (a: Annotation): a is Highlight => (a.kind === 'rect' || a.kind === 'ellipse' || a.kind === 'triangle') && a.highlight === true;

/** Opacity (0..255) of a highlight and of the highlighter. */
export const HIGHLIGHT_ALPHA = 115;
/** What a highlight is filled with; null without a color. */
export function highlightColor(a: Highlight): Color | null {
  const c = a.stroke?.color ?? a.fill;
  return c && { ...c, a: HIGHLIGHT_ALPHA };
}
