import { describe, expect, it } from 'vitest';
import { noteBlocks, parseReleases } from './ReleaseNotesSheet';

describe('release notes', () => {
  it('reads the site answer, leaving out what is not a release', () => {
    expect(parseReleases({ releases: [
      { version: '0.1.4', date: '2026-12-07T10:00:00Z', notes: '- a' },
      { version: '0.1.3' },
      { notes: 'no version' },
      null,
    ] })).toEqual([
      { version: '0.1.4', date: '2026-12-07T10:00:00Z', notes: '- a' },
      { version: '0.1.3', date: null, notes: '' },
    ]);
    expect(() => parseReleases({ error: 'not_found' })).toThrow();
  });

  it('turns dashes into lists and other lines into paragraphs', () => {
    expect(noteBlocks('Intro\n\n- one\n* two\n\nFixed things\n- three\r\n')).toEqual([
      { text: 'Intro' }, { list: ['one', 'two'] }, { text: 'Fixed things' }, { list: ['three'] },
    ]);
    expect(noteBlocks('')).toEqual([]);
  });
});
