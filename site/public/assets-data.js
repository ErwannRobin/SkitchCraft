// Everything the assets page (assets.html) lists. To add an asset, add a line to its group (or a new group, with a
// matching <section> in assets.html): the page, its filter and the download buttons follow. Titles go through key(), so
// they are translated like the page's texts (add them to every file of locales/).
//
// group: { id, title, dir, items }
//   id     the anchor of the group (#screenshots), and the id of its <section> in assets.html
//   title  the heading
//   dir    where the files are (a folder of public/)
// item: { file, title, theme? }
//   file   the file name inside `dir`; the size (in pixels) is read from the picture itself
//   theme  'light' or 'dark' when the picture shows the app in that theme. Without it (an icon), the picture is
//          listed whatever the filter is.
//
// public/img/icons/ holds copies of app/src/assets/*.png (src/assets.test.js checks that they are the same files).
import { key } from './i18n.js';

export const GROUPS = [
  {
    id: 'screenshots',
    title: key('Screenshots'),
    dir: '/img/screenshots/',
    items: [
      { file: 'Home-en-dark.png', title: key('Home'), theme: 'dark' },
      { file: 'Folder-en-dark.png', title: key('Folder'), theme: 'dark' },
      { file: 'Advanced-background-removal-en-light.png', title: key('Background removal'), theme: 'light' },
      { file: 'Advanced-background-removal-en-dark.png', title: key('Background removal'), theme: 'dark' },
      { file: 'Stamps-en-light.png', title: key('Stamps'), theme: 'light' },
      { file: 'PDF-edition-en-dark.png', title: key('PDF editing'), theme: 'dark' },
      { file: 'Compare-en-dark.png', title: key('Compare'), theme: 'dark' },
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

/** Whether an item shows under the theme filter: a picture of the app in one theme only under that theme, the others always. */
export const matches = (item, theme) => theme === 'all' || !item.theme || item.theme === theme;

/** The filter the address asks for (?theme=light|dark), else all. */
export function themeParam(search) {
  const value = new URLSearchParams(search).get('theme');
  return THEMES.includes(value) ? value : 'all';
}
