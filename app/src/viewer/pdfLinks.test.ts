import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { addLinks, changeLink, effectiveLinks, mergeLineBoxes, removeLink, isLinkNote, linkAt, linkTargetText, linksToSave, linkText, parseLinkTarget, safeLinkUrl, type PdfLink } from './pdfLinks';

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

const CLEAR = { r: 0, g: 0, b: 0, a: 0 };
const note = (id: string, x: number, link: NonNullable<Extract<Annotation, { kind: 'highlight' }>['link']>): Annotation => ({ kind: 'highlight', id, bounds: { x, y: 10, width: 50, height: 10 }, color: CLEAR, link });
const redaction = (id: string, x: number): Annotation => ({ kind: 'redaction', id, bounds: { x, y: 0, width: 20, height: 40 }, method: 'solid' });
const plain: Annotation = { kind: 'highlight', id: 'h', bounds: { x: 0, y: 0, width: 5, height: 5 }, color: { r: 255, g: 204, b: 0, a: 115 } };

describe('isLinkNote', () => {
  it('is true only for a highlight that carries a link change', () => {
    expect(isLinkNote(note('n', 0, { url: 'https://a.b' }))).toBe(true);
    expect(isLinkNote(note('n', 0, { replaces: '1R', removed: true }))).toBe(true);
    expect(isLinkNote(plain)).toBe(false);
    expect(isLinkNote(redaction('r', 0))).toBe(false);
  });
});

describe('effectiveLinks', () => {
  const own = [box(0, 10, 50, 10, { id: '1R', url: 'https://old.example' }), box(100, 10, 50, 10, { id: '2R', page: 1 })];
  it('is the PDF\'s own links when there are no notes', () => {
    expect(effectiveLinks(own, [plain])).toEqual(own);
  });
  it('a note that replaces a link changes where it goes, and says which annotation it is', () => {
    const out = effectiveLinks(own, [note('n1', 0, { url: 'https://new.example', replaces: '1R' })]);
    expect(out).toEqual([own[1], { x: 0, y: 10, w: 50, h: 10, url: 'https://new.example', note: 'n1', id: '1R' }]);
  });
  it('a removed link disappears, and the note itself is not a link', () => {
    expect(effectiveLinks(own, [note('n1', 0, { replaces: '2R', removed: true })])).toEqual([own[0]]);
  });
  it('a link the user made is added after the PDF\'s, in the order of the notes', () => {
    const out = effectiveLinks(own, [note('n1', 200, { page: 3 }), note('n2', 300, { url: 'mailto:a@b.c' })]);
    expect(out.slice(2).map((l) => [l.note, l.x, l.page, l.url])).toEqual([['n1', 200, 3, undefined], ['n2', 300, undefined, 'mailto:a@b.c']]);
    expect(out[2].id).toBeUndefined();
  });
  it('a note with no target and no removal is no link', () => {
    expect(effectiveLinks([], [note('n', 0, {})])).toEqual([]);
  });
});

describe('parseLinkTarget', () => {
  it('reads a whole number from 1 to the page count as a page (0-based)', () => {
    expect(parseLinkTarget('3', 10)).toEqual({ page: 2 });
    expect(parseLinkTarget(' 10 ', 10)).toEqual({ page: 9 });
    expect(parseLinkTarget('0', 10)).toBeNull();
    expect(parseLinkTarget('11', 10)).toBeNull();
    expect(parseLinkTarget('2.5', 10)).toBeNull();
  });
  it('reads addresses, adding the scheme when it is missing', () => {
    expect(parseLinkTarget('https://a.b/c', 10)).toEqual({ url: 'https://a.b/c' });
    expect(parseLinkTarget('example.com/x', 10)).toEqual({ url: 'https://example.com/x' });
    expect(parseLinkTarget('me@a.b', 10)).toEqual({ url: 'mailto:me@a.b' });
    expect(parseLinkTarget('mailto:me@a.b', 10)).toEqual({ url: 'mailto:me@a.b' });
  });
  it('refuses what is neither', () => {
    expect(parseLinkTarget('javascript:alert(1)', 10)).toBeNull();
    expect(parseLinkTarget('hello world', 10)).toBeNull();
    expect(parseLinkTarget('hello', 10)).toBeNull();
    expect(parseLinkTarget('', 10)).toBeNull();
    expect(parseLinkTarget('   ', 10)).toBeNull();
  });
});

