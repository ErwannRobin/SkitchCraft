// Runs before the first paint (a plain blocking script: the CSP forbids inline ones): light or dark, as the visitor
// chose, else as their system asks.
(() => {
  let theme = null;
  try { theme = localStorage.getItem('sc-theme'); } catch { /* storage can be blocked */ }
  if (theme !== 'light' && theme !== 'dark') theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
})();
