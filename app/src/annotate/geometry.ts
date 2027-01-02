import type { Annotation, Color, Point, Rect, StampSymbol } from '../lib/types';
import { byHand } from './draftSeed';
import { isHighlight } from './highlight';
import { isLinkNote } from '../viewer/pdfLinks';
import { lineWidth } from './lineFont';

export const FONT_STACK = '"Arial Rounded MT Bold", "Helvetica Neue", "Segoe UI", Arial, "DejaVu Sans", sans-serif';
/** Arrow stroke width as a multiple of the base width w. */
export const ARROW_WIDTH = 3;
export const DEFAULT_COLOR: Color = { r: 240, g: 50, b: 110, a: 255 };
export const GREEN: Color = { r: 52, g: 199, b: 89, a: 255 };
export const RED: Color = { r: 232, g: 48, b: 48, a: 255 };
export const PILL_FILL: Color = { r: 24, g: 24, b: 24, a: 255 };

type Vec = { x: number; y: number };
/** Point at `t` of the quadratic Bézier curve from `a` to `b` with control point `c`. */
export const bezier2 = (a: Vec, c: Vec, b: Vec, t: number): Vec => {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
};

/** Quadratic control point so the centerline passes through `via` at t = 0.5 (the chord midpoint when straight). */
export function arrowControl(start: Point, end: Point, via: Point | null | undefined): Point {
  return via
    ? { x: 2 * via.x - (start.x + end.x) / 2, y: 2 * via.y - (start.y + end.y) / 2 }
    : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
}

/** Arrow centerline: a point and a unit tangent for t in [0, 1]. */
export interface ArrowCenter { at(t: number): Vec; tan(t: number): Vec }
const TAU = 2 * Math.PI;
/**
 * The arrow's centerline: straight without `via`, else the circular arc from start through `via` to end.
 * An arc keeps the same curvature all along, so even an extreme bend stays smooth (a quadratic
 * curve would fold into a sharp corner). Nearly collinear points fall back to the quadratic.
 * With `via2` too: the smooth two-bend curve of `twoBendCenter`. `via2` without `via` is ignored.
 * Mirrors `Curve::new` in sc-annotate.
 */
export function arrowCenter(start: Point, end: Point, via: Point | null | undefined, via2?: Point | null): ArrowCenter {
  if (via && via2) return twoBendCenter(start, via, via2, end);
  const quad = (): ArrowCenter => {
    const C = arrowControl(start, end, via);
    const chord = Math.hypot(end.x - start.x, end.y - start.y);
    return {
      at: (t) => bezier2(start, C, end, t),
      tan: (t) => {
        const dx = 2 * (1 - t) * (C.x - start.x) + 2 * t * (end.x - C.x), dy = 2 * (1 - t) * (C.y - start.y) + 2 * t * (end.y - C.y);
        const m = Math.hypot(dx, dy);
        if (m < 1e-9) return chord > 0 ? { x: (end.x - start.x) / chord, y: (end.y - start.y) / chord } : { x: 1, y: 0 };
        return { x: dx / m, y: dy / m };
      },
    };
  };
  if (!via) return quad();
  const { x: ax, y: ay } = start, { x: bx, y: by } = via, { x: cx, y: cy } = end;
  const scale = Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - ax, cy - ay), Math.hypot(cx - bx, cy - by));
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (!(scale > 0) || Math.abs(d) < 1e-3 * scale * scale) return quad();
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  const norm = (v: number) => ((v % TAU) + TAU) % TAU;
  const a0 = Math.atan2(ay - uy, ax - ux), am = Math.atan2(by - uy, bx - ux), a1 = Math.atan2(cy - uy, cx - ux);
  const d01 = norm(a1 - a0), sweep = norm(am - a0) < d01 ? d01 : d01 - TAU, sg = Math.sign(sweep) || 1;
  return {
    at: (t) => { const th = a0 + sweep * t; return { x: ux + r * Math.cos(th), y: uy + r * Math.sin(th) }; },
    tan: (t) => { const th = a0 + sweep * t; return { x: -Math.sin(th) * sg, y: Math.cos(th) * sg }; },
  };
}

/**
 * Two bends: three cubic Bézier curves from `p0` through `p1` and `p2` to `p3`, the natural cubic spline of the four
 * points (centripetal knots). Direction and curvature are continuous at the joins, and the curvature is 0 at both ends,
 * so the head sits on a nearly straight part. Mirrors `spline` in sc-annotate.
 */
