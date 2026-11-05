import type { LevelInfo, Rect } from '../lib/types';

/** Block size from the normalized, UNCLIPPED bounds (matches the Rust exporter). */
export const blockSizeFor = (w: number, h: number) => Math.max(16, Math.ceil(Math.max(Math.abs(w), Math.abs(h)) / 8));

/** Pyramid level whose pixels are about 1/3 of a block or smaller, with a cap on the tile count. */
export function pickLevel(levels: LevelInfo[], docW: number, tile: number, region: Rect, block: number, maxTiles = 12): number {
  let L = 0;
  while (L < levels.length - 1 && docW / levels[L + 1].width <= block / 3) L++;
  const tiles = (l: number) => {
    const s = levels[l].width / docW;
    return (Math.floor((region.x + region.width) * s / tile) - Math.floor(region.x * s / tile) + 1) *
      (Math.floor((region.y + region.height) * s / tile) - Math.floor(region.y * s / tile) + 1);
  };
  while (L < levels.length - 1 && tiles(L) > maxTiles) L++;
  return L;
}

/**
 * Average RGBA blocks. `src` is a w x h straight-alpha raster whose pixel (0,0) is at level coordinate
 * (ox, oy); `scale` converts document px to level px. Block (i,j) covers document rect
 * (origin + (i*block, j*block)) sized `block`, clipped to `region`.
 */
export function blockAverages(src: Uint8ClampedArray, w: number, h: number, ox: number, oy: number, scale: number,
  region: Rect, block: number): { bw: number; bh: number; data: Uint8ClampedArray } {
  const bw = Math.max(1, Math.ceil(region.width / block)), bh = Math.max(1, Math.ceil(region.height / block));
  const out = new Uint8ClampedArray(bw * bh * 4);
  for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
    const x0 = Math.floor((region.x + i * block) * scale) - ox, x1 = Math.ceil((region.x + Math.min(region.width, (i + 1) * block)) * scale) - ox;
    const y0 = Math.floor((region.y + j * block) * scale) - oy, y1 = Math.ceil((region.y + Math.min(region.height, (j + 1) * block)) * scale) - oy;
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let y = Math.max(0, y0); y < Math.min(h, Math.max(y1, y0 + 1)); y++) for (let x = Math.max(0, x0); x < Math.min(w, Math.max(x1, x0 + 1)); x++) {
      const k = (y * w + x) * 4; r += src[k]; g += src[k + 1]; b += src[k + 2]; a += src[k + 3]; n++;
    }
    const o = (j * bw + i) * 4;
    if (n) { out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = a / n; }
  }
  return { bw, bh, data: out };
}
