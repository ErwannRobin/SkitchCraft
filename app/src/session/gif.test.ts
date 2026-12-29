import { describe, expect, it } from 'vitest';
import { GIF_DEFAULTS, gifOptions, gifSize, gifWidths } from './gif';

describe('GIF options', () => {
  it('offers only widths smaller than the video, and its own', () => {
    expect(gifWidths(1280)).toEqual([0, 960, 640, 480, 320]);
    expect(gifWidths(200)).toEqual([0]);
  });
  it('keeps the proportions and never enlarges', () => {
    expect(gifSize(1920, 1080, 960)).toEqual({ width: 960, height: 540 });
    expect(gifSize(640, 360, 960)).toEqual({ width: 640, height: 360 });
    expect(gifSize(1920, 1080, 0)).toEqual({ width: 1920, height: 1080 });
  });
  it('starts from the defaults when nothing valid is stored', () => {
    expect(gifOptions()).toEqual(GIF_DEFAULTS);
  });
});