describe('linkTargetText', () => {
  it('is the address, or the 1-based page', () => {
    expect(linkTargetText({ url: 'https://a.b' })).toBe('https://a.b');
    expect(linkTargetText({ page: 0 })).toBe('1');
    expect(linkTargetText({})).toBe('');
  });
});

describe('linksToSave', () => {
  const own = [box(0, 10, 50, 10, { id: '1R', url: 'https://old.example' }), box(100, 10, 50, 10, { id: '2R', page: 1 })];
  it('gives every link of the page as it is now, as boxes', () => {
    expect(linksToSave(own, [note('n', 200, { url: 'https://new.example' })])).toEqual([
      { box: { x: 0, y: 10, width: 50, height: 10 }, url: 'https://old.example/' },
      { box: { x: 100, y: 10, width: 50, height: 10 }, page: 1 },
      { box: { x: 200, y: 10, width: 50, height: 10 }, url: 'https://new.example/' },
    ]);
  });
  it('drops a link an obscured area meets', () => {
    const out = linksToSave(own, [redaction('r', 40)]);
    expect(out).toHaveLength(1);
    expect(out[0].page).toBe(1);
  });
  it('drops an address that is not safe', () => {
    expect(linksToSave([box(0, 0, 10, 10, { url: 'javascript:alert(1)' }), box(20, 0, 10, 10, { page: 0 })], [])).toEqual([{ box: { x: 20, y: 0, width: 10, height: 10 }, page: 0 }]);
  });
});

describe('mergeLineBoxes', () => {
  it('merges the boxes of a line from the leftmost to the rightmost, and keeps lines apart', () => {
    const out = mergeLineBoxes([{ x: 50, y: 10, w: 30, h: 10 }, { x: 10, y: 11, w: 30, h: 10 }, { x: 10, y: 40, w: 20, h: 10 }]);
    expect(out).toEqual([{ x: 10, y: 10, w: 70, h: 11 }, { x: 10, y: 40, w: 20, h: 10 }]);
  });
  it('does not merge boxes that overlap by less than half', () => {
    expect(mergeLineBoxes([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 8, w: 10, h: 10 }])).toHaveLength(2);
    expect(mergeLineBoxes([])).toEqual([]);
  });
});

describe('addLinks / changeLink / removeLink', () => {
  const own = box(0, 10, 50, 10, { id: '1R', url: 'https://old.example' });
  it('addLinks makes one invisible note per box, all with the target', () => {
    const out = addLinks([plain], [box(0, 0, 10, 5), box(0, 9, 20, 5)], { url: 'https://a.b/' }, ['x', 'y']);
    expect(out).toHaveLength(3);
    expect(out[1]).toEqual({ kind: 'highlight', id: 'x', bounds: { x: 0, y: 0, width: 10, height: 5 }, color: CLEAR, link: { url: 'https://a.b/' } });
    expect(out.slice(1).every(isLinkNote)).toBe(true);
  });
  it('changeLink on a link of the PDF adds a note over its box that replaces it', () => {
    const out = changeLink([], own, { page: 2 }, 'n');
    expect(out).toEqual([{ kind: 'highlight', id: 'n', bounds: { x: 0, y: 10, width: 50, height: 10 }, color: CLEAR, link: { page: 2, replaces: '1R' } }]);
    expect(effectiveLinks([own], out)).toMatchObject([{ page: 2, note: 'n', id: '1R' }]);
  });
  it('changeLink on a note changes its target (the other kind is cleared) and keeps what it replaces', () => {
    const list = [note('n', 0, { url: 'https://a.b/', replaces: '1R' })];
    const [out] = changeLink(list, { x: 0, y: 10, w: 50, h: 10, url: 'https://a.b/', note: 'n', id: '1R' }, { page: 4 }, 'z');
    expect((out as Extract<Annotation, { kind: 'highlight' }>).link).toEqual({ page: 4, replaces: '1R' });
  });
  it('removeLink drops a note of a made link, marks the others removed', () => {
    expect(removeLink([note('n', 0, { url: 'https://a.b/' }), plain], { x: 0, y: 10, w: 50, h: 10, note: 'n' }, 'z')).toEqual([plain]);
    const [kept] = removeLink([note('n', 0, { url: 'https://a.b/', replaces: '1R' })], { x: 0, y: 10, w: 50, h: 10, note: 'n', id: '1R' }, 'z');
    expect((kept as Extract<Annotation, { kind: 'highlight' }>).link).toEqual({ replaces: '1R', removed: true });
    const out = removeLink([], own, 'z');
    expect(effectiveLinks([own], out)).toEqual([]);
  });
});