function twoBendCenter(p0: Point, p1: Point, p2: Point, p3: Point): ArrowCenter {
  const P = [p0, p1, p2, p3];
  const raw = [0, 1, 2].map((i) => Math.sqrt(Math.hypot(P[i + 1].x - P[i].x, P[i + 1].y - P[i].y)));
  const sum = raw[0] + raw[1] + raw[2];
  // points on top of each other keep a short knot interval: nothing divides by 0
  const h = raw.map((v) => (sum > 0 ? Math.max(v, 1e-3 * sum) : 1));
  const axis = (k: 'x' | 'y'): number[] => {
    const s = [0, 1, 2].map((i) => (P[i + 1][k] - P[i][k]) / h[i]);
    // second derivatives at the two inner points (0 at the ends)
    const a = 2 * (h[0] + h[1]), b = h[1], d = 2 * (h[1] + h[2]), r1 = 6 * (s[1] - s[0]), r2 = 6 * (s[2] - s[1]), q = a * d - b * b;
    const m1 = (r1 * d - b * r2) / q, m2 = (a * r2 - b * r1) / q;
    return [s[0] - (h[0] * m1) / 6, s[0] + (h[0] * m1) / 3, s[2] - (h[2] * m2) / 3, s[2] + (h[2] * m2) / 6];
  };
  const mx = axis('x'), my = axis('y'), total = h[0] + h[1] + h[2];
  const seg = [0, 1, 2].map((i) => [
    P[i], { x: P[i].x + (mx[i] * h[i]) / 3, y: P[i].y + (my[i] * h[i]) / 3 },
    { x: P[i + 1].x - (mx[i + 1] * h[i]) / 3, y: P[i + 1].y - (my[i + 1] * h[i]) / 3 }, P[i + 1],
  ]);
  const locate = (t: number): [number, number] => {
    if (t >= 1) return [2, 1];
    const v = t * total;
    if (v < h[0]) return [0, v / h[0]];
    if (v < h[0] + h[1]) return [1, (v - h[0]) / h[1]];
    return [2, Math.min((v - h[0] - h[1]) / h[2], 1)];
  };
  return {
    at: (t) => {
      const [i, u] = locate(t), [a, b, c, d] = seg[i], w = 1 - u;
      const k0 = w * w * w, k1 = 3 * w * w * u, k2 = 3 * w * u * u, k3 = u * u * u;
      return { x: k0 * a.x + k1 * b.x + k2 * c.x + k3 * d.x, y: k0 * a.y + k1 * b.y + k2 * c.y + k3 * d.y };
    },
    tan: (t) => {
      const [i, u] = locate(t), [a, b, c, d] = seg[i], w = 1 - u;
      const k0 = w * w, k1 = 2 * w * u, k2 = u * u;
      const dx = k0 * (b.x - a.x) + k1 * (c.x - b.x) + k2 * (d.x - c.x), dy = k0 * (b.y - a.y) + k1 * (c.y - b.y) + k2 * (d.y - c.y);
      const m = Math.hypot(dx, dy);
      if (m >= 1e-9) return { x: dx / m, y: dy / m };
      const ex = p3.x - p0.x, ey = p3.y - p0.y, e = Math.hypot(ex, ey);
      return e > 0 ? { x: ex / e, y: ey / e } : { x: 1, y: 0 };
    },
  };
}

type Arrow = Extract<Annotation, { kind: 'arrow' }>;
/** `a` with its ends and bend points carried by `f` (every other field as it is). */
export function mapArrowPoints(a: Arrow, f: (p: Point) => Point): Arrow {
  return { ...a, start: f(a.start), end: f(a.end), via: a.via ? f(a.via) : a.via, ...(a.via2 ? { via2: f(a.via2) } : {}) };
}
/** `a` without any bend. */
export function straightenArrow(a: Arrow): Arrow {
  const { via2: _via2, ...rest } = a; void _via2;
  return { ...rest, via: null };
}

/** Centerline sample at parameter t. */
export function arrowPoint(start: Point, end: Point, via: Point | null | undefined, t: number): Point {
  return arrowCenter(start, end, via).at(t);
}
/** Steps along the shaft of an arrow (and of a plain line): more with two bends, whose turns can be tight. `shaft_steps` in sc-annotate. */
const shaftSteps = (via: Point | null | undefined, via2: Point | null | undefined) => (via && via2 ? 96 : 32);
/** Centerline as `n` + 1 points (plain lines, hit-testing, bounds). */
export function arrowCurve(start: Point, end: Point, via: Point | null | undefined, via2?: Point | null, n = shaftSteps(via, via2)): Point[] {
  const c = arrowCenter(start, end, via, via2);
  return Array.from({ length: n + 1 }, (_, k) => c.at(k / n));
}

/**
 * The arrow's own axes: its length `L` and `map(s, d)`, the point at arc length `s` along the centerline and `d` to its
 * side. Null when the centerline is shorter than 1 px or an input is not finite. Mirrors `Frame` in sc-annotate.
 */
