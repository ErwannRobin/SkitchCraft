// Masking tools (redactions: pixelate, erase, block) only ever cover the picture: they never reach past it and never grow the
// canvas. Pure.
import type { Annotation, Rect } from '../lib/types';

export interface DocSize { width: number; height: number }

/** `r` clipped to the picture (an empty rect stays empty, at the nearest edge). */
export function clipRectToDoc(r: Rect, doc: DocSize): Rect {
  const x0 = Math.min(Math.max(r.x, 0), doc.width), y0 = Math.min(Math.max(r.y, 0), doc.height);
  const x1 = Math.min(Math.max(r.x + r.width, 0), doc.width), y1 = Math.min(Math.max(r.y + r.height, 0), doc.height);
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

/** `r` moved (size kept) so it lies inside the picture; a side longer than the picture is clipped. */
export function shiftRectIntoDoc(r: Rect, doc: DocSize): Rect {
  const width = Math.min(r.width, doc.width), height = Math.min(r.height, doc.height);
  const x = Math.min(Math.max(r.x, 0), doc.width - width), y = Math.min(Math.max(r.y, 0), doc.height - height);
  return { x, y, width, height };
}

const same = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * Every redaction of `list` kept inside the picture: `mode` 'move' slides it back in (a move), 'clip' cuts what is outside
 * (drawing, resizing). Other annotations and redactions already inside are returned as they are (same objects).
 */
export function keepRedactionsInside(list: Annotation[], doc: DocSize | null, mode: 'move' | 'clip', ids?: ReadonlySet<string>): Annotation[] {
  if (!doc) return list;
  let changed = false;
  const out = list.map((a) => {
    if (a.kind !== 'redaction' || (ids && !ids.has(a.id))) return a;
    const b = mode === 'move' ? shiftRectIntoDoc(a.bounds, doc) : clipRectToDoc(a.bounds, doc);
    if (same(b, a.bounds)) return a;
    changed = true;
    return { ...a, bounds: b };
  });
  return changed ? out : list;
}
