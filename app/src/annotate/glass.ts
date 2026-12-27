// The look of a magnifying glass, for a shape with a `magnify` zoom: the light on the glass (`glass`) and the shadow it
// casts (`castShadow`). The exporter draws the same layers (crates/sc-annotate/src/glass.rs); both sides are tested on
// crates/sc-annotate/tests/fixtures/magnifier_glass.json. Pure.
//
// The light comes from the top left, however the shape is turned. Everything is given in the axes of the unturned shape,
// in document px, and drawn with its rotation.
import type { Point, Rect } from '../lib/types';

/** Direction of the light, on screen (y points down). */
const LIGHT = { x: -0.6, y: -0.8 };
/** Shadow: how far it falls and its blur (sigma), as parts of the shorter side, and its opacity. */
const SHADOW_FALL = 0.13, SHADOW_BLUR = 0.03;
export const SHADOW_ALPHA = 0.4;

export type GlassOutline =
  | { kind: 'rect'; x: number; y: number; width: number; height: number; radius: number }
  | { kind: 'ellipse'; x: number; y: number; width: number; height: number }
  | { kind: 'poly'; points: Point[] };

/** One layer of light or shade: `paths` filled together with the even-odd rule, cut to `clip`, in one color (white, else
 * black) whose opacity goes along a line: `stops` are offsets (0..1) and the opacity there. */
export interface GlassLayer { paths: GlassOutline[]; clip: GlassOutline | null; white: boolean; from: Point; to: Point; stops: [number, number][] }

/** The shadow of a glass of this size, in the axes of the picture: how far it is moved and the sigma of its blur. */
export function castShadowOf(b: Rect): { dx: number; dy: number; blur: number } {
  const m = Math.min(b.width, b.height);
  return { dx: -LIGHT.x * SHADOW_FALL * m, dy: -LIGHT.y * SHADOW_FALL * m, blur: SHADOW_BLUR * m };
}

/** The layers of the glass, from the bottom up. `radius`: the corner radius of a rectangle, null for an ellipse. `stroke`:
 * the width of the shape's own line, whose inner half hides the edge of the glass. */
export function glassLayers(b: Rect, radius: number | null, rotation: number, stroke: number): GlassLayer[] {
  const m = Math.min(b.width, b.height), edge = Math.min(0.2 * m, Math.max(0, stroke / 2));
  const hw = b.width / 2, hh = b.height / 2, cx = b.x + hw, cy = b.y + hh;
  // the light in the axes of the unturned shape
  const t = (rotation * Math.PI) / 180, sin = Math.sin(t), cos = Math.cos(t);
  const lx = LIGHT.x * cos + LIGHT.y * sin, ly = LIGHT.y * cos - LIGHT.x * sin;
  const reach = Math.abs(lx) * hw + Math.abs(ly) * hh;
  const at = (k: number): Point => ({ x: cx + lx * reach * k, y: cy + ly * reach * k });
  // the shape made smaller by `inset` on every side, moved away from the light by `away`
  const inner = (inset: number, away = 0): GlassOutline => {
    const i = edge + inset * m;
    const box = { x: b.x + i - lx * away * m, y: b.y + i - ly * away * m, width: Math.max(0, b.width - 2 * i), height: Math.max(0, b.height - 2 * i) };
    return radius === null ? { kind: 'ellipse', ...box } : { kind: 'rect', ...box, radius: Math.max(0, Math.min(Math.max(0, radius), hw, hh) - i) };
  };
  const layer = (paths: GlassOutline[], clip: GlassOutline | null, white: boolean, stops: [number, number][]): GlassLayer =>
    ({ paths, clip, white, from: at(1), to: at(-1), stops });
  const out: GlassLayer[] = [];
  // the glass gets thicker towards its edge: darker, in steps too small to see
  for (let k = 1; k <= 16; k++) out.push(layer([inner(0), inner(0.006 * k)], null, false, [[0, 0.015], [1, 0.025]]));
  // light caught by the rim, on the side of the light and, weaker, on the other
  out.push(layer([inner(0), inner(0.014)], null, true, [[0, 0.75], [0.45, 0.05], [0.6, 0.05], [1, 0.45]]));
  // the bright crescent inside the rim: a few, each wider, so its inner edge is soft
  const around: GlassOutline = { kind: 'rect', x: b.x - b.width, y: b.y - b.height, width: 3 * b.width, height: 3 * b.height, radius: 0 };
  for (const [away, alpha] of [[0.024, 0.3], [0.031, 0.25], [0.038, 0.25], [0.045, 0.2], [0.052, 0.15], [0.059, 0.1]]) {
    out.push(layer([around, inner(0.045, away)], inner(0.045), true, [[0, alpha], [0.2, alpha], [0.5, 0], [1, 0]]));
  }
  // a reflection: a small window with four panes, bent along the edge of a round glass; two bands across a flat one
  const paths: GlassOutline[] = [];
  if (radius === null) {
    const rx = Math.max(0, hw - edge), ry = Math.max(0, hh - edge), light = Math.atan2(ly * ry, lx * rx);
    const point = (r: number, degrees: number): Point => {
      const a = light + (degrees * Math.PI) / 180;
      return { x: cx + Math.cos(a) * r * rx, y: cy + Math.sin(a) * r * ry };
    };
    const steps = [0, 1, 2, 3, 4, 5, 6];
    for (const [r0, r1] of [[0.6, 0.69], [0.71, 0.8]]) {
      for (const [a0, a1] of [[24, 38], [40, 54]]) {
        const step = (k: number) => a0 + ((a1 - a0) * k) / 6;
        paths.push({ kind: 'poly', points: [...steps.map((k) => point(r1, step(k))), ...steps.map((k) => point(r0, step(6 - k)))] });
      }
    }
  } else {
    const far = b.width + b.height;
    const side = (k: number, s: number): Point => { const p = at(k); return { x: p.x - ly * far * s, y: p.y + lx * far * s }; };
    for (const [k0, k1] of [[0.62, 0.36], [0.3, 0.22]]) paths.push({ kind: 'poly', points: [side(k0, -1), side(k0, 1), side(k1, 1), side(k1, -1)] });
  }
  const alpha = radius === null ? 0.5 : 0.16;
  out.push(layer(paths, inner(0.045), true, [[0, alpha], [1, alpha]]));
  return out;
}

/** An outline as SVG path data. */
export function outlinePath(o: GlassOutline): string {
  if (o.kind === 'poly') return `M${o.points.map((p) => `${p.x} ${p.y}`).join('L')}Z`;
  const { x, y, width: w, height: h } = o;
  if (!(w > 0 && h > 0)) return '';
  if (o.kind === 'ellipse') return `M${x} ${y + h / 2}a${w / 2} ${h / 2} 0 1 1 ${w} 0a${w / 2} ${h / 2} 0 1 1 ${-w} 0Z`;
  const r = Math.max(0, Math.min(o.radius, w / 2, h / 2)), arc = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
  return `M${x + r} ${y}h${w - 2 * r}${arc(r, r)}v${h - 2 * r}${arc(-r, r)}h${2 * r - w}${arc(-r, -r)}v${2 * r - h}${arc(r, -r)}Z`;
}
