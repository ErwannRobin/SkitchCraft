// The canvas grows when annotations go outside the picture (docs/layers-selection.md section 4). Pure.
import { isLinkNote } from '../viewer/pdfLinks';
import type { Annotation, Padding, Rect } from '../lib/types';
import { annotationBounds, translateAnnotation, type Measure } from './geometry';

const EPS = 1e-6;
const finite = (r: Rect) => Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.width) && Number.isFinite(r.height);

/**
 * The area the document covers: `crop` when set, else the picture `{0, 0, docW, docH}` joined with the bounds of every
 * annotation, snapped outward to whole px. PDF link notes are not drawn and never count; redactions (masking tools) only
 * cover the picture and never grow it either, nor do spotlights (the bright area of a dim layer over the picture). `x` and `y` may be negative.
 */
export function canvasExtent(docW: number, docH: number, annotations: Annotation[], crop: Rect | null, measure?: Measure): Rect {
  if (crop) return crop;
  let x0 = 0, y0 = 0, x1 = docW, y1 = docH;
  for (const a of annotations) {
    if (isLinkNote(a) || a.kind === 'redaction' || a.kind === 'spotlight') continue;
    const b = annotationBounds(a, measure);
    if (!finite(b)) continue;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
  }
  x0 = Math.floor(x0 + EPS); y0 = Math.floor(y0 + EPS); x1 = Math.ceil(x1 - EPS); y1 = Math.ceil(y1 - EPS);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** How far `extent` reaches past each edge of the picture, or null when it is the picture (or lies inside it). */
export function padFor(extent: Rect, docW: number, docH: number): Padding | null {
  const left = Math.max(0, -extent.x), top = Math.max(0, -extent.y);
  const right = Math.max(0, extent.x + extent.width - docW), bottom = Math.max(0, extent.y + extent.height - docH);
  return left || top || right || bottom ? { left, top, right, bottom } : null;
}

/** True when the extent is more than the picture (the canvas has grown). */
export const isGrown = (extent: Rect, docW: number, docH: number): boolean => padFor(extent, docW, docH) !== null;

/** Annotations and crop in the padded image's coordinates: moved by `(+left, +top)`. */
export function shiftForExport(annotations: Annotation[], crop: Rect | null, pad: Padding): { annotations: Annotation[]; crop: Rect | null } {
  return {
    annotations: annotations.map((a) => translateAnnotation(a, pad.left, pad.top)),
    crop: crop ? { ...crop, x: crop.x + pad.left, y: crop.y + pad.top } : null,
  };
}
