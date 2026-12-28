// The Draft style: arrows, shapes, pen strokes, markers and stamps that look drawn by hand. An annotation with a `draft` seed is drawn
// with a wobble that comes from that seed and from its size alone: the same on every redraw, wherever it is moved and
// whatever its id, and changing smoothly while it is resized or bent. The clean geometry stays the one of the handles, the
// snapping and the selection. The exporter draws the same points (crates/sc-annotate/src/draft.rs); both sides are tested
// on crates/sc-annotate/tests/fixtures/draft_shapes.json, so a change here is a change there. Pure.
import type { Annotation, Point, Rect } from '../lib/types';
import { isHighlight } from './highlight';
import {
  annotationBounds, approxMeasure, arrowFrame, bezier2, boundsOfPoints, clampCornerRadius, padRect, pivotOf, rectCorners, rotatePoint, rotationOf, stampLabelLayout, trianglePoints,
  type Measure,
} from './geometry';

const TAU = 2 * Math.PI;

export type Draftable = Extract<Annotation, { draft?: number }>;
/** Whether the Draft style changes how `a` looks. */
export const canBeDraft = (a: Annotation): a is Draftable => a.kind === 'arrow' || ((a.kind === 'rect' || a.kind === 'ellipse' || a.kind === 'triangle') && !isHighlight(a)) || a.kind === 'marker' || a.kind === 'stamp' || (a.kind === 'pen' && !a.highlighter);

/** The seed of an annotation in the Draft style; null for a clean one (and for a value that is no seed: a file edited by hand). */
export function draftSeed(a: Annotation): number | null {
  const v = canBeDraft(a) ? a.draft : undefined;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffffff ? v : null;
}
export const newDraftSeed = (): number => Math.floor(Math.random() * 0x100000000);

/** `a` in the Draft style (it keeps the wobble it has) or clean. Kinds the style does not change are returned as they are. */
export function draftAnnotation(a: Annotation, on: boolean): Annotation {
  if (!canBeDraft(a) || on === (draftSeed(a) !== null)) return a;
  if (on) return { ...a, draft: newDraftSeed() };
  const { draft: _, ...rest } = a;
  return rest;
}

