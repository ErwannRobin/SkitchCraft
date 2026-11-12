import { describe, expect, it } from 'vitest';
import { applyMatrix, correctionMatrix, keystoneQuad, throughView } from './corrections';

const near = (a: { x: number; y: number }, b: { x: number; y: number }) => { expect(a.x).toBeCloseTo(b.x, 6); expect(a.y).toBeCloseTo(b.y, 6); };

describe('corrections', () => {
  it('vertical perspective narrows the top of the source so the top widens', () => {
    const q = keystoneQuad(100, 50, { tilt: 0, vertical: 45, horizontal: 0 })!;
    expect(q[0].x).toBeCloseTo(20); expect(q[1].x).toBeCloseTo(80); expect(q[2]).toEqual({ x: 100, y: 50 });
    const m = correctionMatrix(100, 50, { tilt: 0, vertical: 45, horizontal: 0 });
    near(applyMatrix(m, q[0]), { x: 0, y: 0 }); near(applyMatrix(m, q[1]), { x: 100, y: 0 });
  });
  it('horizontal perspective moves the right side', () => {
    const q = keystoneQuad(100, 50, { tilt: 0, vertical: 0, horizontal: 45 })!;
    expect(q[1].y).toBeCloseTo(10); expect(q[2].y).toBeCloseTo(40);
  });
  it('tilt turns about the centre, clockwise', () => {
    const m = correctionMatrix(100, 100, { tilt: 90, vertical: 0, horizontal: 0 });
    near(applyMatrix(m, { x: 50, y: 50 }), { x: 50, y: 50 });
    near(applyMatrix(m, { x: 100, y: 50 }), { x: 50, y: 100 });
  });
  it('carries through the view transform', () => {
    const m = correctionMatrix(100, 100, { tilt: 90, vertical: 0, horizontal: 0 });
    near(applyMatrix(throughView(m, 2, 10, 20), { x: 10 + 200, y: 20 + 100 }), { x: 10 + 100, y: 20 + 200 });
  });
});
