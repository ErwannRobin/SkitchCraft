import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CLOCK_WRONG, failureReason, failureTitle, localNotes, ReleaseList, noteBlocks, noteItem, parseReleases, publishedNotes, type Release } from './ReleaseNotesSheet';

const plain = (title: string) => ({ emoji: null, title, details: [] });

describe('release notes', () => {
  it('says why they could not be loaded, with what the app itself gets from the site', async () => {
    const e = new TypeError('Failed to fetch');
    expect(await failureReason(e, async () => 'error sending request: dns error')).toBe('Failed to fetch (error sending request: dns error)');
    expect(await failureReason(e, () => Promise.reject(new Error('no command')))).toBe('Failed to fetch');
    expect(await failureReason(e)).toBe('Failed to fetch');
  });

  it('reads the site answer, leaving out what is not a release', () => {
    expect(parseReleases({ releases: [
      { version: '0.1.4', date: '2026-12-07T10:00:00Z', notes: '- a', notes_i18n: { fr: '- b', de: 3, it: ' ' } },
      { version: '0.1.3', notes_i18n: ['x'] },
      { notes: 'no version' },
      null,
    ] })).toEqual([
      { version: '0.1.4', date: '2026-12-07T10:00:00Z', notes: '- a', notesI18n: { fr: '- b' } },
      { version: '0.1.3', date: null, notes: '', notesI18n: {} },
    ]);
    expect(() => parseReleases({ error: 'not_found' })).toThrow();
  });

  it('names a wrong clock when the certificate is refused for its dates', () => {
    const title = (reason: string | null) => failureTitle('It failed.', reason);
    const tls = 'client error (Connect): invalid peer certificate: ';
    expect(title(`${tls}Expired`)).toBe(CLOCK_WRONG); // Windows
    expect(title(`${tls}NotValidYet`)).toBe(CLOCK_WRONG);
    expect(title(`Failed to fetch (${tls}certificate expired: verification time 5 (UNIX), but certificate is not valid after 4)`)).toBe(CLOCK_WRONG);
    expect(title(`${tls}certificate not valid yet: verification time 3 (UNIX), but certificate is not valid before 4`)).toBe(CLOCK_WRONG);
    expect(title(`${tls}UnknownIssuer`)).toBe('It failed.');
    expect(title(`${tls}ExpiredRevocationList`)).toBe('It failed.');
    expect(title('dns error: No such host is known')).toBe('It failed.');
    expect(title(null)).toBe('It failed.');
  });

  it('shows the notes in the interface language, or in English without a translation', () => {
    expect(localNotes('- en', { fr: '- fr' }, 'fr')).toBe('- fr');
    expect(localNotes('- en', { fr: '- fr' }, 'de')).toBe('- en');
    expect(localNotes('- en', { zh: '- zh', 'zh-Hant': '- hant' }, 'zh-Hant')).toBe('- hant');
    expect(localNotes('- en', { zh: '- zh' }, 'zh-Hant')).toBe('- zh');
    expect(localNotes('- en', undefined, 'fr')).toBe('- en');
    expect(localNotes('- en', { fr: '  ' }, 'fr')).toBe('- en');
  });

  it('takes the notes of an update from the site, translated or fixed since the release', () => {
    const releases: Release[] = [
      { version: '0.1.5', date: null, notes: '- fixed en', notesI18n: { fr: '- fr' } },
      { version: '0.1.4', date: null, notes: '', notesI18n: {} },
    ];
    expect(publishedNotes(releases, '0.1.5', '- manifest', 'fr')).toBe('- fr');
    expect(publishedNotes(releases, '0.1.5', '- manifest', 'de')).toBe('- fixed en');
    expect(publishedNotes(releases, '0.1.4', '- manifest', 'fr')).toBe('- manifest');
    expect(publishedNotes(releases, '0.1.6', '- manifest', 'fr')).toBe('- manifest');
  });

  it('turns dashes into lists and other lines into paragraphs', () => {
    expect(noteBlocks('Intro\n\n- one\n* two\n\nFixed things\n- three\r\n')).toEqual([
      { text: 'Intro' }, { list: [plain('one'), plain('two')] }, { text: 'Fixed things' }, { list: [plain('three')] },
    ]);
    expect(noteBlocks('')).toEqual([]);
  });

  it('reads the emoji, the title and the indented details of each item', () => {
    expect(noteBlocks('- ✨ Blur faces in one click\n  Select a face, press B.\n  Works on photos and PDFs.\n- 🐛 Fixed: arrows on dark pictures\nAfter')).toEqual([
      { list: [
        { emoji: '✨', title: 'Blur faces in one click', details: ['Select a face, press B.', 'Works on photos and PDFs.'] },
        { emoji: '🐛', title: 'Fixed: arrows on dark pictures', details: [] },
      ] },
      { text: 'After' },
    ]);
  });

  it('keeps whole emoji sequences and leaves text without one as it is', () => {
    expect(noteItem('⚡️ Faster')).toEqual({ emoji: '⚡️', title: 'Faster', details: [] });
    expect(noteItem('👩🏽‍💻 Dev')).toEqual({ emoji: '👩🏽‍💻', title: 'Dev', details: [] });
    expect(noteItem('🌍')).toEqual(plain('🌍'));
    expect(noteItem('2× faster')).toEqual(plain('2× faster'));
  });

  it('opens only the newest version, the older ones folded to their heading', () => {
    const release = (version: string): Release => ({ version, date: null, notes: `- ✨ Change of ${version}`, notesI18n: {} });
    const html = renderToStaticMarkup(createElement(ReleaseList, { releases: [release('0.1.5'), release('0.1.4'), release('0.1.3')], installed: '0.1.4' }));
    const sections = html.split('<section').slice(1);
    expect(sections).toHaveLength(3);
    expect(sections.map((s) => /<details[^>]*\bopen\b/.test(s))).toEqual([true, false, false]);
    expect(sections[1]).toContain('Change of 0.1.4');
    expect(sections[1]).toContain('notes-badge');
  });
});
