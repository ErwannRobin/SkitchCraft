import { describe, expect, it } from 'vitest';
import type { Annotation, Color } from '../lib/types';
import { EMPTY_HISTORY, historyPush, historyUndo } from './history';
import { STAMPS, TRANSPARENT, stepSizeId, type PlaceItem, redactOf } from './toolState';
import { armedOfKind, armedShowsKind, boxShapeOf, convertBoxShape, fillAnnotation, highlightAnnotation, restyleAnnotation, stampOfKind, stampShowsKind, stepAnnotationSize, styleOfAnnotation, toolStyleFromAnnotation } from './restyle';

const PINK: Color = { r: 240, g: 50, b: 110, a: 255 };
const BLUE: Color = { r: 10, g: 132, b: 255, a: 255 };
const bounds = { x: 1, y: 1, width: 10, height: 10 };
const stroke = (color: Color) => ({ color, width: 2 });
const rect: Annotation = { kind: 'rect', id: 'r', bounds, stroke: stroke(PINK), fill: null, cornerRadius: 3 };
const ellipse: Annotation = { kind: 'ellipse', id: 'e', bounds, stroke: stroke(PINK), fill: null };
const filledRect: Annotation = { ...rect, fill: PINK } as Annotation;
const hl: Annotation = { kind: 'highlight', id: 'h', bounds, color: { ...PINK, a: 115 } };
const arrow: Annotation = { kind: 'arrow', id: 'a', start: { x: 0, y: 0 }, end: { x: 5, y: 5 }, stroke: stroke(PINK) };

describe('fillAnnotation', () => {
  it('fills rect and ellipse with the opaque stroke color', () => {
    expect(fillAnnotation(rect, true)).toMatchObject({ fill: PINK, stroke: { color: PINK } });
    expect(fillAnnotation(ellipse, true)).toMatchObject({ fill: PINK });
  });
  it('unfills', () => {
    expect(fillAnnotation(filledRect, false)).toMatchObject({ fill: null });
  });
  it('leaves other kinds and stroke-less shapes alone', () => {
    expect(fillAnnotation(hl, true)).toBe(hl);
    expect(fillAnnotation(arrow, true)).toBe(arrow);
    const bare = { ...rect, stroke: null, fill: PINK } as Annotation;
    expect(fillAnnotation(bare, false)).toBe(bare);
  });
});

describe('restyleAnnotation with fill', () => {
  it('toggles fill without touching the stroke color', () => {
    expect(restyleAnnotation(rect, undefined, undefined, undefined, true)).toMatchObject({ fill: PINK, stroke: { color: PINK } });
    expect(restyleAnnotation(filledRect, undefined, undefined, undefined, false)).toMatchObject({ fill: null });
    expect(restyleAnnotation(hl, undefined, undefined, undefined, true)).toBe(hl);
  });
  it('recoloring a filled shape updates its fill; an outline shape stays unfilled', () => {
    expect(restyleAnnotation(filledRect, BLUE, undefined)).toMatchObject({ fill: BLUE, stroke: { color: BLUE } });
    expect(restyleAnnotation(rect, BLUE, undefined)).toMatchObject({ fill: null });
  });
  it('color and fill together fill with the new color', () => {
    expect(restyleAnnotation(rect, BLUE, undefined, undefined, true)).toMatchObject({ fill: BLUE });
  });
  it('a fill toggle over several shapes is one undo step', () => {
    const list = [rect, ellipse, hl];
    const s = historyPush({ ...EMPTY_HISTORY, list }, list.map((a) => restyleAnnotation(a, undefined, undefined, undefined, true)));
    expect(s.past).toHaveLength(1);
    expect(s.list[0]).toMatchObject({ fill: PINK });
    expect(s.list[2]).toBe(hl);
    expect(historyUndo(s).list).toEqual(list);
  });
});