export function arrowFrame(start: Point, end: Point, via: Point | null | undefined, via2: Point | null | undefined): { L: number; map(s: number, d: number): Point } | null {
  if ([start, end, via, via2].some((v) => v && !(Number.isFinite(v.x) && Number.isFinite(v.y)))) return null;
  const center = arrowCenter(start, end, via, via2);
  const SAMPLES = 64;
  const ell = [0];
  let prev = start;
  for (let k = 1; k <= SAMPLES; k++) {
    const q = center.at(k / SAMPLES);
    ell.push(ell[k - 1] + Math.hypot(q.x - prev.x, q.y - prev.y));
    prev = q;
  }
  const L = ell[SAMPLES];
  if (!(L >= 1)) return null;

  const tangent = center.tan;
  const frame = (s: number): { p: Vec; n: Vec } => {
    if (s < 0) { const T = tangent(0); return { p: { x: start.x + s * T.x, y: start.y + s * T.y }, n: { x: -T.y, y: T.x } }; }
    let k = 0;
    while (k < SAMPLES - 1 && !(ell[k] <= s && s <= ell[k + 1])) k++;
    const seg = ell[k + 1] - ell[k];
    const t = k / SAMPLES + (seg > 0 ? (s - ell[k]) / seg / SAMPLES : 0);
    const T = tangent(t);
    return { p: center.at(t), n: { x: -T.y, y: T.x } };
  };
  return { L, map: (s, d) => { const f = frame(s); return { x: f.p.x + d * f.n.x, y: f.p.y + d * f.n.y }; } };
}

/**
 * Curved, tapered arrow outline (geometry rules v3): one closed polygon of 102 points (230 with two bends), or null when
 * the centerline is shorter than 1 px or an input is not finite. Mirrors `arrow_outline` in sc-annotate.
 */
export function arrowOutline(start: Point, end: Point, via: Point | null | undefined, via2: Point | null | undefined, width: number): Point[] | null {
  const w = width, axes = Number.isFinite(w) ? arrowFrame(start, end, via, via2) : null;
  if (!axes) return null;
  const { L, map } = axes;

  const h = Math.min(Math.max(3.6 * w, 12), 0.6 * L);
  const hw = 0.48 * h;
  const t1 = Math.min(0.5 * w, 0.8 * hw);
  const t0 = Math.min(Math.max(0.5, 0.15 * w), t1);
  const sn = L - 0.75 * h, sb = L - h;

  const steps = shaftSteps(via, via2);
  const side = (sg: number): Point[] => {
    const out: Point[] = [];
    for (let i = 0; i <= steps; i++) { const f = i / steps; out.push(map(f * sn, sg * (t0 + (t1 - t0) * Math.pow(f, 0.7)))); }
    for (let j = 1; j <= 8; j++) {
      const q = bezier2({ x: sn, y: sg * t1 }, { x: sn - 0.05 * h, y: sg * (t1 + hw) / 2 }, { x: sb, y: sg * hw }, j / 8);
      out.push(map(q.x, q.y));
    }
    for (let j = 1; j <= 7; j++) {
      const q = bezier2({ x: sb, y: sg * hw }, { x: L - 0.5 * h, y: sg * 0.56 * hw }, { x: L, y: 0 }, j / 8);
      out.push(map(q.x, q.y));
    }
    return out;
  };
  const out = [...side(1), map(L, 0), ...side(-1).reverse()];
  for (let k = 1; k <= 5; k++) out.push(map(-t0 * Math.sin((k * Math.PI) / 6), -t0 * Math.cos((k * Math.PI) / 6)));
  return out;
}

/**
 * Corner radius of a rounded rectangle (on the stroke's center line), after the original: it grows with the shape, about
 * 14% of its smaller side, and never gets tighter than the stroke so the inner corner stays round too.
 */
export const roundedCornerRadius = (width: number, height: number, stroke: number) =>
  Math.max(stroke, 0.14 * Math.min(Math.abs(width), Math.abs(height)));

export const clampCornerRadius = (r: number, width: number, height: number) =>
  Math.max(0, Math.min(r, width / 2, height / 2));

/** Halo half-width o per the rules. */
export const haloStroked = (w: number) => Math.max(1, 0.18 * w);
export const haloArrow = (w: number) => Math.max(1, 0.12 * w);
export const haloText = (size: number) => 0.12 * size;
export const haloStamp = (r: number) => Math.max(1.5, 0.1 * r);
export const haloEmoji = (size: number) => Math.max(1.5, 0.05 * size);
export const shadowStroked = (w: number) => Math.max(1, 0.12 * w);
export const shadowText = (size: number) => 0.06 * size;
export const shadowStamp = (r: number) => 0.08 * r;
export const shadowEmoji = (size: number) => 0.04 * size;

export type SymbolShape =
  | { type: 'polyline'; points: Point[]; width: number }
  | { type: 'lines'; segments: [Point, Point][]; width: number }
  | { type: 'path'; d: string; /** extra stroked part (round caps) */ strokeD?: string; stroke?: number }
  | { type: 'glyph'; text: string; fontSize: number; baselineY: number };

