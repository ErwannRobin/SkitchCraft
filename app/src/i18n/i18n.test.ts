import { describe, expect, it } from 'vitest';
import { LOCALES } from './locales';
import { baseLang, LANGUAGES, matchLang, t } from './index';

describe('interface translations', () => {
  const codes = Object.keys(LOCALES);
  it('covers the 22 languages (English is the keys)', () => {
    expect(LANGUAGES).toHaveLength(22);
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
  it('picks the script of Chinese and the country of Portuguese from the system language', () => {
    for (const tag of ['zh-TW', 'zh-HK', 'zh_MO', 'zh-Hant', 'zh-Hant-TW', 'zh-hant-hk']) expect(matchLang(tag), tag).toBe('zh-Hant');
    for (const tag of ['zh', 'zh-CN', 'zh-SG', 'zh-Hans', 'zh-Hans-HK']) expect(matchLang(tag), tag).toBe('zh');
    for (const tag of ['pt-PT', 'pt_PT', 'pt-AO', 'pt-Latn-MZ']) expect(matchLang(tag), tag).toBe('pt-PT');
    for (const tag of ['pt', 'pt-BR', 'pt-Latn-BR', 'pt-Latn']) expect(matchLang(tag), tag).toBe('pt');
    expect(matchLang('fr-CA')).toBe('fr');
    expect(matchLang('cs-CZ')).toBeNull();
    expect(matchLang('')).toBeNull();
  });
  it('gives the site its own language for a regional one', () => {
    expect(['zh-Hant', 'pt-PT', 'fr'].map(baseLang)).toEqual(['zh', 'pt', 'fr']);
  });
  it('keeps the two Portuguese apart', () => {
    const words = (c: string) => Object.values(LOCALES[c]).join('\n');
    expect(words('pt')).not.toMatch(/ficheiro|ecrã|guardar|\bpartilh|palavra-passe|\brato\b/i);
    expect(words('pt-PT')).not.toMatch(/arquivos|\bsalvar|compartilh|\bsenha|\bmouse|excluir|você/i);
  });
  it('falls back to English and fills placeholders', () => {
    expect(t('Not a key')).toBe('Not a key');
    expect(t('{n} items', { n: 3 })).toBe('3 items');
  });
});
