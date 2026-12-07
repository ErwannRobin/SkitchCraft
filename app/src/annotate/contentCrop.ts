import type { Rect } from '../lib/types';
import { unionAll } from './geometry';

/**
 * The crop box for "Crop to content": the picture's content (what the backend found apart from its plain background)
 * grown to keep the annotations, whole px, inside the picture. Null when there is no content box, or when it is the
 * whole picture (nothing to trim).
 */
export function contentCrop(content: Rect | null, annotations: Rect[], width: number, height: number): Rect | null {
  if (!content) return null;
  const b = unionAll([content, ...annotations])!;
  const x0 = Math.max(0, Math.floor(b.x)), y0 = Math.max(0, Math.floor(b.y));
  const x1 = Math.min(width, Math.ceil(b.x + b.width)), y1 = Math.min(height, Math.ceil(b.y + b.height));
  if (x1 - x0 < 1 || y1 - y0 < 1) return null;
  if (x0 === 0 && y0 === 0 && x1 === width && y1 === height) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