const HEART: number[][] = [
  [0, 0.42], [-0.1, 0.34, -0.52, 0.08, -0.52, -0.14], [-0.52, -0.38, -0.22, -0.48, 0, -0.24],
  [0.22, -0.48, 0.52, -0.38, 0.52, -0.14], [0.52, 0.08, 0.1, 0.34, 0, 0.42],
];

export function starPoints(c: Point, r: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < 10; i++) {
    const rad = (i % 2 === 0 ? 0.5 : 0.21) * r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    out.push({ x: c.x + Math.cos(a) * rad, y: c.y + Math.sin(a) * rad });
  }
  return out;
}

/** White symbol drawn on the stamp circle; coordinates are scaled by r and centered on c. */
export function stampSymbol(symbol: StampSymbol, c: Point, r: number): SymbolShape {
  const P = (x: number, y: number): Point => ({ x: c.x + x * r, y: c.y + y * r });
  const f = (n: number) => +n.toFixed(3);
  switch (symbol) {
    case 'check': return { type: 'polyline', points: [P(-0.42, 0.02), P(-0.12, 0.32), P(0.44, -0.3)], width: 0.2 * r };
    case 'cross': return { type: 'lines', segments: [[P(-0.32, -0.32), P(0.32, 0.32)], [P(-0.32, 0.32), P(0.32, -0.32)]], width: 0.2 * r };
    case 'heart': {
      const pt = (x: number, y: number) => `${f(c.x + x * r)} ${f(c.y + y * r)}`;
      const d = `M ${pt(HEART[0][0], HEART[0][1])} ` + HEART.slice(1).map((s) => `C ${pt(s[0], s[1])} ${pt(s[2], s[3])} ${pt(s[4], s[5])}`).join(' ') + ' Z';
      return { type: 'path', d };
    }
    case 'star': return { type: 'path', d: 'M ' + starPoints(c, r).map((p) => `${f(p.x)} ${f(p.y)}`).join(' L ') + ' Z' };
    case 'question': case 'exclamation': case 'info': {
      const fontSize = 1.25 * r;
      return { type: 'glyph', text: symbol === 'question' ? '?' : symbol === 'info' ? 'i' : '!', fontSize, baselineY: c.y + 0.43 * fontSize };
    }
    case 'flag': return { type: 'path', d: `M ${f(c.x - 0.22 * r)} ${f(c.y - 0.4 * r)} L ${f(c.x + 0.42 * r)} ${f(c.y - 0.2 * r)} L ${f(c.x - 0.22 * r)} ${f(c.y + 0.02 * r)} Z`,
      strokeD: `M ${f(c.x - 0.26 * r)} ${f(c.y + 0.42 * r)} L ${f(c.x - 0.26 * r)} ${f(c.y - 0.4 * r)}`, stroke: 0.14 * r };
    case 'lock': return { type: 'path', d: `M ${f(c.x - 0.34 * r)} ${f(c.y - 0.06 * r)} h ${f(0.68 * r)} v ${f(0.5 * r)} h ${f(-0.68 * r)} Z`,
      strokeD: `M ${f(c.x - 0.2 * r)} ${f(c.y - 0.06 * r)} C ${f(c.x - 0.2 * r)} ${f(c.y - 0.46 * r)} ${f(c.x + 0.2 * r)} ${f(c.y - 0.46 * r)} ${f(c.x + 0.2 * r)} ${f(c.y - 0.06 * r)}`, stroke: 0.13 * r };
    case 'pause': return { type: 'path', d: [-0.28, 0.1].map((x) => `M ${f(c.x + x * r)} ${f(c.y - 0.32 * r)} h ${f(0.18 * r)} v ${f(0.64 * r)} h ${f(-0.18 * r)} Z`).join(' ') };
  }
}

/** Side of the square a stamp icon's 24 px grid is mapped to, in radii, centered on the disc. Fluent icons keep about
 * 2 px of margin in their grid, so the drawing is about one radius wide, like the built-in symbols. Keep in step with
 * `BOX` in crates/sc-annotate/src/icons.rs. */
export const STAMP_ICON_BOX = 1.2;
/** The SVG transform placing a stamp icon's 24 x 24 grid in the disc of radius `r` centered on `c`. */
export function stampIconTransform(c: Point, r: number): string {
  const side = STAMP_ICON_BOX * r;
  return `translate(${c.x - side / 2} ${c.y - side / 2}) scale(${side / 24})`;
}

export interface LabelLayout { pill: Rect; rx: number; textX: number; baselineY: number; fontSize: number }
/** Stamp label pill: right edge at position.x, left edge at x - r - pad - textWidth - pad. */
export function stampLabelLayout(pos: Point, r: number, textWidth: number): LabelLayout {
  const ts = 0.62 * r, pad = 0.45 * r, height = 1.15 * r;
  const left = pos.x - r - pad - textWidth - pad;
  return { pill: { x: left, y: pos.y - height / 2, width: pos.x - left, height }, rx: height / 2, textX: left + pad, baselineY: pos.y + 0.36 * ts, fontSize: ts };
}

