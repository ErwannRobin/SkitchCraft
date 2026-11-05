import type { Annotation, Color, Point, Rect, StampSymbol } from '../lib/types';

export const FONT_STACK = '"Arial Rounded MT Bold", "Helvetica Neue", "Segoe UI", Arial, "DejaVu Sans", sans-serif';
export const DEFAULT_COLOR: Color = { r: 240, g: 50, b: 110, a: 255 };
export const GREEN: Color = { r: 52, g: 199, b: 89, a: 255 };
export const RED: Color = { r: 232, g: 48, b: 48, a: 255 };
export const PILL_FILL: Color = { r: 24, g: 24, b: 24, a: 255 };

/** Tapered arrow polygon (geometry rules v2). Null when L < 1. */
export function arrowPolygon(start: Point, end: Point, w: number): Point[] | null {
  const dx = end.x - start.x, dy = end.y - start.y;
  const L = Math.hypot(dx, dy);
  if (L < 1) return null;
  const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
  const h = Math.min(Math.max(3 * w, 10), 0.6 * L);
  const hw = 0.45 * h;
  const B = { x: end.x - ux * h, y: end.y - uy * h };
  const t0 = Math.max(0.5, 0.15 * w), t1 = 0.5 * w;
  const P = (b: Point, n: number): Point => ({ x: b.x + nx * n, y: b.y + ny * n });
  return [P(start, t0), P(B, t1), P(B, hw), end, P(B, -hw), P(B, -t1), P(start, -t0)];
}

export const clampCornerRadius = (r: number, width: number, height: number) =>
  Math.max(0, Math.min(r, width / 2, height / 2));

/** Halo half-width o per the rules. */
export const haloStroked = (w: number) => Math.max(1, 0.18 * w);
export const haloArrow = (w: number) => Math.max(1, 0.12 * w);
export const haloText = (size: number) => 0.12 * size;
export const haloStamp = (r: number) => Math.max(1.5, 0.1 * r);
export const shadowStroked = (w: number) => Math.max(1, 0.12 * w);
export const shadowText = (size: number) => 0.06 * size;
export const shadowStamp = (r: number) => 0.08 * r;

export type SymbolShape =
  | { type: 'polyline'; points: Point[]; width: number }
  | { type: 'lines'; segments: [Point, Point][]; width: number }
  | { type: 'path'; d: string }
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

/** White symbol drawn on the stamp circle; coordinates are scaled by r and centred on c. */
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
    case 'question': case 'exclamation': {
      const fontSize = 1.25 * r;
      return { type: 'glyph', text: symbol === 'question' ? '?' : '!', fontSize, baselineY: c.y + 0.43 * fontSize };
    }
  }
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

// ---------- bounds, hit-testing, editing (pure) ----------

export type Measure = (line: string, size: number) => number;
const approxMeasure: Measure = (s, size) => s.length * size * 0.58;

export const padRect = (r: Rect, p: number): Rect => ({ x: r.x - p, y: r.y - p, width: r.width + 2 * p, height: r.height + 2 * p });
const union = (a: Rect, b: Rect): Rect => {
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
  return { x: x0, y: y0, width: Math.max(a.x + a.width, b.x + b.width) - x0, height: Math.max(a.y + a.height, b.y + b.height) - y0 };
};

