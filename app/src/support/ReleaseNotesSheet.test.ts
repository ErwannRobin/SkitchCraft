import { describe, expect, it } from 'vitest';
import { noteBlocks, noteItem, parseReleases } from './ReleaseNotesSheet';

const plain = (title: string) => ({ emoji: null, title, details: [] });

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
});
