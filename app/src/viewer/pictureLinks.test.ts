import { describe, expect, it } from 'vitest';
import type { TextLine } from '../lib/types';
import { linkAt, pictureLinks, shortLink, wordUrl } from './pictureLinks';

const line = (...words: string[]): TextLine => {
  let x = 0;
  const ws = words.map((text) => { const w = { text, x, y: 100, w: text.length * 10, h: 20 }; x += w.w + 10; return w; });
  return { text: words.join(' '), x: 0, y: 100, w: x, h: 20, words: ws };
};

describe('wordUrl', () => {
  it('finds web and mail addresses as written in a picture', () => {
    expect(wordUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(wordUrl('(https://example.com).')).toBe('https://example.com/');
    expect(wordUrl('www.example.org')).toBe('https://www.example.org/');
    expect(wordUrl('github.com/ErwannRobin/SkitchCraft')).toBe('https://github.com/ErwannRobin/SkitchCraft');
    expect(wordUrl('example.fr,')).toBe('https://example.fr/');
    expect(wordUrl('localhost.dev:8080/x')).toBe('https://localhost.dev:8080/x');
    expect(wordUrl('me@example.com')).toBe('mailto:me@example.com');
  });
  it('leaves file names, numbers and other schemes alone', () => {
    for (const w of ['photo.png', 'index.ts', 'README.md', 'v1.2.3', '3.14', 'e.g.', 'javascript:alert(1)', 'file:///etc/passwd', 'http', 'Hello']) {
      expect(wordUrl(w), w).toBeNull();
    }
  });
});

describe('pictureLinks', () => {
  const codes = [
    { text: 'https://example.com/q', format: 'QR code', x: 10, y: 10, w: 50, h: 50 },
    { text: 'WIFI:S:home;T:WPA;P:secret;;', format: 'QR code', x: 200, y: 10, w: 50, h: 50 },
    { text: 'nowhere', format: 'QR code', x: 0, y: 0, w: 0, h: 0 },
  ];
  it('makes links of codes (any text) and of the addresses in the text', () => {
    const links = pictureLinks(codes, [line('Visit', 'example.com', 'or', 'write', 'to', 'me@example.com.')]);
    expect(links.map((l) => [l.kind, l.text, l.url])).toEqual([
      ['code', 'https://example.com/q', 'https://example.com/q'],
      ['code', 'WIFI:S:home;T:WPA;P:secret;;', null],
      ['text', 'example.com', 'https://example.com/'],
      ['text', 'me@example.com', 'mailto:me@example.com'],
    ]);
    expect(links[2].boxes).toEqual([{ x: 60, y: 100, w: 110, h: 20 }]);
    expect(pictureLinks(null, null)).toEqual([]);
  });
  it('finds the link under the pointer, a little around it too', () => {
    const links = pictureLinks(codes, [line('Visit', 'example.com')]);
    expect(linkAt(links, { x: 30, y: 30 })?.url).toBe('https://example.com/q');
    expect(linkAt(links, { x: 100, y: 110 })?.text).toBe('example.com');
    expect(linkAt(links, { x: 20, y: 110 })).toBeNull(); // "Visit"
    expect(linkAt(links, { x: 62, y: 30 })).toBeNull();
    expect(linkAt(links, { x: 62, y: 30 }, 3)?.kind).toBe('code');
  });
});

describe('shortLink', () => {
  it('shortens long addresses in the middle', () => {
    expect(shortLink('https://example.com')).toBe('https://example.com');
    const s = shortLink(`https://example.com/${'a'.repeat(100)}/end`, 40);
    expect(s).toHaveLength(40);
    expect(s.startsWith('https://example.com/')).toBe(true);
    expect(s.endsWith('/end')).toBe(true);
  });
});
