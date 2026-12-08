import { describe, expect, it, vi } from 'vitest';
import type { ImageSummary } from '../lib/types';
import { newDraft } from './FeedbackSheet';
import { CHECK_INTERVAL_MS, checkDue, describeError, handOff, takeHandoff } from './useSupport';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); }, clear: () => store.clear(),
});
import { downloadPercent, withTimeout } from './UpdateSheet';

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

  it('an update check that never answers ends as a failure', async () => {
    vi.useFakeTimers();
    try {
      const silent = withTimeout(new Promise<never>(() => {}), 30_000, 'no answer');
      const caught = silent.catch((e: Error) => e.message);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await caught).toBe('no answer');
      await expect(withTimeout(Promise.resolve(3), 30_000, 'no answer')).resolves.toBe(3);
      await expect(withTimeout(Promise.reject(new Error('offline')), 30_000, 'no answer')).rejects.toThrow('offline');
    } finally { vi.useRealTimers(); }
  });

  it('describes errors for the log', () => {
    const e = new Error('boom');
    expect(describeError(e)).toContain('boom');
    expect(describeError('plain')).toBe('plain');
    expect(describeError({ code: 'io' })).toBe('{"code":"io"}');
  });
});

describe('bug report handed to a new window', () => {
  const summary = { docId: 7, fileName: 'Bug report 2026-11-26 at 10.00.00' } as unknown as ImageSummary;
  it('passes the report and its screenshot once', () => {
    const draft = { ...newDraft('bug'), message: 'The crop jumps' };
    expect(handOff(summary, draft)).toBe(true);
    const h = takeHandoff();
    expect(h?.summary).toEqual(summary);
    expect(h?.draft.message).toBe('The crop jumps');
    expect(takeHandoff()).toBeNull();
  });
  it('drops a handoff left over from an earlier run, or a corrupt one', () => {
    handOff(summary, newDraft('bug'));
    expect(takeHandoff(Date.now() + 120_000)).toBeNull();
    localStorage.setItem('sc.bugReport.handoff', '{oops');
    expect(takeHandoff()).toBeNull();
  });
});