/** Geometric bounds of the body (no halo). */
export function annotationBounds(a: Annotation, measure: Measure = approxMeasure): Rect {
  switch (a.kind) {
    case 'arrow': {
      const poly = arrowPolygon(a.start, a.end, a.stroke.width) ?? [a.start, a.end];
      const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
      const x0 = Math.min(...xs), y0 = Math.min(...ys);
      return { x: x0, y: y0, width: Math.max(...xs) - x0, height: Math.max(...ys) - y0 };
    }
    case 'rect': case 'ellipse': case 'highlight': case 'redaction':
      return a.kind === 'rect' || a.kind === 'ellipse' ? padRect(a.bounds, (a.stroke?.width ?? 0) / 2) : a.bounds;
    case 'text': {
      const l = textLayout(a.position, a.content, a.size, false, () => 0);
      const w = Math.max(0, ...l.lines.map((s) => measure(s, a.size)));
      return { x: a.position.x, y: a.position.y, width: w, height: l.lines.length * l.lineHeight };
    }
    case 'marker': return { x: a.position.x - a.radius, y: a.position.y - a.radius, width: 2 * a.radius, height: 2 * a.radius };
    case 'stamp': {
      const c = { x: a.position.x - a.radius, y: a.position.y - a.radius, width: 2 * a.radius, height: 2 * a.radius };
      if (!a.label) return c;
      return union(c, stampLabelLayout(a.position, a.radius, measure(a.label, 0.62 * a.radius)).pill);
    }
    case 'pen': {
      const xs = a.points.map((p) => p.x), ys = a.points.map((p) => p.y);
      const x0 = Math.min(...xs), y0 = Math.min(...ys), hw = a.stroke.width / 2;
      return { x: x0 - hw, y: y0 - hw, width: Math.max(...xs) - x0 + a.stroke.width, height: Math.max(...ys) - y0 + a.stroke.width };
    }
  }
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
export const inRect = (p: Point, r: Rect, tol = 0) =>
  p.x >= r.x - tol && p.x <= r.x + r.width + tol && p.y >= r.y - tol && p.y <= r.y + r.height + tol;

function distToRectOutline(p: Point, r: Rect): number {
  const cx = Math.max(r.x, Math.min(p.x, r.x + r.width)), cy = Math.max(r.y, Math.min(p.y, r.y + r.height));
  if (cx !== p.x || cy !== p.y) return Math.hypot(p.x - cx, p.y - cy); // outside
  return Math.min(p.x - r.x, r.x + r.width - p.x, p.y - r.y, r.y + r.height - p.y);
}

/** Hit test with tolerance `tol` in document px (screen tolerance / scale). */
export function hitTest(a: Annotation, p: Point, tol: number, measure: Measure = approxMeasure): boolean {
  switch (a.kind) {
    case 'arrow': return distToSegment(p, a.start, a.end) <= a.stroke.width * 0.75 + tol;
    case 'rect': {
      if (a.fill && inRect(p, a.bounds, tol)) return true;
      return distToRectOutline(p, a.bounds) <= (a.stroke?.width ?? 0) / 2 + tol && inRect(p, padRect(a.bounds, tol + (a.stroke?.width ?? 0)));
    }
    case 'ellipse': {
      const rx = a.bounds.width / 2, ry = a.bounds.height / 2;
      if (rx < 1e-6 || ry < 1e-6) return inRect(p, a.bounds, tol);
      const nx = (p.x - a.bounds.x - rx) / rx, ny = (p.y - a.bounds.y - ry) / ry;
      const d = Math.hypot(nx, ny);
      if (a.fill && d <= 1) return true;
      return Math.abs(d - 1) * Math.min(rx, ry) <= (a.stroke?.width ?? 0) / 2 + tol;
    }
    case 'highlight': case 'redaction': return inRect(p, a.bounds, tol);
    case 'text': case 'marker': return inRect(p, annotationBounds(a, measure), tol);
    case 'stamp': {
      if (Math.hypot(p.x - a.position.x, p.y - a.position.y) <= a.radius + tol) return true;
      return a.label ? inRect(p, annotationBounds(a, measure), tol) : false;
    }
    case 'pen': {
      const hw = a.stroke.width / 2 + tol;
      if (a.points.length === 1) return Math.hypot(p.x - a.points[0].x, p.y - a.points[0].y) <= hw;
      for (let i = 1; i < a.points.length; i++) if (distToSegment(p, a.points[i - 1], a.points[i]) <= hw) return true;
      return false;
    }
  }
}

export function translateAnnotation(a: Annotation, dx: number, dy: number): Annotation {
  const mv = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
  const mr = (r: Rect): Rect => ({ ...r, x: r.x + dx, y: r.y + dy });
  switch (a.kind) {
    case 'arrow': return { ...a, start: mv(a.start), end: mv(a.end) };
    case 'rect': case 'ellipse': case 'highlight': case 'redaction': return { ...a, bounds: mr(a.bounds) };
    case 'text': case 'marker': case 'stamp': return { ...a, position: mv(a.position) };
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
/** Move handle `h` of `r` to point p (rect stays normalised). */
export function resizeRect(r: Rect, h: HandleId, p: Point): Rect {
  let x0 = r.x, y0 = r.y, x1 = r.x + r.width, y1 = r.y + r.height;
  if (h.includes('w')) x0 = p.x; if (h.includes('e')) x1 = p.x;
  if (h.includes('n')) y0 = p.y; if (h.includes('s')) y1 = p.y;
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
}
export const hasRectBounds = (a: Annotation): a is Extract<Annotation, { bounds: Rect }> => 'bounds' in a;

/** One of every kind, laid out like the Skitch reference (relative to image size). */
export function demoAnnotations(W: number, H: number): Annotation[] {
  const w = defaultStrokeWidth(W, H);
  const pink = DEFAULT_COLOR;
  const white = { r: 255, g: 255, b: 255, a: 255 };
  const R = 5 * w;
  const P = (fx: number, fy: number): Point => ({ x: W * fx, y: H * fy });
  const B = (fx: number, fy: number, fw: number, fh: number): Rect => ({ x: W * fx, y: H * fy, width: W * fw, height: H * fh });
  return [
    { kind: 'redaction', id: newId(), bounds: B(0.42, 0.78, 0.14, 0.05), method: 'solid' },
    { kind: 'redaction', id: newId(), bounds: B(0.44, 0.84, 0.16, 0.08), method: 'pixelate' },
    { kind: 'highlight', id: newId(), bounds: B(0.08, 0.1, 0.22, 0.05), color: { r: 255, g: 204, b: 0, a: 115 } },
    { kind: 'pen', id: newId(), highlighter: true, stroke: { color: { r: 255, g: 204, b: 0, a: 115 }, width: 6 * w },
      points: Array.from({ length: 24 }, (_, i) => ({ x: W * (0.1 + i * 0.01), y: H * (0.2 + 0.006 * Math.sin(i / 3)) })) },
    { kind: 'rect', id: newId(), bounds: B(0.1, 0.27, 0.46, 0.3), stroke: { color: pink, width: w }, fill: null, cornerRadius: 2.5 * w },
    { kind: 'arrow', id: newId(), start: P(0.1, 0.66), end: P(0.04, 0.6), stroke: { color: pink, width: 2.2 * w } },
    { kind: 'arrow', id: newId(), start: P(0.2, 0.7), end: P(0.5, 0.82), stroke: { color: pink, width: 2.2 * w } },
    { kind: 'text', id: newId(), position: P(0.14, 0.64), content: 'Blur tool', color: pink, size: 8 * w, background: null },
    { kind: 'text', id: newId(), position: P(0.62, 0.78), content: 'Best screenshot editing app', color: pink, size: 8 * w, background: null },
    { kind: 'stamp', id: newId(), position: P(0.7, 0.45), symbol: 'check', color: GREEN, radius: R, label: 'Approved' },
    { kind: 'stamp', id: newId(), position: P(0.86, 0.56), symbol: 'heart', color: pink, radius: R, label: null },
    { kind: 'marker', id: newId(), position: P(0.9, 0.3), number: 1, color: pink, radius: R },
    { kind: 'ellipse', id: newId(), bounds: B(0.66, 0.1, 0.2, 0.1), stroke: { color: white, width: w }, fill: null },
  ];
}
