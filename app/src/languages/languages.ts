// The languages of a document (issue #258): one set of annotations, one text per language in each text annotation, and
// optionally one base picture per language. Pure.
//
// The document's languages travel in one invisible annotation of the list (a `highlight` with `languages`, as the link
// notes of a PDF page do), so they are undone, saved and recovered with it. The list always reads in the language shown:
// a text's `content` is what is on screen and `texts` holds the other languages, so drawing, picking, editing, copying
// and exporting need to know nothing about languages. `mainForm` gives the list as it is written in a file.
import { newId } from '../annotate/geometry';
import type { Annotation, DocumentLanguages, LanguagePicture } from '../lib/types';

type TextAnnotation = Extract<Annotation, { kind: 'text' }>;
type LanguagesNote = Extract<Annotation, { kind: 'highlight' }> & { languages: DocumentLanguages };

/** True for the annotation that carries the document's languages. */
export const isLanguagesNote = (a: Annotation): a is LanguagesNote => a.kind === 'highlight' && !!a.languages;

/** The document's languages, or null when it has only one (nothing was set). */
export function languagesOf(list: readonly Annotation[]): DocumentLanguages | null {
  return list.find(isLanguagesNote)?.languages ?? null;
}

/** Every language of the document, the main one first. */
export const allLanguages = (l: DocumentLanguages): string[] => [l.main, ...l.others];

/** The language the list reads in now. */
export const shownLanguage = (l: DocumentLanguages): string => l.shown ?? l.main;

/**
 * A text moved from the language `from` (its `content`) to the language `to`. A language without a text of its own, or
 * with the same one, reads as the main language and keeps no entry, so it follows later changes of the main text.
 */
export function textIn(a: TextAnnotation, from: string, to: string, main: string): TextAnnotation {
  const all: Record<string, string> = { ...a.texts, [from]: a.content };
  const mainText = all[main] ?? a.content;
  const texts: Record<string, string> = {};
  for (const [lang, s] of Object.entries(all)) if (lang !== to && lang !== main && s !== mainText) texts[lang] = s;
  if (to !== main) texts[main] = mainText;
  const { texts: _old, ...rest } = a;
  void _old;
  return { ...rest, content: all[to] ?? mainText, ...(Object.keys(texts).length ? { texts } : {}) };
}

/** The list as it reads in `lang` (the main language when the document does not have `lang`). */
export function showLanguage(list: Annotation[], lang: string): Annotation[] {
  const l = languagesOf(list);
  if (!l) return list;
  const to = l.others.includes(lang) ? lang : l.main, from = shownLanguage(l);
  if (to === from) return list;
  return list.map((a) => {
    if (isLanguagesNote(a)) {
      const { shown: _shown, ...rest } = a.languages;
      void _shown;
      return { ...a, languages: to === l.main ? rest : { ...rest, shown: to } };
    }
    return a.kind === 'text' && !a.line ? textIn(a, from, to, l.main) : a;
  });
}

/** The list in the main language, as a file holds it: what is shown on screen is not part of the document. */
export function mainForm(list: Annotation[]): Annotation[] {
  const l = languagesOf(list);
  return l?.shown ? showLanguage(list, l.main) : list;
}

/** The list without the languages note: what is drawn (its pictures can weigh several megabytes). */
export const withoutLanguages = (list: Annotation[]): Annotation[] => (list.some(isLanguagesNote) ? list.filter((a) => !isLanguagesNote(a)) : list);

function setLanguages(list: Annotation[], languages: DocumentLanguages): Annotation[] {
  if (list.some(isLanguagesNote)) return list.map((a) => (isLanguagesNote(a) ? { ...a, languages } : a));
  const note: Annotation = { kind: 'highlight', id: newId(), bounds: { x: 0, y: 0, width: 0, height: 0 }, color: { r: 0, g: 0, b: 0, a: 0 }, languages };
  return [note, ...list];
}

/** Adds a language. The first one makes the document translatable: `main` is then the language of its texts. */
export function addLanguage(list: Annotation[], lang: string, main: string): Annotation[] {
  const l = languagesOf(list) ?? { main, others: [] };
  if (lang === l.main || l.others.includes(lang)) return list;
  return setLanguages(list, { ...l, others: [...l.others, lang] });
}

