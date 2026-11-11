import { describe, expect, it } from 'vitest';
import { applyMediaOp, IDENTITY, turnDelta, turnedSize } from './transform';

describe('media transform', () => {
  it('four quarter turns come back to the start', () => {
    let t = IDENTITY;
    for (let i = 0; i < 4; i++) t = applyMediaOp(t, 'rotateRight');
    expect(t).toEqual(IDENTITY);
    expect(applyMediaOp(applyMediaOp(IDENTITY, 'rotateLeft'), 'rotateRight')).toEqual(IDENTITY);
  });
  it('flipping twice undoes it, also after a turn', () => {
    const r = applyMediaOp(IDENTITY, 'rotateRight');
    expect(applyMediaOp(applyMediaOp(r, 'flipHorizontal'), 'flipHorizontal')).toEqual(r);
    expect(applyMediaOp(applyMediaOp(r, 'flipVertical'), 'flipVertical')).toEqual(r);
  });
  it('a vertical flip is a horizontal flip turned half way', () => {
    expect(applyMediaOp(IDENTITY, 'flipVertical')).toEqual({ rotate: 180, flip: true });
    // turn right, then mirror what is shown: the engine mirrors first, then turns left
    expect(applyMediaOp({ rotate: 90, flip: false }, 'flipHorizontal')).toEqual({ rotate: 270, flip: true });
  });
  it('animates the short way and swaps sizes on quarter turns', () => {
    expect(turnDelta(270, 0)).toBe(90);
    expect(turnDelta(0, 270)).toBe(-90);
    expect(turnedSize(640, 360, 90)).toEqual([360, 640]);
  });
});