describe('a transparent color', () => {
  const NONE: Color = { r: 255, g: 255, b: 255, a: 0 }, WHITE: Color = { ...NONE, a: 255 };
  it('goes to the stroke and the fill, and is read back', () => {
    const a = restyleAnnotation(filledRect, TRANSPARENT, undefined);
    expect(a).toMatchObject({ stroke: { color: TRANSPARENT }, fill: TRANSPARENT });
    expect(styleOfAnnotation(a, 2)).toMatchObject({ color: TRANSPARENT, shapeFill: true });
    expect(fillAnnotation(restyleAnnotation(rect, TRANSPARENT, undefined), true)).toMatchObject({ fill: TRANSPARENT });
    expect(restyleAnnotation(a, BLUE, undefined)).toMatchObject({ stroke: { color: BLUE }, fill: BLUE });
  });
  it('always keeps a border to see', () => {
    const bare = { ...arrow, outline: NONE } as Annotation;
    expect(restyleAnnotation(bare, TRANSPARENT, undefined)).toMatchObject({ outline: WHITE });
    expect(restyleAnnotation({ ...arrow, stroke: stroke(TRANSPARENT) } as Annotation, undefined, undefined, NONE)).toMatchObject({ outline: WHITE });
    expect(restyleAnnotation(arrow, undefined, undefined, NONE)).toMatchObject({ outline: NONE });
  });
  it('leaves highlights and stamps as they are, and a transparent box made a highlight is yellow', () => {
    expect(restyleAnnotation(hl, TRANSPARENT, undefined)).toBe(hl);
    const stamp: Annotation = { kind: 'stamp', id: 's', position: { x: 0, y: 0 }, symbol: 'check', color: BLUE, radius: 5, label: null };
    expect(restyleAnnotation(stamp, TRANSPARENT, undefined)).toBe(stamp);
    const lit = highlightAnnotation(restyleAnnotation(rect, TRANSPARENT, undefined), true, 2);
    expect(lit).toMatchObject({ highlight: true, stroke: { color: { r: 255, g: 204, b: 0, a: 255 } } });
    expect(restyleAnnotation(lit, TRANSPARENT, undefined)).toBe(lit);
  });
});

describe('toolStyleFromAnnotation', () => {
  it('takes the variant along with the color, so the next element matches', async () => {
    const { toolStyleFromAnnotation } = await import('./restyle');
    const red = { r: 232, g: 48, b: 48, a: 255 };
    const round = toolStyleFromAnnotation({ kind: 'rect', id: 'r', bounds: { x: 0, y: 0, width: 10, height: 10 }, stroke: { color: red, width: 4 }, fill: null, cornerRadius: 3 }, 4);
    expect(round).toMatchObject({ color: red, shape: 'roundRect', shapeFill: false });
    expect(toolStyleFromAnnotation({ kind: 'redaction', id: 'x', bounds: { x: 0, y: 0, width: 5, height: 5 }, method: 'erase', shape: 'ellipse' }, 4).redact).toBe('eraseRound');
    expect(toolStyleFromAnnotation({ kind: 'pen', id: 'p', points: [], stroke: { color: red, width: 24 }, highlighter: true }, 4).pen).toBe('highlighter');
  });
});

describe('emoji drop size', () => {
  it('M is smaller than the L tool default and scales with the base width', async () => {
    const { emojiBoxSize, DROP_EMOJI_SIZE, DEFAULT_STYLE } = await import('./toolState');
    expect(DROP_EMOJI_SIZE).toBe('m');
    expect(emojiBoxSize(2, 'm')).toBeCloseTo(14 * 2 * 1.6);
    expect(emojiBoxSize(2, 'm')).toBeLessThan(emojiBoxSize(2, DEFAULT_STYLE.size));
  });
});

describe('line (arrow without a head)', () => {
  const line: Annotation = { kind: 'arrow', id: 'l', start: { x: 0, y: 0 }, end: { x: 50, y: 0 }, stroke: { color: PINK, width: 5 }, head: false };
  it('is sized by the plain width, not the arrow factor', async () => {
    const { styleOfAnnotation, toolStyleFromAnnotation } = await import('./restyle');
    const sized = restyleAnnotation(line, undefined, 4);
    expect(sized).toMatchObject({ kind: 'arrow', head: false, stroke: { width: 4 } });
    expect(restyleAnnotation(arrow, undefined, 4)).toMatchObject({ stroke: { width: 12 } });
    // read-back: base 2 * factor 2.4 (size l) = 4.8; a 4.8 line reads back as 'l'
    expect(styleOfAnnotation(restyleAnnotation(line, undefined, 4.8), 2).size).toBe('l');
    expect(toolStyleFromAnnotation(line, 2).shape).toBe('line');
    expect(toolStyleFromAnnotation(arrow, 2).shape).toBeUndefined();
  });
  it('recolors like an arrow and keeps head: false', () => {
    expect(restyleAnnotation(line, BLUE, undefined, BLUE)).toMatchObject({ head: false, stroke: { color: BLUE }, outline: BLUE });
  });
});

