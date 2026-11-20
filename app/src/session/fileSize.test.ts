import { describe, expect, it } from 'vitest';
import { formatBytes } from './fileSize';

describe('formatBytes', () => {
  it('uses 1000-based units like the Finder', () => {
    expect(formatBytes(0, 'en')).toBe('0 B');
    expect(formatBytes(999, 'en')).toBe('999 B');
    expect(formatBytes(1000, 'en')).toBe('1 KB');
    expect(formatBytes(523_400, 'en')).toBe('523 KB');
    expect(formatBytes(1_400_000, 'en')).toBe('1.4 MB');
    expect(formatBytes(2_000_000_000, 'en')).toBe('2 GB');
  });
  it('promotes a value that rounds up to 1000', () => {
    expect(formatBytes(999_600, 'en')).toBe('1 MB');
    expect(formatBytes(999_960_000, 'en')).toBe('1 GB');
  });
  it('is locale aware', () => {
    expect(formatBytes(1_400_000, 'fr')).toMatch(/^1,4\s*Mo$/);
  });
  it('treats invalid input as zero', () => {
    expect(formatBytes(NaN, 'en')).toBe('0 B');
    expect(formatBytes(-5, 'en')).toBe('0 B');
  });
});