export interface TextLayout { lines: string[]; baselines: number[]; lineHeight: number; background: Rect | null }
export function textLayout(position: Point, content: string, size: number, hasBackground: boolean, measure: (line: string) => number): TextLayout {
  const lines = content.split('\n');
  const lineHeight = 1.25 * size;
  const baselines = lines.map((_, i) => position.y + 0.8 * size + i * lineHeight);
  let background: Rect | null = null;
  if (hasBackground) {
    const maxW = Math.max(0, ...lines.map(measure));
    background = { x: position.x - 0.2 * size, y: position.y - 0.2 * size, width: maxW + 0.4 * size, height: lines.length * lineHeight + 0.4 * size };
  }
  return { lines, baselines, lineHeight, background };
}

export interface MarkerLayout { fontSize: number; baselineY: number }
export function markerLayout(position: Point, radius: number): MarkerLayout {
  const fontSize = 1.1 * radius;
  return { fontSize, baselineY: position.y + 0.38 * fontSize };
}

export function defaultStrokeWidth(w: number, h: number): number {
  return Math.max(2, Math.round(Math.min(w, h) / 300));
}

export function normRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}
export function snapRect(r: Rect, imgW: number, imgH: number): Rect {
  const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(imgW, Math.ceil(r.x + r.width)), y1 = Math.min(imgH, Math.ceil(r.y + r.height));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

export const rgba = (c: Color, alphaOverride?: number) =>
  `rgba(${c.r},${c.g},${c.b},${(alphaOverride ?? c.a / 255).toFixed(3)})`;

let counter = 0;
export const newId = () => `a${Date.now().toString(36)}${(counter++).toString(36)}`;

// ---------- rotation, bounds, hit-testing, editing (pure) ----------

/** Width of a line of bold text; `hand`: in the handwriting of the Draft style. */
export type Measure = (line: string, size: number, hand?: boolean) => number;
export const approxMeasure: Measure = (s, size) => s.length * size * 0.58;

export const padRect = (r: Rect, p: number): Rect => ({ x: r.x - p, y: r.y - p, width: r.width + 2 * p, height: r.height + 2 * p });
export const rectCenter = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const union = (a: Rect, b: Rect): Rect => {
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
  return { x: x0, y: y0, width: Math.max(a.x + a.width, b.x + b.width) - x0, height: Math.max(a.y + a.height, b.y + b.height) - y0 };
};
export const unionAll = (rs: Rect[]): Rect | null => (rs.length ? rs.reduce(union) : null);
export function boundsOfPoints(pts: Point[]): Rect {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { x: x0, y: y0, width: Math.max(...xs) - x0, height: Math.max(...ys) - y0 };
}
export const rectCorners = (r: Rect): Point[] => [
  { x: r.x, y: r.y }, { x: r.x + r.width, y: r.y }, { x: r.x + r.width, y: r.y + r.height }, { x: r.x, y: r.y + r.height },
];

/** Rotate p by `deg` degrees clockwise on screen (y down) around c. */
export function rotatePoint(p: Point, c: Point, deg: number): Point {
  if (!deg) return p;
  const r = (deg * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r), dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * cs - dy * sn, y: c.y + dx * sn + dy * cs };
}

/** The corners of a triangle before its rotation: top, bottom right, bottom left. `triangle_points` in sc-annotate. */
export function trianglePoints(b: Rect, apex = 0.5): [Point, Point, Point] {
  const k = Number.isFinite(apex) ? Math.min(1, Math.max(0, apex)) : 0.5;
  return [{ x: b.x + k * b.width, y: b.y }, { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height }];
}
/**
 * The box, rotation and `apex` of the triangle with these corners: `top` above the side from `p` to `q`, or above the
 * longest side when `top` is not over that one (`apex` must stay in 0..1). `apex` is not rounded to 0.5.
 */
export function triangleFrom(top: Point, p: Point, q: Point): { bounds: Rect; rotation: number; apex: number } {
  // the side runs left to right as seen with `top` above it
  if ((q.x - p.x) * (top.y - p.y) - (q.y - p.y) * (top.x - p.x) > 0) [p, q] = [q, p];
  const w = Math.hypot(q.x - p.x, q.y - p.y), ux = w > 0 ? (q.x - p.x) / w : 1, uy = w > 0 ? (q.y - p.y) / w : 0;
  const along = (top.x - p.x) * ux + (top.y - p.y) * uy, h = Math.abs((top.y - p.y) * ux - (top.x - p.x) * uy);
  if (along < -1e-9 * w || along > w * (1 + 1e-9)) {
    // the side opposite the widest angle always has the third corner over it
    return Math.hypot(top.x - p.x, top.y - p.y) > Math.hypot(top.x - q.x, top.y - q.y) ? triangleFrom(q, top, p) : triangleFrom(p, q, top);
  }
  const cx = p.x + (ux * w) / 2 + (uy * h) / 2, cy = p.y + (uy * w) / 2 - (ux * h) / 2;
  return { bounds: { x: cx - w / 2, y: cy - h / 2, width: w, height: h }, rotation: (Math.atan2(uy, ux) * 180) / Math.PI, apex: w > 0 ? Math.min(1, Math.max(0, along / w)) : 0.5 };
}
const inTriangle = (p: Point, a: Point, b: Point, c: Point): boolean => {
  const side = (m: Point, n: Point) => (n.x - m.x) * (p.y - m.y) - (n.y - m.y) * (p.x - m.x);
  const s = [side(a, b), side(b, c), side(c, a)];
  return s.every((v) => v >= 0) || s.every((v) => v <= 0);
};

