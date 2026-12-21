// Runs before the first paint (a plain blocking script: the CSP forbids inline ones): light or dark, as the visitor
// chose, else as their system asks. Also marks the page for a signed-in admin.
(() => {
  let theme = null;
  try { theme = localStorage.getItem('sc-theme'); } catch { /* storage can be blocked */ }
  if (theme !== 'light' && theme !== 'dark') theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  // Someone signed in to /admin (src/admin.js sets the hint) also sees the links to the pages not announced yet. It
  // opens nothing: those pages are public, only not linked.
  if (/(?:^|;\s*)sc-admin=1(?:;|$)/.test(document.cookie)) document.documentElement.dataset.admin = '';
})();
