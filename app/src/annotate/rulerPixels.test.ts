import { describe, expect, it } from 'vitest';
import type { ImageSummary, Rect } from '../lib/types';
import type { Fetch } from './PixelatePreview';
import { TOLERANCE } from './ruler';
import { probeItem } from './rulerPixels';

const T = 8;
let nextDoc = 9000; // the tile cache is shared: every test reads its own document

/** A document of `w` x `h` px cut in tiles of 8 px: white, with a blue box. `fail`: tiles (col:row) that cannot be read. */
function tiled(w: number, h: number, box: Rect, fail: string[] = []) {
  const doc = { docId: nextDoc++, width: w, height: h, tileSize: T, levels: [{ width: w, height: h, cols: Math.ceil(w / T), rows: Math.ceil(h / T) }] } as ImageSummary;
  const asked: string[] = [];
  const fetch: Fetch = async (_id, level, col, row) => {
    asked.push(`${level}/${col}:${row}`);
    if (fail.includes(`${col}:${row}`)) throw new Error('no tile');
    const tw = Math.min(T, w - col * T), th = Math.min(T, h - row * T), buf = new Uint8ClampedArray(tw * th * 4);
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const X = col * T + x, Y = row * T + y, inside = X >= box.x && X < box.x + box.width && Y >= box.y && Y < box.y + box.height;
        buf.set(inside ? [20, 90, 220, 255] : [255, 255, 255, 255], (y * tw + x) * 4);
      }
    }
    return buf.buffer;
  };
  return { doc, fetch, asked, bounds: { x: 0, y: 0, width: w, height: h } };
}

describe('probeItem: edges searched in the picture’s tiles', () => {
  const box = { x: 5, y: 6, width: 20, height: 9 };

  it('finds an item that spans several tiles, loading only the tiles its row and column cross', async () => {
    const p = tiled(60, 40, box);
    const first = probeItem(p.fetch, p.doc, { x: 12, y: 9 }, TOLERANCE.default, p.bounds);
    expect(first).toBeInstanceOf(Promise);
    expect(await first).toEqual(box);
    // row 1 of the tiles from the box's left edge to its right one, column 1 from its top to its bottom: never the whole picture
    expect([...new Set(p.asked)].sort()).toEqual(['0/0:1', '0/1:0', '0/1:1', '0/2:1', '0/3:1']);
    expect(p.asked.every((k) => k.startsWith('0/'))).toBe(true); // full-size pixels only
  });

  it('answers at once when the tiles are already loaded', async () => {
    const p = tiled(60, 40, box);
    await probeItem(p.fetch, p.doc, { x: 12, y: 9 }, TOLERANCE.default, p.bounds);
    const before = p.asked.length;
    // another point whose row and column cross the same tiles
    expect(probeItem(p.fetch, p.doc, { x: 14, y: 12 }, TOLERANCE.default, p.bounds)).toEqual(box);
    expect(p.asked.length).toBe(before);
  });

  it('reads the last, narrower tiles of a picture', async () => {
    const edge = { x: 50, y: 30, width: 10, height: 10 }; // down to the bottom-right corner of a 60 x 40 picture
    const p = tiled(60, 40, edge);
    expect(await probeItem(p.fetch, p.doc, { x: 58, y: 38 }, TOLERANCE.default, p.bounds)).toEqual(edge);
  });

  it('stays inside the bounds it is given (a crop)', async () => {
    const p = tiled(60, 40, { x: 100, y: 100, width: 1, height: 1 }); // a white picture
    const crop = { x: 10, y: 10, width: 30, height: 20 };
    expect(await probeItem(p.fetch, p.doc, { x: 20, y: 20 }, TOLERANCE.default, crop)).toEqual(crop);
    expect(probeItem(p.fetch, p.doc, { x: 50, y: 20 }, TOLERANCE.default, crop)).toBeNull();
  });

  it('finds nothing when a tile cannot be read, or the picture has no full-size level', async () => {
    const p = tiled(60, 40, box, ['2:1']);
    expect(await probeItem(p.fetch, p.doc, { x: 12, y: 9 }, TOLERANCE.default, p.bounds)).toBeNull();
    const half = tiled(60, 40, box);
    const doc = { ...half.doc, levels: [{ width: 30, height: 20, cols: 4, rows: 3 }] } as ImageSummary;
    expect(probeItem(half.fetch, doc, { x: 12, y: 9 }, TOLERANCE.default, half.bounds)).toBeNull();
    expect(half.asked).toEqual([]);
  });
});
