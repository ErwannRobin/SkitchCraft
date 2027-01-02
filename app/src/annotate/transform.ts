// Point maps for image edits, and similarity transforms (rotate / scale about a pivot) for the selection.
import type { Annotation, EditOp, Point, Rect } from '../lib/types';
import { byHand } from './draftSeed';
import { measureText } from './measure';
import { boundsOfPoints, mapArrowPoints, rectCenter, rectCorners, rotatePoint, rotationOf, snapRect, triangleFrom, trianglePoints } from './geometry';
import type { PointMap } from './toolState';

type Size = { width: number; height: number };
interface Jacobian { a: number; b: number; c: number; d: number } // x' = a x + b y, y' = c x + d y (local, around a point)

const EPS = 0.5;
const deg = (rad: number) => (rad * 180) / Math.PI;
/** Normalizes to (-180, 180]. */
export const normDeg = (d: number) => { const r = ((((d + 180) % 360) + 360) % 360) - 180; return r === -180 ? 180 : r; };

function jacobian(map: PointMap, p: Point): Jacobian {
  const px = map({ x: p.x + EPS, y: p.y }), mx = map({ x: p.x - EPS, y: p.y });
  const py = map({ x: p.x, y: p.y + EPS }), my = map({ x: p.x, y: p.y - EPS });
  return { a: (px.x - mx.x) / (2 * EPS), b: (py.x - my.x) / (2 * EPS), c: (px.y - mx.y) / (2 * EPS), d: (py.y - my.y) / (2 * EPS) };
}
const det = (j: Jacobian) => j.a * j.d - j.b * j.c;
/** Uniform size factor of the local map. */
const sizeFactor = (j: Jacobian) => Math.sqrt(Math.abs(det(j)));
const apply = (j: Jacobian, v: Point): Point => ({ x: j.a * v.x + j.b * v.y, y: j.c * v.x + j.d * v.y });

/** Direction (deg) the local x axis, turned by `rot`, points to after the map. Mirroring keeps text reading left to right. */
function mappedRotation(j: Jacobian, rot: number): number {
  const r = (rot * Math.PI) / 180, u = apply(j, { x: Math.cos(r), y: Math.sin(r) });
  const d = deg(Math.atan2(u.y, u.x));
  if (det(j) >= 0) return normDeg(d);
  const h = normDeg(d);
  return h > 90 ? h - 180 : h <= -90 ? h + 180 : h;
}

/** Sets `rotation`, dropping the field when it is 0. */
export const withRotation = <T extends Annotation>(a: T, rotation: number): T => {
  const out = { ...a, rotation } as T & { rotation?: number };
  if (Math.abs(rotation) < 1e-9) delete out.rotation;
  return out;
};

/** Sets `apex`, dropping the field when the top corner is in the middle. */
export const withApex = (a: Extract<Annotation, { kind: 'triangle' }>, apex: number): Extract<Annotation, { kind: 'triangle' }> => {
  const { apex: _, ...rest } = a; void _;
  return Math.abs(apex - 0.5) < 1e-6 ? rest : { ...rest, apex };
};

/** Box kinds: recenter, resize from the local axes, and fold whole quarter turns into a width/height swap. */
function mapBox(b: Rect, rot: number, map: PointMap): { bounds: Rect; rotation: number; k: number } {
  const c = rectCenter(b), c2 = map(c), j = jacobian(map, c);
  const r = (rot * Math.PI) / 180;
  const ju = apply(j, { x: Math.cos(r), y: Math.sin(r) }), jv = apply(j, { x: -Math.sin(r), y: Math.cos(r) });
  let w = b.width * Math.hypot(ju.x, ju.y), h = b.height * Math.hypot(jv.x, jv.y);
  let rotation = mappedRotation(j, rot);
  const q = Math.abs(rotation) <= 45 + 1e-9 ? 0 : Math.round(rotation / 90); // exactly ±45° stays as is
  rotation -= 90 * q;
  if (Math.abs(q) % 2 === 1) [w, h] = [h, w];
  return { bounds: { x: c2.x - w / 2, y: c2.y - h / 2, width: w, height: h }, rotation, k: sizeFactor(j) };
}

/**
 * Text keeps reading left to right under a reflection, so its box is rebuilt: the new origin is the mapped corner of
 * the old box that is first along the new text axes, which keeps the box over the same pixels.
 */
function reflectedTextOrigin(a: Extract<Annotation, { kind: 'text' }>, map: PointMap, rotation: number): Point {
  const r = (rotationOf(a) * Math.PI) / 180, u = { x: Math.cos(r), y: Math.sin(r) }, v = { x: -u.y, y: u.x };
  const w = Math.max(0, ...a.content.split('\n').map((l) => measureText(l, a.size, byHand(a))));
  const h = a.content.split('\n').length * 1.25 * a.size;
  const r2 = (rotation * Math.PI) / 180, axes = { x: Math.cos(r2) - Math.sin(r2), y: Math.sin(r2) + Math.cos(r2) }; // u' + v'
  let best = map(a.position), bestKey = Infinity;
  for (const i of [0, 1]) for (const k of [0, 1]) {
    const c = map({ x: a.position.x + i * w * u.x + k * h * v.x, y: a.position.y + i * w * u.y + k * h * v.y });
    const key = c.x * axes.x + c.y * axes.y;
    if (key < bestKey) { best = c; bestKey = key; }
  }
  return best;
}

