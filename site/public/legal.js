// The header of the privacy policy, the terms, the feedback page, the Linux downloads, the Cloud and pricing pages, the comparison, the changelog, the FAQ and the page not found, as on the home page: the hairline once the page has scrolled, the light/dark switch and
// the language list. The same choices are kept (sc-theme, sc-lang); see app.js for the home page's own copy.
import { LANG, t } from './i18n.js';
import './nav.js';
import './site-palette.js';
import { withOrigin } from './origin.js';

const $ = (sel) => document.querySelector(sel);

const top = $('header.top');
if (top) {
  const paint = () => top.toggleAttribute('data-stuck', scrollY > 4);
  addEventListener('scroll', paint, { passive: true });
  paint();
}

const themeButton = $('[data-theme-toggle]');
function paintTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  if (themeButton) {
    themeButton.setAttribute('aria-checked', String(dark));
    themeButton.title = dark ? t('Switch to light mode') : t('Switch to dark mode');
  }
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = dark ? '#2b2b2b' : '#ffffff';
}
function setTheme(theme, keep) {
  document.documentElement.dataset.theme = theme;
  if (keep) try { localStorage.setItem('sc-theme', theme); } catch { /* the choice lasts for this visit */ }
  paintTheme();
}
themeButton?.addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
  let kept = null;
  try { kept = localStorage.getItem('sc-theme'); } catch { /* follow the system */ }
  if (!kept) setTheme(e.matches ? 'dark' : 'light');
});
paintTheme();

// A pick is kept and leads to the same page in that language (the feedback page keeps its draft: feedback-page.js; the
// Linux downloads keep their ?src= and ?arch=); from the page not found, to the home page in that language.
const select = $('[data-lang-pick]');
select?.addEventListener('change', () => {
  try { localStorage.setItem('sc-lang', select.value); } catch { /* the home page then follows the browser */ }
  const { classList } = document.body;
  const name = ['feedback', 'linux', 'cloud', 'pricing', 'terms', 'assets', 'compare', 'changelog', 'faq'].find((n) => classList.contains(`${n}-page`)) ?? 'privacy';
  const page = classList.contains('lost-page') ? '' : `${name === 'pricing' ? 'cloud/pricing' : name}${location.search}${location.hash}`;
  location.href = withOrigin(`${select.value === 'en' ? '' : `/${select.value}`}/${page}`);
});
// Back to this page from the cache: show its own language again, not the one picked before leaving.
addEventListener('pageshow', () => { if (select) select.value = LANG; });
