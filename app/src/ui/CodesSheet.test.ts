import { describe, expect, it } from 'vitest';
import { codeLink } from './CodesSheet';

describe('codeLink', () => {
  it('opens web and mail addresses only', () => {
    expect(codeLink('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(codeLink(' http://example.com ')).toBe('http://example.com/');
    expect(codeLink('mailto:a@b.c')).toBe('mailto:a@b.c');
    expect(codeLink('javascript:alert(1)')).toBeNull();
    expect(codeLink('file:///etc/passwd')).toBeNull();
    expect(codeLink('WIFI:S:home;T:WPA;P:secret;;')).toBeNull();
    expect(codeLink('4006381333931')).toBeNull();
  });
});
