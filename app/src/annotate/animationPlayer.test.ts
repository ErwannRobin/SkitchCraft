import { describe, expect, it } from 'vitest';
import { frameAt } from './animationPlayer';

describe('frameAt', () => {
  it('finds the frame on screen and the time left on it, looping', () => {
    const d = [100, 50, 200];
    expect(frameAt(d, 0)).toEqual({ index: 0, next: 100 });
    expect(frameAt(d, 120)).toEqual({ index: 1, next: 30 });
    expect(frameAt(d, 150)).toEqual({ index: 2, next: 200 });
    expect(frameAt(d, 350 + 10)).toEqual({ index: 0, next: 90 });
  });
  it('keeps a still frame when there is no timing', () => {
    expect(frameAt([], 500).index).toBe(0);
    expect(frameAt([0, 0], 500).next).toBe(Infinity);
  });
});