export type Rotatable = Extract<Annotation, { rotation?: number }>;
export const isRotatable = (a: Annotation): a is Rotatable => a.kind !== 'arrow' && a.kind !== 'pen' && a.kind !== 'redaction';
export const rotationOf = (a: Annotation): number => (isRotatable(a) ? a.rotation ?? 0 : 0);

/** Rotation pivot from model data only (null for kinds that cannot rotate). */
export function pivotOf(a: Annotation): Point | null {
  switch (a.kind) {
    case 'rect': case 'ellipse': case 'triangle': case 'highlight': case 'image': return rectCenter(a.bounds);
    case 'text': case 'marker': case 'stamp': return a.position;
    case 'emoji': return a.center;
    default: return null;
  }
}

/** Unrotated body bounds (stroke included, halo not). */
export function bodyBox(a: Annotation, measure: Measure = approxMeasure): Rect {
  switch (a.kind) {
    case 'arrow':
      if (a.head === false) return padRect(boundsOfPoints(arrowCurve(a.start, a.end, a.via, a.via2)), a.stroke.width / 2);
      return boundsOfPoints(arrowOutline(a.start, a.end, a.via, a.via2, a.stroke.width) ?? [a.start, ...(a.via ? [a.via] : []), a.end]);
    case 'rect': case 'ellipse': case 'triangle': return isHighlight(a) ? a.bounds : padRect(a.bounds, (a.stroke?.width ?? 0) / 2);
    case 'highlight': case 'redaction': case 'image': return a.bounds;
    case 'text': {
      const l = textLayout(a.position, a.content, a.size, false, () => 0);
      const line = a.line;
      let w = Math.max(0, ...l.lines.map((s) => (line ? lineWidth(s, a.size, line) : measure(s, a.size, byHand(a)))));
      // an edited line with nothing left in it keeps the place of the original (so it can still be selected)
      if (line && !a.content.trim()) w = line.box.width;
      return { x: a.position.x, y: a.position.y, width: w, height: l.lines.length * l.lineHeight };
    }
    case 'marker': return { x: a.position.x - a.radius, y: a.position.y - a.radius, width: 2 * a.radius, height: 2 * a.radius };
    case 'stamp': {
      const c = { x: a.position.x - a.radius, y: a.position.y - a.radius, width: 2 * a.radius, height: 2 * a.radius };
      if (!a.label) return c;
      return union(c, stampLabelLayout(a.position, a.radius, measure(a.label, 0.62 * a.radius, byHand(a))).pill);
    }
    case 'emoji': return { x: a.center.x - a.size / 2, y: a.center.y - a.size / 2, width: a.size, height: a.size };
    case 'pen': {
      const b = boundsOfPoints(a.points);
      return padRect(b, a.stroke.width / 2);
    }
  }
}

/** The box handles and selection frames use: the exact `bounds` for box kinds, else the body bounds. Unrotated. */
export function frameBox(a: Annotation, measure: Measure = approxMeasure): Rect {
  return hasRectBounds(a) ? a.bounds : bodyBox(a, measure);
}

/** The four corners of the (rotated) body box, in document px. */
export function annotationCorners(a: Annotation, measure: Measure = approxMeasure): Point[] {
  const corners = rectCorners(bodyBox(a, measure)), rot = rotationOf(a), pv = pivotOf(a);
  return rot && pv ? corners.map((p) => rotatePoint(p, pv, rot)) : corners;
}

