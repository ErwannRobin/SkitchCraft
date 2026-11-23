// Window resizing from the visible border (macOS, see WindowEdges in App.tsx): the new frame for a drag.
export type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export interface Frame { x: number; y: number; width: number; height: number; /** Top of the screen's usable area (below the macOS menu bar): the top edge stops there. */ top?: number }

/**
 * The frame after dragging `edge` by (dx, dy) logical px from `start`. Right / bottom edges only change the size; the
 * left / top edges also move the origin so the opposite edge stays put. Sizes never go below the minimum.
 */
export function resizeFrame(start: Frame, edge: Edge, dx: number, dy: number, minW: number, minH: number): Frame {
  let { x, y, width: w, height: h } = start;
  if (edge.includes('e')) w = Math.max(minW, start.width + dx);
  if (edge.includes('s')) h = Math.max(minH, start.height + dy);
  if (edge.includes('w')) { w = Math.max(minW, start.width - dx); x = start.x + start.width - w; }
  if (edge.includes('n')) {
    h = Math.max(minH, start.height - dy);
    // the system keeps the window below the menu bar: the top edge stops there, the bottom stays put
    if (start.top != null) h = Math.min(h, Math.max(minH, start.y + start.height - start.top));
    y = start.y + start.height - h;
  }
  return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
}
