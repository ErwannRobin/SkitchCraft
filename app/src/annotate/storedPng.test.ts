import { describe, expect, it } from 'vitest';
import { pngDataUrl, storedPng } from './storedPng';

const noise = (n: number) => { let s = 7; return Uint8ClampedArray.from({ length: n }, () => (s = (s * 48271) % 2147483647) & 255); };
/** CRC-32 bit by bit, as the PNG specification defines it. */
const crc = (b: Uint8Array) => {
  let c = -1;
  for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
  return (c ^ -1) >>> 0;
};
/** The data of a zlib stream (it fails on a wrong Adler-32 sum). */
const inflate = async (b: Uint8Array<ArrayBuffer>) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (v, i) => v === b[i]);

describe('storedPng', () => {
  // the last ones: more than one part, and rows larger than a stored block
  for (const [w, h] of [[1, 1], [3, 5], [200, 250], [20000, 3]]) it(`is a valid PNG with the same pixels: ${w} x ${h}`, async () => {
    const px = noise(w * h * 4), png = storedPng(px, w, h), v = new DataView(png.buffer);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const chunks: Record<string, Uint8Array<ArrayBuffer>> = {};
    let at = 8;
    while (at < png.length) {
      const size = v.getUint32(at), body = png.slice(at + 4, at + 8 + size);
      expect(v.getUint32(at + 8 + size)).toBe(crc(body));
      const type = String.fromCharCode(...body.subarray(0, 4)), before = chunks[type] ?? new Uint8Array();
      chunks[type] = new Uint8Array([...before, ...body.subarray(4)]);
      at += 12 + size;
    }
    expect(at).toBe(png.length);
    expect(Object.keys(chunks)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect([...chunks.IHDR]).toEqual([0, 0, w >> 8, w & 255, 0, 0, 0, h, 8, 6, 0, 0, 0]);
    const rows = await inflate(chunks.IDAT), row = w * 4;
    expect(rows.length).toBe((row + 1) * h);
    for (let y = 0; y < h; y++) {
      expect(rows[y * (row + 1)]).toBe(0);
      expect(same(rows.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)), px.subarray(y * row, (y + 1) * row))).toBe(true);
    }
  });
  it('goes into a data URL whole', () => {
    const png = storedPng(noise(120 * 90 * 4), 120, 90), url = pngDataUrl(png);
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
    expect(same(Array.from(atob(url.slice(22)), (c) => c.charCodeAt(0)), png)).toBe(true);
  });
});
