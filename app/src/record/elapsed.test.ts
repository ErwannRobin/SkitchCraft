import { describe, expect, it } from 'vitest';
import { formatElapsed } from './elapsed';
import { normalizeRect } from './RegionPicker';
import { screenIndex } from './ScreenPicker';
import { recordedAt, shownPhase } from './useRecording';

describe('recording helpers', () => {
  it('formats the elapsed time', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(7.9)).toBe('0:07');
    expect(formatElapsed(754)).toBe('12:34');
    expect(formatElapsed(3723)).toBe('1:02:03');
    expect(formatElapsed(-3)).toBe('0:00');
  });
  it('normalizes a dragged rectangle in any direction', () => {
    expect(normalizeRect({ x: 50, y: 40 }, { x: 10, y: 100 })).toEqual({ x: 10, y: 40, w: 40, h: 60 });
    expect(normalizeRect({ x: 1, y: 2 }, { x: 1, y: 2 })).toEqual({ x: 1, y: 2, w: 0, h: 0 });
  });
  it('counts the recorded time without the pauses', () => {
    expect(recordedAt({ phase: 'recording', recordedMs: 4000, canPause: true }, 1000, 3500)).toBe(6500);
    expect(recordedAt({ phase: 'paused', recordedMs: 4000, canPause: true }, 1000, 9000)).toBe(4000);
    expect(recordedAt({ phase: 'stopping', recordedMs: 4000, canPause: true }, 1000, 9000)).toBe(4000);
  });
  it('shows a click at once, and stopping for good', () => {
    expect(shownPhase('recording', 'pausing')).toBe('pausing');
    expect(shownPhase('paused', null)).toBe('paused');
    expect(shownPhase('stopping', 'resuming')).toBe('stopping');
  });
  it('reads the monitor index of a screen picker window', () => {
    expect(screenIndex('rec-screen-0')).toBe(0);
    expect(screenIndex('rec-screen-12')).toBe(12);
    expect(screenIndex('rec-region')).toBeNull();
    expect(screenIndex('rec-screen-')).toBeNull();
  });
});
