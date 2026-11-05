import type { Annotation, Color, Point, Rect } from '../lib/types';

export const FONT_STACK = 'Arial, Helvetica, "Segoe UI", "DejaVu Sans", sans-serif';
export const DEFAULT_COLOR: Color = { r: 255, g: 59, b: 48, a: 255 };

export interface ArrowGeometry { shaftStart: Point; shaftEnd: Point; head: [Point, Point, Point]; headLength: number }

/** Arrow per contract. Returns null when L < 1. */
export function arrowGeometry(start: Point, end: Point, w: number): ArrowGeometry | null {
  const dx = end.x - start.x, dy = end.y - start.y;
  const L = Math.hypot(dx, dy);
  if (L < 1) return null;
  const ux = dx / L, uy = dy / L;
  const nx = -uy, ny = ux;
  const h = Math.min(Math.max(4 * w, 12), L);
  const B = { x: end.x - ux * h, y: end.y - uy * h };
  return {
    shaftStart: start, shaftEnd: B, headLength: h,
    head: [end, { x: B.x + (nx * h) / 2, y: B.y + (ny * h) / 2 }, { x: B.x - (nx * h) / 2, y: B.y - (ny * h) / 2 }],
  };
}

export interface TextLayout { lines: string[]; baselines: number[]; lineHeight: number; background: Rect | null }
/** Text layout per contract. `measure` returns the width of a line in document px (only needed for the background). */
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
/** Redaction bounds snapped outward to whole pixels and clipped to the image. */
export function snapRect(r: Rect, imgW: number, imgH: number): Rect {
  const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(imgW, Math.ceil(r.x + r.width)), y1 = Math.min(imgH, Math.ceil(r.y + r.height));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

export const rgba = (c: Color, alphaOverride?: number) =>
  `rgba(${c.r},${c.g},${c.b},${(alphaOverride ?? c.a / 255).toFixed(3)})`;

let counter = 0;
export const newId = () => `a${Date.now().toString(36)}${(counter++).toString(36)}`;

/** One of every kind, laid out relative to image size. */
export function demoAnnotations(W: number, H: number): Annotation[] {
  const sw = defaultStrokeWidth(W, H);
  const stroke = { color: DEFAULT_COLOR, width: sw };
  const blue = { r: 10, g: 132, b: 255, a: 255 };
  const u = Math.min(W, H);
  const textSize = Math.max(16, Math.round(u / 25));
  return [
    { kind: 'highlight', id: newId(), bounds: { x: W * 0.08, y: H * 0.1, width: W * 0.25, height: H * 0.06 }, color: { r: 255, g: 235, b: 59, a: 110 } },
    { kind: 'rect', id: newId(), bounds: { x: W * 0.4, y: H * 0.1, width: W * 0.2, height: H * 0.15 }, stroke, fill: null, cornerRadius: 0 },
    { kind: 'ellipse', id: newId(), bounds: { x: W * 0.68, y: H * 0.1, width: W * 0.22, height: H * 0.15 }, stroke: { color: blue, width: sw }, fill: { ...blue, a: 40 } },
    { kind: 'arrow', id: newId(), start: { x: W * 0.12, y: H * 0.45 }, end: { x: W * 0.38, y: H * 0.3 }, stroke },
    { kind: 'text', id: newId(), position: { x: W * 0.42, y: H * 0.4 }, content: 'Annotated text\nsecond line', color: { r: 255, g: 255, b: 255, a: 255 }, size: textSize, background: { r: 0, g: 0, b: 0, a: 170 } },
    { kind: 'marker', id: newId(), position: { x: W * 0.1, y: H * 0.6 }, number: 1, color: DEFAULT_COLOR, radius: Math.max(12, sw * 5) },
    { kind: 'marker', id: newId(), position: { x: W * 0.16, y: H * 0.6 }, number: 2, color: DEFAULT_COLOR, radius: Math.max(12, sw * 5) },
    { kind: 'pen', id: newId(), stroke, highlighter: false, points: Array.from({ length: 40 }, (_, i) => ({ x: W * (0.3 + i * 0.006), y: H * (0.65 + 0.05 * Math.sin(i / 4)) })) },
    { kind: 'redaction', id: newId(), bounds: { x: W * 0.62, y: H * 0.5, width: W * 0.14, height: H * 0.08 }, method: 'solid' },
    { kind: 'redaction', id: newId(), bounds: { x: W * 0.62, y: H * 0.65, width: W * 0.14, height: H * 0.08 }, method: 'pixelate' },
  ];
}
