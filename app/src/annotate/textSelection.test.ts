import { describe, expect, it } from 'vitest';
import type { TextLine } from '../lib/types';
import { flatWords, lineAt, readingOrder, selectedText, wordAt } from './textSelection';

const line = (text: string, x: number, y: number): TextLine => {
  let at = x;
  const words = text.split(' ').map((t) => { const w = { text: t, x: at, y, w: t.length * 10, h: 20 }; at += t.length * 10 + 10; return w; });
  return { text, x, y, w: at - x, h: 20, words };
};

describe('text selection', () => {
  const lines = readingOrder([line('second line here', 0, 40), line('Hello world', 0, 0)]);
  const words = flatWords(lines);
  it('orders lines for reading', () => expect(lines[0].text).toBe('Hello world'));
  it('finds the word under the pointer, or the nearest', () => {
    expect(words[wordAt(words, { x: 65, y: 10 })].text).toBe('world');
    expect(wordAt(words, { x: 500, y: 300 }, true)).toBe(-1);
    expect(words[wordAt(words, { x: 500, y: 45 })].text).toBe('here');
  });
  it('copies spaces within a line and breaks between lines', () => {
    expect(selectedText(words, 3, 1)).toBe('world\nsecond line');
  });
  it('knows which line is under a point', () => expect(lineAt(lines, { x: 5, y: 45 })).toBe(1));
});
