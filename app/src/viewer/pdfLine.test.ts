import { describe, expect, it } from 'vitest';
import { joinRunTexts, lineMembers, linePieces, pieceAt, type RunBox, wordRange, trackingOf } from './pdfLine';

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

describe('trackingOf', () => {
  it('is the spacing that gives the letters the width the page gives them', () => {
    // 20 letters, 2 px narrower on the page than the font sets them at 10 px: 0.1 px a letter, 0.01 of the size
    expect(trackingOf(98, 100, 20, 10)).toBeCloseTo(-0.01, 4);
    expect(trackingOf(104, 100, 20, 10)).toBeCloseTo(0.02, 4);
  });
  it('is none for a width that already matches, a single letter or nothing to measure', () => {
    expect(trackingOf(100.05, 100, 20, 10)).toBe(0);
    expect(trackingOf(12, 10, 1, 10)).toBe(0);
    expect(trackingOf(100, 0, 20, 10)).toBe(0);
    expect(trackingOf(0, 100, 20, 10)).toBe(0);
  });
  it('is bounded: a run measured in another font is not spaced apart', () => {
    expect(trackingOf(200, 100, 20, 10)).toBe(0.12);
    expect(trackingOf(20, 100, 20, 10)).toBe(-0.12);
  });
});

describe('linePieces', () => {
  it('is the whole line when no link is on it', () => {
    expect(linePieces(20, [])).toEqual([[0, 20]]);
  });
  it('cuts a line before and after a link in its middle', () => {
    expect(linePieces(20, [5, 9])).toEqual([[0, 5], [5, 9], [9, 20]]);
  });
  it('makes two pieces for a link at the start or at the end', () => {
    expect(linePieces(20, [0, 7])).toEqual([[0, 7], [7, 20]]);
    expect(linePieces(20, [12, 20])).toEqual([[0, 12], [12, 20]]);
  });
  it('clamps edges outside the line and leaves empty pieces out', () => {
    expect(linePieces(20, [-4, 6, 99])).toEqual([[0, 6], [6, 20]]);
    expect(linePieces(20, [-5, 40])).toEqual([[0, 20]]);
    expect(linePieces(0, [3])).toEqual([]);
  });
  it('takes edges in any order, repeated', () => {
    expect(linePieces(20, [9, 5, 9, 5, 5])).toEqual([[0, 5], [5, 9], [9, 20]]);
  });
  it('is one piece when a link covers the whole line', () => {
    expect(linePieces(20, [0, 20])).toEqual([[0, 20]]);
    expect(linePieces(20, [-3, 25])).toEqual([[0, 20]]);
  });
  it('cuts around two links', () => {
    expect(linePieces(30, [4, 10, 15, 22])).toEqual([[0, 4], [4, 10], [10, 15], [15, 22], [22, 30]]);
    expect(linePieces(30, [4, 10, 10, 22])).toEqual([[0, 4], [4, 10], [10, 22], [22, 30]]);
  });
});

describe('pieceAt', () => {
  const pieces: [number, number][] = [[0, 5], [5, 9], [9, 20]];
  it('is the piece the caret is inside', () => {
    expect(pieceAt(pieces, 2)).toEqual([0, 5]);
    expect(pieceAt(pieces, 7)).toEqual([5, 9]);
    expect(pieceAt(pieces, 15)).toEqual([9, 20]);
  });
  it('gives a caret on a cut to the piece that starts there', () => {
    expect(pieceAt(pieces, 0)).toEqual([0, 5]);
    expect(pieceAt(pieces, 5)).toEqual([5, 9]);
    expect(pieceAt(pieces, 9)).toEqual([9, 20]);
  });
  it('gives the very end of the line to the last piece', () => {
    expect(pieceAt(pieces, 20)).toEqual([9, 20]);
    expect(pieceAt(pieces, 99)).toEqual([9, 20]);
    expect(pieceAt([[0, 20]], 20)).toEqual([0, 20]);
  });
});
