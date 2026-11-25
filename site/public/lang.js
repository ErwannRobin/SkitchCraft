// The English page at / sends a first-time visitor to their own language when the page has it. A language picked in
// the header is kept (sc-lang) and wins. It runs before the first paint; the list is the one of locales/index.js.
(() => {
  const CODES = ['en', 'zh', 'es', 'hi', 'ar', 'pt', 'bn', 'ru', 'ja', 'de', 'fr', 'ko', 'it', 'tr', 'vi', 'id', 'pl', 'nl', 'th', 'uk'];
  if (location.pathname !== '/' && location.pathname !== '/index.html') return;
  let want = null;
  try { want = localStorage.getItem('sc-lang'); } catch { /* storage can be blocked */ }
  if (!CODES.includes(want)) {
    want = 'en';
    for (const l of navigator.languages?.length ? navigator.languages : [navigator.language]) {
      const base = (l || '').toLowerCase().split(/[-_]/)[0];
      if (CODES.includes(base)) { want = base; break; }
    }
  }
  if (want !== 'en') location.replace(`/${want}/${location.search}${location.hash}`);
})();
