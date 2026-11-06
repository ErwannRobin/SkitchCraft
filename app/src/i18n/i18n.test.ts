import { describe, expect, it } from 'vitest';
import { LOCALES } from './locales';
import { LANGUAGES, t } from './index';

describe('interface translations', () => {
  const codes = Object.keys(LOCALES);
  it('covers the 20 languages (English is the keys)', () => {
    expect(LANGUAGES).toHaveLength(20);
    for (const l of LANGUAGES) if (l.code !== 'en') expect(codes).toContain(l.code);
  });
  it('translates the same strings in every language, keeping placeholders', () => {
    const ref = Object.keys(LOCALES.fr).sort();
    for (const c of codes) {
      expect(Object.keys(LOCALES[c]).sort(), c).toEqual(ref);
      for (const [k, v] of Object.entries(LOCALES[c])) {
        expect((v.match(/\{\w+\}/g) ?? []).sort(), `${c}: ${k}`).toEqual((k.match(/\{\w+\}/g) ?? []).sort());
        expect(v.trim(), `${c}: ${k}`).not.toBe('');
      }
    }
  });
  it('falls back to English and fills placeholders', () => {
    expect(t('Not a key')).toBe('Not a key');
    expect(t('{n} items', { n: 3 })).toBe('3 items');
  });
});