/** Removes a language with its texts and its picture. The last one removed leaves a plain document. */
export function removeLanguage(list: Annotation[], lang: string): Annotation[] {
  const l = languagesOf(list);
  if (!l || !l.others.includes(lang)) return list;
  // the texts are taken out of the main form, where every other language is an entry of `texts`
  const base = (l.shown === lang ? mainForm(list) : list).map((a): Annotation => {
    if (a.kind !== 'text' || a.texts?.[lang] === undefined) return a;
    const { [lang]: _gone, ...texts } = a.texts;
    void _gone;
    const { texts: _old, ...rest } = a;
    void _old;
    return { ...rest, ...(Object.keys(texts).length ? { texts } : {}) };
  });
  const now = languagesOf(base)!;
  const others = now.others.filter((x) => x !== lang);
  if (!others.length) return withoutLanguages(base);
  return setLanguages(base, withPictures({ ...now, others }, dropKey(now.pictures, lang)));
}

/** Says which language the main texts are in (one the document does not have yet: the texts do not change). */
export function renameMain(list: Annotation[], lang: string): Annotation[] {
  const l = languagesOf(list);
  if (!l || l.main === lang || l.others.includes(lang)) return list;
  return setLanguages(list, { ...l, main: lang }).map((a): Annotation => {
    if (a.kind !== 'text' || a.texts?.[l.main] === undefined) return a;
    const { [l.main]: text, ...texts } = a.texts;
    return { ...a, texts: { ...texts, [lang]: text } };
  });
}

/** Sets or removes (null) the base picture of a language that is not the main one. */
export function setLanguagePicture(list: Annotation[], lang: string, picture: LanguagePicture | null): Annotation[] {
  const l = languagesOf(list);
  if (!l || !l.others.includes(lang) || (!picture && !l.pictures?.[lang])) return list;
  const rest = dropKey(l.pictures, lang);
  return setLanguages(list, withPictures(l, picture ? { ...rest, [lang]: picture } : rest));
}

function dropKey<T>(r: Record<string, T> | undefined, key: string): Record<string, T> {
  const { [key]: _gone, ...rest } = r ?? {};
  void _gone;
  return rest;
}

function withPictures(l: DocumentLanguages, pictures: Record<string, LanguagePicture>): DocumentLanguages {
  const { pictures: _old, ...rest } = l;
  void _old;
  return Object.keys(pictures).length ? { ...rest, pictures } : rest;
}

/** A language's picture stands for the main one only at the same size: the annotations are placed in its pixels. */
export const fitsPicture = (p: { width: number; height: number }, main: { width: number; height: number }): boolean =>
  p.width === main.width && p.height === main.height;

/** The languages whose own picture no longer has the size of the main one (it was resized or turned since). */
export function unfitPictures(l: DocumentLanguages, main: { width: number; height: number }): string[] {
  return l.others.filter((lang) => l.pictures?.[lang] && !fitsPicture(l.pictures[lang], main));
}

/** How many texts of the list have no text of their own in `lang`. */
export function untranslated(list: Annotation[], lang: string): number {
  const l = languagesOf(list);
  if (!l || lang === l.main) return 0;
  return mainForm(list).filter((a) => a.kind === 'text' && !a.line && a.texts?.[lang] === undefined).length;
}

/** `shot` in French: `shot.fr.png`. */
export function languageFileName(name: string, lang: string, ext: string): string {
  return `${name || 'image'}.${lang}.${ext}`;
}

/** Annotations in the main form (pasted) as they read in the document `into`, in the language it shows. */
export function inShownLanguage(items: Annotation[], into: readonly Annotation[]): Annotation[] {
  const l = languagesOf(into);
  return l?.shown ? items.map((a) => (a.kind === 'text' && !a.line ? textIn(a, l.main, l.shown!, l.main) : a)) : items;
}

/** The list with the pictures of its languages left out (what is kept where several megabytes do not fit). */
export const withoutPictures = (list: Annotation[]): Annotation[] =>
  list.map((a) => (isLanguagesNote(a) && a.languages.pictures ? { ...a, languages: withPictures(a.languages, {}) } : a));

/** The languages that differ from the main version: a text or a picture of their own. The others need no copy of it. */
export function ownLanguages(list: Annotation[]): string[] {
  const l = languagesOf(list);
  return l ? l.others.filter((lang) => l.pictures?.[lang] || untranslated(list, lang) < mainForm(list).filter((a) => a.kind === 'text' && !a.line).length) : [];
}
