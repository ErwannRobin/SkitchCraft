// The Measure tool's access to the picture's own pixels: the tiles of the full-size level, from the cache the obscure
// previews share (PixelatePreview.tsx). Only the tiles the search crosses are loaded.
import type { ImageSummary, Point, Rect } from '../lib/types';
import { tile, type Fetch } from './PixelatePreview';
import { itemEdges, type PixelReader } from './ruler';

/** The most tiles one search waits for: a run across a very large picture stops there (nothing found). */
const MAX_WAITS = 256;

/**
 * The item under `p` (see `itemEdges`), searched in the pixels of `doc` inside `bounds`: at once when the tiles it
 * needs are loaded, else once they are. null when nothing can be searched there (outside the picture, a tile that
 * cannot be read, a picture without a full-size level).
 */
export function probeItem(fetch: Fetch, doc: ImageSummary, p: Point, tolerance: number, bounds: Rect): Rect | null | Promise<Rect | null> {
  const lv = doc.levels[0], T = doc.tileSize;
  if (!lv || lv.width !== doc.width || lv.height !== doc.height || !(T > 0)) return null;
  // the tiles of this search stay at hand whatever the shared cache drops meanwhile
  const held = new Map<string, Uint8ClampedArray>();
  const need: { wait: Promise<Uint8ClampedArray | null> | null } = { wait: null };
  let col = -1, row = -1, cur: Uint8ClampedArray | null = null, tw = 0;
  const read: PixelReader = (x, y, out) => {
    const c = Math.floor(x / T), r = Math.floor(y / T);
    if (c !== col || r !== row || !cur) {
      const k = `${c}:${r}`;
      let t = held.get(k);
      if (!t) {
        const got = tile(fetch, doc.docId, 0, c, r);
        if (got instanceof Promise) { need.wait = got; return false; }
        held.set(k, t = got);
      }
      col = c; row = r; cur = t; tw = Math.min(T, lv.width - c * T);
    }
    const o = ((y - r * T) * tw + (x - c * T)) * 4;
    if (o < 0 || o + 3 >= cur.length) return false;
    out[0] = cur[o]; out[1] = cur[o + 1]; out[2] = cur[o + 2]; out[3] = cur[o + 3];
    return true;
  };
  const attempt = (left: number): Rect | null | Promise<Rect | null> => {
    need.wait = null;
    const scan = itemEdges(read, p, tolerance, bounds);
    if (!scan) return null;
    if ('rect' in scan) return scan.rect;
    const wait = need.wait as Promise<Uint8ClampedArray | null> | null;
    if (!wait || left <= 0) return null;
    return wait.then((t) => (t ? attempt(left - 1) : null));
  };
  return attempt(MAX_WAITS);
}
