import { describe, expect, it } from 'vitest';
import manifest from '../../../assets/emoji/manifest.json';
import { EMOJI, EMOJI_CATEGORIES, emojiId, emojiInfo, emojiLangLoaded, emojiName, emojiShortcodes, emojiTitle, emojiUrl, foldSearch, loadEmojiLang, searchEmoji } from './emoji';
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

describe('emoji search', () => {
  const ids = (q: string, lang = 'en') => searchEmoji(q, lang).map((e) => e.id);

  it('finds Slack / GitHub shortcodes, with or without colons, best match first', () => {
    for (const q of [':+1:', '+1', ':+1', 'thumbsup', ':thumbsup:']) expect(ids(q)[0]).toBe('1f44d');
    expect(ids(':tada:')[0]).toBe('1f389');
    expect(ids(':-1:')[0]).toBe('1f44e');
    expect(ids(':heart:')[0]).toBe('2764');
    expect(ids('rocket')[0]).toBe('1f680');
    expect(emojiShortcodes('1f44d')).toEqual(expect.arrayContaining(['+1', 'thumbsup']));
    expect(emojiTitle('1f44d')).toContain(':+1:');
  });

  it('matches underscores as spaces and the emoji itself', () => {
    expect(ids('thumbs_up')[0]).toBe('1f44d');
    expect(ids('thumbs up')[0]).toBe('1f44d');
    expect(ids('❤️')[0]).toBe('2764');
    expect(ids('❤')[0]).toBe('2764');
  });

  it('ranks exact matches above prefixes above substrings', () => {
    const r = ids('cat');
    expect(r.slice(0, 2)).toEqual(['1f431', '1f408']); // shortcode :cat:, then the name "cat"
    expect(r.indexOf('1f408')).toBeLessThan(r.indexOf('1f639')); // before "cat with tears of joy" (prefix)
    expect(r.indexOf('1f639')).toBeLessThan(r.indexOf('1f408-200d-2b1b')); // before "black cat" (later word)
  });

  it('folds case, accents, ligatures and Japanese kana', () => {
    expect(foldSearch('  Cœur  ÉTÉ ')).toBe('coeur ete');
    expect(foldSearch('ハート')).toBe('はーと');
    expect(foldSearch('ｈｅａｒｔ')).toBe('heart');
    expect(foldSearch('drapeau\u202f: France')).toBe('drapeau : france');
  });

  it('searches the interface language once loaded, and English with it', async () => {
    expect(emojiLangLoaded('fr')).toBe(false);
    expect(ids('cœur', 'fr')).not.toContain('2764');
    expect(await loadEmojiLang('fr')).toBe(true);
    expect(await loadEmojiLang('en')).toBe(true);
    for (const q of ['cœur rouge', 'coeur rouge', 'COEUR']) expect(ids(q, 'fr')).toContain('2764');
    expect(ids('cœur rouge', 'fr')[0]).toBe('2764');
    expect(ids('pouce vers le haut', 'fr')[0]).toBe('1f44d');
    expect(ids('red heart', 'fr')[0]).toBe('2764'); // English still works
    expect(ids(':tada:', 'fr')[0]).toBe('1f389');
    expect(ids('france', 'fr')).toContain('1f1eb-1f1f7');
    expect(emojiName('2764', 'fr')).toBe('cœur rouge');
    expect(emojiName('2764', 'de')).toBe('red heart'); // not loaded: English
  });

  it('searches Japanese in katakana or hiragana', async () => {
    expect(await loadEmojiLang('ja')).toBe(true);
    expect(ids('ハート', 'ja')).toContain('2764');
    expect(ids('はーと', 'ja')).toContain('2764');
  });

  it('has search words for every interface language', async () => {
    const { LOCALES } = await import('../i18n/locales');
    for (const lang of Object.keys(LOCALES)) {
      expect(await loadEmojiLang(lang)).toBe(true);
      expect(emojiName('1f600', lang)).not.toBe('grinning face');
    }
    expect(await loadEmojiLang('xx')).toBe(false);
  });
});
