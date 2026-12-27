// Smart draw: recognizes the shape of a free drawing (an arrow, a rectangle, an ellipse or a triangle). Pure geometry, no dependency.
// Every limit is relative to the drawing's own size, so neither the zoom nor the picture's size changes a result.
import type { Annotation, Point, Rect } from '../lib/types';
import { arrowBends } from './arrowPath';
import { ARROW_WIDTH, arrowCenter, arrowCurve, distToSegment, roundedCornerRadius, triangleFrom } from './geometry';
import { normDeg, withApex, withRotation } from './transform';

type ArrowMatch = Extract<ShapeMatch, { shape: 'arrow' }>;
type PenDrawing = Extract<Annotation, { kind: 'pen' }>;
/** What a drawing can become. `square` and `circle` are a rectangle and an ellipse with equal sides. */
export type SmartShape = 'arrow' | 'rect' | 'square' | 'ellipse' | 'circle' | 'triangle';
/** One possible shape; `score`: how close the drawing is to it, 0..1. Each shape has its own score: they do not add up to 1. */
export type ShapeMatch =
  | { shape: 'arrow'; score: number; start: Point; end: Point; via: Point | null; /** With `via`: the second of two bends. */ via2?: Point }
  | { shape: 'triangle'; score: number; bounds: Rect; rotation: number; apex: number }
  | { shape: Exclude<SmartShape, 'arrow' | 'triangle'>; score: number; bounds: Rect };
export interface Recognition {
  /** Every shape, best first. */
  matches: ShapeMatch[];
  /** The shape to use without asking; null when in doubt (the free drawing stays). */
  best: ShapeMatch | null;
}

/** The names shown (English, for `t`). */
export const SMART_SHAPE_NAME: Record<SmartShape, string> = { arrow: 'Arrow', rect: 'Rectangle', square: 'Square', ellipse: 'Oval', circle: 'Circle', triangle: 'Triangle' };

/** The best score must reach this, and lead the next one by `MIN_LEAD`, for the drawing to be replaced. */
const MIN_SCORE = 0.7, MIN_LEAD = 0.06;
/** Shapes less similar than this are not worth suggesting. */
export const MIN_SUGGESTED = 0.05;
/** Points the path is resampled to. */
const N = 96;
/** The gap between the ends, relative to the drawing's size: closed up to the first value, open from the second. */
const CLOSED_GAP = 0.2, OPEN_GAP = 0.5;
/** Sides this close to equal make a square or a circle. */
const EQUAL_SIDES = 0.88;
/** A bend lower than this part of the arrow's length is an unsteady hand: the arrow is straight. */
const STRAIGHT_BEND = 0.06;
/** A triangle's side turned less than this (degrees) from level or upright is made so. */
const LEVEL = 12;
/** A top corner this close (part of the base) to the middle or to an end of the base goes there. */
const APEX_SNAP = 0.08;

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** 1 for no error, 0.5 at `half`, then towards 0. */
const similarity = (error: number, half: number) => 1 / (1 + (error / half) ** 2);
/** The box around the points. */
export const boundsOf = (p: Point[]): Rect => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of p) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};
const pathLength = (p: Point[]) => p.reduce((sum, q, i) => (i ? sum + dist(p[i - 1], q) : 0), 0);

/** The path as `n` points at equal distances along it: how fast the pointer went no longer counts. */
function resample(path: Point[], n: number): Point[] {
  const total = pathLength(path), out: Point[] = [path[0]];
  let done = 0, i = 1;
  for (let k = 1; k < n - 1; k++) {
    const at = (total * k) / (n - 1);
    while (i < path.length - 1 && done + dist(path[i - 1], path[i]) < at) { done += dist(path[i - 1], path[i]); i++; }
    const a = path[i - 1], b = path[i], d = dist(a, b), f = d > 0 ? clamp01((at - done) / d) : 0;
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  out.push(path[path.length - 1]);
  return out;
}
/** Averages each point with its neighbors (the ends stay): takes a shaky hand's jitter out. */
const smooth = (p: Point[]): Point[] => p.map((q, i) => (i === 0 || i === p.length - 1 ? q
  : { x: (p[i - 1].x + 2 * q.x + p[i + 1].x) / 4, y: (p[i - 1].y + 2 * q.y + p[i + 1].y) / 4 }));

// ---------- arrow ----------

/** The point an arrow bends through when its arc turns by `turn` radians from start to end (0: straight). */
function viaOf(start: Point, end: Point, turn: number): Point {
  const k = Math.tan(turn / 4) / 2;
  return { x: (start.x + end.x) / 2 - (end.y - start.y) * k, y: (start.y + end.y) / 2 + (end.x - start.x) * k };
}

/** How much a path turns at `b`, in degrees. */
const turnAt = (a: Point, b: Point, c: Point) =>
  Math.abs(normDeg(((Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)) * 180) / Math.PI));
