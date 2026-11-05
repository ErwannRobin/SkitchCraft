import { describe, expect, it } from 'vitest';
import type { Annotation, Color } from '../lib/types';
import { GREEN, RED } from './geometry';
import { historyPush, historyRedo, historySetCrop, historyUndo, restyleAnnotation, type History } from './useAnnotator';

const BLUE: Color = { r: 10, g: 132, b: 255, a: 255 };
const PINK: Color = { r: 240, g: 50, b: 110, a: 255 };
const pt = { x: 0, y: 0 };
const rect = { x: 1, y: 1, width: 10, height: 10 };
const stroke = (w: number, color: Color = PINK) => ({ color, width: w });

const arrow: Annotation = { kind: 'arrow', id: 'a', start: pt, end: { x: 5, y: 5 }, stroke: stroke(3) };
const shape: Annotation = { kind: 'rect', id: 'r', bounds: rect, stroke: stroke(2), fill: null, cornerRadius: 0 };
const filled: Annotation = { kind: 'ellipse', id: 'e', bounds: rect, stroke: null, fill: PINK };
const text: Annotation = { kind: 'text', id: 't', position: pt, content: 'hi', color: PINK, size: 10, background: null };
const marker: Annotation = { kind: 'marker', id: 'm', position: pt, number: 1, color: PINK, radius: 5 };
const check: Annotation = { kind: 'stamp', id: 's', position: pt, symbol: 'check', color: PINK, radius: 5, label: null };
const approved: Annotation = { kind: 'stamp', id: 'ok', position: pt, symbol: 'check', color: GREEN, radius: 5, label: 'Approved' };
const rejected: Annotation = { kind: 'stamp', id: 'no', position: pt, symbol: 'cross', color: RED, radius: 5, label: 'Rejected' };
const hl: Annotation = { kind: 'highlight', id: 'h', bounds: rect, color: { ...PINK, a: 115 } };
const pen: Annotation = { kind: 'pen', id: 'p', points: [pt, pt], stroke: stroke(2), highlighter: false };
const marker2: Annotation = { kind: 'pen', id: 'q', points: [pt, pt], stroke: { color: { ...PINK, a: 115 }, width: 6 }, highlighter: true };
const redact: Annotation = { kind: 'redaction', id: 'x', bounds: rect, method: 'pixelate' };

describe('recolourAnnotation via restyleAnnotation', () => {
  it('maps the colour to the right field per kind', () => {
    expect(restyleAnnotation(arrow, BLUE, undefined)).toMatchObject({ stroke: { color: BLUE, width: 3 } });
    expect(restyleAnnotation(shape, BLUE, undefined)).toMatchObject({ stroke: { color: BLUE }, fill: null });
    expect(restyleAnnotation(filled, BLUE, undefined)).toMatchObject({ stroke: null, fill: BLUE });
    expect(restyleAnnotation(text, BLUE, undefined)).toMatchObject({ color: BLUE });
    expect(restyleAnnotation(marker, BLUE, undefined)).toMatchObject({ color: BLUE });
    expect(restyleAnnotation(check, BLUE, undefined)).toMatchObject({ color: BLUE });
    expect(restyleAnnotation(pen, BLUE, undefined)).toMatchObject({ stroke: { color: BLUE } });
  });
  it('keeps highlighter alpha', () => {
    expect(restyleAnnotation(hl, BLUE, undefined)).toMatchObject({ color: { ...BLUE, a: 115 } });
    expect(restyleAnnotation(marker2, BLUE, undefined)).toMatchObject({ stroke: { color: { ...BLUE, a: 115 } } });
  });
  it('leaves redaction and approved/rejected stamps alone', () => {
    expect(restyleAnnotation(redact, BLUE, undefined)).toBe(redact);
    expect(restyleAnnotation(approved, BLUE, undefined)).toBe(approved);
    expect(restyleAnnotation(rejected, BLUE, undefined)).toBe(rejected);
  });
  it('does not mutate the input', () => {
    const before = JSON.stringify(arrow);
    restyleAnnotation(arrow, BLUE, 9);
    expect(JSON.stringify(arrow)).toBe(before);
  });
});

describe('size mapping via restyleAnnotation', () => {
  it('resizes stroke width, text size and stamp radius with the new-annotation factors', () => {
    expect(restyleAnnotation(arrow, undefined, 4)).toMatchObject({ stroke: { width: 2.2 * 4 } });
    expect(restyleAnnotation(shape, undefined, 4)).toMatchObject({ stroke: { width: 4 } });
    expect(restyleAnnotation(pen, undefined, 4)).toMatchObject({ stroke: { width: 4 } });
    expect(restyleAnnotation(marker2, undefined, 4)).toMatchObject({ stroke: { width: 24 } });
    expect(restyleAnnotation(text, undefined, 4)).toMatchObject({ size: 32 });
    expect(restyleAnnotation(check, undefined, 4)).toMatchObject({ radius: 20 });
    expect(restyleAnnotation(marker, undefined, 4)).toMatchObject({ radius: 20 });
    expect(restyleAnnotation(filled, undefined, 4)).toBe(filled);
    expect(restyleAnnotation(hl, undefined, 4)).toBe(hl);
  });
});

describe('recolour as one undoable step', () => {
  it('a single history push restores the previous list on undo', () => {
    const list = [arrow, shape, text];
    const start: History = { list, past: [], future: [], crop: null, pastCrop: [], futureCrop: [] };
    const recoloured = list.map((a) => restyleAnnotation(a, BLUE, undefined));
    const after = historyPush(start, recoloured);
    expect(after.past).toHaveLength(1);
    expect(after.list[0]).toMatchObject({ stroke: { color: BLUE } });
    const undone = historyUndo(after);
    expect(undone.list).toEqual(list);
    expect(undone.future).toHaveLength(1);
    expect(historyUndo(undone)).toBe(undone);
  });
});

describe('crop in the undo history', () => {
  const empty: History = { list: [arrow], past: [], future: [], crop: null, pastCrop: [], futureCrop: [] };
  const c = { x: 0, y: 0, width: 4, height: 4 };
  it('apply and clear are undoable and redoable', () => {
    const applied = historySetCrop(empty, c);
    expect(applied.crop).toEqual(c);
    const cleared = historySetCrop(applied, null);
    expect(cleared.crop).toBeNull();
    const u1 = historyUndo(cleared);
    expect(u1.crop).toEqual(c);
    const u2 = historyUndo(u1);
    expect(u2.crop).toBeNull();
    expect(historyRedo(u2).crop).toEqual(c);
    expect(historyRedo(historyRedo(u2)).crop).toBeNull();
  });
  it('is a no-op when unchanged and keeps lists in step', () => {
    expect(historySetCrop(empty, null)).toBe(empty);
    const s = historyUndo(historyPush(historySetCrop(empty, c), [arrow, shape]));
    expect(s.list).toEqual([arrow]);
    expect(s.crop).toEqual(c);
  });
});
