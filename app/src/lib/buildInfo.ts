// When and from which commit this build was made, set by vite.config.ts (`define`), for About.
import { currentLang, t } from '../i18n';

declare const __BUILD_DATE__: string;
declare const __BUILD_COMMIT__: string;

/** ISO date of the build (of the dev server's start under `tauri dev`). */
export const BUILD_DATE: string = __BUILD_DATE__;
/** Short commit hash, `-dirty` when uncommitted changes went in; empty outside a git checkout. */
export const BUILD_COMMIT: string = __BUILD_COMMIT__;

const MARK = '\u0000';

/**
 * "Built 27 Nov 2026, 14:05 · commit 671fa01", in the interface language, split around the commit hash so it can be
 * shown as a button: [text before, commit, text after]. The commit is '' when unknown.
 */
export function buildParts(date = BUILD_DATE, commit = BUILD_COMMIT, lang = currentLang()): [string, string, string] {
  const when = new Date(date);
  const d = Number.isNaN(when.getTime()) ? '' : new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(when);
  if (!commit) return [d ? t('Built {date}', { date: d }) : '', '', ''];
  const text = d ? t('Built {date} · commit {commit}', { date: d, commit: MARK }) : t('Commit {commit}', { commit: MARK });
  const [before, after = ''] = text.split(MARK);
  return [before, commit, after];
}

/** The same line as plain text. */
export function buildLabel(date = BUILD_DATE, commit = BUILD_COMMIT, lang = currentLang()): string {
  return buildParts(date, commit, lang).join('');
}
