// PNG files whose pixels are stored, not compressed: written in a few milliseconds, where a canvas takes tens of them to
// compress the same pixels (`toDataURL`). For pictures the page only shows to itself (a magnifier's patch). Pure.

/** CRC-32 tables for eight bytes at a time (slicing by 8), as one array: table `k` starts at `k * 256`. */
const CRC = (() => {
  const t = new Int32Array(8 * 256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  for (let n = 256; n < t.length; n++) t[n] = (t[n - 256] >>> 8) ^ t[t[n - 256] & 255];
  return t;
})();

function crc32(b: Uint8Array, from: number, to: number): number {
  let c = -1, i = from;
  for (; i + 8 <= to; i += 8) {
    const a = c ^ (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24));
    c = CRC[1792 + (a & 255)] ^ CRC[1536 + ((a >>> 8) & 255)] ^ CRC[1280 + ((a >>> 16) & 255)] ^ CRC[1024 + (a >>> 24)]
      ^ CRC[768 + b[i + 4]] ^ CRC[512 + b[i + 5]] ^ CRC[256 + b[i + 6]] ^ CRC[b[i + 7]];
  }
  for (; i < to; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** The Adler-32 sum `sum` continued over `b[from..to]`. */
function adler32(sum: number, b: Uint8Array, from: number, to: number): number {
  let lo = sum & 0xffff, hi = sum >>> 16;
  // 3800 bytes at a time: the sums stay whole numbers of 32 bits
  for (let i = from; i < to;) {
    for (const end = Math.min(to, i + 3800); i < end; i++) { lo += b[i]; hi += lo; }
    lo %= 65521; hi %= 65521;
  }
  return ((hi << 16) | lo) >>> 0;
}

/** Largest stored block of a deflate stream, and about how many bytes of pixels go in one part of the file. */
const BLOCK = 65535, PART = 2 ** 17;

/** One chunk of a PNG with `size` bytes, that `fill` writes at the offset it is given. */
function chunk(type: string, size: number, fill: (out: Uint8Array, v: DataView, o: number) => void): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(12 + size), v = new DataView(out.buffer);
  v.setUint32(0, size);
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  fill(out, v, 8);
  v.setUint32(8 + size, crc32(out, 4, 8 + size));
  return out;
}

/** The parts of a PNG file of `data` (w x h, straight RGBA; w and h at least 1), one after the other: each is little work. */
function* parts(data: Uint8ClampedArray, w: number, h: number): Generator<Uint8Array<ArrayBuffer>> {
  yield new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  yield chunk('IHDR', 13, (out, v, o) => { v.setUint32(o, w); v.setUint32(o + 4, h); out[o + 8] = 8; out[o + 9] = 6; }); // 8 bits, RGBA
  const row = w * 4, band = Math.max(1, Math.floor(PART / row));
  let sum = 1;
  for (let y0 = 0; y0 < h; y0 += band) {
    const n = Math.min(band, h - y0), end = y0 + n === h, rows = new Uint8Array((row + 1) * n); // each row after its filter type: 0, none
    for (let y = 0; y < n; y++) rows.set(data.subarray((y0 + y) * row, (y0 + y + 1) * row), y * (row + 1) + 1);
    sum = adler32(sum, rows, 0, rows.length);
    const blocks = Math.ceil(rows.length / BLOCK);
    yield chunk('IDAT', (y0 ? 0 : 2) + rows.length + 5 * blocks + (end ? 4 : 0), (out, v, o) => {
      if (!y0) { out[o++] = 0x78; out[o++] = 0x01; }
      for (let k = 0; k < blocks; k++) {
        const part = rows.subarray(k * BLOCK, (k + 1) * BLOCK);
        out[o] = end && k === blocks - 1 ? 1 : 0;
        v.setUint16(o + 1, part.length, true); v.setUint16(o + 3, ~part.length & 0xffff, true);
        out.set(part, o + 5);
        o += 5 + part.length;
      }
      if (end) v.setUint32(o, sum);
    });
  }
  yield chunk('IEND', 0, () => {});
}

/** `data` (w x h, straight RGBA) as a PNG file. */
export function storedPng(data: Uint8ClampedArray, w: number, h: number): Uint8Array<ArrayBuffer> {
  const all = [...parts(data, w, h)], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

/** `bytes` as a `data:` URL of a PNG. */
export function pngDataUrl(bytes: Uint8Array): string {
  const native = (bytes as Uint8Array & { toBase64?(): string }).toBase64;
  if (native) return `data:image/png;base64,${native.call(bytes)}`;
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(s)}`;
}
