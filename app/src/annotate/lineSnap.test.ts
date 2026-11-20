import { describe, expect, it } from 'vitest';
import { snapLineAngle } from './selection';

const deg = (p: { x: number; y: number }) => (Math.atan2(p.y, p.x) * 180) / Math.PI;

describe('snapLineAngle (⇧ while drawing a line or arrow)', () => {
  const o = { x: 0, y: 0 };
  it('snaps near-horizontal and near-vertical lines flat', () => {
    expect(snapLineAngle(o, { x: 100, y: 7 })).toEqual({ x: expect.closeTo(100, 1), y: 0 });
    expect(snapLineAngle(o, { x: -6, y: 80 }).x).toBe(0);
  });
  it('snaps to 30°, 45° and 60°', () => {
    expect(deg(snapLineAngle(o, { x: 100, y: 55 }))).toBeCloseTo(30);
    expect(deg(snapLineAngle(o, { x: 100, y: 95 }))).toBeCloseTo(45);
    expect(deg(snapLineAngle(o, { x: 50, y: 90 }))).toBeCloseTo(60);
    expect(deg(snapLineAngle(o, { x: -100, y: -98 }))).toBeCloseTo(-135);
  });
  it('is relative to the start point', () => {
    const p = snapLineAngle({ x: 10, y: 20 }, { x: 110, y: 24 });
    expect(p.y).toBe(20);
  });
  it('leaves a zero-length line alone', () => {
    expect(snapLineAngle(o, o)).toEqual(o);
  });
});
