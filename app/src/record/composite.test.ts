import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import type { TextEditorState } from '../annotate/useAnnotator';
import { coverPart, pictureSize, shownDrawings, wantsPictures } from './composite';

const black = { r: 0, g: 0, b: 0, a: 255 };
const text = (id: string, content: string): Annotation => ({ kind: 'text', id, position: { x: 1, y: 2 }, content, color: black, size: 20, background: null });
const editor = (id: string | null, content = ''): TextEditorState => ({ key: 1, id, at: { x: 1, y: 2 }, content, size: 20, color: black, outline: black, rotation: 0 });
const contents = (l: Annotation[]) => l.map((a) => (a.kind === 'text' ? a.content : a.kind));

describe('shownDrawings', () => {
  const list = [text('a', 'one'), text('b', 'two')];
  it('has the drawing in progress on top', () => {
    expect(contents(shownDrawings(list, text('c', 'draft'), null, null))).toEqual(['one', 'two', 'draft']);
  });
  it('shows the text as it is typed, in place of the text being changed', () => {
    expect(contents(shownDrawings(list, null, editor('a', 'one'), null))).toEqual(['two', 'one']);
    expect(contents(shownDrawings(list, null, editor('a', 'one'), 'one more'))).toEqual(['two', 'one more']);
    expect(contents(shownDrawings(list, null, editor(null), 'new'))).toEqual(['one', 'two', 'new']);
    expect(contents(shownDrawings(list, null, editor(null), ' '))).toEqual(['one', 'two']);
    expect(contents(shownDrawings(list, null, editor('a', 'one'), ''))).toEqual(['two']);
  });
});

describe('the camera’s picture', () => {
  it('is cut like the bubble shows it', () => {
    expect(coverPart(1280, 720, 180, 180)).toEqual({ x: 280, y: 0, w: 720, h: 720 });
    expect(coverPart(100, 100, 200, 100)).toEqual({ x: 0, y: 25, w: 100, h: 50 });
  });
  it('is not bigger than needed', () => {
    expect(pictureSize(360, 360)).toEqual({ w: 360, h: 360 });
    expect(pictureSize(2560, 1440)).toEqual({ w: 1280, h: 720 });
  });
  it('is only wanted while recording', () => {
    expect(wantsPictures('recording') && wantsPictures('resuming')).toBe(true);
    expect(wantsPictures('paused') || wantsPictures('stopping')).toBe(false);
  });
});
