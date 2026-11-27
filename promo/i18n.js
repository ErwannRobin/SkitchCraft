// t('English text') for the promo page: the promo's own texts (promo/locales/<code>.js), then the site's
// (site/public/locales, which also translate the app's window), then the English text itself.
import { LANG, t as siteT } from '/site/i18n.js';
import { fill } from './plan.js';

export { LANG };

let dict = {};
if (LANG !== 'en') {
  try { dict = (await import(`./locales/${LANG}.js`)).default; } catch { /* English then */ }
}

export function t(s, vars) {
  return s in dict ? fill(dict[s], vars) : siteT(s, vars);
}
