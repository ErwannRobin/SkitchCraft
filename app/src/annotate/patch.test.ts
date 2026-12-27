import { describe, expect, it } from 'vitest';
import type { Rect } from '../lib/types';
import { burnRedactions, hiddenArea, spread, type Fill, type Pixels } from './patch';
import { blockAverages, blockSizeFor } from './pixelate';

type Px = [number, number, number, number];
const SECRET_A: Px = [255, 0, 255, 255], SECRET_B: Px = [0, 255, 255, 255], BLACK: Px = [0, 0, 0, 255];
const W = 64, H = 48;
/** What a pixel of the picture is outside the hidden areas: each one its own color, none of them a secret one. */
const ground = (x: number, y: number): Px => [x * 3, y * 5, 100, 255];
const inside = (r: Rect, x: number, y: number) => x >= Math.floor(r.x) && x < Math.ceil(r.x + r.width) && y >= Math.floor(r.y) && y < Math.ceil(r.y + r.height);

/** A W x H picture: `ground`, with a checkerboard of the two secret colors in each of `hidden`. */
function picture(hidden: Rect[]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    px.set(hidden.some((r) => inside(r, x, y)) ? ((x + y) % 2 ? SECRET_A : SECRET_B) : ground(x, y), (y * W + x) * 4);
  }
  return px;
}
/** The part x0..x1, y0..y1 of the picture, as a magnifier's patch gets it. */
function cut(pic: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number): Pixels {
  const rw = x1 - x0, rh = y1 - y0, px = new Uint8ClampedArray(rw * rh * 4);
  for (let y = 0; y < rh; y++) px.set(pic.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x1) * 4), y * rw * 4);
  return { px, rw, rh, lx0: x0, ly0: y0, s: 1 };
}
const at = (p: Pixels, x: number, y: number): Px => { const o = ((y - p.ly0) * p.rw + (x - p.lx0)) * 4; return [p.px[o], p.px[o + 1], p.px[o + 2], p.px[o + 3]]; };
/** What a pixelate redaction over `bounds` shows, computed from the whole picture as its preview does. */
function pixelated(pic: Uint8ClampedArray, bounds: Rect): Fill {
  const block = blockSizeFor(bounds.width, bounds.height), { bw, bh, data } = blockAverages(pic, W, H, 0, 0, 1, bounds, block);
  return { data, dw: bw, dh: bh, x: bounds.x, y: bounds.y, w: bw * block, h: bh * block };
}
const isSecret = (c: Px) => [SECRET_A, SECRET_B].some((s) => s.every((v, k) => v === c[k]));

describe('the whole pixels a redaction hides', () => {
  it('are snapped outward, as by the exporter, and a negative size is turned round', () => {
    expect(hiddenArea({ x: 10.3, y: 8.2, width: 12, height: 9 })).toEqual({ x0: 10, y0: 8, x1: 23, y1: 18 });
    expect(hiddenArea({ x: 22.3, y: 17.2, width: -12, height: -9 })).toEqual({ x0: 10, y0: 8, x1: 23, y1: 18 });
    expect(hiddenArea({ x: 4, y: 4, width: 0, height: 5 })).toBeNull();
    expect(hiddenArea({ x: NaN, y: 4, width: 3, height: 5 })).toBeNull();
    expect(hiddenArea(undefined as unknown as Rect)).toBeNull();
  });
});

