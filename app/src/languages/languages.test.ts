import { describe, expect, it } from 'vitest';
import { EMPTY_HISTORY, historyPush, historyShowLanguage, historyUndo } from '../annotate/history';
import { buildSidecar } from '../lib/cloud';
import { fingerprintOf } from '../cloud/sharedChipModel';
import { isDirty } from '../session/dirty';
import type { Annotation, ImageSummary } from '../lib/types';
import { exportLanguages, languageFiles, languageSnapshot } from './exportLanguages';
import {
  addLanguage, allLanguages, inShownLanguage, isLanguagesNote, languagesOf, mainForm, ownLanguages, removeLanguage, renameMain, setLanguagePicture, showLanguage, unfitPictures,
  untranslated, withoutLanguages, withoutPictures,
} from './languages';

const color = { r: 255, g: 0, b: 0, a: 255 };
const text = (id: string, content: string): Annotation => ({ kind: 'text', id, position: { x: 10, y: 10 }, content, size: 20, color, background: null });
const box: Annotation = { kind: 'rect', id: 'b', bounds: { x: 0, y: 0, width: 5, height: 5 }, stroke: { color, width: 2 }, fill: null, cornerRadius: 0 };
const content = (list: Annotation[], id: string) => { const a = list.find((x) => x.id === id); return a?.kind === 'text' ? a.content : undefined; };
/** What typing in the inline editor does: the text on screen changes. */
const type = (list: Annotation[], id: string, s: string) => list.map((a) => (a.id === id && a.kind === 'text' ? { ...a, content: s } : a));
const pic = { src: 'data:image/png;base64,AA', width: 100, height: 80 };
const main = { docId: 1, width: 100, height: 80, path: '/a/shot.png', fileName: 'shot.png' } as ImageSummary;

/** Hello / Bonjour, and World that has no French. Reads in English. */
const translated = () => showLanguage(type(showLanguage(addLanguage([text('1', 'Hello'), text('2', 'World'), box], 'fr', 'en'), 'fr'), '1', 'Bonjour'), 'en');

describe('the languages of a document', () => {
  it('shows each language its own text and the main one where it has none', () => {
    const en = translated(), fr = showLanguage(en, 'fr');
    expect([content(en, '1'), content(en, '2')]).toEqual(['Hello', 'World']);
    expect([content(fr, '1'), content(fr, '2')]).toEqual(['Bonjour', 'World']);
    expect(fr.find((a) => a.id === 'b')).toBe(en.find((a) => a.id === 'b'));
    expect(untranslated(en, 'fr')).toBe(1);
    expect(untranslated(en, 'en')).toBe(0);
  });
  it('lets a text that is not translated follow the main one', () => {
    expect(content(showLanguage(type(translated(), '2', 'Planet'), 'fr'), '2')).toBe('Planet');
  });
  it('gives the main language a text added in another one', () => {
    expect(content(mainForm([...showLanguage(translated(), 'fr'), text('3', 'Nouveau')]), '3')).toBe('Nouveau');
  });
  it('comes back to the same list', () => {
    const en = translated();
    expect(mainForm(showLanguage(en, 'fr'))).toEqual(en);
    expect(showLanguage(en, 'de')).toBe(en);
  });
  it('keeps the texts of a third language apart', () => {
    let l = addLanguage(translated(), 'de', 'en');
    l = type(showLanguage(l, 'de'), '1', 'Hallo');
    expect(content(showLanguage(l, 'fr'), '1')).toBe('Bonjour');
    expect(content(mainForm(l), '1')).toBe('Hello');
    expect(content(showLanguage(showLanguage(l, 'fr'), 'de'), '1')).toBe('Hallo');
  });
  it('removes a language, shown or not, and the last one leaves a plain document', () => {
    const l = addLanguage(translated(), 'de', 'en');
    const left = removeLanguage(showLanguage(l, 'fr'), 'fr');
    expect(languagesOf(left)).toEqual({ main: 'en', others: ['de'] });
    expect(content(left, '1')).toBe('Hello');
    expect(JSON.stringify(left)).not.toContain('Bonjour');
    expect(removeLanguage(left, 'de')).toEqual([text('1', 'Hello'), text('2', 'World'), box]);
  });
  it('renames the main language, also while another is shown', () => {
    const l = renameMain(showLanguage(translated(), 'fr'), 'nl');
    expect(allLanguages(languagesOf(l)!)).toEqual(['nl', 'fr']);
    expect(content(showLanguage(l, 'nl'), '1')).toBe('Hello');
    expect(renameMain(l, 'fr')).toBe(l);
  });
  it('gives a language its own picture and says when it no longer fits', () => {
    const l = setLanguagePicture(translated(), 'fr', pic);
    expect(unfitPictures(languagesOf(l)!, main)).toEqual([]);
    expect(unfitPictures(languagesOf(l)!, { width: 50, height: 40 })).toEqual(['fr']);
    expect(languagesOf(setLanguagePicture(l, 'fr', null))!.pictures).toBeUndefined();
    expect(setLanguagePicture(l, 'en', pic)).toBe(l);
    expect(languagesOf(withoutPictures(l))).toEqual({ main: 'en', others: ['fr'] });
  });
  it('names the languages that differ from the main version', () => {
    const l = addLanguage(addLanguage(translated(), 'de', 'en'), 'it', 'en');
    expect(ownLanguages(setLanguagePicture(l, 'de', pic))).toEqual(['fr', 'de']);
    expect(ownLanguages([box])).toEqual([]);
  });
  it('pastes texts in the language shown', () => {
    const fr = showLanguage(translated(), 'fr'), copied = mainForm(fr).filter((a) => a.id === '1');
    expect(content(inShownLanguage(copied, fr), '1')).toBe('Bonjour');
    expect(content(inShownLanguage(copied, [box]), '1')).toBe('Hello');
  });
});

