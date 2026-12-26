import { describe, expect, it } from 'vitest';
import type { Annotation, Color } from '../lib/types';
import { GREEN, RED } from './geometry';
import type { ImageSummary } from '../lib/types';
import { EMPTY_HISTORY, historyCommit, historyDocIds, historyPush, historyRedo, historySetCrop, historyUndo, historyUndoImageEdit, restyleAnnotation, type History } from './useAnnotator';

const BLUE: Color = { r: 10, g: 132, b: 255, a: 255 };
const PINK: Color = { r: 240, g: 50, b: 110, a: 255 };
const pt = { x: 0, y: 0 };
const rect = { x: 1, y: 1, width: 10, height: 10 };
const stroke = (w: number, color: Color = PINK) => ({ color, width: w });

const arrow: Annotation = { kind: 'arrow', id: 'a', start: pt, end: { x: 5, y: 5 }, stroke: stroke(3) };
const shape: Annotation = { kind: 'rect', id: 'r', bounds: rect, stroke: stroke(2), fill: null, cornerRadius: 0 };
const filled: Annotation = { kind: 'ellipse', id: 'e', bounds: rect, stroke: null, fill: PINK };
const emoji: Annotation = { kind: 'emoji', id: 'em', center: pt, size: 20, glyph: '1f600' };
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
  it('leaves redactions alone', () => {
    expect(restyleAnnotation(redact, BLUE, undefined)).toBe(redact);
  });
  it('gives a recoloured stamp the symbol (and default text) of its new colour', () => {
    expect(restyleAnnotation(approved, BLUE, undefined)).toMatchObject({ color: BLUE, symbol: 'info', label: 'Info' });
    expect(restyleAnnotation(rejected, GREEN, undefined)).toMatchObject({ color: GREEN, symbol: 'check', label: 'Approved' });
    const custom: Annotation = { ...approved, label: 'Ship it' };
    expect(restyleAnnotation(custom, RED, undefined)).toMatchObject({ symbol: 'cross', label: 'Ship it' });
    // a colour without a stamp meaning keeps the symbol
    expect(restyleAnnotation(approved, { r: 255, g: 204, b: 0, a: 255 }, undefined)).toMatchObject({ symbol: 'check' });
  });
  it('keeps a symbol picked by hand when a stamp is recoloured', () => {
    // a star picked on a green stamp is not the sign of "green": red does not turn it into a cross
    const star: Annotation = { ...approved, symbol: 'star' };
    expect(restyleAnnotation(star, RED, undefined)).toMatchObject({ color: RED, symbol: 'star', label: 'Rejected' });
    // the same for the fallback symbol under a custom icon
    const rocket: Annotation = { ...approved, symbol: 'star', icon: 'rocket' };
    expect(restyleAnnotation(rocket, RED, undefined)).toMatchObject({ color: RED, symbol: 'star', icon: 'rocket' });
    // a stamp that is still "a kind" follows its colour, with or without an icon
    expect(restyleAnnotation({ ...approved, icon: 'rocket' }, RED, undefined)).toMatchObject({ symbol: 'cross', icon: 'rocket' });
    // a check on the colour of "Love" (whose sign is a heart) was not a kind either: its symbol stays
    expect(restyleAnnotation(check, RED, undefined)).toMatchObject({ color: RED, symbol: 'check' });
  });
  it('does not mutate the input', () => {
    const before = JSON.stringify(arrow);
    restyleAnnotation(arrow, BLUE, 9);
    expect(JSON.stringify(arrow)).toBe(before);
  });
});

