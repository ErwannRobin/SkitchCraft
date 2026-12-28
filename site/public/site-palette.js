// The command palette of every page but the home page (which has its own commands, app.js): legal.js mounts it, and the
// share pages load it at the first ⌘K (share-header.js).
import { LANG, t } from './i18n.js';
import { withOrigin } from './origin.js';
import { mountPalette, openLangPicker } from './palette.js';

const go = (path) => () => { location.href = withOrigin(`${LANG === 'en' ? '/' : `/${LANG}/`}${path}`); };

export const openPalette = mountPalette([
  [t('Download SkitchCraft'), t('Download'), go('#download')],
  [t('Go to the home page'), '', go('')],
  [t('Switch between light and dark'), t('Theme'), () => document.querySelector('[data-theme-toggle]')?.click()],
  [t('See what changed since Skitch'), t('Changes'), go('compare#changes')],
  [t('Compare with other apps'), t('Compare'), go('compare#compare-apps')],
  [t('Changelog'), '', go('changelog')],
  [t('Questions and answers'), t('FAQ'), go('faq')],
  [t('Send feedback'), '', go('feedback')],
  [t('SkitchCraft for Linux'), t('Download'), go('linux')],
  [t('SkitchCraft assets'), '', go('assets')],
  [t('Privacy policy'), '', go('privacy')],
  [t('Record the screen'), t('Capture'), go('#capture')],
  [t('Try the redact tools'), t('Annotate'), go('#annotate')],
  [t('Fix a typo in a PDF'), t('Annotate'), go('#pdf')],
  [t('Drag a picture into a chat'), t('Share'), go('#share')],
  [t('Look at the interface'), t('Interface'), go('#tour')],
  [t('Change the language'), t('Language'), openLangPicker],
]);
