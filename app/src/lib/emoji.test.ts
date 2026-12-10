import { describe, expect, it } from 'vitest';
import manifest from '../../../assets/emoji/manifest.json';
import { EMOJI, EMOJI_CATEGORIES, emojiId, emojiInfo, emojiUrl, searchEmoji } from './emoji';
import { emojiAvailable } from './nativeEmoji';

describe('emoji list', () => {
  it('has every standard emoji once, with a known category', () => {
    expect(EMOJI.length).toBeGreaterThan(1800);
    expect(new Set(EMOJI.map((e) => e.id)).size).toBe(EMOJI.length);
    const cats = new Set(EMOJI_CATEGORIES.map((c) => c.id));
    for (const e of EMOJI) expect(cats.has(e.category)).toBe(true);
    for (const c of cats) expect(EMOJI.some((e) => e.category === c)).toBe(true);
  });

  it('leaves out the skin-tone variants', () => {
    expect(EMOJI.some((e) => /[\u{1F3FB}-\u{1F3FF}]/u.test(e.char))).toBe(false);
  });

  it('keeps the bundled emoji, their artwork and keywords', () => {
    for (const m of manifest) {
      expect(emojiInfo(m.id)?.char.replace(/️/g, '')).toBe(m.char.replace(/️/g, ''));
      expect(emojiUrl(m.id)).not.toBeNull();
    }
    expect(searchEmoji('bug').map((e) => e.id)).toContain('1f41b');
  });

  it('ids drop the variation selector and join sequences', () => {
    expect(emojiId('❤️')).toBe('2764');
    expect(emojiId('🏳️‍🌈')).toBe('1f3f3-200d-1f308');
    expect(emojiInfo('1f3f3-200d-1f308')?.category).toBe('flags');
    expect(emojiId('🇫🇷')).toBe('1f1eb-1f1f7');
  });

  it('without a colour emoji font, offers only the emoji with bundled artwork', () => {
    expect(emojiAvailable('1f600')).toBe(true);
    expect(emojiAvailable('1f1eb-1f1f7')).toBe(false);
  });
});