describe('image annotation', () => {
  const img: Annotation = { kind: 'image', id: 'i', bounds, src: 'data:image/png;base64,AAAA', opacity: 0.5 };
  it('takes no color, border, fill or size', () => {
    expect(restyleAnnotation(img, BLUE, 8, PINK, true)).toEqual(img);
    expect(fillAnnotation(img, true)).toEqual(img);
  });
  it('contributes no style to the chrome', () => {
    expect(styleOfAnnotation({ ...img, outline: PINK } as Annotation, 4)).toEqual({});
    expect(toolStyleFromAnnotation(img, 4)).toEqual({});
  });
});

describe('convertBoxShape', () => {
  const C = { r: 10, g: 20, b: 30, a: 255 }, box = { x: 0, y: 0, width: 100, height: 50 }, bounds = box;
  const rect: Annotation = { kind: 'rect', id: 'r', bounds, stroke: { color: C, width: 4 }, fill: null, cornerRadius: 0, rotation: 15 };
  it('switches a box between its shapes, keeping place, color and turn', () => {
    expect(boxShapeOf(rect)).toBe('rect');
    const round = convertBoxShape(rect, 'roundRect', 2);
    expect(round).toMatchObject({ kind: 'rect', bounds, rotation: 15 });
    expect(boxShapeOf(round)).toBe('roundRect');
    expect(convertBoxShape(rect, 'ellipse', 2)).toMatchObject({ kind: 'ellipse', id: 'r', bounds, stroke: { color: C, width: 4 }, rotation: 15 });
    const tri = convertBoxShape({ ...rect, spotlight: 0.5 }, 'triangle', 2);
    expect(tri).toEqual({ kind: 'triangle', id: 'r', bounds, stroke: { color: C, width: 4 }, fill: null, rotation: 15, spotlight: 0.5 });
    expect(boxShapeOf(tri)).toBe('triangle');
    expect(fillAnnotation(tri, true)).toMatchObject({ fill: C });
    expect(toolStyleFromAnnotation(tri, 4)).toMatchObject({ shape: 'triangle', shapeSpotlight: true });
  });
  it('leaves anything but a box, and link notes, as they are', () => {
    const marker: Annotation = { kind: 'marker', id: 'm', position: { x: 0, y: 0 }, number: 1, color: C, radius: 5 };
    expect(convertBoxShape(marker, 'ellipse', 2)).toBe(marker);
    expect(convertBoxShape(rect, 'rect', 2)).toBe(rect);
  });
});

describe('stepSizeId (Shift + wheel)', () => {
  it('moves through S..XXL and stops at both ends', () => {
    expect(stepSizeId('l', 1)).toBe('xl');
    expect(stepSizeId('l', -2)).toBe('s');
    expect(stepSizeId('xl', 5)).toBe('xxl');
    expect(stepSizeId('s', -1)).toBe('s');
    expect(stepSizeId('m', 0)).toBe('m');
  });
});

describe('stepAnnotationSize (Shift + wheel on a selection)', () => {
  const base = 2;
  const penAt = (f: number): Annotation => ({ kind: 'pen', id: 'p', points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], stroke: { color: PINK, width: base * f }, highlighter: false });
  it('steps each element from its own size', () => {
    expect(stepAnnotationSize(penAt(1), 1, base)).toMatchObject({ stroke: { width: base * 1.6 } }); // S -> M
    expect(stepAnnotationSize(penAt(2.4), 1, base)).toMatchObject({ stroke: { width: base * 3.4 } }); // L -> XL
    expect(stepAnnotationSize(penAt(3.4), -2, base)).toMatchObject({ stroke: { width: base * 1.6 } }); // XL -> M
  });
  it('leaves elements at the end of the range, and elements without a size, unchanged', () => {
    const big = penAt(4.8), small = penAt(1);
    expect(stepAnnotationSize(big, 1, base)).toBe(big);
    expect(stepAnnotationSize(small, -1, base)).toBe(small);
    const box: Annotation = { kind: 'redaction', id: 'x', bounds: { x: 0, y: 0, width: 4, height: 4 }, method: 'pixelate' };
    expect(stepAnnotationSize(box, 1, base)).toBe(box);
  });
  it('makes the obscure variant of an element the one for the next, and draws the same again', () => {
    for (const v of ['pixelate', 'round', 'blur', 'blurRound', 'erase', 'eraseRound'] as const) {
      expect(toolStyleFromAnnotation({ kind: 'redaction', id: 'x', bounds: { x: 0, y: 0, width: 4, height: 4 }, ...redactOf(v) }, base).redact).toBe(v);
    }
  });
});

