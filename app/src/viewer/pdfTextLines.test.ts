import { describe, expect, it } from 'vitest';
import { findSensitive } from '../annotate/sensitive';
import type { TextLine } from '../lib/types';
import { runLine, type PageRun } from './pdfTextLines';

/** Every letter as wide as the next one. */
const mono = (s: string) => s.length;
/** A run at (x, y), y its baseline, letters of 10 px, 20 px tall. */
const run = (str: string, x: number, y: number, more: Partial<PageRun> = {}): PageRun => ({ str, transform: [20, 0, 0, -20, x, y], width: str.length * 10, rtl: false, family: 'sans-serif', ...more });

describe('runLine', () => {
  it('places each word, with room inside the run and none past its ends', () => {
    const l = runLine(run('Mail ana@example.com now', 100, 200), mono)!;
    expect(l.words.map((w) => w.text)).toEqual(['Mail', 'ana@example.com', 'now']);
    const [a, b, c] = l.words;
    expect(a.x).toBe(100);
    expect(b.x).toBeLessThanOrEqual(150);
    expect(b.x + b.w).toBeGreaterThanOrEqual(300);
    expect(b.x + b.w).toBeLessThan(310 + 5);
    expect(c.x + c.w).toBe(340);
    expect(l.y).toBeLessThan(200 - 16);
    expect(l.y + l.h).toBeGreaterThan(200 + 4);
  });
  it('takes a turned or right-to-left run whole, and leaves blanks out', () => {
    const turned = runLine(run('a b', 100, 200, { transform: [0, -20, -20, 0, 100, 200] }), mono)!; // read upward
    expect(turned.words).toHaveLength(1);
    expect(turned.h).toBeCloseTo(30);
    expect(turned.y).toBeCloseTo(170);
    expect(runLine(run('שלום עולם', 0, 50, { rtl: true }), mono)!.words).toHaveLength(1);
    expect(runLine(run('  ', 0, 50), mono)).toBeNull();
  });
  it('gives lines a value cut into runs is found in', () => {
    const lines = [run('ana.silva', 100, 200), run('@exam', 190, 200), run('ple.com ', 240, 200), run('4111 1111 ', 100, 300), run('1111 1111', 200, 300)]
      .map((r) => runLine(r, mono)).filter((l): l is TextLine => !!l);
    expect(findSensitive(lines, { width: 1000, height: 1000 }).map((f) => f.text)).toEqual(['ana.silva@example.com', '4111 1111 1111 1111']);
  });
});
