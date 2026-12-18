// The assets page (assets.html): draws the groups of assets-data.js, with a light/dark filter (?theme=) and a
// download button for each file. The size of each picture is read from the picture once it has loaded.
import { t } from './i18n.js';
import { GROUPS, matches, themeParam } from './assets-data.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function card(group, item) {
  const url = group.dir + item.file;
  const title = t(item.title);
  const el = document.createElement('figure');
  el.className = 'as-card';
  el.item = item;
  const frame = document.createElement('a');
  frame.className = 'as-frame';
  frame.href = url;
  frame.target = '_blank';
  frame.rel = 'noopener';
  const img = document.createElement('img');
  img.alt = title;
  img.loading = 'lazy';
  img.decoding = 'async';
  frame.append(img);
  const caption = document.createElement('figcaption');
  const name = document.createElement('strong');
  name.textContent = title;
  const meta = document.createElement('span');
  meta.className = 'as-meta';
  const size = () => {
    if (!img.naturalWidth) return;
    const theme = item.theme && (item.theme === 'dark' ? t('Dark') : t('Light'));
    meta.textContent = [theme, `${img.naturalWidth} × ${img.naturalHeight}`].filter(Boolean).join(' · ');
  };
  img.addEventListener('load', size);
  img.src = url;
  if (img.complete) size();
  const get = document.createElement('a');
  get.className = 'btn btn-ink as-get';
  get.href = url;
  get.download = item.file;
  get.textContent = t('Download');
  caption.append(name, meta);
  el.append(frame, caption, get);
  return el;
}

function filter(theme) {
  for (const button of $$('[data-theme-filter]')) button.setAttribute('aria-checked', String(button.dataset.themeFilter === theme));
  for (const group of GROUPS) {
    const section = $(`#${group.id}`);
    let shown = 0;
    for (const el of $$('.as-card', section)) {
      const show = matches(el.item, theme);
      el.hidden = !show;
      if (show) shown++;
    }
    section.hidden = shown === 0;
  }
  const url = new URL(location.href);
  if (theme === 'all') url.searchParams.delete('theme'); else url.searchParams.set('theme', theme);
  history.replaceState(null, '', url);
}

for (const group of GROUPS) {
  const section = $(`#${group.id}`);
  $('.as-grid', section).append(...group.items.map((item) => card(group, item)));
}
for (const button of $$('[data-theme-filter]')) button.addEventListener('click', () => filter(button.dataset.themeFilter));
filter(themeParam(location.search));
