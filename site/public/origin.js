// Where a visitor came from (a search engine, ChatGPT, another site), handed on to the download links so that the admin
// page can count downloads by origin (src/downloads.js, public/admin/origins.js). Imported by nav.js, on every page.
//
// Nothing is stored: the origin is read from the address or the browser's referrer, kept in memory, and added as
// ?from= to a link of the site only while it is being clicked, so a copied link stays clean. The page that receives it
// takes it out of its address, so that sharing that address does not hand it on. lang.js, which sends a visitor to
// their language before this runs, adds the same ?from=.

/** A host or a tag as it is counted: lower case, no "www.", letters, digits, dots, `_` and `-`, at most 64. */
export function cleanOrigin(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9._-]/g, '').replace(/^www\./, '').slice(0, 64);
}

/** The origin of a visit: ?from= (another page of the site), utm_source or ref (the link followed), else the other site that led here; or "". */
export function originOf(search, referrer, host) {
  const params = new URLSearchParams(search);
  for (const name of ['from', 'utm_source', 'ref']) {
    const value = cleanOrigin(params.get(name));
    if (value) return value;
  }
  try {
    const from = cleanOrigin(new URL(referrer).hostname);
    return from === cleanOrigin(host) ? '' : from;
  } catch {
    return ''; // no referrer
  }
}

/** The pages that take ?from= out of their address again (they import nav.js), and the downloads. */
const CARRIES = /^\/download\/|^(?:\/[a-z]{2})?\/(?:privacy|feedback|linux|cloud\/pricing|cloud|terms|assets|compare|changelog|faq)?$/;

/** `href` with the origin added, when it leads to a page or a download of this site; else unchanged. */
export function addOrigin(href, origin, base) {
  const url = new URL(href, base);
  if (!origin || url.origin !== new URL(base).origin || !CARRIES.test(url.pathname)) return href;
  url.searchParams.set('from', origin);
  return url.pathname + url.search + url.hash;
}

const inPage = typeof document !== 'undefined';
const origin = inPage ? originOf(location.search, document.referrer, location.hostname) : '';

/** An address of this site to open from a script, with the origin of this visit. */
export const withOrigin = (href) => addOrigin(href, origin, location.href);

if (inPage) {
  const url = new URL(location.href);
  if (url.searchParams.has('from')) {
    url.searchParams.delete('from');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }
  const carry = (event) => {
    const link = event.target.closest?.('a[href]');
    if (!link) return;
    const href = link.getAttribute('href');
    if (href.startsWith('#')) return;
    const carried = withOrigin(href);
    if (carried === href) return;
    link.setAttribute('href', carried);
    setTimeout(() => link.setAttribute('href', href)); // once the browser has followed it
  };
  document.addEventListener('click', carry, true);
  document.addEventListener('auxclick', (event) => { if (event.button === 1) carry(event); }, true);
}
