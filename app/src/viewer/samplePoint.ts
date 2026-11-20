// Pure geometry for the pipette: where a pointer in the viewport lands on the picture, and where its loupe goes.
import type { Size, View } from './viewport';
import { screenToImage } from './viewport';

/** The image pixel (integers) under viewport point `p` (CSS px), or null when the point is outside the picture. */
export function imagePixelAt(view: View, vp: Size, img: Size, p: { x: number; y: number }): { x: number; y: number } | null {
  const q = screenToImage(view, vp, p);
  if (!(q.x >= 0 && q.y >= 0 && q.x < img.width && q.y < img.height)) return null;
  return { x: Math.min(img.width - 1, Math.floor(q.x)), y: Math.min(img.height - 1, Math.floor(q.y)) };
}

/** Top-left of a `w` x `h` loupe near pointer `p`: below-right by `gap`, flipped to the other side near the viewport edges. */
export function loupePosition(p: { x: number; y: number }, vp: Size, w: number, h: number, gap = 20): { left: number; top: number } {
  let left = p.x + gap, top = p.y + gap;
  if (left + w > vp.width - 4) left = p.x - gap - w;
  if (top + h > vp.height - 4) top = p.y - gap - h;
  return { left: Math.max(4, left), top: Math.max(4, top) };
}
