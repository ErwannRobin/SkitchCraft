import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { FADE_HOLD_MS, FADE_OUT_MS, FadeClock, type FadeInput } from './fade';

const C = { r: 255, g: 0, b: 0, a: 255 };
const pen = (id: string): Annotation => ({ kind: 'pen', id, points: [{ x: 0, y: 0 }, { x: 9, y: 9 }], stroke: { color: C, width: 2 }, highlighter: false });
const redact = (id: string): Annotation => ({ kind: 'redaction', id, bounds: { x: 0, y: 0, width: 5, height: 5 }, method: 'solid' });
const input = (items: Annotation[], p: Partial<FadeInput> = {}): FadeInput => ({ on: true, running: true, items, selected: [], editing: null, ...p });
const a = pen('a'), b = pen('b'), END = FADE_HOLD_MS + FADE_OUT_MS;

describe('FadeClock', () => {
  it('keeps a drawing for the hold, fades it, then reports it gone', () => {
    const c = new FadeClock();
    expect(c.step(1000, input([a]))).toEqual({ fading: [], gone: [], next: FADE_HOLD_MS });
    expect(c.step(1000 + FADE_HOLD_MS, input([a]))).toEqual({ fading: ['a'], gone: [], next: FADE_OUT_MS });
    expect(c.step(1000 + END, input([a]))).toEqual({ fading: [], gone: ['a'], next: null });
  });

  it('times each drawing on its own', () => {
    const c = new FadeClock();
    c.step(0, input([a]));
    c.step(1000, input([a, b]));
    expect(c.step(FADE_HOLD_MS, input([a, b]))).toEqual({ fading: ['a'], gone: [], next: FADE_OUT_MS });
    expect(c.step(END, input([a, b]))).toEqual({ fading: [], gone: ['a'], next: 500 });
  });

  it('waits while the recording is paused, in the middle of a fade too', () => {
    const c = new FadeClock();
    c.step(0, input([a], { running: false }));
    expect(c.step(60_000, input([a])).next).toBe(FADE_HOLD_MS);
    expect(c.step(60_000 + FADE_HOLD_MS + 200, input([a], { running: false }))).toEqual({ fading: ['a'], gone: [], next: null });
    expect(c.step(120_000, input([a]))).toEqual({ fading: ['a'], gone: [], next: FADE_OUT_MS - 200 });
  });

  it('waits while a drawing is selected; one that was fading shows in full again', () => {
    const c = new FadeClock();
    c.step(0, input([a]));
    c.step(1000, input([a], { selected: ['a'] }));
    expect(c.step(50_000, input([a])).next).toBe(FADE_HOLD_MS - 1000);
    c.step(50_000 + FADE_HOLD_MS - 900, input([a], { selected: ['a'] }));
    expect(c.step(90_000, input([a], { selected: ['a'] }))).toEqual({ fading: [], gone: [], next: null });
    expect(c.step(90_000, input([a]))).toEqual({ fading: ['a'], gone: [], next: FADE_OUT_MS });
  });

  it('starts over when an edited text is confirmed', () => {
    const c = new FadeClock();
    c.step(0, input([a]));
    c.step(2000, input([a], { editing: 'a' }));
    expect(c.step(9000, input([a])).next).toBe(FADE_HOLD_MS);
  });

  it('starts over when undo and redo bring a drawing back', () => {
    const c = new FadeClock();
    c.step(0, input([a]));
    c.step(2000, input([]));
    expect(c.step(2500, input([a])).next).toBe(FADE_HOLD_MS);
  });

  it('never fades a redaction', () => {
    const c = new FadeClock();
    c.step(0, input([redact('r')]));
    expect(c.step(99_000, input([redact('r')]))).toEqual({ fading: [], gone: [], next: null });
  });

  it('leaves alone what was drawn while the switch was off, or was there when it was turned off', () => {
    const c = new FadeClock();
    c.step(0, input([a], { on: false }));
    expect(c.step(1000, input([a, b])).next).toBe(FADE_HOLD_MS);
    expect(c.step(1000 + FADE_HOLD_MS, input([a, b])).fading).toEqual(['b']);
    expect(c.step(1100 + FADE_HOLD_MS, input([a, b], { on: false }))).toEqual({ fading: [], gone: [], next: null });
    expect(c.step(99_000, input([a, b]))).toEqual({ fading: [], gone: [], next: null });
  });
});
