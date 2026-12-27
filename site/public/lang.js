// An English page (/, /privacy, /feedback, /linux, /cloud, /cloud/pricing, /terms, /assets, /compare,
// /changelog, /faq) sends a visitor to the same page in their own language when
// the site has it. A language picked in the header is kept (sc-lang) and wins, English included. It runs before the
// first paint; the list is the one of locales/index.js. The page not found answers any address, so it says what it is
// (data-lost on its script): /nothing leads to /fr/nothing, where Cloudflare serves /fr/404.html.
(() => {
  const CODES = ['en', 'zh', 'es', 'hi', 'ar', 'pt', 'bn', 'ru', 'ja', 'de', 'fr', 'ko', 'it', 'tr', 'vi', 'id', 'pl', 'nl', 'th', 'uk'];
  const lost = document.currentScript?.hasAttribute('data-lost');
  const m = location.pathname.match(/^\/(?:(index|privacy|feedback|linux|cloud\/pricing|cloud|terms|assets|compare|changelog|faq)(?:\.html)?)?$/);
  // An address already in a language (/fr/nothing) stays in it, as /fr/ does.
  if (lost ? CODES.includes(location.pathname.split('/')[1]) : !m) return;
  const page = lost ? location.pathname.slice(1) : !m[1] || m[1] === 'index' ? '' : m[1];
  let want = null;
  try { want = localStorage.getItem('sc-lang'); } catch { /* storage can be blocked */ }
  if (!CODES.includes(want)) {
    want = 'en';
    for (const l of navigator.languages?.length ? navigator.languages : [navigator.language]) {
      const base = (l || '').toLowerCase().split(/[-_]/)[0];
      if (CODES.includes(base)) { want = base; break; }
    }
  }
  if (want === 'en') return;
  // The next page would see this one as its referrer: the site that led here goes along as ?from= (origin.js).
  let search = location.search;
  try {
    const from = new URL(document.referrer).hostname;
    if (from && from !== location.hostname && !/[?&](from|utm_source|ref)=/.test(search)) search += `${search ? '&' : '?'}from=${encodeURIComponent(from)}`;
  } catch { /* no referrer */ }
  location.replace(`/${want}/${page}${search}${location.hash}`);
})();
