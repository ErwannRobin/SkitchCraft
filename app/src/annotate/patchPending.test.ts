import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { patchesHeld, patchesLoaded, patchesReady, patchLoading, patchWaiting } from './patchPending';

describe('the magnifiers still waiting for their picture', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const settled = async (p: Promise<boolean>) => { let v: boolean | 'pending' = 'pending'; void p.then((r) => { v = r; }); await vi.advanceTimersByTimeAsync(0); return v; };

  it('are none at first: an export does not wait', async () => {
    expect(await patchesReady(1000)).toBe(true);
  });

  it('hold an export back until the last of them has its picture', async () => {
    const a = patchWaiting(), b = patchWaiting(), ready = patchesReady(1000);
    expect(await settled(ready)).toBe('pending');
    a();
    expect(await settled(ready)).toBe('pending');
    a(); // told twice: counts once
    expect(await settled(ready)).toBe('pending');
    b();
    expect(await settled(ready)).toBe(true);
    expect(await patchesReady(1000)).toBe(true);
  });

  it('say so when one still waits after the time given, and are ready again once it no longer does', async () => {
    const a = patchWaiting(), ready = patchesReady(1000);
    await vi.advanceTimersByTimeAsync(999);
    expect(await settled(ready)).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(await ready).toBe(false);
    a();
    expect(await patchesReady(1000)).toBe(true);
  });

  it('hold an export back while the live scene draws them, not while the page loads an image', async () => {
    const held = patchesHeld(), loading = patchLoading(), ready = patchesReady(1000), loaded = patchesLoaded(1000);
    expect(await settled(ready)).toBe('pending');
    held();
    expect(await settled(ready)).toBe(true);
    expect(await settled(loaded)).toBe('pending');
    loading();
    expect(await settled(loaded)).toBe(true);
  });
});
