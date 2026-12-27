import type { LevelInfo } from '../lib/types';

/** scale = CSS px per image px; (cx, cy) = image point at the viewport center. */
export interface View { scale: number; cx: number; cy: number }
export interface Size { width: number; height: number }
/** The area the view fits and stays within: the picture (origin 0), or the grown canvas whose `x` / `y` may be negative. */
export interface Bounds extends Size { x?: number; y?: number }
export interface TileRef { level: number; col: number; row: number }

export const MAX_DEVICE_PX_PER_IMAGE_PX = 32;

export function fitScale(img: Bounds, vp: Size): number {
  if (img.width <= 0 || img.height <= 0 || vp.width <= 0 || vp.height <= 0) return 1;
  return Math.min(1, vp.width / img.width, vp.height / img.height);
}
export function fitView(img: Bounds, vp: Size): View {
  return { scale: fitScale(img, vp), cx: (img.x ?? 0) + img.width / 2, cy: (img.y ?? 0) + img.height / 2 };
}
export function actualSizeScale(dpr: number): number { return 1 / dpr; }
/** CSS px per image px for a zoom percentage: 100% = 1 image px per device px. */
export function percentScale(p: number, dpr: number): number { return p / 100 / dpr; }
export function minScale(img: Bounds, vp: Size): number { return fitScale(img, vp) / 2; }
export function maxScale(dpr: number): number { return MAX_DEVICE_PX_PER_IMAGE_PX / dpr; }

/** Keep the center inside the image and scale inside [min, max]. If the image is smaller than the viewport on an axis, center it. */
export function clampView(v: View, img: Bounds, vp: Size, dpr: number): View {
  const scale = Math.min(Math.max(v.scale, minScale(img, vp)), Math.max(maxScale(dpr), minScale(img, vp)));
  const clampAxis = (c: number, origin: number, imgLen: number, vpLen: number) => {
    const half = vpLen / scale / 2; // visible half-extent in image px
    if (imgLen <= half * 2) return origin + imgLen / 2;
    return Math.min(Math.max(c, origin + half), origin + imgLen - half);
  };
  return { scale, cx: clampAxis(v.cx, img.x ?? 0, img.width, vp.width), cy: clampAxis(v.cy, img.y ?? 0, img.height, vp.height) };
}

export function imageToScreen(v: View, vp: Size, p: { x: number; y: number }) {
  return { x: (p.x - v.cx) * v.scale + vp.width / 2, y: (p.y - v.cy) * v.scale + vp.height / 2 };
}
export function screenToImage(v: View, vp: Size, p: { x: number; y: number }) {
  return { x: (p.x - vp.width / 2) / v.scale + v.cx, y: (p.y - vp.height / 2) / v.scale + v.cy };
}

/** Zoom to newScale keeping the image point under screen `anchor` fixed (unclamped). */
export function zoomAt(v: View, vp: Size, anchor: { x: number; y: number }, newScale: number): View {
  const ip = screenToImage(v, vp, anchor);
  return {
    scale: newScale,
    cx: ip.x - (anchor.x - vp.width / 2) / newScale,
    cy: ip.y - (anchor.y - vp.height / 2) / newScale,
  };
}
/** Pan by a screen delta in CSS px (content follows the pointer). */
export function pan(v: View, dx: number, dy: number): View {
  return { ...v, cx: v.cx - dx / v.scale, cy: v.cy - dy / v.scale };
}

/**
 * The view panned (scale kept) so that `rect` (image px) is centered, or null when it already is in sight, with `margin`
 * CSS px kept clear at every edge (a find bar sits over the top).
 */
export function revealView(v: View, vp: Size, rect: { x: number; y: number; width: number; height: number }, margin = 48): View | null {
  const a = imageToScreen(v, vp, { x: rect.x, y: rect.y }), b = imageToScreen(v, vp, { x: rect.x + rect.width, y: rect.y + rect.height });
  if (a.x >= margin && a.y >= margin && b.x <= vp.width - margin && b.y <= vp.height - margin) return null;
  return { ...v, cx: rect.x + rect.width / 2, cy: rect.y + rect.height / 2 };
}

export function chooseLevel(scale: number, dpr: number, levelCount: number): number {
  const l = Math.floor(Math.log2(1 / (scale * dpr)) + 1e-9);
  return Math.min(Math.max(l, 0), Math.max(levelCount - 1, 0));
}