/** The arrow with two bends along an S (the bends of the arrow tool), or null when the path is no clear S. */
function matchTwoBends(p: Point[]): ArrowMatch | null {
  // the scale only sets the least height in screen px, which is not for here: no limit depends on the zoom. The lower
  // limits (of a shape already shown) do, since the score below decides
  const { via, via2 } = arrowBends(p, Infinity, 2);
  if (!via || !via2) return null;
  const start = p[0], end = p[p.length - 1], curve = arrowCurve(start, end, via, via2), length = pathLength(p);
  const error = Math.sqrt(resample(curve, p.length).reduce((sum, q, i) => sum + dist(q, p[i]) ** 2, 0) / p.length) / length;
  // two bends fit more paths than one does, so they must fit better: a wave or a zigzag is no arrow
  const extra = Math.max(0, length / pathLength(curve) - 1.04);
  // the sharp corners of a Z or an N are no bends
  let turn = 0;
  for (let i = 3; i < p.length - 3; i++) turn = Math.max(turn, turnAt(p[i - 3], p[i], p[i + 3]));
  return { shape: 'arrow', score: clamp01((100 - turn) / 30) * similarity(Math.hypot(error / 0.05, extra / 0.1), 1), start, end, via, via2 };
}

/** The arrow (straight or with one bend) nearest to the path; it starts and ends exactly where the path does. */
function matchArrow(p: Point[]): ArrowMatch {
  const start = p[0], end = p[p.length - 1], length = pathLength(p), chord = dist(start, end);
  if (!(chord > 1e-6 * length)) return { shape: 'arrow', score: 0, start, end, via: null };
  const errorOf = (turn: number) => {
    const c = arrowCenter(start, end, turn ? viaOf(start, end, turn) : null);
    return Math.sqrt(p.reduce((sum, q, i) => sum + dist(q, c.at(i / (p.length - 1))) ** 2, 0) / p.length) / length;
  };
  // the best turn: a coarse search, then finer steps around it
  let turn = 0, error = errorOf(0);
  for (let step = Math.PI / 18; step > 0.002; step /= 4) {
    const from = turn, reach = step === Math.PI / 18 ? 33 : 4;
    for (let k = -reach; k <= reach; k++) {
      const a = from + k * step, e = Math.abs(a) < 1.9 * Math.PI ? errorOf(a) : Infinity;
      if (e < error) { error = e; turn = a; }
    }
  }
  const straight = Math.abs(Math.tan(turn / 4)) / 2 < STRAIGHT_BEND;
  if (straight) error = errorOf(0);
  // a wavy or crossed-out path is longer than the arrow it runs along
  const arc = straight ? chord : (chord * Math.abs(turn)) / (2 * Math.sin(Math.abs(turn) / 2));
  const extra = Math.max(0, length / arc - 1.08);
  return { shape: 'arrow', score: similarity(Math.hypot(error / 0.08, extra / 0.2), 1), start, end, via: straight ? null : viaOf(start, end, turn) };
}

// ---------- closed shapes ----------

/** The path without what sticks out past the point where its two ends meet, and the gap left there. */
function closeUp(p: Point[]): { loop: Point[]; gap: number } {
  const reach = Math.floor(p.length * 0.3);
  let from = 0, to = p.length - 1, gap = dist(p[from], p[to]);
  for (let i = 0; i < reach; i++) for (let j = p.length - reach; j < p.length; j++) {
    const d = dist(p[i], p[j]);
    if (d < gap) { gap = d; from = i; to = j; }
  }
  // the ends themselves, unless cutting closes the path clearly better
  const ends = dist(p[0], p[p.length - 1]);
  return ends - gap < 0.02 * pathLength(p) ? { loop: p, gap: ends } : { loop: p.slice(from, to + 1), gap };
}

