import { describe, expect, it } from 'vitest';
import type { Measurement } from './ruler';
import { readoutLines, spokenMeasurement } from './RulerOverlay';

const item: Measurement = { kind: 'item', rect: { x: 10, y: 10, width: 176, height: 88 }, at: { x: 20, y: 20 } };
const level: Measurement = { kind: 'distance', a: { x: 10, y: 40 }, b: { x: 130, y: 40 } };
const slanted: Measurement = { kind: 'distance', a: { x: 0, y: 0 }, b: { x: 120, y: 48 } };

describe('the readout of the Measure tool', () => {
  it('shows the picture’s px, and logical px too when the picture has a scale', () => {
    expect(readoutLines(item, 1)).toEqual(['176 × 88 px']);
    expect(readoutLines(item, 2)).toEqual(['176 × 88 px', '88 × 44 pt at 2x']);
    expect(readoutLines(item, 1.25)).toEqual(['176 × 88 px', '140.8 × 70.4 pt at 1.25x']);
  });

  it('shows a level distance as one length, a slanted one with its width, height and straight distance', () => {
    expect(readoutLines(level, 1)).toEqual(['120 px']);
    expect(readoutLines(slanted, 1)).toEqual(['120 × 48 px', 'Distance: 129.2 px']);
    expect(readoutLines(slanted, 2)).toEqual(['120 × 48 px', 'Distance: 129.2 px', '60 × 24 pt at 2x', 'Distance: 64.6 pt']);
  });

  it('says the values in words for assistive technology', () => {
    expect(spokenMeasurement(item, 1)).toBe('Width 176 px, height 88 px');
    expect(spokenMeasurement(level, 1)).toBe('Distance: 120 px');
    expect(spokenMeasurement(slanted, 1)).toBe('Width 120 px, height 48 px. Distance: 129.2 px');
    expect(spokenMeasurement(item, 2)).toBe('Width 176 px, height 88 px. Width 88 pt, height 44 pt at 2x');
  });
});
