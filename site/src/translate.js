// Server-side translations: the locale files of public/locales (keys are the English text), for pages and mails
// written by the Worker in the visitor's language.
import { LANGUAGES } from "../public/locales/index.js";

/** A translation function for a site language; `{name}` placeholders are filled from `vars`. */
export async function translator(code) {
  const lang = LANGUAGES.some((l) => l.code === code) ? code : "en";
  let dict = {};
  if (lang !== "en") {
    try {
      dict = (await import(`../public/locales/${lang}.js`)).default;
    } catch {
      dict = {};
    }
  }
  return (s, vars = {}) => Object.entries(vars).reduce((out, [k, v]) => out.split(`{${k}}`).join(String(v)), dict[s] ?? s);
}