/** Random numbers in [0, 1) from a seed (mulberry32). The order of the draws is part of the look: keep it. */
function random(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Freqs = readonly [number, number, number];
/** A smooth curve over u in [0, 1], within -1..1. `loop`: it ends as it starts (whole frequencies). */
function wave(rnd: () => number, freqs: Freqs, loop: boolean): (u: number) => number {
  const parts = freqs.map((f, i) => {
    const freq = loop ? f : f * (0.85 + 0.3 * rnd());
    return { amp: [0.6, 0.28, 0.12][i], freq, phase: TAU * rnd() };
  });
  return (u) => parts.reduce((sum, p) => sum + p.amp * Math.sin(TAU * p.freq * u + p.phase), 0);
}

/** What a draft rectangle, ellipse or triangle is made of: its area (closed; the fill) and its lines (the stroke), each a
 * closed outline to fill: their width is uneven. */
export interface DraftShape { area: Point[]; strokes: Point[][] }

/** Points of a closed outline: where, its outward normal, and how far along it is (0..1). */
interface Spot { x: number; y: number; nx: number; ny: number; u: number }
const LOOP = 128;

function ellipseSpots(b: Rect, turn: number): Spot[] {
  const rx = b.width / 2, ry = b.height / 2, cx = b.x + rx, cy = b.y + ry;
  return Array.from({ length: LOOP }, (_, i) => {
    const u = i / LOOP, th = turn + TAU * u, c = Math.cos(th), s = Math.sin(th);
    const m = Math.hypot(ry * c, rx * s);
    return { x: cx + rx * c, y: cy + ry * s, nx: m > 0 ? (ry * c) / m : c, ny: m > 0 ? (rx * s) / m : s, u };
  });
}

/** From the left end of the top side, clockwise: for each quarter, 24 points on the side then 8 on its corner. */
function roundRectSpots(b: Rect, radius: number): Spot[] {
  const r = clampCornerRadius(radius, b.width, b.height), x1 = b.x + b.width, y1 = b.y + b.height;
  const sides = [
    { ax: b.x + r, ay: b.y, bx: x1 - r, by: b.y, cx: x1 - r, cy: b.y + r },
    { ax: x1, ay: b.y + r, bx: x1, by: y1 - r, cx: x1 - r, cy: y1 - r },
    { ax: x1 - r, ay: y1, bx: b.x + r, by: y1, cx: b.x + r, cy: y1 - r },
    { ax: b.x, ay: y1 - r, bx: b.x, by: b.y + r, cx: b.x + r, cy: b.y + r },
  ];
  // how far along: by length, so a side that has none (a pill's ends) takes no part of the wobble
  const turn = (r * Math.PI) / 2, round = 2 * (x1 - b.x + y1 - b.y - 4 * r) + 4 * turn;
  const out: Spot[] = [];
  let from = 0;
  sides.forEach((q, k) => {
    const a0 = (k - 1) * (Math.PI / 2), len = Math.abs(q.bx - q.ax) + Math.abs(q.by - q.ay);
    for (let i = 0; i < 24; i++) {
      const t = i / 24;
      out.push({ x: q.ax + (q.bx - q.ax) * t, y: q.ay + (q.by - q.ay) * t, nx: Math.cos(a0), ny: Math.sin(a0), u: (from + len * t) / round });
    }
    from += len;
    for (let i = 0; i < 8; i++) {
      const t = i / 8, th = a0 + (t * Math.PI) / 2, c = Math.cos(th), s = Math.sin(th);
      out.push({ x: q.cx + r * c, y: q.cy + r * s, nx: c, ny: s, u: (from + turn * t) / round });
    }
    from += turn;
  });
  return out;
}

const push = (s: Spot, d: number): Point => ({ x: s.x + s.nx * d, y: s.y + s.ny * d });

/** How far a line `w` wide may stray on a shape of this size. `tight` (a spotlight or a magnifier): the line never leaves the
 * edge of the clean shape, which is where the light or the enlarged picture stops. */
function strayOf(b: Rect, w: number, tight: boolean): number {
  const amp = Math.min(0.45 * w + 0.004 * (b.width + b.height), 0.05 * Math.min(b.width, b.height));
  return tight ? Math.min(amp, 0.4 * w) : amp;
}

/** A point of a line, its normal and half its width there. */
type Nib = { p: Point; nx: number; ny: number; half: number };
/** The closed outline of a line, clockwise around the shape, with flat, slightly rounded ends like a marker's. */
function ribbon(line: Nib[]): Point[] {
  const at = ({ p, nx, ny, half }: Nib, side: number, along: number): Point => ({ x: p.x + half * (nx * side - ny * along), y: p.y + half * (ny * side + nx * along) });
  const cap = (s: Nib, sg: number) => Array.from({ length: 7 }, (_, i) => { const a = ((i + 1) * Math.PI) / 8; return at(s, sg * Math.cos(a), sg * 0.4 * Math.sin(a)); });
  return [...line.map((s) => at(s, 1, 0)), ...cap(line[line.length - 1], 1), ...line.map((s) => at(s, -1, 0)).reverse(), ...cap(line[0], -1)];
}

/** An outline drawn in one go that does not close: from the spot `from`, the line starts outside and ends past its start,
 * inside, with a gap between both ends; it is thick at the top and at the bottom, thin on the sides. `overlap`: how many
 * spots each end goes past the other at least (at most twice that). `tight`: the ends cross instead and the width is even,
 * so the line covers the edge of the clean shape everywhere. */
function loopShape(spots: Spot[], from: number, overlap: number, b: Rect, w: number, tight: boolean, rnd: () => number): DraftShape {
  const n = spots.length, amp = strayOf(b, w, tight), off = wave(rnd, [2, 3, 5], true);
  const least = tight ? 3 * overlap : overlap; // ends that cross need more room, or they are spikes
  const past = () => least + Math.floor(least * rnd());
  const lead = past(), tail = past(), slant = 1.2 * (rnd() - 0.5);
  const gap = Math.min(1.9 * w, 0.2 * Math.min(b.width, b.height)), u0 = spots[from].u;
  const near = (v: number) => 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, v / 0.22)));
  // the line from `lead` spots before `from` to `tail` spots after it, one turn later
  const line = Array.from({ length: lead + n + tail + 1 }, (_, i): Nib => {
    const s = spots[(from + n + i - lead) % n];
    // turns from the start; below 0 before it, above 1 past the end
    const turn = s.u < u0 ? s.u - u0 + 1 : s.u - u0, v = i < lead ? turn - 1 : i >= lead + n ? turn + 1 : turn;
    let d: number, half = 0.5 * w;
    if (tight) { // only the ends leave the outline
      const out = i < lead ? (lead - i) / lead : 0, inn = i > lead + n ? (i - lead - n) / tail : 0;
      d = 0.5 * gap * (out * out - inn * inn);
    } else {
      d = gap * (0.55 * near(v) - 0.45 * near(1 - v));
      half *= 0.84 + 0.28 * Math.cos(2 * TAU * v + slant);
    }
    return { p: push(s, amp * off(s.u) + d), nx: s.nx, ny: s.ny, half };
  });
  // the area stops at the inner end, then goes over to the start of the line
  const first = tight ? lead : lead + tail + 1;
  return { area: line.slice(first, first + n).map((s) => s.p), strokes: [ribbon(line)] };
}

