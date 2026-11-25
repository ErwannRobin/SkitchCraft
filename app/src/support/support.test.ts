import { describe, expect, it } from 'vitest';
import { CHECK_INTERVAL_MS, checkDue, describeError } from './useSupport';
import { downloadPercent } from './UpdateSheet';

describe('beta support', () => {
  it('checks for updates once a day', () => {
    const now = 1_000_000_000_000;
    expect(checkDue(null, now)).toBe(true);
    expect(checkDue(Number.NaN, now)).toBe(true);
    expect(checkDue(now - 1000, now)).toBe(false);
    expect(checkDue(now - CHECK_INTERVAL_MS, now)).toBe(true);
    // a clock set back: check rather than wait a long time
    expect(checkDue(now + 60_000, now)).toBe(true);
  });

  it('shows download progress', () => {
    expect(downloadPercent(50, 200)).toBe(25);
    expect(downloadPercent(10, null)).toBeNull();
    expect(downloadPercent(10, 0)).toBeNull();
    expect(downloadPercent(300, 200)).toBe(100);
  });

  it('describes errors for the log', () => {
    const e = new Error('boom');
    expect(describeError(e)).toContain('boom');
    expect(describeError('plain')).toBe('plain');
    expect(describeError({ code: 'io' })).toBe('{"code":"io"}');
  });
});