/** The level ellipse nearest to the points (least squares), or null. */
function fitEllipse(p: Point[], box: Rect): Rect | null {
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2, w = box.width / 2, h = box.height / 2;
  // A u² + B v² + C u + D v = 1, in coordinates where the box is -1..1
  const m = Array.from({ length: 4 }, () => [0, 0, 0, 0, 0]);
  for (const q of p) {
    const u = (q.x - cx) / w, v = (q.y - cy) / h, row = [u * u, v * v, u, v, 1];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) m[i][j] += row[i] * row[j];
  }
  for (let i = 0; i < 4; i++) {
    let top = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(m[r][i]) > Math.abs(m[top][i])) top = r;
    [m[i], m[top]] = [m[top], m[i]];
    if (Math.abs(m[i][i]) < 1e-9) return null;
    for (let r = 0; r < 4; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let j = i; j < 5; j++) m[r][j] -= f * m[i][j]; }
  }
  const [A, B, C, D] = m.map((r, i) => r[4] / r[i]);
  if (!(A > 0 && B > 0)) return null;
  const u0 = -C / (2 * A), v0 = -D / (2 * B), k = 1 + A * u0 * u0 + B * v0 * v0, rx = Math.sqrt(k / A), ry = Math.sqrt(k / B);
  return { x: cx + (u0 - rx) * w, y: cy + (v0 - ry) * h, width: 2 * rx * w, height: 2 * ry * h };
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };
/** The level rectangle whose sides run through the middle of the four sides drawn (a corner that sticks out does not grow it). */
function fitRect(p: Point[], box: Rect): Rect {
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const sides: Record<'l' | 'r' | 't' | 'b', number[]> = { l: [], r: [], t: [], b: [] };
  for (const q of p) {
    const u = (2 * (q.x - cx)) / box.width, v = (2 * (q.y - cy)) / box.height;
    // the points near a corner tell nothing about the side
    if (Math.abs(u) > Math.abs(v)) { if (Math.abs(v) < 0.7) sides[u < 0 ? 'l' : 'r'].push(q.x); } else if (Math.abs(u) < 0.7) sides[v < 0 ? 't' : 'b'].push(q.y);
  }
  const at = (s: number[], fallback: number) => (s.length > 2 ? median(s) : fallback);
  const x0 = at(sides.l, box.x), x1 = at(sides.r, box.x + box.width), y0 = at(sides.t, box.y), y1 = at(sides.b, box.y + box.height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** `fit` when it lies about where the drawing does, else the drawing's box. */
const near = (fit: Rect | null, box: Rect): Rect => {
  const ok = fit && Math.abs(fit.x - box.x) < 0.15 * box.width && Math.abs(fit.x + fit.width - box.x - box.width) < 0.15 * box.width
    && Math.abs(fit.y - box.y) < 0.15 * box.height && Math.abs(fit.y + fit.height - box.y - box.height) < 0.15 * box.height;
  return ok ? fit : box;
};

/** Mean distance (root mean square) of the points to the outline of `r`, whose half sides count as 1. */
function outlineError(p: Point[], r: Rect, outline: (u: number, v: number) => number): number {
  const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  return Math.sqrt(p.reduce((sum, q) => sum + outline(Math.abs((2 * (q.x - cx)) / r.width), Math.abs((2 * (q.y - cy)) / r.height)) ** 2, 0) / p.length);
}
const ellipseOutline = (u: number, v: number) => Math.hypot(u, v) - 1;
/** A rectangle whose rounded corners take the part `k` of its half sides. */
const rectOutline = (k: number) => (u: number, v: number) => {
  const x = u - 1 + k, y = v - 1 + k;
  return (x > 0 && y > 0 ? Math.hypot(x, y) : Math.max(x, y)) - k;
};

// ---------- triangle ----------

/** The line nearest to the points (total least squares): a point on it and its direction. */
function fitLine(p: Point[]): { c: Point; d: Point } {
  const c = { x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length };
  let xx = 0, xy = 0, yy = 0;
  for (const q of p) { xx += (q.x - c.x) ** 2; xy += (q.x - c.x) * (q.y - c.y); yy += (q.y - c.y) ** 2; }
  const a = Math.atan2(2 * xy, xx - yy) / 2;
  return { c, d: { x: Math.cos(a), y: Math.sin(a) } };
}

/** The corners of the triangle nearest to a closed path: the three points of it that span the largest area, then the lines along the sides between them. */
function fitTriangle(p: Point[]): Point[] {
  const n = p.length, area = (a: Point, b: Point, c: Point) => Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  let at = [0, 0, 0], most = -1;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const s = area(p[i], p[j], p[k]);
    if (s > most * (1 + 1e-9)) { most = s; at = [i, j, k]; } // the first of equal ones, whatever the rounding
  }
  const raw = at.map((i) => p[i]), size = Math.sqrt(most);
  // the points near a corner, often rounded, tell nothing about the side
  const lines = at.map((from, s) => {
    const len = (at[(s + 1) % 3] - from + n) % n, trim = Math.ceil(len * 0.15);
    const side = Array.from({ length: Math.max(0, len - 2 * trim + 1) }, (_, k) => p[(from + trim + k) % n]);
    return side.length > 2 ? fitLine(side) : null;
  });
  return raw.map((q, s) => {
    const l = lines[(s + 2) % 3], m = lines[s];
    const cross = l && m ? l.d.x * m.d.y - l.d.y * m.d.x : 0;
    if (!l || !m || Math.abs(cross) < 0.1) return q;
    const t = ((m.c.x - l.c.x) * m.d.y - (m.c.y - l.c.y) * m.d.x) / cross, x = { x: l.c.x + t * l.d.x, y: l.c.y + t * l.d.y };
    return dist(x, q) < 0.25 * size ? x : q;
  });
}

/** The clean triangle with about these corners: a side that is almost level (else almost upright) becomes so, and a top corner almost over the middle or an end of the base goes there. */
function cleanTriangle(c: Point[]): { bounds: Rect; rotation: number; apex: number } {
  const off = (deg: number, step: number) => deg - step * Math.round(deg / step);
  const sides = [0, 1, 2].flatMap((i) => {
    const [top, p, q] = [c[i], c[(i + 1) % 3], c[(i + 2) % 3]], w2 = dist(p, q) ** 2;
    const foot = ((top.x - p.x) * (q.x - p.x) + (top.y - p.y) * (q.y - p.y)) / w2;
    if (!(foot > -APEX_SNAP && foot < 1 + APEX_SNAP)) return [];
    // a corner a little past the end of the base comes back over it
    const k = Math.min(1, Math.max(0, foot)) - foot, fit = triangleFrom({ x: top.x + k * (q.x - p.x), y: top.y + k * (q.y - p.y) }, p, q);
    return [{ ...fit, level: Math.abs(off(fit.rotation, 180)), square: Math.abs(off(fit.rotation, 90)) }];
  });
  const least = (k: 'level' | 'square') => sides.filter((s) => s[k] < LEVEL).sort((a, b) => a[k] - b[k])[0];
  const flat = least('level') ?? least('square');
  const { bounds, rotation, apex } = flat ?? sides.sort((a, b) => b.bounds.width - a.bounds.width)[0] ?? triangleFrom(c[0], c[1], c[2]);
  const snap = [0.5, 0, 1].find((v) => Math.abs(apex - v) < APEX_SNAP);
  return { bounds, rotation: normDeg(flat ? 90 * Math.round(rotation / 90) : rotation), apex: snap ?? apex };
}

/** Mean distance (root mean square) of the points to the sides of the triangle `c`, the half sides of `box` counting as 1. */
function triangleError(p: Point[], c: Point[], box: Rect): number {
  const unit = (q: Point): Point => ({ x: (2 * (q.x - box.x)) / box.width, y: (2 * (q.y - box.y)) / box.height }), [a, b, d] = c.map(unit);
  return Math.sqrt(p.map(unit).reduce((sum, q) => sum + Math.min(distToSegment(q, a, b), distToSegment(q, b, d), distToSegment(q, d, a)) ** 2, 0) / p.length);
}

/** How much of one turn around its center the path makes: 1 for a whole one, less for an arc, 0 for two turns or none. */
function oneTurn(p: Point[], c: Point): number {
  let sweep = 0;
  for (let i = 1; i < p.length; i++) {
    let d = Math.atan2(p[i].y - c.y, p[i].x - c.x) - Math.atan2(p[i - 1].y - c.y, p[i - 1].x - c.x);
    if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
    sweep += d;
  }
  return clamp01(1.25 - 2 * Math.abs(Math.abs(sweep) / (2 * Math.PI) - 1));
}

/** Equal sides when they almost are: the same center, the mean side. */
function evenSides(r: Rect): { bounds: Rect; even: boolean } {
  if (Math.min(r.width, r.height) < EQUAL_SIDES * Math.max(r.width, r.height)) return { bounds: r, even: false };
  const side = (r.width + r.height) / 2;
  return { bounds: { x: r.x + (r.width - side) / 2, y: r.y + (r.height - side) / 2, width: side, height: side }, even: true };
}

/** The scores of every shape for a drawn path, and the one to use without asking. */
export function recognizeShape(points: readonly Point[]): Recognition {
  const path = points.filter((q, i) => Number.isFinite(q.x) && Number.isFinite(q.y) && (i === 0 || q.x !== points[i - 1].x || q.y !== points[i - 1].y));
  if (path.length < 2) return { matches: [], best: null };
  const p = smooth(smooth(resample(path, N)));
  const matches: ShapeMatch[] = [];

  const { loop, gap } = closeUp(p), box = boundsOf(loop), size = Math.sqrt(box.width * box.height);
  // 1: the ends meet; 0: a line. A flat drawing (a line drawn there and back) has no inside: it is no box either.
  const thin = Math.min(box.width, box.height) / Math.max(box.width, box.height), flat = !(thin > 0.05);
  const closed = flat ? 0 : clamp01((OPEN_GAP - gap / size) / (OPEN_GAP - CLOSED_GAP));
  if (!flat) {
    const r = near(fitRect(loop, box), box), e = near(fitEllipse(loop, box), box);
    // the same shake of the hand weighs more on a thin shape: even that out
    const ease = thin ** 0.25;
    const around = (c: Point) => (0.25 + 0.75 * closed) * oneTurn(loop, c), whole = around({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    const rectError = Math.min(...[0, 0.2, 0.4].map((k) => outlineError(loop, r, rectOutline(k))));
    const rect = evenSides(r), ellipse = evenSides(e);
    matches.push({ shape: rect.even ? 'square' : 'rect', bounds: rect.bounds, score: whole * similarity(ease * rectError, 0.13) });
    const corners = fitTriangle(loop), tri = cleanTriangle(corners);
    // the middle of its box can be on a side of a triangle, or outside it
    const middle = { x: (corners[0].x + corners[1].x + corners[2].x) / 3, y: (corners[0].y + corners[1].y + corners[2].y) / 3 };
    matches.push({ shape: 'triangle', ...tri, score: around(middle) * similarity(ease * triangleError(loop, corners, box), 0.13) });
    matches.push({ shape: ellipse.even ? 'circle' : 'ellipse', bounds: ellipse.bounds, score: whole * similarity(ease * outlineError(loop, e, ellipseOutline), 0.13) });
  }
  const one = matchArrow(p), two = matchTwoBends(p), arrow = two && two.score > one.score ? two : one;
  // the arrow's own ends are the pointer's: smoothing leaves them where they were
  matches.push({ ...arrow, score: arrow.score * (1 - 0.8 * closed) });

  matches.sort((a, b) => b.score - a.score);
  const [first, second] = matches;
  return { matches, best: first.score >= MIN_SCORE && first.score - (second?.score ?? 0) >= MIN_LEAD ? first : null };
}

// ---------- the clean annotation ----------

/** `pen` as the clean shape `m`: the same id, color, border, size step and Draft style, each shape with the stroke width of its own tool. */
export function smartAnnotation(pen: PenDrawing, m: ShapeMatch): Annotation {
  const { id, outline, stroke: { color, width } } = pen, draft = pen.draft === undefined ? {} : { draft: pen.draft };
  if (m.shape === 'arrow') return { kind: 'arrow', id, start: m.start, end: m.end, ...(m.via ? { via: m.via } : {}), ...(m.via2 ? { via2: m.via2 } : {}), stroke: { color, width: ARROW_WIDTH * width }, outline, ...draft };
  const stroke = { color, width }, bounds = m.bounds;
  // the Draft style has no triangle
  if (m.shape === 'triangle') return withApex(withRotation({ kind: 'triangle', id, bounds, stroke, fill: null, outline }, m.rotation), m.apex);
  if (m.shape === 'ellipse' || m.shape === 'circle') return { kind: 'ellipse', id, bounds, stroke, fill: null, outline, ...draft };
  return { kind: 'rect', id, bounds, stroke, fill: null, cornerRadius: roundedCornerRadius(bounds.width, bounds.height, width), outline, ...draft };
}
