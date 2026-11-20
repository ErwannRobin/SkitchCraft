import { describe, expect, it } from 'vitest';
import { imagePixelAt, loupePosition } from './samplePoint';

const vp = { width: 800, height: 600 };
const img = { width: 400, height: 300 };

describe('imagePixelAt', () => {
  it('maps the viewport centre to the view centre', () => {
    expect(imagePixelAt({ scale: 1, cx: 200, cy: 150 }, vp, img, { x: 400, y: 300 })).toEqual({ x: 200, y: 150 });
  });
  it('honours scale and pan, flooring to a pixel', () => {
    expect(imagePixelAt({ scale: 2, cx: 100, cy: 100 }, vp, img, { x: 400 + 21, y: 300 + 9 })).toEqual({ x: 110, y: 104 });
  });
  it('is null outside the picture, on every side', () => {
    const v = { scale: 1, cx: 200, cy: 150 }; // image spans x 200..600, y 150..450 on screen
    expect(imagePixelAt(v, vp, img, { x: 199, y: 300 })).toBeNull();
    expect(imagePixelAt(v, vp, img, { x: 400, y: 149 })).toBeNull();
    expect(imagePixelAt(v, vp, img, { x: 600, y: 300 })).toBeNull();
    expect(imagePixelAt(v, vp, img, { x: 400, y: 450 })).toBeNull();
    expect(imagePixelAt(v, vp, img, { x: 200, y: 150 })).toEqual({ x: 0, y: 0 });
    expect(imagePixelAt(v, vp, img, { x: 599.9, y: 449.9 })).toEqual({ x: 399, y: 299 });
  });
});

describe('loupePosition', () => {
  it('sits below-right of the pointer', () => {
    expect(loupePosition({ x: 100, y: 100 }, vp, 80, 40)).toEqual({ left: 120, top: 120 });
  });
  it('flips at the right and bottom edges and never leaves the top-left', () => {
    expect(loupePosition({ x: 790, y: 590 }, vp, 80, 40)).toEqual({ left: 690, top: 530 });
    expect(loupePosition({ x: 0, y: 0 }, { width: 50, height: 50 }, 80, 40)).toEqual({ left: 4, top: 4 });
  });
});
