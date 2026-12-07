import { describe, expect, it } from 'vitest';
import { contentCrop } from './contentCrop';

describe('contentCrop', () => {
  it('keeps the content box', () => {
    expect(contentCrop({ x: 10, y: 20, width: 30, height: 40 }, [], 100, 100)).toEqual({ x: 10, y: 20, width: 30, height: 40 });
  });
  it('grows to keep the annotations, in whole px inside the picture', () => {
    expect(contentCrop({ x: 10, y: 20, width: 30, height: 40 }, [{ x: 50.4, y: -5, width: 10.2, height: 8 }], 100, 100))
      .toEqual({ x: 10, y: 0, width: 51, height: 60 });
  });
  it('is null without content or when nothing would be trimmed', () => {
    expect(contentCrop(null, [{ x: 5, y: 5, width: 5, height: 5 }], 100, 100)).toBeNull();
    expect(contentCrop({ x: 0, y: 0, width: 100, height: 100 }, [], 100, 100)).toBeNull();
    expect(contentCrop({ x: 10, y: 10, width: 10, height: 10 }, [{ x: -20, y: -20, width: 200, height: 200 }], 100, 100)).toBeNull();
  });
});
