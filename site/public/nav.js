// The header's page links, on every page (imported by app.js and legal.js): the menu button of narrow screens, and the
// mark on the link of the page being read. It also loads origin.js, which hands the visitor's origin to the downloads.
import './origin.js';

const top = document.querySelector('header.top');
const button = top?.querySelector('[data-menu]');
const nav = top?.querySelector('.top-nav');

if (button && nav) {
  const set = (open) => {
    top.toggleAttribute('data-menu-open', open);
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', () => set(!top.hasAttribute('data-menu-open')));
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  document.addEventListener('click', (e) => { if (!top.contains(e.target)) set(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !top.hasAttribute('data-menu-open')) return;
    set(false);
    button.focus();
  });
}

for (const link of nav?.querySelectorAll('a') ?? []) {
  const { pathname, hash } = new URL(link.href);
  if (!hash && pathname === location.pathname.replace(/\.html$/, '')) link.setAttribute('aria-current', 'page');
}