/** Factor mapping level px to image px for a level. */
function levelFactor(img: Size, lv: LevelInfo) { return { fx: img.width / lv.width, fy: img.height / lv.height }; }

/** Tiles of `level` intersecting the viewport (edge tiles included). */
export function visibleTiles(v: View, vp: Size, img: Size, levels: LevelInfo[], level: number, tileSize: number): TileRef[] {
  const lv = levels[level];
  if (!lv) return [];
  const { fx, fy } = levelFactor(img, lv);
  const x0 = (v.cx - vp.width / v.scale / 2) / fx, x1 = (v.cx + vp.width / v.scale / 2) / fx;
  const y0 = (v.cy - vp.height / v.scale / 2) / fy, y1 = (v.cy + vp.height / v.scale / 2) / fy;
  const c0 = Math.max(0, Math.floor(x0 / tileSize)), c1 = Math.min(lv.cols - 1, Math.floor((x1 - 1e-9) / tileSize));
  const r0 = Math.max(0, Math.floor(y0 / tileSize)), r1 = Math.min(lv.rows - 1, Math.floor((y1 - 1e-9) / tileSize));
  const out: TileRef[] = [];
  for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) out.push({ level, col, row });
  return out;
}

/** Image-space rect of a tile (full-res px). */
export function tileImageRect(img: Size, lv: LevelInfo, tileSize: number, col: number, row: number) {
  const { fx, fy } = levelFactor(img, lv);
  const w = Math.min(tileSize, lv.width - col * tileSize), h = Math.min(tileSize, lv.height - row * tileSize);
  return { x: col * tileSize * fx, y: row * tileSize * fy, width: w * fx, height: h * fy, texW: w, texH: h };
}

export const tileKey = (docId: number, level: number, col: number, row: number) => `${docId}/${level}/${col}/${row}`;

/** View independent of image size: `zoom` = scale / fit scale; `fx`, `fy` = viewport center as fractions of the image. */
export interface NormView { zoom: number; fx: number; fy: number }

export function viewToNorm(v: View, img: Bounds, vp: Size): NormView {
  const fit = fitScale(img, vp);
  return {
    zoom: fit > 0 ? v.scale / fit : 1,
    fx: img.width > 0 ? (v.cx - (img.x ?? 0)) / img.width : 0.5,
    fy: img.height > 0 ? (v.cy - (img.y ?? 0)) / img.height : 0.5,
  };
}
const finiteOr = (n: number, d: number) => (Number.isFinite(n) ? n : d);
/** Inverse of `viewToNorm`, clamped for this image and viewport (fractions to [0, 1], scale and center via `clampView`). */
export function normToView(n: NormView, img: Bounds, vp: Size, dpr: number): View {
  const fx = Math.min(Math.max(finiteOr(n.fx, 0.5), 0), 1), fy = Math.min(Math.max(finiteOr(n.fy, 0.5), 0), 1);
  const z = finiteOr(n.zoom, 1), zoom = z > 0 ? z : 1;
  return clampView({ scale: zoom * fitScale(img, vp), cx: (img.x ?? 0) + fx * img.width, cy: (img.y ?? 0) + fy * img.height }, img, vp, dpr);
}
/** True when the view is the fit view (zoom 1, centered), so a synced image can keep following window resizes. */
export function isFitNorm(n: NormView, eps = 1e-6): boolean {
  return Math.abs(n.zoom - 1) < eps && Math.abs(n.fx - 0.5) < eps && Math.abs(n.fy - 0.5) < eps;
}

/** CSS `clip-path` that shows only `r` (image px) at this view, with corners rounded by `radius` (image px); undefined for no clip. */
export function clipInset(r: { x: number; y: number; width: number; height: number } | null | undefined, view: View, vp: Size, radius = 0): string | undefined {
  if (!r) return undefined;
  const left = (r.x - view.cx) * view.scale + vp.width / 2, top = (r.y - view.cy) * view.scale + vp.height / 2;
  const right = vp.width - left - r.width * view.scale, bottom = vp.height - top - r.height * view.scale;
  return `inset(${top}px ${right}px ${bottom}px ${left}px${radius > 0 ? ` round ${radius * view.scale}px` : ''})`;
}