const SIDE = 24;
/** Separate lines, one per side of the shape with the corners `clean` (clockwise, `b` around them), that cross at the corners. `amp`: how far they stray. */
function sharpShape(clean: Point[], b: Rect, w: number, amp: number, tight: boolean, rnd: () => number): DraftShape {
  const corners = clean.map((p) => { const x = p.x + 0.8 * amp * (2 * rnd() - 1); return { x, y: p.y + 0.8 * amp * (2 * rnd() - 1) }; });
  const reach = Math.min(1.3 * w + 0.004 * (b.width + b.height), 0.08 * Math.min(b.width, b.height));
  const area: Point[] = [], strokes: Point[][] = [];
  corners.forEach((p, k) => {
    const q = corners[(k + 1) % corners.length], len = Math.hypot(q.x - p.x, q.y - p.y);
    const dx = len > 0 ? (q.x - p.x) / len : 0, dy = len > 0 ? (q.y - p.y) / len : 0;
    const off = wave(rnd, [0.8, 1.9, 4.1], false), before = reach * (0.4 + 0.6 * rnd()), after = reach * (0.4 + 0.6 * rnd());
    const pen = wave(rnd, [0.7, 1.6, 3.1], false);
    const side = Array.from({ length: SIDE + 1 }, (_, i) => {
      const t = i / SIDE, d = amp * off(t) * 4 * t * (1 - t);
      return { x: p.x + (q.x - p.x) * t + dy * d, y: p.y + (q.y - p.y) * t - dx * d };
    });
    area.push(...side.slice(0, SIDE));
    const line = [{ x: p.x - dx * before, y: p.y - dy * before }, ...side, { x: q.x + dx * after, y: q.y + dy * after }];
    strokes.push(ribbon(line.map((s, i) => ({ p: s, nx: dy, ny: -dx, half: 0.5 * w * (tight ? 1 : 0.92 + 0.22 * pen(i / (line.length - 1))) }))));
  });
  return { area, strokes };
}

