// The page's language is the one of its HTML (`<html lang>`), set by scripts/i18n.mjs for each translated copy.
// t('English text') returns the translation, or the English text when there is none; `{name}` placeholders are filled
// from `vars`, as in the app.
export const LANG = document.documentElement.lang || 'en';

let dict = {};
if (LANG !== 'en') {
  try { dict = (await import(`./locales/${LANG}.js`)).default; } catch { /* the page stays usable in English */ }
}

export function t(s, vars) {
  let out = dict[s] ?? s;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

/** Marks a text kept in English in the code (an id, a lookup name) that is translated later with t(s). */
export const key = (s) => s;
