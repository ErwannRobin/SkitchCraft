import { describe, expect, it } from 'vitest';
import { cloudSwitch } from '../../build-info.mjs';

describe('cloudSwitch', () => {
  it('offers the cloud only when SKITCHCRAFT_CLOUD is 1', () => {
    expect(cloudSwitch({ SKITCHCRAFT_CLOUD: '1' })).toEqual({ __CLOUD__: 'true' });
    for (const v of [undefined, '', '0', 'true', 'yes']) expect(cloudSwitch({ SKITCHCRAFT_CLOUD: v })).toEqual({ __CLOUD__: 'false' });
  });
});
