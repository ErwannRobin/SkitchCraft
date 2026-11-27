import { describe, expect, it } from 'vitest';
import { BUILD_COMMIT, BUILD_DATE, buildLabel } from './buildInfo';

describe('buildLabel', () => {
  it('shows the date and the commit', () => {
    const label = buildLabel('2026-11-27T14:05:00Z', '671fa01', 'en');
    expect(label).toMatch(/^Built .*2026.* · commit 671fa01$/);
  });
  it('leaves out what it does not know', () => {
    expect(buildLabel('2026-11-27T14:05:00Z', '', 'en')).toMatch(/^Built .*2026/);
    expect(buildLabel('', '671fa01', 'en')).toBe('Commit 671fa01');
    expect(buildLabel('', '', 'en')).toBe('');
  });
  it('is set at build time', () => {
    expect(Number.isNaN(new Date(BUILD_DATE).getTime())).toBe(false);
    expect(BUILD_COMMIT).toMatch(/^([0-9a-f]{7,}(-dirty)?)?$/);
  });
});