/** A draft rectangle; `cornerRadius` 0 gives sharp corners. */
export function draftRect(b: Rect, cornerRadius: number, w: number, tight: boolean, seed: number): DraftShape {
  const rnd = random(seed);
  if (!(cornerRadius > 0)) return sharpShape(rectCorners(b), b, w, strayOf(b, w, tight), tight, rnd);
  const from = 6 + Math.floor(8 * rnd()); // the ends meet on the top side
  return loopShape(roundRectSpots(b, cornerRadius), from, 1, b, w, tight, rnd);
}
export function draftEllipse(b: Rect, w: number, tight: boolean, seed: number): DraftShape {
  const rnd = random(seed), turn = -Math.PI / 2 - 0.5 + 0.8 * rnd();
  return loopShape(ellipseSpots(b, turn), 0, 3, b, w, tight, rnd);
}
/** A draft triangle with its top corner `apex` of the way from left to right. */
export function draftTriangle(b: Rect, apex: number | undefined, w: number, tight: boolean, seed: number): DraftShape {
  // a corner that moves takes its slanted sides along: less room for a line that must cover the clean edge
  const amp = strayOf(b, w, tight);
  return sharpShape(trianglePoints(b, apex), b, w, tight ? Math.min(amp, 0.22 * w) : amp, tight, random(seed));
}
/** The disc of a marker or a stamp: a closed outline. */
export function draftDisc(c: Point, r: number, seed: number): Point[] {
  const off = wave(random(seed), [2, 3, 5], true);
  return ellipseSpots({ x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r }, 0).map((s) => push(s, 0.06 * r * off(s.u)));
}
/** The label pill of a stamp of radius `r`: a closed outline. */
export function draftPill(b: Rect, radius: number, r: number, seed: number): Point[] {
  const off = wave(random((seed ^ 0x5bd1e995) >>> 0), [2, 3, 5], true);
  return roundRectSpots(b, radius).map((s) => push(s, 0.06 * r * off(s.u)));
}

/** The outline (closed, filled) of a draft arrow, or of a draft line when `head` is false; null when there is nothing to draw. */
export function draftArrow(start: Point, end: Point, via: Point | null | undefined, via2: Point | null | undefined, width: number, head: boolean, seed: number): Point[] | null {
  const frame = Number.isFinite(width) ? arrowFrame(start, end, via, via2) : null;
  if (!frame) return null;
  const { L, map } = frame, w = Math.max(0, width), rnd = random(seed);
  const sway = wave(rnd, [0.9, 1.9, 3.6], false), sides = [wave(rnd, [2, 3.7, 6.1], false), wave(rnd, [2, 3.7, 6.1], false)];
  // 0 at both ends, so the line starts and stops where its handles are
  const ends = (u: number) => 1 - (2 * u - 1) ** 4;
  const amp = Math.min((head ? 0.25 : 0.5) * w + 0.01 * L, 0.04 * L);
  const at = (s: number, d: number): Point => { const u = Math.min(1, Math.max(0, s / L)); return map(s, d + amp * sway(u) * ends(u)); };
  // more points with two bends, whose turns can be tight
  const steps = via && via2 ? 96 : head ? 32 : 48;
  const out: Point[] = [];
  if (!head) {
    const half = w / 2;
    const edge = (sg: number, k: number) => Array.from({ length: steps + 1 }, (_, i) => { const u = i / steps; return at(u * L, sg * half * (1 + 0.2 * sides[k](u) * ends(u))); });
    out.push(...edge(1, 0));
    for (let k = 1; k <= 7; k++) { const a = (k * Math.PI) / 8; out.push(at(L + half * Math.sin(a), half * Math.cos(a))); }
    out.push(...edge(-1, 1).reverse());
    for (let k = 1; k <= 7; k++) { const a = (k * Math.PI) / 8; out.push(at(-half * Math.sin(a), -half * Math.cos(a))); }
    return out;
  }
  // the clean arrow's proportions (arrowOutline), each barb with a length and a width of its own
  const h = Math.min(Math.max(3.6 * w, 12), 0.6 * L), hw = 0.48 * h;
  const t1 = Math.min(0.5 * w, 0.8 * hw), t0 = Math.min(Math.max(0.5, 0.15 * w), t1), sn = L - 0.75 * h;
  const side = (sg: number, k: number): Point[] => {
    const sb = L - h * (0.94 + 0.28 * rnd()), bw = hw * (0.95 + 0.3 * rnd());
    const pts: Point[] = [];
    for (let i = 0; i <= steps; i++) { const f = i / steps; pts.push(at(f * sn, sg * (t0 + (t1 - t0) * Math.pow(f, 0.7)) * (1 + 0.2 * sides[k](f) * ends(f)))); }
    for (let j = 1; j <= 8; j++) { const q = bezier2({ x: sn, y: sg * t1 }, { x: sn - 0.05 * h, y: (sg * (t1 + bw)) / 2 }, { x: sb, y: sg * bw }, j / 8); pts.push(at(q.x, q.y)); }
    for (let j = 1; j <= 7; j++) { const q = bezier2({ x: sb, y: sg * bw }, { x: L - 0.5 * h, y: sg * 0.6 * bw }, { x: L, y: 0 }, j / 8); pts.push(at(q.x, q.y)); }
    return pts;
  };
  out.push(...side(1, 0), at(L, 0), ...side(-1, 1).reverse());
  for (let k = 1; k <= 5; k++) out.push(at(-t0 * Math.sin((k * Math.PI) / 6), -t0 * Math.cos((k * Math.PI) / 6)));
  return out;
}

