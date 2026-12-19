import { describe, expect, it } from 'vitest';
import { cloudSwitch } from '../../build-info.mjs';

describe('cloudSwitch', () => {
  it('turns the cloud on with SKITCHCRAFT_CLOUD=1, off with 0, else follows the default', () => {
    for (const fallback of [false, true]) {
      expect(cloudSwitch({ SKITCHCRAFT_CLOUD: '1' }, fallback)).toEqual({ __CLOUD__: 'true' });
      expect(cloudSwitch({ SKITCHCRAFT_CLOUD: '0' }, fallback)).toEqual({ __CLOUD__: 'false' });
      for (const v of [undefined, '', 'true', 'yes']) expect(cloudSwitch({ SKITCHCRAFT_CLOUD: v }, fallback)).toEqual({ __CLOUD__: String(fallback) });
    }
  });
});
