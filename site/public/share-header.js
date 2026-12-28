// The header of the share page and its error pages (src/share-public.js): the menu of small screens, the light and
// dark switch and the language list. The last two share their choices with the home page (sc-theme, sc-lang). Loaded in <head> without defer, so a kept
// theme is set before the first paint. Without script the header keeps its links, all in view.
(() => {
  const root = document.documentElement;
  const read = (key) => {
    try { return localStorage.getItem(key); } catch { return null; } // storage can be blocked
  };
  const keep = (key, value) => {
    try { localStorage.setItem(key, value); } catch { /* the choice lasts for this visit */ }
  };
  const theme = read('sc-theme');
  if (theme === 'dark' || theme === 'light') root.dataset.theme = theme;
  root.classList.add('sp-js');

  // The page is written by the server: another language is asked for with ?lang=.
  const inLanguage = (code) => {
    const url = new URL(location.href);
    url.searchParams.set('lang', code);
    return url.href;
  };
  const want = read('sc-lang');
  // Not on the report page: after a posted report, loading it again would lose the answer.
  if (want && want !== root.lang && !new URL(location.href).searchParams.has('lang') && !location.pathname.endsWith('/report')) {
    location.replace(inLanguage(want));
  }

  // The command palette, loaded at the first ⌘K (Ctrl+K elsewhere); from then on it listens by itself.
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const firstPalette = (e) => {
    if (!(mac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return;
    e.preventDefault();
    removeEventListener('keydown', firstPalette);
    import('/site-palette.js').then((m) => m.openPalette()).catch(() => addEventListener('keydown', firstPalette));
  };
  addEventListener('keydown', firstPalette);

  addEventListener('DOMContentLoaded', () => {
    const menu = document.querySelector('[data-menu]');
    menu?.addEventListener('click', () => {
      const open = menu.closest('header').toggleAttribute('data-menu-open');
      menu.setAttribute('aria-expanded', String(open));
    });
    const select = document.querySelector('[data-lang-pick]');
    select?.addEventListener('change', () => {
      keep('sc-lang', select.value);
      location.assign(inLanguage(select.value));
    });
    const button = document.querySelector('[data-theme-toggle]');
    const system = matchMedia('(prefers-color-scheme: dark)');
    const dark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : system.matches);
    const paint = () => button?.setAttribute('aria-checked', String(dark()));
    button?.addEventListener('click', () => {
      root.dataset.theme = dark() ? 'light' : 'dark';
      keep('sc-theme', root.dataset.theme);
      paint();
    });
    system.addEventListener('change', paint);
    paint();
  });
})();