describe('the picture a magnifier enlarges, with the redactions burned in', () => {
  const solid: Rect = { x: 10.3, y: 8.2, width: 12, height: 9 }; // hides 10..23 x 8..18
  const blocks: Rect = { x: 30, y: 20, width: 16, height: 12 }; // squares of 4 px
  const pic = picture([solid, blocks]);
  /** A patch that cuts through both areas (it starts inside the solid one and ends inside the pixelated one). */
  const burned = () => {
    const p = cut(pic, 16, 4, 40, 44);
    burnRedactions(p, [{ bounds: blocks, method: 'pixelate', fill: pixelated(pic, blocks) }, { bounds: solid, method: 'solid' }]);
    return p;
  };

  it('holds no pixel of what a solid and a pixelate redaction hide, up to the rows and columns at their edges', () => {
    const before = cut(pic, 16, 4, 40, 44), p = burned(), fill = pixelated(pic, blocks);
    // the test is worth something: the hidden pixels were there
    expect(isSecret(at(before, 16, 8)) && isSecret(at(before, 22, 17)) && isSecret(at(before, 30, 20)) && isSecret(at(before, 39, 31))).toBe(true);
    for (let y = p.ly0; y < p.ly0 + p.rh; y++) for (let x = p.lx0; x < p.lx0 + p.rw; x++) {
      const c = at(p, x, y), where = `(${x}, ${y})`;
      expect(isSecret(c), where).toBe(false);
      if (inside(solid, x, y)) expect(c, where).toEqual(BLACK);
      else if (inside(blocks, x, y)) {
        // the color of its square, the mean of both secret colors: never one of them
        const o = (Math.floor((y - 20) / 4) * fill.dw + Math.floor((x - 30) / 4)) * 4;
        expect(c, where).toEqual([fill.data[o], fill.data[o + 1], fill.data[o + 2], fill.data[o + 3]]);
        expect(Math.abs(c[0] - 127.5) <= 1 && Math.abs(c[1] - 127.5) <= 1 && c[2] === 255, where).toBe(true);
      } else expect(c, where).toEqual(ground(x, y)); // around them the picture is untouched
    }
    // the first and last hidden row and column of each area, named: they are the ones smoothing would blend outward
    for (const [x, y] of [[16, 8], [22, 8], [16, 17], [22, 17], [22, 12]]) expect(at(p, x, y), `solid (${x}, ${y})`).toEqual(BLACK);
    for (const [x, y] of [[30, 20], [39, 20], [30, 31], [39, 31], [30, 25]]) expect(isSecret(at(p, x, y)), `pixelate (${x}, ${y})`).toBe(false);
    // and the rows and columns just outside are the picture's own
    for (const [x, y] of [[16, 7], [23, 8], [22, 18], [29, 20], [30, 19], [39, 32]]) expect(at(p, x, y), `outside (${x}, ${y})`).toEqual(ground(x, y));
  });

  it('does so whatever the order of the redactions in the list, and a solid block wins where they overlap', () => {
    const over: Rect = { x: 28, y: 18, width: 6, height: 6 }; // a solid block over a corner of the pixelated area
    for (const order of [0, 1]) {
      const p = cut(pic, 16, 4, 40, 44);
      const burns = [{ bounds: over, method: 'solid' as const }, { bounds: blocks, method: 'pixelate' as const, fill: pixelated(pic, blocks) }, { bounds: solid, method: 'solid' as const }];
      burnRedactions(p, order ? burns.reverse() : burns);
      expect(at(p, 31, 21), `order ${order}`).toEqual(BLACK);
      expect(at(p, 20, 10), `order ${order}`).toEqual(BLACK);
      expect(isSecret(at(p, 36, 28)), `order ${order}`).toBe(false);
    }
  });

  it('covers, in a coarser copy of the picture, every pixel the edge of a hidden area runs through', () => {
    // half size: each pixel is the mean of 2 x 2; those on the edge of the area (10..23 x 8..18) mix a hidden pixel in
    const half: Pixels = { px: new Uint8ClampedArray((W / 2) * (H / 2) * 4), rw: W / 2, rh: H / 2, lx0: 0, ly0: 0, s: 0.5 };
    const flat = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) flat.set(inside(solid, x, y) ? SECRET_A : [200, 200, 200, 255], (y * W + x) * 4);
    for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) for (let k = 0; k < 4; k++) {
      half.px[(y * half.rw + x) * 4 + k] = [0, 1, 2, 3].reduce((sum, i) => sum + flat[((2 * y + (i >> 1)) * W + 2 * x + (i & 1)) * 4 + k], 0) / 4;
    }
    expect(at(half, 11, 4)).toEqual([228, 100, 228, 255]); // (22..23, 8..9): half hidden, a blend of the secret color
    burnRedactions(half, [{ bounds: solid, method: 'solid' }]);
    // those that hold a hidden pixel, and the one beside them (what made the copy may have read into it): no further
    for (let y = 0; y < half.rh; y++) for (let x = 0; x < half.rw; x++) {
      const touches = 2 * x < 23 && 2 * x + 2 > 10 && 2 * y < 18 && 2 * y + 2 > 8;
      const beside = 2 * (x - 1) < 23 && 2 * (x + 2) > 10 && 2 * (y - 1) < 18 && 2 * (y + 2) > 8;
      if (touches) expect(at(half, x, y), `(${x}, ${y})`).toEqual(BLACK);
      else if (!beside) expect(at(half, x, y), `(${x}, ${y})`).toEqual([200, 200, 200, 255]);
    }
    expect(at(half, 4, 4)).toEqual(BLACK); // (8..9, 8..9): beside the area, covered too
  });

  it('shows, in a coarser copy, what a pixelated area shows up to its edge: no hole beside it', () => {
    const bounds: Rect = { x: 16, y: 16, width: 16, height: 16 };
    const quarter: Pixels = { px: new Uint8ClampedArray(16 * 12 * 4).fill(9), rw: 16, rh: 12, lx0: 0, ly0: 0, s: 0.25 };
    const fill: Fill = { data: new Uint8ClampedArray([10, 20, 30, 255]), dw: 1, dh: 1, x: 16, y: 16, w: 16, h: 16 };
    burnRedactions(quarter, [{ bounds, method: 'pixelate', fill }]);
    // the area is the pixels 4..7 of the copy; 3 and 8 are beside it
    for (let y = 3; y <= 8; y++) for (let x = 3; x <= 8; x++) expect(at(quarter, x, y), `(${x}, ${y})`).toEqual([10, 20, 30, 255]);
    expect(at(quarter, 2, 5)).toEqual([9, 9, 9, 9]);
    expect(at(quarter, 9, 5)).toEqual([9, 9, 9, 9]);
  });

  it('replaces, for a round area, the pixels whose center is in the ellipse, like the exporter', () => {
    const round: Rect = { x: 20, y: 10, width: 20, height: 16 };
    const p = cut(picture([round]), 0, 0, W, H), fill = pixelated(picture([round]), round);
    burnRedactions(p, [{ bounds: round, method: 'pixelate', round: true, fill }]);
    const inEllipse = (x: number, y: number) => ((x + 0.5 - 30) / 10) ** 2 + ((y + 0.5 - 18) / 8) ** 2 <= 1;
    for (let y = 10; y < 26; y++) for (let x = 20; x < 40; x++) {
      // outside the ellipse the box is not hidden: the picture stays (here the checkerboard it was drawn with)
      expect(isSecret(at(p, x, y)), `(${x}, ${y})`).toBe(!inEllipse(x, y));
    }
  });

  it('takes, at the rim of a round fill, the pixel of the fill just inside: no hole, no picture', () => {
    const round: Rect = { x: 20, y: 10, width: 20, height: 16 };
    // a "remove" fill as its preview makes it, 5 x 4 pixels over the box: green inside the ellipse, nothing outside
    const data = new Uint8ClampedArray(5 * 4 * 4);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) if (((i + 0.5 - 2.5) / 2.5) ** 2 + ((j + 0.5 - 2) / 2) ** 2 <= 1) data.set([0, 200, 0, 255], (j * 5 + i) * 4);
    const p = cut(picture([round]), 0, 0, W, H);
    burnRedactions(p, [{ bounds: round, method: 'erase', round: true, fill: { data, dw: 5, dh: 4, x: 20, y: 10, w: 20, h: 16 } }]);
    for (let y = 10; y < 26; y++) for (let x = 20; x < 40; x++) {
      if (((x + 0.5 - 30) / 10) ** 2 + ((y + 0.5 - 18) / 8) ** 2 <= 1) expect(at(p, x, y), `(${x}, ${y})`).toEqual([0, 200, 0, 255]);
    }
  });

  it('empties an area it has nothing to show for, rather than leave the picture in it', () => {
    const p = cut(pic, 16, 4, 40, 44);
    burnRedactions(p, [{ bounds: blocks, method: 'pixelate', fill: null }, { bounds: { x: 22.3, y: 17.2, width: -12, height: -9 }, method: 'erase' }]);
    expect(at(p, 30, 20)).toEqual([0, 0, 0, 0]);
    expect(at(p, 39, 31)).toEqual([0, 0, 0, 0]);
    expect(at(p, 16, 8)).toEqual([0, 0, 0, 0]); // the same area as `solid`, written with a negative size
    expect(at(p, 29, 20)).toEqual(ground(29, 20));
    // a fill that does not reach the whole area (it stops at the edge of the picture): the rest is emptied too
    const q = cut(pic, 16, 4, 40, 44), fill = pixelated(pic, { ...blocks, width: 8 });
    burnRedactions(q, [{ bounds: blocks, method: 'pixelate', fill }]);
    expect(isSecret(at(q, 37, 25))).toBe(false);
    expect(at(q, 38, 25)).toEqual([0, 0, 0, 0]);
  });
});

describe('room past the picture', () => {
  it('lays the pixels on an empty copy that covers the box asked for', () => {
    const pic = picture([]), p = cut(pic, 0, 4, 8, 10);
    const wide = spread(p, { x: -6, y: 2, width: 14, height: 10 });
    expect(wide).toMatchObject({ lx0: -6, ly0: 2, rw: 14, rh: 10, s: 1 });
    expect(at(wide, 3, 5)).toEqual(ground(3, 5));
    expect(at(wide, -1, 5)).toEqual([0, 0, 0, 0]);
    expect(at(wide, 3, 11)).toEqual([0, 0, 0, 0]);
    expect(spread(p, { x: 0, y: 4, width: 8, height: 6 })).toBe(p);
    // nothing of the picture at all: only the room
    expect(spread({ px: new Uint8ClampedArray(0), rw: 0, rh: 0, lx0: 0, ly0: 0, s: 1 }, { x: -20, y: -8, width: 4, height: 4 })).toMatchObject({ lx0: -20, ly0: -8, rw: 4, rh: 4 });
  });
});
