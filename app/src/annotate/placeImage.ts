// Where a pasted picture goes on the image (docs/layers-selection.md §3): scaled down to fit 80 % of the picture, never up,
// centered on the visible part of the picture.
import type { Point, Rect } from '../lib/types';

/** Largest share of the picture's width and height a pasted picture may take. */
export const PASTE_FIT = 0.8;

/**
 * Bounds for a `width` x `height` picture pasted on a `doc` sized picture. `view`: the document point at the center of the
 * viewport (null: the picture's center). It is clamped to the picture, and the pasted picture is moved to stay inside it.
 */
export function placeImageBounds(layer: { width: number; height: number }, doc: { width: number; height: number }, view: Point | null): Rect {
  const lw = Math.max(1, layer.width), lh = Math.max(1, layer.height);
  const scale = Math.min(1, (doc.width * PASTE_FIT) / lw, (doc.height * PASTE_FIT) / lh);
  const width = lw * scale, height = lh * scale;
  const cx = view && Number.isFinite(view.x) && Number.isFinite(view.y) ? view.x : doc.width / 2;
  const cy = view && Number.isFinite(view.x) && Number.isFinite(view.y) ? view.y : doc.height / 2;
  const x = Math.min(Math.max(cx - width / 2, 0), Math.max(0, doc.width - width));
  const y = Math.min(Math.max(cy - height / 2, 0), Math.max(0, doc.height - height));
  return { x, y, width, height };
}
