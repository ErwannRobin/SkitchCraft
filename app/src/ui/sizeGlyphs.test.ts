import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { sizeContext, sizeSubject } from './sizeGlyphs';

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
