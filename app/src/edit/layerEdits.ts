// Image edits on selected image layers (pasted or lifted pictures): which commands apply to them, where a click lands in a
// layer's own pixels, and the live colour preview of the Adjust colours mode (the edit itself runs in the backend).
import type { Adjustments, Annotation, Point } from '../lib/types';
import { isIdentityAdjust, linearToSrgb, srgbToLinear } from './adjust';
import type { ImageCommand } from './commands';

export type ImageLayer = Extract<Annotation, { kind: 'image' }>;

/** Commands that apply to the selected image layers instead of the picture. */
export const LAYER_COMMANDS: ReadonlySet<ImageCommand> = new Set<ImageCommand>([
  'removeBackground', 'transparentArea', 'transparentColour', 'upscale2', 'upscale4',
  'rotateLeft', 'rotateRight', 'flipHorizontal', 'flipVertical', 'rotateAngle', 'adjust',
]);

export const DESELECT_REASON = 'Deselect the image layer to edit the whole picture';

/** The selected image layers, in z-order (bottom first). */
export function selectedLayers(annotations: readonly Annotation[], selectedIds: readonly string[]): ImageLayer[] {
  if (!selectedIds.length) return [];
  const ids = new Set(selectedIds);
  return annotations.filter((a): a is ImageLayer => a.kind === 'image' && ids.has(a.id));
}

/** The pixel of `layer` (its picture is `natural` px, stretched to its bounds and turned about their centre) under the
 * document point `p`, or null when `p` is outside the layer. */
export function layerPixelAt(layer: ImageLayer, natural: { width: number; height: number }, p: Point): Point | null {
  const b = layer.bounds;
  if (!(b.width > 0 && b.height > 0)) return null;
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const r = (-(layer.rotation ?? 0) * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
  const dx = p.x - cx, dy = p.y - cy;
  const lx = cx + dx * cs - dy * sn, ly = cy + dx * sn + dy * cs;
  const u = ((lx - b.x) / b.width) * natural.width, v = ((ly - b.y) / b.height) * natural.height;
  return u >= 0 && v >= 0 && u < natural.width && v < natural.height ? { x: u, y: v } : null;
}

/** The topmost layer of `layers` (bottom first) under `p`, with the pixel hit; null when none is. */
export function layerHit(layers: readonly { layer: ImageLayer; natural: { width: number; height: number } }[], p: Point): { layer: ImageLayer; point: Point } | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const point = layerPixelAt(layers[i].layer, layers[i].natural, p);
    if (point) return { layer: layers[i].layer, point };
  }
  return null;
}

/**
 * Adjusts straight-alpha RGBA pixels in place, as `adjustPixel` does (the per-channel part through lookup tables, so a
 * large layer previews quickly; values may differ from it by one step of rounding).
 */
export function adjustPixels(data: Uint8ClampedArray, adj: Adjustments): void {
  if (isIdentityAdjust(adj)) return;
  const gain = 2 ** (adj.exposure / 50), warm = (0.2 * adj.temperature) / 100;
  const gamma = 2 ** (-adj.brightness / 100), contrast = 2 ** (adj.contrast / 50), sat = 1 + adj.saturation / 100;
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const luts = [1 + warm, 1, 1 - warm].map((k) => {
    const lut = new Float32Array(256);
    for (let c = 0; c < 256; c++) lut[c] = clamp01((linearToSrgb(clamp01(srgbToLinear(c / 255) * gain * k)) ** gamma - 0.5) * contrast + 0.5);
    return lut;
  });
  const [lr, lg, lb] = luts;
  for (let i = 0; i < data.length; i += 4) {
    const r = lr[data[i]], g = lg[data[i + 1]], b = lb[data[i + 2]];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    data[i] = Math.round(clamp01(y + (r - y) * sat) * 255);
    data[i + 1] = Math.round(clamp01(y + (g - y) * sat) * 255);
    data[i + 2] = Math.round(clamp01(y + (b - y) * sat) * 255);
  }
}

const decoded = new Map<string, Promise<HTMLImageElement>>();

/** The decoded picture of a layer (kept for the few layers being edited). */
export function layerImage(src: string): Promise<HTMLImageElement> {
  let p = decoded.get(src);
  if (!p) {
    const img = new Image();
    img.src = src;
    p = img.decode().then(() => img);
    p.catch(() => decoded.delete(src));
    if (decoded.size > 8) decoded.delete(decoded.keys().next().value!);
    decoded.set(src, p);
  }
  return p;
}

/** Longest side of a preview: the slider stays smooth on big layers; Apply runs on every pixel. */
const PREVIEW_SIDE = 1600;

/** An object URL of `src` with `adj` applied (the caller revokes it), or null when the browser cannot draw it. */
export async function adjustPreview(src: string, adj: Adjustments): Promise<string | null> {
  const img = await layerImage(src);
  const k = Math.min(1, PREVIEW_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, w, h);
  const data = g.getImageData(0, 0, w, h);
  adjustPixels(data.data, adj);
  g.putImageData(data, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  return blob ? URL.createObjectURL(blob) : null;
}
