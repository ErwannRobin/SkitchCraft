import { describe, expect, it } from 'vitest';
import { GAP_MS, markerLabel, timelineMarkers } from './notifyTimeline';

const now = new Date(2026, 10, 13, 15, 0, 0).getTime();
const at = (d: number, h: number, m: number) => new Date(2026, 10, d, h, m).getTime();

describe('markerLabel', () => {
  it('says now for the last minute and for clocks slightly ahead', () => {
    expect(markerLabel(now - 10_000, now, 'en')).toBe('Now');
    expect(markerLabel(now + 5_000, now, 'en')).toBe('Now');
  });
  it('is relative within the hour', () => {
    expect(markerLabel(now - 5 * 60_000, now, 'en')).toMatch(/^5 min/);
  });
  it('is a clock time later the same day', () => {
    expect(markerLabel(at(13, 11, 32), now, 'en')).toContain('11:32');
  });
  it('prefixes yesterday', () => {
    const s = markerLabel(at(12, 14, 32), now, 'en');
    expect(s).toMatch(/^Yesterday/);
    expect(s).toContain('2:32');
  });
  it('uses a date for older items', () => {
    const s = markerLabel(at(2, 14, 32), now, 'en');
    expect(s).toContain('Nov');
    expect(s).toContain('2:32');
  });
  it('adds the year across years', () => {
    expect(markerLabel(new Date(2025, 5, 2, 9, 0).getTime(), now, 'en')).toContain('2025');
  });
});

describe('timelineMarkers', () => {
  it('is empty for no items', () => expect(timelineMarkers([], now, 'en')).toEqual([]));
  it('marks the first item only when the rest are close together', () => {
    const m = timelineMarkers([now - 1000, now - 60_000, now - 5 * 60_000], now, 'en');
    expect(m[0]).toBe('Now');
    expect(m.slice(1)).toEqual([null, null]);
  });
  it('marks an item after a gap larger than ten minutes, newest first', () => {
    const m = timelineMarkers([now - 1000, now - 5 * 60_000, now - 5 * 60_000 - GAP_MS - 1], now, 'en');
    expect(m[1]).toBeNull();
    expect(m[2]).toMatch(/^\d+ min/);
  });
  it('does not mark a gap of exactly ten minutes', () => {
    expect(timelineMarkers([now, now - GAP_MS], now, 'en')[1]).toBeNull();
  });
});