/** Half the width of a draft pen stroke at its widest, for a line 1 wide. */
const PEN_REACH = 0.57;
/** A pen stroke in the Draft style: closed outlines that overlap, to fill together. The line stays where it was drawn (a
 * hand drew it already): only its width is uneven, along the length from the start, so what is drawn does not change while
 * the stroke goes on. One quad per piece of line, and a disc at both ends and on each sharp turn. */
export function draftStroke(points: Point[], width: number, seed: number): Point[][] {
  const w = Math.max(0, width), kept: Point[] = [];
  // points closer than this would fold the quads over
  const near = 0.35 * w;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const q = kept[kept.length - 1], d = q ? Math.hypot(p.x - q.x, p.y - q.y) : Infinity;
    if (d > 0 && d >= near) kept.push(p);
  }
  if (!kept.length) return [];
  // the stroke ends on its last point
  const last = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).pop()!, tip = kept[kept.length - 1];
  if (last.x !== tip.x || last.y !== tip.y) { if (kept.length > 1) kept[kept.length - 1] = last; else kept.push(last); }
  if (kept.length < 2) return [draftDisc(kept[0], w / 2, seed)];

  const pieces = kept.slice(1).map((q, i) => {
    const p = kept[i], len = Math.hypot(q.x - p.x, q.y - p.y);
    return { p, q, len, nx: len > 0 ? (q.y - p.y) / len : 0, ny: len > 0 ? -(q.x - p.x) / len : -1 };
  });
  const total = pieces.reduce((sum, s) => sum + s.len, 0), step = Math.max(w, 2, total / 4000);
  const pen = wave(random(seed), [1, 2.3, 5.1], false), half = (s: number) => 0.5 * w * (0.92 + 0.22 * pen(s / (40 * Math.max(w, 1))));
  const disc = (c: Point, r: number) => Array.from({ length: 16 }, (_, i) => ({ x: c.x + r * Math.cos((TAU * i) / 16), y: c.y + r * Math.sin((TAU * i) / 16) }));
  // the normal two pieces share where the line turns by less than 30 degrees; null on a sharper turn
  const shared = pieces.slice(1).map((b, i) => {
    const a = pieces[i], x = a.nx + b.nx, y = a.ny + b.ny, m = Math.hypot(x, y);
    return a.nx * b.nx + a.ny * b.ny >= 0.866 ? { nx: x / m, ny: y / m } : null;
  });
  const out = [disc(kept[0], half(0))];
  let from = 0;
  pieces.forEach((s, k) => {
    const n = Math.max(1, Math.ceil(s.len / step - 1e-6));
    const edge = (i: number) => {
      const t = i / n, h = half(from + s.len * t), { nx, ny } = (i === 0 ? shared[k - 1] : i === n ? shared[k] : null) ?? s;
      const x = s.p.x + (s.q.x - s.p.x) * t, y = s.p.y + (s.q.y - s.p.y) * t;
      return [{ x: x + nx * h, y: y + ny * h }, { x: x - nx * h, y: y - ny * h }];
    };
    for (let i = 0; i < n; i++) { const [a, d] = edge(i), [b, c] = edge(i + 1); out.push([a, b, c, d]); }
    from += s.len;
    if (!shared[k]) out.push(disc(s.q, half(from))); // a sharp turn, or the end
  });
  return out;
}