describe('size mapping via restyleAnnotation', () => {
  it('resizes stroke width, text size and stamp radius with the new-annotation factors', () => {
    expect(restyleAnnotation(arrow, undefined, 4)).toMatchObject({ stroke: { width: 3 * 4 } });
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
    const start: History = { ...EMPTY_HISTORY, list };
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
  const empty: History = { ...EMPTY_HISTORY, list: [arrow] };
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

describe('outline and emoji styling', () => {
  const BLACK: Color = { r: 0, g: 0, b: 0, a: 255 };
  const NONE: Color = { r: 255, g: 255, b: 255, a: 0 };
  it('sets the border colour where a halo exists', () => {
    for (const a of [arrow, shape, filled, text, marker, check, emoji, pen]) expect(restyleAnnotation(a, undefined, undefined, BLACK)).toMatchObject({ outline: BLACK });
    expect(restyleAnnotation(hl, undefined, undefined, BLACK)).toBe(hl);
    expect(restyleAnnotation(redact, undefined, undefined, BLACK)).toBe(redact);
    expect(restyleAnnotation(marker2, undefined, undefined, BLACK)).toBe(marker2);
    expect(restyleAnnotation(arrow, undefined, undefined, NONE)).toMatchObject({ outline: NONE });
  });
  it('emoji ignores colour, and its size is 14 w', () => {
    expect(restyleAnnotation(emoji, BLUE, undefined)).toBe(emoji);
    expect(restyleAnnotation(emoji, undefined, 3)).toMatchObject({ size: 42 });
  });
  it('rounded rect corners follow the shape size, never tighter than the stroke', () => {
    const rounded: Annotation = { ...(shape as Extract<Annotation, { kind: 'rect' }>), cornerRadius: 5 };
    // 10 x 10 box: 14% of 10 is below the new stroke, so the stroke width wins
    expect(restyleAnnotation(rounded, undefined, 4)).toMatchObject({ stroke: { width: 4 }, cornerRadius: 4 });
    const big: Annotation = { ...(rounded as Extract<Annotation, { kind: 'rect' }>), bounds: { x: 0, y: 0, width: 500, height: 300 } };
    expect((restyleAnnotation(big, undefined, 4) as Extract<Annotation, { kind: 'rect' }>).cornerRadius).toBeCloseTo(42);
    // square corners stay square
    expect(restyleAnnotation(shape, undefined, 4)).toMatchObject({ cornerRadius: 0 });
  });
});

const img = (docId: number): ImageSummary => ({ docId } as ImageSummary);

describe('history with images', () => {
  const a = img(1), b = img(2);
  it('an image edit is one undo step carrying list, crop and image', () => {
    const s0: History = { ...EMPTY_HISTORY, list: [arrow] };
    const s1 = historyPush(s0, [shape], { x: 0, y: 0, width: 3, height: 3 }, a);
    expect(s1.image).toBe(a);
    const s2 = historyPush(s1, [shape, text], s1.crop, b);
    const u = historyUndo(s2);
    expect(u.image).toBe(a); expect(u.list).toEqual([shape]);
    const u2 = historyUndo(u);
    expect(u2.image).toBeNull(); expect(u2.list).toEqual([arrow]); expect(u2.crop).toBeNull();
    expect(historyRedo(historyRedo(u2)).image).toBe(b);
  });
  it('annotation steps keep the current image', () => {
    const s = historyPush(historyPush(EMPTY_HISTORY, [arrow], null, a), [arrow, shape]);
    expect(s.image).toBe(a);
    expect(historyUndo(s).image).toBe(a);
    expect(historyCommit(s, [arrow]).pastImage.at(-1)).toBe(a);
  });
  it('historyDocIds lists current, past and future images once', () => {
    let s = historyPush(EMPTY_HISTORY, [], null, a);
    s = historyPush(s, [], null, b);
    s = historyUndo(s);
    s = historyPush(historyUndo(s), [arrow]);
    expect(historyDocIds(s).sort()).toEqual([]);
    const t = historyUndo(historyPush(historyPush(EMPTY_HISTORY, [], null, a), [], null, b));
    expect(historyDocIds(t).sort()).toEqual([1, 2]);
    expect(historyDocIds(EMPTY_HISTORY)).toEqual([]);
  });
  it('undoImageEdit only undoes the latest edit that produced the doc', () => {
    const s1 = historyPush(EMPTY_HISTORY, [arrow], null, a);
    const s2 = historyPush(s1, [arrow, shape], null, b);
    expect(historyUndoImageEdit(s2, 1)).toBeNull();      // not the current image
    expect(historyUndoImageEdit(s2, 2)?.image).toBe(a);  // current image b, previous a
    expect(historyUndoImageEdit(historyUndoImageEdit(s2, 2)!, 1)?.image).toBeNull();
    const annotated = historyPush(s2, [arrow, shape, text]);
    expect(historyUndoImageEdit(annotated, 2)).toBeNull(); // previous step shows the same image
    expect(historyUndoImageEdit(EMPTY_HISTORY, 2)).toBeNull();
  });
});
