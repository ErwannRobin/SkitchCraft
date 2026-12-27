// Writes assets/textures/chalk.png: the grain of the Draft style, a tile that repeats without a seam. Only its alpha
// counts: how much of the chalk stays on the picture. The app and the exporter use this same file, so they show the same
// grain. Run again (node scripts/chalk-texture.mjs) only to change the look: it changes every Draft annotation.
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const N = 256;
let state = 20261227;
function random() { // mulberry32
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const smooth = (t) => t * t * (3 - 2 * t);
/** Smooth noise in 0..1 with `nx` by `ny` cells over the tile; `skew` whole turns of the tile make its streaks slant. */
function noise(nx, ny, skew = 0) {
  const grid = Array.from({ length: nx * ny }, random);
  const at = (i, j) => grid[(((j % ny) + ny) % ny) * nx + (((i % nx) + nx) % nx)];
  return (x, y) => {
    const u = (x / N) * nx, v = ((y + skew * x) / N) * ny;
    const i = Math.floor(u), j = Math.floor(v), a = smooth(u - i), b = smooth(v - j);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}
const dust = noise(256, 256), grain = noise(128, 128), lumps = noise(56, 56), streaks = noise(20, 100, 1), press = noise(9, 9);
const rows = [];
for (let y = 0; y < N; y++) {
  const row = Buffer.alloc(1 + 2 * N);
  for (let x = 0; x < N; x++) {
    const tooth = 0.2 * dust(x, y) + 0.32 * grain(x, y) + 0.26 * lumps(x, y) + 0.22 * streaks(x, y);
    const v = (tooth + 0.2 * (press(x, y) - 0.5) - 0.34) / 0.12;
    const alpha = smooth(Math.min(1, Math.max(0, v)));
    row[1 + 2 * x] = 255;
    row[2 + 2 * x] = 17 * Math.round(15 * alpha); // 16 levels: a smaller file
  }
  rows.push(row);
}
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const head = Buffer.alloc(13);
head.writeUInt32BE(N, 0); head.writeUInt32BE(N, 4); head.set([8, 4], 8); // 8 bits, gray and alpha
writeFileSync(new URL('../assets/textures/chalk.png', import.meta.url), Buffer.concat([
  Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })), chunk('IEND', Buffer.alloc(0)),
]));
