import { describe, expect, it } from 'vitest';
import { ICON_PLACES, iconPlace, type IconPlace } from './iconPlace';

describe('iconPlace', () => {
  it('maps each choice to its settings and back', () => {
    for (const place of Object.keys(ICON_PLACES) as IconPlace[]) {
      expect(iconPlace(ICON_PLACES[place])).toBe(place);
    }
  });
});
