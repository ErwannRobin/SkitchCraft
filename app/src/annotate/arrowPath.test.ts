import { describe, expect, it } from 'vitest';
import type { Point } from '../lib/types';
import { arrowBends, bendCount, type BendCount } from './arrowPath';
import { arrowCurve, distToSegment } from './geometry';

const N = 80;
const path = (f: (t: number) => [number, number], n = N): Point[] => Array.from({ length: n + 1 }, (_, i) => { const [x, y] = f(i / n); return { x, y }; });
const line = (h: number) => path((t) => [300 * t, h * Math.sin(Math.PI * t)]);
const wave = (h: number, h2 = h) => path((t) => [300 * t, (t < 0.5 ? h : h2) * Math.sin(2 * Math.PI * t)]);
const arc = (deg: number, r = 100) => path((t) => { const a = ((t - 0.5) * deg * Math.PI) / 180; return [r * Math.sin(a), -r * Math.cos(a)]; });
const count = (p: Point[], scale = 1, shown: BendCount = 0) => bendCount(arrowBends(p, scale, shown));
/** Largest distance between the drawn path and the arrow's centerline, over the path's straight length. */
const off = (p: Point[]) => {
  const s = p[0], e = p[p.length - 1], b = arrowBends(p, 1), c = arrowCurve(s, e, b.via, b.via2, 200);
  const far = Math.max(...p.map((q) => Math.min(...c.slice(1).map((v, i) => distToSegment(q, c[i], v)))));
  return far / Math.hypot(e.x - s.x, e.y - s.y);
};
/** Steady pseudo-random noise, the same at every run. */
const shaky = (p: Point[], amp: number) => p.map((q, i) => (i === 0 || i === p.length - 1 ? q : { x: q.x + amp * Math.sin(i * 12.9898), y: q.y + amp * Math.sin(i * 78.233) }));

describe('arrowBends', () => {
  it('a click, a dot or a path back to its start is straight', () => {
    expect(arrowBends([], 1)).toEqual({});
    expect(arrowBends([{ x: 1, y: 1 }], 1)).toEqual({});
    expect(arrowBends([{ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 1 }], 1)).toEqual({});
    expect(arrowBends([{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 0, y: 0 }], 1)).toEqual({});
  });
  it('an almost straight path is straight, a bowed one gets one bend on its side', () => {
    expect(count(line(0))).toBe(0);
    expect(count(line(12))).toBe(0);
    expect(count(shaky(line(0), 4))).toBe(0);
    expect(count(line(60))).toBe(1);
    expect(arrowBends(line(60), 1).via!.y).toBeGreaterThan(40);
    expect(arrowBends(line(-60), 1).via!.y).toBeLessThan(-40);
  });
  it('one bend on an arc is that arc, even past a half circle', () => {
    for (const deg of [90, 180, 270]) {
      expect(count(arc(deg)), `${deg}`).toBe(1);
      expect(arrowBends(arc(deg), 1).via!.y, `${deg}`).toBeCloseTo(-100, -1);
      expect(off(arc(deg)), `${deg}`).toBeLessThan(0.03);
    }
  });
  it('an S gets two bends that follow it, in the order they were drawn', () => {
    for (const p of [wave(40), wave(-40), wave(90), wave(60, 40), shaky(wave(60), 4)]) {
      expect(count(p)).toBe(2);
      expect(off(p)).toBeLessThan(0.06);
    }
    const b = arrowBends(wave(60), 1);
    expect(b.via!.x).toBeCloseTo(75, -1); expect(b.via!.y).toBeCloseTo(60, -1);
    expect(b.via2!.x).toBeCloseTo(225, -1); expect(b.via2!.y).toBeCloseTo(-60, -1);
  });
  it('a hook at the end of a curve is not a second bend', () => {
    expect(count(path((t) => [300 * t, t < 0.8 ? 80 * Math.sin((Math.PI * t) / 0.8) : -15 * Math.sin((Math.PI * (t - 0.8)) / 0.2)]))).toBe(1);
  });
  it('correcting the aim after the start does not bend the arrow', () => {
    // off by `deg` for the first part `f` of the way, then straight to the target
    const corrected = (deg: number, f: number) => { const x = 300 * f, y = x * Math.tan((deg * Math.PI) / 180); return path((t) => (t < f ? [300 * t, (y * t) / f] : [300 * t, (y * (1 - t)) / (1 - f)])); };
    expect(count(corrected(20, 0.3))).toBe(0);
    expect(count(corrected(45, 0.12))).toBe(0);
    expect(count(corrected(60, 0.4))).toBe(1);
  });
  it('the zoom and the picture size do not matter: the same gesture on screen gives the same arrow', () => {
    for (const g of [line(25), line(60), wave(25), wave(40)]) {
      const want = arrowBends(g, 1);
      for (const scale of [0.1, 4]) {
        const got = arrowBends(g.map((p) => ({ x: p.x / scale, y: p.y / scale })), scale);
        expect(bendCount(got)).toBe(bendCount(want));
        if (want.via) { expect(got.via!.x * scale).toBeCloseTo(want.via.x, 6); expect(got.via!.y * scale).toBeCloseTo(want.via.y, 6); }
      }
    }
  });
  it('a tiny arrow on screen is not bent by a shaky hand', () => {
    const tiny = line(60).map((p) => ({ x: p.x / 15, y: p.y / 15 })); // 20 px long, 4 px of bow
    expect(count(tiny)).toBe(0);
    expect(count(tiny, 15)).toBe(1);
  });
  it('a shape already shown is kept a little below its limit', () => {
    const edge = line(31);
    expect(count(edge)).toBe(0); expect(count(edge, 1, 1)).toBe(1); expect(count(line(15), 1, 1)).toBe(0);
    const s = wave(27);
    expect(count(s)).toBe(0); expect(count(s, 1, 2)).toBe(2); expect(count(wave(15), 1, 2)).toBe(0);
  });
  it('drawing an S or a C never goes back and forth between shapes', () => {
    const seen = (p: Point[]) => {
      const out: BendCount[] = [0];
      for (let i = 3; i <= p.length; i++) { const n = count(p.slice(0, i), 1, out[out.length - 1]); if (n !== out[out.length - 1]) out.push(n); }
      return out;
    };
    expect(seen(shaky(arc(180), 1.5))).toEqual([0, 1]);
    expect(seen(shaky(line(0), 2))).toEqual([0]);
    const s = seen(shaky(wave(70), 1.5));
    expect(s[s.length - 1]).toBe(2);
    expect(s.length).toBeLessThanOrEqual(4); // straight, bent, maybe straight on the way, two bends
  });
  it('a zigzag still gives one of the shapes, with finite points', () => {
    const b = arrowBends(path((t) => [300 * t, 60 * Math.sin(6 * Math.PI * t)]), 1);
    for (const p of [b.via, b.via2]) if (p) expect(Number.isFinite(p.x + p.y)).toBe(true);
  });
});