describe('the languages in the rest of the app', () => {
  it('is not a change to look at another language, nor an undo step', () => {
    let h = { ...EMPTY_HISTORY, list: [text('1', 'Hello')] };
    h = historyPush(h, addLanguage(h.list, 'fr', 'en'));
    const base = { ...h }, shown = historyShowLanguage(h, 'fr');
    expect(shown.past.length).toBe(h.past.length);
    expect(fingerprintOf(shown)).toBe(fingerprintOf(h));
    expect(isDirty(shown, { list: base.list, crop: null, imageDocId: null, backdrop: null })).toBe(false);
    const typed = historyPush(shown, type(shown.list, '1', 'Bonjour'));
    expect(fingerprintOf(typed)).not.toBe(fingerprintOf(h));
    expect(content(historyUndo(typed).list, '1')).toBe('Hello');
    expect(languagesOf(historyUndo(typed).list)!.shown).toBe('fr');
  });
  it('never draws the note nor describes it', () => {
    const l = setLanguagePicture(translated(), 'fr', pic);
    expect(languageSnapshot({ mainDoc: main, annotations: l, crop: null }, 'fr', null).annotations.some(isLanguagesNote)).toBe(false);
    expect(buildSidecar(l, null, 100, 80, 0)).toEqual(buildSidecar(withoutLanguages(l), null, 100, 80, 0));
  });
  it('writes one file per language, each from its own picture', async () => {
    const annotations = setLanguagePicture(showLanguage(translated(), 'fr'), 'fr', pic);
    const files = languageFiles(annotations, '/out', 'shot.png', { format: 'jpeg' });
    expect(files.map((f) => f.path)).toEqual(['/out/shot.en.jpg', '/out/shot.fr.jpg']);
    expect(languageFiles(annotations, 'C:\\out', 'a.b.png', { format: 'png' })[1].path).toBe('C:\\out\\a.b.fr.png');
    const wrote: unknown[] = [];
    await exportLanguages(async (s, path) => { wrote.push([path, s.docId, content(s.annotations, '1')]); return {} as never; }, { mainDoc: main, annotations, crop: null }, files,
      async (lang) => (lang === 'fr' ? { ...main, docId: 7 } : null), () => {});
    expect(wrote).toEqual([['/out/shot.en.jpg', 1, 'Hello'], ['/out/shot.fr.jpg', 7, 'Bonjour']]);
  });
});
