import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { GLYPH, PEN_GLYPH, REDACT_GLYPH, SHAPE_GLYPH } from './toolGlyphs';
import { EMOJI_GLYPH, SIZE_IDS, SIZE_SCALE_PX, SIZE_SHORT, sizeContext, sizeSubject, sizeToolGlyph } from './sizeGlyphs';

describe('sizeContext', () => {
  it('is hidden for crop, obscure and select without a selection', () => {
    expect(sizeContext('crop', 'roundRect')).toBeNull();
    expect(sizeContext('redact', 'pixelate')).toBeNull();
    expect(sizeContext('select', 'roundRect')).toBeNull();
    expect(sizeContext('select', 'roundRect', null)).toBeNull();
  });
  it('is drawn for the active tool', () => {
    expect(sizeContext('arrow', 'roundRect')).toEqual({ label: 'Line width', glyph: 'arrow' });
    expect(sizeContext('shape', 'line')).toEqual({ label: 'Line width', glyph: 'line' });
    expect(sizeContext('shape', 'roundRect')).toEqual({ label: 'Border width', glyph: 'border' });
    expect(sizeContext('shape', 'ellipse')?.glyph).toBe('border');
    expect(sizeContext('pen', 'pen')).toEqual({ label: 'Stroke width', glyph: 'stroke' });
    expect(sizeContext('pen', 'highlighter')?.glyph).toBe('highlighter');
    expect(sizeContext('text', 'roundRect')).toEqual({ label: 'Text size', glyph: 'text' });
    expect(sizeContext('marker', 'roundRect')).toEqual({ label: 'Marker size', glyph: 'disc' });
  });
  it('has no size for the highlight box', () => {
    expect(sizeContext('shape', 'highlightBox')).toBeNull();
  });
  it('follows the selection with the select tool', () => {
    expect(sizeContext('select', 'roundRect', 'text')).toEqual({ label: 'Text size', glyph: 'text' });
    expect(sizeContext('select', 'roundRect', 'rect')?.glyph).toBe('border');
    expect(sizeContext('select', 'roundRect', 'line')?.glyph).toBe('line');
    expect(sizeContext('select', 'roundRect', 'stamp')?.glyph).toBe('disc');
    expect(sizeContext('select', 'roundRect', 'emoji')).toEqual({ label: 'Emoji size', glyph: 'disc' });
    expect(sizeContext('select', 'roundRect', 'highlighter')?.glyph).toBe('highlighter');
  });
  it('is hidden for selections without a size', () => {
    for (const k of ['highlight', 'redaction', 'image'] as const) expect(sizeContext('select', 'roundRect', k)).toBeNull();
  });
  it('names the subject of an element', () => {
    const p = { x: 0, y: 0 };
    const stroke = { color: { r: 0, g: 0, b: 0, a: 255 }, width: 2 };
    expect(sizeSubject({ kind: 'arrow', id: 'a', start: p, end: p, stroke, head: false } as Annotation)).toBe('line');
    expect(sizeSubject({ kind: 'arrow', id: 'a', start: p, end: p, stroke } as Annotation)).toBe('arrow');
    expect(sizeSubject({ kind: 'pen', id: 'a', points: [], stroke, highlighter: true } as Annotation)).toBe('highlighter');
    expect(sizeSubject({ kind: 'pen', id: 'a', points: [], stroke, highlighter: false } as Annotation)).toBe('pen');
  });
});

describe('sizeToolGlyph', () => {
  const p = { x: 0, y: 0 };
  const b = { x: 0, y: 0, w: 10, h: 10 };
  const stroke = { color: { r: 0, g: 0, b: 0, a: 255 }, width: 2 };
  const sel = (a: object) => a as Annotation;
  it('draws the active tool and its variant without a selection', () => {
    expect(sizeToolGlyph('arrow', 'roundRect', 'pen')).toBe(GLYPH.arrow);
    expect(sizeToolGlyph('text', 'roundRect', 'pen')).toBe(GLYPH.text);
    expect(sizeToolGlyph('marker', 'roundRect', 'pen')).toBe(GLYPH.marker);
    expect(sizeToolGlyph('shape', 'ellipse', 'pen')).toBe(SHAPE_GLYPH.ellipse);
    expect(sizeToolGlyph('shape', 'line', 'pen', null)).toBe(SHAPE_GLYPH.line);
    expect(sizeToolGlyph('pen', 'rect', 'highlighter')).toBe(PEN_GLYPH.highlighter);
    expect(sizeToolGlyph('pen', 'rect', 'pen')).toBe(PEN_GLYPH.pen);
    expect(sizeToolGlyph('crop', 'rect', 'pen')).toBe(GLYPH.crop);
    expect(sizeToolGlyph('redact', 'rect', 'pen')).toBe(REDACT_GLYPH.pixelate);
    expect(sizeToolGlyph('select', 'rect', 'pen')).toBe(GLYPH.select);
  });
  it('follows the selected element kind over the tool', () => {
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'arrow', start: p, end: p, stroke }))).toBe(GLYPH.arrow);
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'arrow', start: p, end: p, stroke, head: false }))).toBe(SHAPE_GLYPH.line);
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'pen', points: [], stroke, highlighter: false }))).toBe(PEN_GLYPH.pen);
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'pen', points: [], stroke, highlighter: true }))).toBe(PEN_GLYPH.highlighter);
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'ellipse', bounds: b, stroke, fill: null }))).toBe(SHAPE_GLYPH.ellipse);
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'text', position: p, content: 'x', size: 20 }))).toBe(GLYPH.text);
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'marker', position: p, number: 1, radius: 10 }))).toBe(GLYPH.marker);
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'stamp', position: p, symbol: 'check', radius: 10, label: null }))).toBe(GLYPH.marker);
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'emoji', center: p, size: 20, glyph: 'x' }))).toBe(EMOJI_GLYPH);
  });
  it('tells a rounded rectangle from a square one', () => {
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'rect', bounds: b, stroke, fill: null, cornerRadius: 8 }))).toBe(SHAPE_GLYPH.roundRect);
    expect(sizeToolGlyph('select', 'rect', 'pen', sel({ kind: 'rect', bounds: b, stroke, fill: null, cornerRadius: 0 }))).toBe(SHAPE_GLYPH.rect);
  });
  it('ignores the selection for crop and obscure', () => {
    expect(sizeToolGlyph('crop', 'rect', 'pen', sel({ kind: 'arrow', start: p, end: p, stroke }))).toBe(GLYPH.crop);
  });
});

describe('size scale', () => {
  it('has a letter and a growing glyph size for every step', () => {
    expect(SIZE_IDS.map((i) => SIZE_SHORT[i])).toEqual(['S', 'M', 'L', 'XL', 'XXL']);
    const px = SIZE_IDS.map((i) => SIZE_SCALE_PX[i]);
    expect([...px].sort((a, c) => a - c)).toEqual(px);
    expect(px[4]).toBe(24);
  });
});