/**
 * Carries an annotation through an image edit. Positions, bounds, points and the bends of an arrow are mapped; sizes, radii, font
 * sizes, stroke widths and rotation follow the map's local Jacobian, so affine maps and homographies both work.
 */
export function mapAnnotation(a: Annotation, map: PointMap): Annotation {
  const kAt = (p: Point) => sizeFactor(jacobian(map, p));
  switch (a.kind) {
    case 'arrow': {
      const k = kAt({ x: (a.start.x + a.end.x) / 2, y: (a.start.y + a.end.y) / 2 });
      return { ...mapArrowPoints(a, map), stroke: { ...a.stroke, width: a.stroke.width * k } };
    }
    case 'rect': case 'ellipse': {
      const m = mapBox(a.bounds, rotationOf(a), map);
      const out = { ...a, bounds: m.bounds, stroke: a.stroke && { ...a.stroke, width: a.stroke.width * m.k } };
      return withRotation(a.kind === 'rect' ? { ...out, cornerRadius: a.cornerRadius * m.k } : out, m.rotation);
    }
    case 'triangle': {
      // corner by corner: a mirrored or skewed triangle is still one, but its box is not
      const c = rectCenter(a.bounds), rot = rotationOf(a);
      const [top, r, l] = trianglePoints(a.bounds, a.apex).map((p) => map(rotatePoint(p, c, rot)));
      const { bounds, rotation, apex } = triangleFrom(top, l, r);
      return withApex(withRotation({ ...a, bounds, stroke: a.stroke && { ...a.stroke, width: a.stroke.width * kAt(c) } }, normDeg(rotation)), apex);
    }
    case 'highlight': {
      const m = mapBox(a.bounds, rotationOf(a), map);
      return withRotation({ ...a, bounds: m.bounds }, m.rotation);
    }
    case 'redaction': return { ...a, bounds: boundsOfPoints(rectCorners(a.bounds).map(map)) };
    case 'image': {
      // the picture is not symmetric: no quarter-turn folding into a width/height swap, the rotation carries it
      const c = rectCenter(a.bounds), c2 = map(c), j = jacobian(map, c), r = (rotationOf(a) * Math.PI) / 180;
      const ju = apply(j, { x: Math.cos(r), y: Math.sin(r) }), jv = apply(j, { x: -Math.sin(r), y: Math.cos(r) });
      const w = a.bounds.width * Math.hypot(ju.x, ju.y), h = a.bounds.height * Math.hypot(jv.x, jv.y);
      return withRotation({ ...a, bounds: { x: c2.x - w / 2, y: c2.y - h / 2, width: w, height: h } }, mappedRotation(j, rotationOf(a)));
    }
    case 'text': {
      const j = jacobian(map, a.position), rotation = mappedRotation(j, rotationOf(a));
      const position = det(j) < 0 ? reflectedTextOrigin(a, map, rotation) : map(a.position);
      return withRotation({ ...a, position, size: a.size * sizeFactor(j) }, rotation);
    }
    case 'marker': case 'stamp': {
      const j = jacobian(map, a.position);
      return withRotation({ ...a, position: map(a.position), radius: a.radius * sizeFactor(j) }, mappedRotation(j, rotationOf(a)));
    }
    case 'emoji': {
      const j = jacobian(map, a.center);
      return withRotation({ ...a, center: map(a.center), size: a.size * sizeFactor(j) }, mappedRotation(j, rotationOf(a)));
    }
    case 'pen': {
      const c = rectCenter(boundsOfPoints(a.points));
      return { ...a, points: a.points.map(map), stroke: { ...a.stroke, width: a.stroke.width * kAt(c) } };
    }
  }
}

/** Projective map taking the four `src` points to the four `dst` points, or null when degenerate. */
/** Coefficients h0..h7 (h8 = 1) of the homography taking `src` to `dst` (4 points each), or null when degenerate. */
export function homographyMatrix(src: Point[], dst: Point[]): number[] | null {
  const m: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let col = 0; col < 8; col++) {
    let piv = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    if (Math.abs(m[piv][col]) < 1e-12) return null;
    [m[col], m[piv]] = [m[piv], m[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c < 9; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row, i) => row[8] / row[i]);
}

export function homography(src: Point[], dst: Point[]): PointMap | null {
  const h = homographyMatrix(src, dst);
  if (!h) return null;
  return (p) => {
    const w = h[6] * p.x + h[7] * p.y + 1;
    return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
  };
}

