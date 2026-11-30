// Interface language. English strings are the keys: t('Open image…') returns the translation for the current language,
// or the English text when a translation is missing. The language follows the system unless one is picked in Settings.
import { useEffect, useState } from 'react';

/** The 20 interface languages, by native name. */
export const LANGUAGES: { code: string; name: string }[] = [
  { code: 'en', name: 'English' }, { code: 'zh', name: '中文（简体）' }, { code: 'es', name: 'Español' }, { code: 'hi', name: 'हिन्दी' },
  { code: 'ar', name: 'العربية' }, { code: 'pt', name: 'Português' }, { code: 'bn', name: 'বাংলা' }, { code: 'ru', name: 'Русский' },
  { code: 'ja', name: '日本語' }, { code: 'de', name: 'Deutsch' }, { code: 'fr', name: 'Français' }, { code: 'ko', name: '한국어' },
  { code: 'it', name: 'Italiano' }, { code: 'tr', name: 'Türkçe' }, { code: 'vi', name: 'Tiếng Việt' }, { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'pl', name: 'Polski' }, { code: 'nl', name: 'Nederlands' }, { code: 'th', name: 'ไทย' }, { code: 'uk', name: 'Українська' },
];

const KEY = 'sc.lang';
const EVENT = 'sc-lang';
let dict: Record<string, string> = {};
let current = 'en';

/** 'system' or a language code. */
export function langPref(): string {
  try { const v = localStorage.getItem(KEY); if (v && (v === 'system' || LANGUAGES.some((l) => l.code === v))) return v; } catch { /* storage off */ }
  return 'system';
}

/** The language to use for a preference: the first system language we have, else English. */
export function resolveLang(pref = langPref()): string {
  if (pref !== 'system') return pref;
  const wanted = typeof navigator === 'undefined' ? [] : (navigator.languages?.length ? navigator.languages : [navigator.language]);
  for (const w of wanted) {
    const base = (w || '').toLowerCase().split(/[-_]/)[0];
    if (LANGUAGES.some((l) => l.code === base)) return base;
  }
  return 'en';
}

export function currentLang(): string { return current; }

/** Loads the current preference (call once at start-up, before the first render). */
// Each language is its own file, loaded when it is used: a window does not load the 19 others (they weigh about 1 MB).
const loaders = import.meta.glob<{ default: Record<string, string> }>('./locales/[a-z][a-z].ts');
const loaded: Record<string, Record<string, string>> = {};

/** Loads the strings of `code` (default: the language to use now). Call before `applyLang`. */
export async function loadLang(code = resolveLang()): Promise<void> {
  const load = loaders[`./locales/${code}.ts`];
  if (load && !loaded[code]) loaded[code] = (await load()).default;
}

/** Uses the current preference (its strings must be loaded, see `loadLang`; else English). */
export function applyLang(): string {
  current = resolveLang();
  dict = loaded[current] ?? {};
  if (typeof document !== 'undefined') document.documentElement.lang = current;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENT, { detail: current }));
  return current;
}

export function setLangPref(p: string): void {
  try { localStorage.setItem(KEY, p); } catch { /* storage off */ }
  void loadLang().catch(() => {}).then(applyLang);
}

/** Translates `s`; `{name}` placeholders are filled from `vars`. */
export function t(s: string, vars?: Record<string, string | number>): string {
  let out = dict[s] ?? s;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

/** Re-renders the calling component when the language changes; returns the language code. */
export function useLang(): string {
  const [lang, setLang] = useState(current);
  useEffect(() => {
    const h = (e: Event) => setLang((e as CustomEvent<string>).detail);
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
  }, []);
  return lang;
}
