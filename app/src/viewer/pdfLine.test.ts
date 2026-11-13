import { describe, expect, it } from 'vitest';
import { joinRunTexts, lineMembers, type RunBox, wordRange } from './pdfLine';

const run = (x: number, w: number, baseline: number, size = 20): RunBox => ({ x, y: baseline - 0.8 * size, w, h: size, baseline, size });

describe('lineMembers', () => {
  it('merges runs on one baseline that touch, left to right, from any of them', () => {
    const boxes = [run(100, 50, 200), run(0, 98, 200), run(152, 40, 200)];
    expect(lineMembers(boxes, 0)).toEqual([1, 0, 2]);
    expect(lineMembers(boxes, 2)).toEqual([1, 0, 2]);
  });
  it('does not merge other lines, nor runs across a wide gap', () => {
    const boxes = [run(0, 98, 200), run(0, 98, 230), run(400, 40, 200), run(100, 50, 200)];
    expect(lineMembers(boxes, 0)).toEqual([0, 3]);
    expect(lineMembers(boxes, 1)).toEqual([1]);
    expect(lineMembers(boxes, 2)).toEqual([2]);
  });
  it('tolerates a baseline a little off (a sub- or superscript is its own, smaller run)', () => {
    const boxes = [run(0, 98, 200), run(100, 20, 203, 20)];
    expect(lineMembers(boxes, 0)).toEqual([0, 1]);
  });
});

describe('joinRunTexts', () => {
  it('adds a space only where the gap shows one, and says where each run starts', () => {
    const a = { text: 'Hello', box: run(0, 50, 100) }, b = { text: 'world', box: run(60, 50, 100) }, c = { text: '!', box: run(110, 5, 100) };
    const j = joinRunTexts([a, b, c]);
    expect(j.text).toBe('Hello world!');
    expect(j.starts).toEqual([0, 6, 11]);
  });
  it('keeps a space the text already has', () => {
    const j = joinRunTexts([{ text: 'a ', box: run(0, 20, 100) }, { text: 'b', box: run(30, 10, 100) }]);
    expect(j.text).toBe('a b');
  });
});

describe('wordRange', () => {
  const word = (text: string, at: number) => { const [a, b] = wordRange(text, at); return text.slice(a, b); };
  it('takes the word the caret is in', () => {
    expect(word('Mock PDF page 1', 6)).toBe('PDF');
    expect(word('Mock PDF page 1', 5)).toBe('PDF');
    expect(word('Mock PDF page 1', 0)).toBe('Mock');
  });
  it('takes the word that ends at the caret when none starts there', () => {
    expect(word('Mock PDF page 1', 8)).toBe('PDF');
    expect(word('Mock PDF page 1', 15)).toBe('1');
  });
  it('keeps accents, apostrophes and hyphens in the word', () => {
    expect(word('l’été à Saint-Malo', 3)).toBe('l’été');
    expect(word('l’été à Saint-Malo', 12)).toBe('Saint-Malo');
  });
  it('is empty between two separators and clamps the caret', () => {
    expect(wordRange('a  , b', 3)).toEqual([3, 3]);
    expect(wordRange('abc', 99)).toEqual([0, 3]);
    expect(wordRange('', 4)).toEqual([0, 0]);
  });
});
