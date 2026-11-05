import { describe, expect, it } from 'vitest';
import { sameNormView, syncTargetView } from './sync';

describe('syncTargetView', () => {
  const src = { zoom: 2, fx: 0.3, fy: 0.7 };
  it('copies the source view to the target', () => {
    expect(syncTargetView(src, { zoom: 1, fx: 0.5, fy: 0.5 }, true)).toEqual(src);
    expect(syncTargetView(src, null, true)).toEqual(src);
  });
  it('returns a copy, not the source object', () => { expect(syncTargetView(src, null, true)).not.toBe(src); });
  it('does nothing when sync is off', () => { expect(syncTargetView(src, null, false)).toBeNull(); });
  it('does not echo when the target already shows the view', () => {
    expect(syncTargetView(src, { ...src }, true)).toBeNull();
    expect(syncTargetView(src, { zoom: 2 + 1e-9, fx: 0.3, fy: 0.7 }, true)).toBeNull();
  });
  it('ignores invalid views', () => {
    expect(syncTargetView({ zoom: 0, fx: 0.5, fy: 0.5 }, null, true)).toBeNull();
    expect(syncTargetView({ zoom: NaN, fx: 0.5, fy: 0.5 }, null, true)).toBeNull();
    expect(syncTargetView({ zoom: 1, fx: Infinity, fy: 0.5 }, null, true)).toBeNull();
  });
  it('is stable: applying the result back yields no further update', () => {
    const t = syncTargetView(src, null, true)!;
    expect(syncTargetView(t, src, true)).toBeNull();
  });
  it('sameNormView compares within tolerance', () => {
    expect(sameNormView(src, { ...src, fx: 0.31 })).toBe(false);
    expect(sameNormView(src, { ...src })).toBe(true);
  });
});
