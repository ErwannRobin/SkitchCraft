// When and from which commit this build was made, set by vite.config.ts (`define`), for About.
import { currentLang, t } from '../i18n';

declare const __BUILD_DATE__: string;
declare const __BUILD_COMMIT__: string;

/** ISO date of the build (of the dev server's start under `tauri dev`). */
export const BUILD_DATE: string = __BUILD_DATE__;
/** Short commit hash, `-dirty` when uncommitted changes went in; empty outside a git checkout. */
export const BUILD_COMMIT: string = __BUILD_COMMIT__;

/** "Built 27 Nov 2026, 14:05 · commit 671fa01", in the interface language. */
export function buildLabel(date = BUILD_DATE, commit = BUILD_COMMIT, lang = currentLang()): string {
  const when = new Date(date);
  if (Number.isNaN(when.getTime())) return commit ? t('Commit {commit}', { commit }) : '';
  const d = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(when);
  return commit ? t('Built {date} · commit {commit}', { date: d, commit }) : t('Built {date}', { date: d });
}
