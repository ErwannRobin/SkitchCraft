// Export of every language of a document at once (issue #258): one file per language, `shot.en.png`, `shot.fr.png`…
import { snapshotForExport, type ExportSnapshot } from '../lib/shortcuts';
import type { Annotation, Backdrop, ExportOptions, ExportReport, ImageSummary, Rect } from '../lib/types';
import { extFor, stemOf } from '../session/save';
import { allLanguages, languageFileName, languagesOf, showLanguage } from './languages';

/** What the languages of a document share. */
export interface LanguagesSource {
  /** The picture of the main language. */
  mainDoc: ImageSummary;
  annotations: Annotation[]; crop: Rect | null; backdrop?: Backdrop | null;
}

/** The document as it is exported in `lang`. `docOf` gives the open picture of a language that has its own. */
export function languageSnapshot(s: LanguagesSource, lang: string, docOf: ImageSummary | null): ExportSnapshot {
  return snapshotForExport(docOf ?? s.mainDoc, { annotations: showLanguage(s.annotations, lang), crop: s.crop, backdrop: s.backdrop })!;
}

export interface LanguageFile { lang: string; path: string }

/** The files an export of every language writes in `folder`, the main language first. */
export function languageFiles(annotations: Annotation[], folder: string, fileName: string, options: ExportOptions): LanguageFile[] {
  const l = languagesOf(annotations);
  const sep = folder.includes('\\') && !folder.includes('/') ? '\\' : '/', dir = /[\\/]$/.test(folder) ? folder : folder + sep;
  return l ? allLanguages(l).map((lang) => ({ lang, path: dir + languageFileName(stemOf(fileName), lang, extFor(options.format)) })) : [];
}

/** Writes `files` one after the other; stops at the first failure (`onDone` tells the files already written). */
export async function exportLanguages(
  write: (snap: ExportSnapshot, path: string) => Promise<ExportReport>, s: LanguagesSource, files: LanguageFile[],
  open: (lang: string) => Promise<ImageSummary | null>, onDone: (r: ExportReport) => void,
): Promise<void> {
  for (const f of files) onDone(await write(languageSnapshot(s, f.lang, await open(f.lang)), f.path));
}
