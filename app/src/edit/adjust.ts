import type { Adjustments } from '../lib/types';

/** Reference implementation of the normative adjustment formula (docs/p0-completion.md "Adjustments"). The GLSL in viewer/renderer.ts mirrors it. */

export const ZERO_ADJUSTMENTS: Adjustments = { exposure: 0, temperature: 0, brightness: 0, contrast: 0, saturation: 0 };

export const ADJUSTMENT_KEYS = ['exposure', 'temperature', 'brightness', 'contrast', 'saturation'] as const;

export const isIdentityAdjust = (a: Adjustments) => ADJUSTMENT_KEYS.every((k) => a[k] === 0);

export const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linearToSrgb = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Adjusts one straight-alpha RGBA pixel (channels 0..255). Alpha is unchanged; all-zero adjustments return the exact input. */
export function adjustPixel(rgba: readonly [number, number, number, number], adj: Adjustments): [number, number, number, number] {
  if (isIdentityAdjust(adj)) return [rgba[0], rgba[1], rgba[2], rgba[3]];
  const gain = 2 ** (adj.exposure / 50), warm = (0.2 * adj.temperature) / 100;
  const gamma = 2 ** (-adj.brightness / 100), contrast = 2 ** (adj.contrast / 50), sat = 1 + adj.saturation / 100;
  const ch = [0, 1, 2].map((i) => {
    let l = srgbToLinear(rgba[i] / 255) * gain;
    if (i === 0) l *= 1 + warm; else if (i === 2) l *= 1 - warm;
    let c = linearToSrgb(clamp01(l));
    c = c ** gamma;
    return clamp01((c - 0.5) * contrast + 0.5);
  });
  const y = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  const out = ch.map((c) => Math.round(clamp01(y + (c - y) * sat) * 255));
  return [out[0], out[1], out[2], rgba[3]];
}
