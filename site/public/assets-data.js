// Everything the assets page (assets.html) lists. To add an asset, add a line to its group (or a new group, with a
// matching <section> in assets.html): the page, its filter and the download buttons follow. Titles go through key(), so
// they are translated like the page's texts (add them to every file of locales/).
//
// group: { id, title, dir, items }
//   id     the anchor of the group (#screenshots), and the id of its <section> in assets.html
//   title  the heading
//   dir    where the files are (a folder of public/)
// item: { file, title, theme?, lang? }
//   file   the file name inside `dir`; the size (in pixels) is read from the picture itself
//   theme  'light' or 'dark' when the picture shows the app in that theme. Without it (an icon), the picture is
//          listed whatever the filter is.
//   lang   the code of the language shown in the app (a code of locales/index.js), for the language filter; without
//          it (an icon), the picture is listed whatever the filter is. The filter offers the languages listed here.
//
// public/img/icons/ holds copies of app/src/assets/*.png (src/assets.test.js checks that they are the same files).
import { key } from './i18n.js';

export const GROUPS = [
  {
    id: 'screenshots',
    title: key('Screenshots'),
    dir: '/img/screenshots/',
    items: [
      { file: 'Home-en-dark.png', title: key('Home'), theme: 'dark', lang: 'en' },
      { file: 'Folder-en-dark.png', title: key('Folder'), theme: 'dark', lang: 'en' },
      { file: 'Advanced-background-removal-en-light.png', title: key('Background removal'), theme: 'light', lang: 'en' },
      { file: 'Advanced-background-removal-en-dark.png', title: key('Background removal'), theme: 'dark', lang: 'en' },
      { file: 'Stamps-en-light.png', title: key('Stamps'), theme: 'light', lang: 'en' },
      { file: 'PDF-edition-en-dark.png', title: key('PDF editing'), theme: 'dark', lang: 'en' },
      { file: 'Compare-en-dark.png', title: key('Compare'), theme: 'dark', lang: 'en' },
    ],
  },
  {
    id: 'icons',
    title: key('App icons'),
    dir: '/img/icons/',
    items: [
      { file: 'app-icon-square-2048.png', title: key('Square icon') },
      { file: 'app-icon-square-1024.png', title: key('Square icon') },
      { file: 'app-icon.png', title: key('Rounded icon') },
    ],
  },
];

export const THEMES = ['all', 'light', 'dark'];

/** The languages of the listed pictures, in the order they first appear. */
export const languages = () => [...new Set(GROUPS.flatMap((g) => g.items.map((i) => i.lang)).filter(Boolean))];

/**
 * Whether an item shows under the filters ({ theme, lang }, each 'all' or a value): a picture of the app in one theme
 * or language only under that one, the others (icons) always.
 */
export const matches = (item, { theme = 'all', lang = 'all' }) =>
  (theme === 'all' || !item.theme || item.theme === theme) && (lang === 'all' || !item.lang || item.lang === lang);

/** The filters the address asks for (?theme=light|dark, ?lang=<code>), else all. */
export function filtersParam(search) {
  const params = new URLSearchParams(search);
  const theme = params.get('theme'), lang = params.get('lang');
  return { theme: THEMES.includes(theme) ? theme : 'all', lang: languages().includes(lang) ? lang : 'all' };
}