/** Point map of an image edit (document px before to document px after), or null when the edit moves pixels unpredictably. */
export function editPointMap(op: EditOp, before: Size, after: Size): PointMap | null {
  switch (op.op) {
    case 'rotate':
      if (op.quarterTurns === 1) return (p) => ({ x: before.height - p.y, y: p.x });
      if (op.quarterTurns === 2) return (p) => ({ x: before.width - p.x, y: before.height - p.y });
      return (p) => ({ x: p.y, y: before.width - p.x });
    case 'flip': return op.axis === 'horizontal' ? (p) => ({ x: before.width - p.x, y: p.y }) : (p) => ({ x: p.x, y: before.height - p.y });
    case 'crop': { const r = snapRect(op.rect, before.width, before.height); return (p) => ({ x: p.x - r.x, y: p.y - r.y }); }
    case 'extend': return (p) => ({ x: p.x + op.left, y: p.y + op.top });
    case 'upscale': return (p) => ({ x: p.x * op.factor, y: p.y * op.factor });
    case 'perspective':
      return homography(op.quad, [{ x: 0, y: 0 }, { x: after.width, y: 0 }, { x: after.width, y: after.height }, { x: 0, y: after.height }]);
    case 'redEye': case 'removeBackground': case 'adjust': case 'clear': case 'makeTransparent': return null;
    case 'resize': { const sx = after.width / before.width, sy = after.height / before.height; return (p) => ({ x: p.x * sx, y: p.y * sy }); }
    case 'rotateAngle': {
      // clockwise on screen (y down), center to center
      const t = (op.degrees * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
      const cx = before.width / 2, cy = before.height / 2, ox = after.width / 2, oy = after.height / 2;
      return (p) => { const dx = p.x - cx, dy = p.y - cy; return { x: ox + c * dx - s * dy, y: oy + s * dx + c * dy }; };
    }
  }
}

/** True when `map` preserves midpoints on the corners and center of `r` (an affine map, not a homography). */
export function isAffineOn(map: PointMap, r: Rect): boolean {
  const [a, b, c, d] = rectCorners(r).map(map), m = map(rectCenter(r));
  const tol = 1e-6 * Math.max(1, Math.abs(a.x), Math.abs(a.y), Math.abs(c.x), Math.abs(c.y));
  return Math.hypot(m.x - (a.x + c.x) / 2, m.y - (a.y + c.y) / 2) < tol && Math.hypot(m.x - (b.x + d.x) / 2, m.y - (b.y + d.y) / 2) < tol;
}

/** Axis-aligned bounds of the mapped rectangle. */
export const mapRectBounds = (r: Rect, map: PointMap): Rect => boundsOfPoints(rectCorners(r).map(map));

// ---------- selection transforms ----------

/** Rotates by `d` degrees (clockwise) around `about`. Arrows and pens move their points; redactions never move. */
export function rotateAnnotation(a: Annotation, d: number, about: Point): Annotation {
  const rp = (p: Point) => rotatePoint(p, about, d);
  const recenter = (b: Rect): Rect => { const c = rp(rectCenter(b)); return { ...b, x: c.x - b.width / 2, y: c.y - b.height / 2 }; };
  switch (a.kind) {
    case 'arrow': return mapArrowPoints(a, rp);
    case 'pen': return { ...a, points: a.points.map(rp) };
    case 'redaction': return a; // must stay on the pixels it hides
    case 'rect': case 'ellipse': case 'triangle': case 'highlight': case 'image': return withRotation({ ...a, bounds: recenter(a.bounds) }, normDeg(rotationOf(a) + d));
    case 'text': case 'marker': case 'stamp': return withRotation({ ...a, position: rp(a.position) }, normDeg(rotationOf(a) + d));
    case 'emoji': return withRotation({ ...a, center: rp(a.center) }, normDeg(rotationOf(a) + d));
  }
}

/** Scales positions and sizes by k around `about`. Stroke widths are kept; redactions never change. */
export function scaleAnnotation(a: Annotation, k: number, about: Point): Annotation {
  const sp = (p: Point): Point => ({ x: about.x + (p.x - about.x) * k, y: about.y + (p.y - about.y) * k });
  const sb = (b: Rect): Rect => { const c = sp(rectCenter(b)), w = b.width * k, h = b.height * k; return { x: c.x - w / 2, y: c.y - h / 2, width: w, height: h }; };
  switch (a.kind) {
    case 'arrow': return mapArrowPoints(a, sp);
    case 'pen': return { ...a, points: a.points.map(sp) };
    case 'rect': return { ...a, bounds: sb(a.bounds), cornerRadius: a.cornerRadius * k };
    case 'ellipse': case 'triangle': case 'highlight': case 'image': return { ...a, bounds: sb(a.bounds) };
    case 'redaction': return a;
    case 'text': return { ...a, position: sp(a.position), size: a.size * k };
    case 'marker': case 'stamp': return { ...a, position: sp(a.position), radius: a.radius * k };
    case 'emoji': return { ...a, center: sp(a.center), size: a.size * k };
  }
}