/** The draft shape of a rectangle, an ellipse or a triangle, or null when it is clean (or has no size to draw). */
export function draftShapeOf(a: Extract<Annotation, { kind: 'rect' | 'ellipse' | 'triangle' }>): DraftShape | null {
  const seed = draftSeed(a), b = a.bounds, w = Math.max(0, a.stroke?.width ?? 0);
  if (seed === null || !(b.width > 0 && b.height > 0)) return null;
  const tight = a.spotlight != null || (a.kind !== 'triangle' && a.magnify != null);
  if (a.kind === 'triangle') return draftTriangle(b, a.apex, w, tight, seed);
  return a.kind === 'rect' ? draftRect(b, a.cornerRadius, w, tight, seed) : draftEllipse(b, w, tight, seed);
}

/** Where the chalk tile (assets/textures/chalk.png) lies on a draft annotation: its pixel `shift` is on `anchor`, one of its
 * pixels is `scale` wide, and `least` is what stays of the drawing in the gaps of the chalk (0..1). It turns with the annotation. */
export interface Grain { anchor: Point; scale: number; shift: [number, number]; least: number }
/** Side of the chalk tile, in its own pixels. */
export const CHALK_SIZE = 256;

/** The grain for a line `width` wide. `text`: a number, a symbol or a label is written on it, so its gaps are only paler and
 * the writing stays readable. */
export const draftGrain = ({ x, y }: Point, width: number, text: boolean, seed: number): Grain => ({
  anchor: { x, y }, scale: Math.min(2.5, Math.max(1, width / 10)), shift: [seed & 255, (seed >>> 8) & 255], least: text ? 0.65 : 0,
});
/** The width of line whose grain suits an area without a line, `side` across. */
const areaWidth = (side: number) => 0.12 * side;

/** The grain of `a`, or null when it is clean. */
export function grainOf(a: Annotation): Grain | null {
  const seed = draftSeed(a);
  if (seed === null) return null;
  switch (a.kind) {
    case 'arrow': return draftGrain(a.start, a.stroke.width, false, seed);
    case 'rect': case 'ellipse': case 'triangle': {
      const w = a.stroke?.width ?? 0, side = Math.min(a.bounds.width, a.bounds.height);
      return side > 0 ? draftGrain(a.bounds, w > 0 ? w : areaWidth(side), false, seed) : null;
    }
    case 'pen': return a.points.length ? draftGrain(a.points[0], a.stroke.width, false, seed) : null;
    case 'marker': case 'stamp': return draftGrain(a.position, areaWidth(2 * a.radius), true, seed);
    default: return null;
  }
}

/** Every point of what a draft `a` draws; null for a clean one and for a pen stroke. Unrotated. */
function draftPoints(a: Annotation, measure: Measure = approxMeasure): Point[] | null {
  const seed = draftSeed(a);
  if (seed === null) return null;
  switch (a.kind) {
    case 'arrow': return draftArrow(a.start, a.end, a.via, a.via2, a.stroke.width, a.head !== false, seed);
    case 'rect': case 'ellipse': case 'triangle': { const s = draftShapeOf(a); return s && [...s.area, ...(a.stroke ? s.strokes.flat() : [])]; }
    case 'marker': return draftDisc(a.position, a.radius, seed);
    case 'stamp': {
      const disc = draftDisc(a.position, a.radius, seed);
      if (!a.label) return disc;
      const { pill, rx } = stampLabelLayout(a.position, a.radius, measure(a.label, 0.62 * a.radius));
      return [...disc, ...draftPill(pill, rx, a.radius, seed)];
    }
    default: return null;
  }
}

/** Axis-aligned bounds of what is drawn (no halo): `annotationBounds`, with the lines of a draft shape that go past it. */
export function drawnBounds(a: Annotation, measure: Measure = approxMeasure): Rect {
  // a long stroke has thousands of points: the widest it can be is near enough
  if (a.kind === 'pen' && draftSeed(a) !== null) return padRect(boundsOfPoints(a.points), PEN_REACH * a.stroke.width);
  const drawn = draftPoints(a, measure);
  if (!drawn) return annotationBounds(a, measure);
  const rot = rotationOf(a), pv = pivotOf(a);
  return boundsOfPoints(rot && pv ? drawn.map((p) => rotatePoint(p, pv, rot)) : drawn);
}
