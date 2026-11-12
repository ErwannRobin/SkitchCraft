import { describe, expect, it } from 'vitest';
import { placeBar } from './ContextBar';

describe('placeBar', () => {
  it('stays at the top centre when that hides nothing', () => {
    expect(placeBar(1000, 700, 400, 40, { x: 300, y: 400, width: 100, height: 100 })).toEqual({ x: 300, y: 10 });
  });
  it('moves off the content it applies to', () => {
    const p = placeBar(1000, 700, 400, 40, { x: 100, y: 0, width: 800, height: 300 });
    expect(p.y).toBeGreaterThanOrEqual(306);
  });
  it('picks the least covering place when nothing is clear', () => {
    const p = placeBar(1000, 700, 400, 40, { x: 0, y: 20, width: 1000, height: 640 });
    expect(p.y).toBeGreaterThanOrEqual(650);
  });
});