describe('a click on a stamp kind', () => {
  type Stamp = Extract<Annotation, { kind: 'stamp' }>;
  const approved: Stamp = { kind: 'stamp', id: 's', position: { x: 0, y: 0 }, symbol: 'check', color: STAMPS.approved.color, radius: 5, label: 'Approved' };
  const rocket: Stamp = { ...approved, icon: 'rocket' };

  it('keeps the icon of a placed stamp in advanced mode, and sets the color, the text and the symbol under it', () => {
    expect(stampOfKind(rocket, 'rejected', true)).toEqual({ ...rocket, symbol: 'cross', color: STAMPS.rejected.color, label: 'Rejected' });
    expect(stampOfKind(approved, 'rejected', true)).toEqual({ ...approved, symbol: 'cross', color: STAMPS.rejected.color, label: 'Rejected' });
  });
  it('gives what the kind shows in simple mode: the icon goes, the symbol is the kind\'s', () => {
    const plain = stampOfKind(rocket, 'rejected', false);
    expect(plain).toEqual({ ...approved, symbol: 'cross', color: STAMPS.rejected.color, label: 'Rejected' });
    expect('icon' in plain).toBe(false);
    // a symbol picked by hand in advanced mode goes too
    expect(stampOfKind({ ...approved, symbol: 'star' }, 'approved', false).symbol).toBe('check');
  });
  it('keeps typed text, replaces a default text, and does not add a text to a stamp without one', () => {
    expect(stampOfKind({ ...rocket, label: 'Ship it' }, 'warning', true).label).toBe('Ship it');
    expect(stampOfKind({ ...rocket, label: null }, 'warning', false).label).toBe('Warning');
    expect(stampOfKind(rocket, 'warning', false).label).toBe('Warning');
  });
  it('does not mutate the stamp', () => {
    const before = JSON.stringify(rocket);
    stampOfKind(rocket, 'love', false);
    expect(JSON.stringify(rocket)).toBe(before);
  });

  it('keeps the icon the stamp tool places in advanced mode only', () => {
    const armed: PlaceItem = { type: 'stamp', stamp: 'approved', icon: 'rocket' };
    expect(armedOfKind(armed, 'rejected', true)).toEqual({ type: 'stamp', stamp: 'rejected', icon: 'rocket' });
    expect(armedOfKind(armed, 'rejected', false)).toEqual({ type: 'stamp', stamp: 'rejected' });
    // another built-in symbol is not an icon: the kind's own sign comes back, as on a placed stamp
    expect(armedOfKind({ type: 'stamp', stamp: 'approved', symbol: 'star' }, 'rejected', true)).toEqual({ type: 'stamp', stamp: 'rejected' });
    // nothing armed, or an emoji: a plain stamp
    expect(armedOfKind(null, 'info', true)).toEqual({ type: 'stamp', stamp: 'info' });
    expect(armedOfKind({ type: 'emoji', glyph: '1f600' }, 'info', true)).toEqual({ type: 'stamp', stamp: 'info' });
  });

  it('shows a kind as picked only when its sign is what is drawn', () => {
    expect(stampShowsKind(approved, 'approved')).toBe(true);
    expect(stampShowsKind(approved, 'rejected')).toBe(false);
    expect(stampShowsKind(rocket, 'approved')).toBe(false); // the rocket is drawn, not the check mark
    expect(stampShowsKind({ ...approved, symbol: 'star' }, 'approved')).toBe(false);
    expect(stampShowsKind({ ...approved, color: STAMPS.rejected.color }, 'approved')).toBe(false);
    // an `icon` that is not a name is no icon (lib/stampIcons.ts, `iconOf`)
    expect(stampShowsKind({ ...approved, icon: '' }, 'approved')).toBe(true);

    expect(armedShowsKind({ type: 'stamp', stamp: 'approved' }, 'approved')).toBe(true);
    expect(armedShowsKind({ type: 'stamp', stamp: 'approved', symbol: 'check' }, 'approved')).toBe(true);
    expect(armedShowsKind({ type: 'stamp', stamp: 'approved' }, 'rejected')).toBe(false);
    expect(armedShowsKind({ type: 'stamp', stamp: 'approved', icon: 'rocket' }, 'approved')).toBe(false);
    expect(armedShowsKind({ type: 'stamp', stamp: 'approved', symbol: 'star' }, 'approved')).toBe(false);
    expect(armedShowsKind({ type: 'emoji', glyph: '1f600' }, 'approved')).toBe(false);
    expect(armedShowsKind(null, 'approved')).toBe(false);
  });
});
