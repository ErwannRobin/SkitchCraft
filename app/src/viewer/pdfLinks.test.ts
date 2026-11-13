import { describe, expect, it } from 'vitest';
import { linkAt, linkText, safeLinkUrl, type PdfLink } from './pdfLinks';

const box = (x: number, y: number, w: number, h: number, more: Partial<PdfLink> = {}): PdfLink => ({ x, y, w, h, ...more });

describe('linkAt', () => {
  it('finds the link under a point, and null for a miss', () => {
    const links = [box(10, 10, 100, 20, { url: 'https://a.b' })];
    expect(linkAt(links, 50, 20)).toBe(links[0]);
    expect(linkAt(links, 5, 20)).toBeNull();
    expect(linkAt(links, 50, 40)).toBeNull();
    expect(linkAt([], 1, 1)).toBeNull();
  });
  it('takes the smallest box when boxes are nested', () => {
    const big = box(0, 0, 200, 200, { page: 1 }), small = box(50, 50, 20, 20, { url: 'https://a.b' });
    expect(linkAt([big, small], 55, 55)).toBe(small);
    expect(linkAt([small, big], 55, 55)).toBe(small);
    expect(linkAt([big, small], 150, 150)).toBe(big);
  });
  it('counts the edges as inside', () => {
    const l = box(10, 10, 100, 20);
    expect(linkAt([l], 10, 10)).toBe(l);
    expect(linkAt([l], 110, 30)).toBe(l);
    expect(linkAt([l], 110.5, 30)).toBeNull();
  });
});

describe('safeLinkUrl', () => {
  it('accepts web and mail addresses', () => {
    expect(safeLinkUrl('https://example.com/terms')).toBe('https://example.com/terms');
    expect(safeLinkUrl('http://example.com')).toBe('http://example.com/');
    expect(safeLinkUrl('mailto:me@example.com')).toBe('mailto:me@example.com');
  });
  it('rejects every other scheme, and anything malformed', () => {
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', '  https://a.b', 'https://a b.c', 'foo/bar', '', 'https://a.b/\n', 'https://a.b/\u0000'])
      expect(safeLinkUrl(bad), bad).toBeNull();
  });
  it('rejects very long addresses', () => {
    expect(safeLinkUrl(`https://a.b/${'x'.repeat(2000)}`)).toBeNull();
  });
});

describe('linkText', () => {
  it('shows a short address as it is', () => {
    expect(linkText(box(0, 0, 1, 1, { url: 'https://a.b' }))).toBe('https://a.b');
  });
  it('cuts a long address in the middle, to at most max characters', () => {
    const url = `https://example.com/${'a'.repeat(200)}/end.html`;
    const s = linkText(box(0, 0, 1, 1, { url }))!;
    expect(s.length).toBeLessThanOrEqual(80);
    expect(s).toContain('…');
    expect(s.startsWith('https://example.com/')).toBe(true);
    expect(s.endsWith('end.html')).toBe(true);
    expect(linkText(box(0, 0, 1, 1, { url }), 20)!.length).toBeLessThanOrEqual(20);
  });
  it('has no text for a page link', () => {
    expect(linkText(box(0, 0, 1, 1, { page: 2 }))).toBeNull();
  });
});
