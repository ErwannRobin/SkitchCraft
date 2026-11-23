import { describe, expect, it } from 'vitest';
import { resizeFrame } from './windowFrame';

const start = { x: 100, y: 50, width: 1000, height: 700 };
describe('resizeFrame', () => {
  it('right and bottom edges grow the window without moving it', () => {
    expect(resizeFrame(start, 'se', 40, 30, 800, 500)).toEqual({ x: 100, y: 50, width: 1040, height: 730 });
    expect(resizeFrame(start, 's', 0, -100, 800, 500)).toEqual({ x: 100, y: 50, width: 1000, height: 600 });
  });
  it('left and top edges keep the opposite edge in place', () => {
    expect(resizeFrame(start, 'nw', -20, 10, 800, 500)).toEqual({ x: 80, y: 60, width: 1020, height: 690 });
  });
  it('respects the minimum size', () => {
    expect(resizeFrame(start, 'w', 500, 0, 800, 500)).toEqual({ x: 300, y: 50, width: 800, height: 700 });
    expect(resizeFrame(start, 'n', 0, 400, 800, 500)).toEqual({ x: 100, y: 250, width: 1000, height: 500 });
  });
  it('stops the top edge at the top of the usable area', () => {
    expect(resizeFrame({ ...start, top: 25 }, 'n', 0, -200, 800, 500)).toEqual({ x: 100, y: 25, width: 1000, height: 725 });
    expect(resizeFrame({ ...start, top: 25 }, 'n', 0, -10, 800, 500)).toEqual({ x: 100, y: 40, width: 1000, height: 710 });
  });
});