/** Axis-aligned bounds of the rotated body (no halo). */
export function annotationBounds(a: Annotation, measure: Measure = approxMeasure): Rect {
  return rotationOf(a) ? boundsOfPoints(annotationCorners(a, measure)) : bodyBox(a, measure);
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
export const inRect = (p: Point, r: Rect, tol = 0) =>
  p.x >= r.x - tol && p.x <= r.x + r.width + tol && p.y >= r.y - tol && p.y <= r.y + r.height + tol;
export const rectsIntersect = (a: Rect, b: Rect) =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

function distToRectOutline(p: Point, r: Rect): number {
  const cx = Math.max(r.x, Math.min(p.x, r.x + r.width)), cy = Math.max(r.y, Math.min(p.y, r.y + r.height));
  if (cx !== p.x || cy !== p.y) return Math.hypot(p.x - cx, p.y - cy); // outside
  return Math.min(p.x - r.x, r.x + r.width - p.x, p.y - r.y, r.y + r.height - p.y);
}

type Shape = Extract<Annotation, { kind: 'rect' | 'ellipse' | 'triangle' }>;
/** Width of the line drawn around a shape. */
const lineOf = (a: Shape): number => (isHighlight(a) ? 0 : a.stroke?.width ?? 0);
/** Whether a shape covers what is behind it: filled, a highlight or a magnifier. */
const covers = (a: Shape): boolean => !!a.fill || isHighlight(a) || (a.kind !== 'triangle' && a.magnify != null);

function hitUnrotated(a: Annotation, p: Point, tol: number, measure: Measure): boolean {
  switch (a.kind) {
    case 'arrow': {
      const c = arrowCurve(a.start, a.end, a.via, a.via2);
      const d = (a.head === false ? a.stroke.width / 2 : a.stroke.width * 0.75) + tol;
      for (let i = 1; i < c.length; i++) if (distToSegment(p, c[i - 1], c[i]) <= d) return true;
      return false;
    }
    case 'rect': {
      if (covers(a) && inRect(p, a.bounds, tol)) return true;
      return distToRectOutline(p, a.bounds) <= lineOf(a) / 2 + tol && inRect(p, padRect(a.bounds, tol + lineOf(a)));
    }
    case 'ellipse': {
      const rx = a.bounds.width / 2, ry = a.bounds.height / 2;
      if (rx < 1e-6 || ry < 1e-6) return inRect(p, a.bounds, tol);
      const nx = (p.x - a.bounds.x - rx) / rx, ny = (p.y - a.bounds.y - ry) / ry;
      const d = Math.hypot(nx, ny);
      if (covers(a) && d <= 1) return true;
      return Math.abs(d - 1) * Math.min(rx, ry) <= lineOf(a) / 2 + tol;
    }
    case 'triangle': {
      const [t, r, l] = trianglePoints(a.bounds, a.apex);
      if (covers(a) && inTriangle(p, t, r, l)) return true;
      return Math.min(distToSegment(p, t, r), distToSegment(p, r, l), distToSegment(p, l, t)) <= lineOf(a) / 2 + tol;
    }
    case 'highlight': case 'redaction': case 'image': return inRect(p, a.bounds, tol);
    case 'text': case 'marker': case 'emoji': return inRect(p, bodyBox(a, measure), tol);
    case 'stamp': {
      if (Math.hypot(p.x - a.position.x, p.y - a.position.y) <= a.radius + tol) return true;
      return a.label ? inRect(p, bodyBox(a, measure), tol) : false;
    }
    case 'pen': {
      const hw = a.stroke.width / 2 + tol;
      if (a.points.length === 1) return Math.hypot(p.x - a.points[0].x, p.y - a.points[0].y) <= hw;
      for (let i = 1; i < a.points.length; i++) if (distToSegment(p, a.points[i - 1], a.points[i]) <= hw) return true;
      return false;
    }
  }
}

/** Hit test with tolerance `tol` in document px (screen tolerance / scale). Honors rotation. */
export function hitTest(a: Annotation, p: Point, tol: number, measure: Measure = approxMeasure): boolean {
  if (isLinkNote(a)) return false; // a link note is not something the user sees or picks
  const rot = rotationOf(a), pv = pivotOf(a);
  return hitUnrotated(a, rot && pv ? rotatePoint(p, pv, -rot) : p, tol, measure);
}

/**
 * Topmost annotation under p. Redactions sit below every other annotation (they are applied to the image
 * first) and image layers below the redactions, so they are tested last.
 */
export function hitTopmost(list: Annotation[], p: Point, tol: number, measure: Measure = approxMeasure): Annotation | null {
  // paint order from the top: everything else, then redactions, then image layers (part of the picture)
  for (const tier of [(k: string) => k !== 'redaction' && k !== 'image', (k: string) => k === 'redaction', (k: string) => k === 'image']) {
    for (let i = list.length - 1; i >= 0; i--) if (tier(list[i].kind) && hitTest(list[i], p, tol, measure)) return list[i];
  }
  return null;
}

/**
 * Image layers are part of the picture: they go first (array order), then the redactions (pixelate, blur and "remove" previews, then solid
 * blocks, solid always wins), then everything else in order.
 */
export function paintOrder(list: Annotation[]): Annotation[] {
  const rank = (a: Annotation) => (a.kind === 'image' ? 0 : a.kind === 'redaction' ? (a.method === 'solid' ? 2 : 1) : 3);
  return [...list].sort((a, b) => rank(a) - rank(b)); // stable: array order within a rank
}

export function translateAnnotation(a: Annotation, dx: number, dy: number): Annotation {
  const mv = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
  const mr = (r: Rect): Rect => ({ ...r, x: r.x + dx, y: r.y + dy });
  switch (a.kind) {
    case 'arrow': return mapArrowPoints(a, mv);
    case 'rect': case 'ellipse': case 'triangle': case 'highlight': case 'redaction': case 'image': return { ...a, bounds: mr(a.bounds) };
    case 'text': case 'marker': case 'stamp': return { ...a, position: mv(a.position) };
    case 'emoji': return { ...a, center: mv(a.center) };
    case 'pen': return { ...a, points: a.points.map(mv) };
  }
}

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const HANDLES: HandleId[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
export function handlePoint(r: Rect, h: HandleId): Point {
  const x = h.includes('w') ? r.x : h.includes('e') ? r.x + r.width : r.x + r.width / 2;
  const y = h.includes('n') ? r.y : h.includes('s') ? r.y + r.height : r.y + r.height / 2;
  return { x, y };
}
export function hitHandle(r: Rect, p: Point, tol: number): HandleId | null {
  for (const h of HANDLES) { const q = handlePoint(r, h); if (Math.abs(q.x - p.x) <= tol && Math.abs(q.y - p.y) <= tol) return h; }
  return null;
}
/** Move handle `h` of `r` to point p (rect stays normalized). */
export function resizeRect(r: Rect, h: HandleId, p: Point): Rect {
  let x0 = r.x, y0 = r.y, x1 = r.x + r.width, y1 = r.y + r.height;
  if (h.includes('w')) x0 = p.x; if (h.includes('e')) x1 = p.x;
  if (h.includes('n')) y0 = p.y; if (h.includes('s')) y1 = p.y;
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
}
export const hasRectBounds = (a: Annotation): a is Extract<Annotation, { bounds: Rect }> => 'bounds' in a;

/** A showcase of v3: curved arrow, rotated text, emoji sticker, black-bordered shape, plus the v2 kinds. */
export function demoAnnotations(W: number, H: number): Annotation[] {
  const w = defaultStrokeWidth(W, H);
  const pink = DEFAULT_COLOR;
  const white = { r: 255, g: 255, b: 255, a: 255 };
  const black = { r: 0, g: 0, b: 0, a: 255 };
  const R = 5 * w;
  const P = (fx: number, fy: number): Point => ({ x: W * fx, y: H * fy });
  const B = (fx: number, fy: number, fw: number, fh: number): Rect => ({ x: W * fx, y: H * fy, width: W * fw, height: H * fh });
  return [
    { kind: 'redaction', id: newId(), bounds: B(0.42, 0.78, 0.14, 0.05), method: 'solid' },
    { kind: 'redaction', id: newId(), bounds: B(0.44, 0.84, 0.16, 0.08), method: 'pixelate' },
    { kind: 'highlight', id: newId(), bounds: B(0.08, 0.1, 0.22, 0.05), color: { r: 255, g: 204, b: 0, a: 115 } },
    { kind: 'pen', id: newId(), highlighter: true, stroke: { color: { r: 255, g: 204, b: 0, a: 115 }, width: 6 * w },
      points: Array.from({ length: 24 }, (_, i) => ({ x: W * (0.1 + i * 0.01), y: H * (0.2 + 0.006 * Math.sin(i / 3)) })) },
    { kind: 'rect', id: newId(), bounds: B(0.1, 0.27, 0.46, 0.3), stroke: { color: pink, width: w }, fill: null, cornerRadius: roundedCornerRadius(0.46 * W, 0.3 * H, w), outline: black },
    { kind: 'arrow', id: newId(), start: P(0.1, 0.66), end: P(0.04, 0.6), stroke: { color: pink, width: ARROW_WIDTH * w } },
    { kind: 'arrow', id: newId(), start: P(0.2, 0.7), end: P(0.5, 0.82), via: P(0.3, 0.84), stroke: { color: pink, width: ARROW_WIDTH * w } },
    { kind: 'text', id: newId(), position: P(0.14, 0.64), content: 'Blur tool', color: pink, size: 8 * w, background: null },
    { kind: 'text', id: newId(), position: P(0.62, 0.78), content: 'Best screenshot editing app', color: pink, size: 8 * w, background: null, rotation: -8 },
    { kind: 'stamp', id: newId(), position: P(0.7, 0.45), symbol: 'check', color: GREEN, radius: R, label: 'Approved' },
    { kind: 'emoji', id: newId(), center: P(0.86, 0.56), size: 14 * w, glyph: '1f600' },
    { kind: 'emoji', id: newId(), center: P(0.78, 0.2), size: 14 * w, glyph: '2764', rotation: 15 },
    { kind: 'marker', id: newId(), position: P(0.9, 0.3), number: 1, color: pink, radius: R },
    { kind: 'ellipse', id: newId(), bounds: B(0.66, 0.1, 0.2, 0.1), stroke: { color: white, width: w }, fill: null, outline: black },
  ];
}
