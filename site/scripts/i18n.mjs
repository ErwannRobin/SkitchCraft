// Writes the pages in every language: public/<code>/index.html from public/index.html (the English page) and
// public/locales/<code>.js, public/<code>/privacy.html, feedback.html and linux.html from public/privacy.html, feedback.html and
// linux.html (and cloud.html, cloud/pricing.html, terms.html, assets.html likewise), public/<code>/404.html from
// public/404.html (the page not found), and public/sitemap.xml. Run by `npm run i18n`, and before `npm run dev` and `npm run deploy`. The copies are
// git-ignored.
//
// What gets translated in the HTML:
// - the inner HTML of every element marked `data-i18n` (the key is that HTML, with its white space collapsed);
// - the attributes alt, aria-label, title, placeholder, data-alt and data-cap, and the content of the description,
//   og: and twitter: texts;
// - on the home page, the og:locale tags and the texts of the structured data (JSON-LD), which repeat the page's, and the
//   link preview's picture and video: public/img/og-<code>.jpg, made from og/card.html (npm run og-image), and
//   public/img/og-<code>.mp4, made from og/video.html (npm run og-video), whose texts are keys too.
// Any other text with a letter in it is an error, unless it is in KEEP: a new string cannot go out untranslated.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGUAGES, RTL } from '../public/locales/index.js';

export const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
/** The link preview's source (og/card.html): its texts are keys of the locale files. */
export const CARD = fileURLToPath(new URL('../og/card.html', import.meta.url));
/** The animated link preview's source (og/video.html), likewise. */
export const VIDEO = fileURLToPath(new URL('../og/video.html', import.meta.url));
const ORIGIN = 'https://skitchcraft.com';
/** The pages that exist in every language; the English source of each is public/<name>.html. */
export const PAGES = ['index', 'privacy', 'feedback', 'linux', 'cloud', 'cloud/pricing', 'terms', 'assets', 'compare', 'changelog', 'faq', '404'];
/** Kept out of search engines (noindex) and of the sitemap; the header links to the Cloud pages for a signed-in admin only. */
export const UNLISTED = ['404', 'cloud', 'cloud/pricing'];
/** The pages listed in the sitemap in every language. */
export const INDEXED = PAGES.filter((name) => !UNLISTED.includes(name));
const ATTRS = new Set(['alt', 'aria-label', 'title', 'placeholder', 'data-alt', 'data-cap']);
const META = new Set(['description', 'og:title', 'og:description', 'og:image:alt', 'twitter:title', 'twitter:description', 'twitter:image:alt']);
/** Text that stays as it is in every language: names, keys of the keyboard, sample data and the hidden honeypot. */
const KEEP = new Set([
  'SkitchCraft', 'SkitchCraft Cloud', 'Cloud', 'Skitch', 'CleanShot X', 'Shottr', 'Flameshot', 'ShareX', 'macOS', 'Windows', 'Linux', '© 2026 SkitchCraft',
  'skitchcraft.com', 'BuiltByIndies', '⌘', 'K', 'Dashboard', 'lumen-production', 'sk_live_9fK2mQ7xTr4bZ1', 'Website', ...LANGUAGES.map((l) => l.name),
  'x86_64', 'ARM64', 'curl -fsSL https://skitchcraft.com/install.sh | sh',
  // The plan names (as the service lists them) and the sample addresses of the Cloud page.
  'Pro', 'Studio', 'skitchcraft.com/s/k7Qm2xTa4b', 'https://skitchcraft.com/s/k7Qm2xTa4b', 'https://skitchcraft.com/s/k7Qm2xTa4b.png',
  'curl -H "Accept: text/markdown" https://skitchcraft.com/s/k7Qm2xTa4b',
]);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const LETTER = /\p{L}/u;

export const normalize = (s) => s.replace(/\s+/g, ' ').trim();
const attrPattern = /([^\s=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g;

function attributes(raw) {
  const out = [];
  for (const m of raw.matchAll(attrPattern)) out.push({ name: m[1].toLowerCase(), value: m[2]?.replace(/^["']|["']$/g, ''), index: m.index, length: m[0].length, quoted: m[2] });
  return out;
}

/**
 * Reads the English page: its keys, and the places to change for a language.
 * Throws when a text is neither marked nor in KEEP.
 */
export function parsePage(html) {
  const token = /<!--[\s\S]*?-->|<![^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+/g;
  const edits = []; // { start, end, key } for texts, { start, end, tag } for tags with translated attributes
  const keys = new Set(), stray = [];
  const stack = []; // { name, marked, innerStart }
  let marked = 0, raw = 0;
  for (const m of html.matchAll(token)) {
    const [whole, close, tagName, rest] = m;
    if (whole.startsWith('<!')) continue;
    if (!tagName) {
      const text = normalize(whole.replace(/&nbsp;/g, ' '));
      if (!marked && !raw && LETTER.test(text) && !KEEP.has(text)) stray.push(text);
      continue;
    }
    const name = tagName.toLowerCase();
    if (close) {
      let i = stack.length - 1;
      while (i >= 0 && stack[i].name !== name) i--;
      if (i < 0) throw new Error(`</${name}> closes nothing (at ${m.index})`);
      for (const open of stack.splice(i)) {
        if (open.marked) {
          marked--;
          const key = normalize(html.slice(open.innerStart, m.index));
          if (!LETTER.test(key)) throw new Error(`data-i18n on an element with no text (at ${open.innerStart})`);
          keys.add(key);
          edits.push({ start: open.innerStart, end: m.index, key });
        }
        if (open.name === 'script' || open.name === 'style') raw--;
      }
      continue;
    }
    const attrs = attributes(rest);
    const has = (n) => attrs.find((a) => a.name === n);
    const texts = attrs.filter((a) => a.value && LETTER.test(a.value) && !KEEP.has(a.value)
      && (ATTRS.has(a.name) || (a.name === 'content' && name === 'meta' && META.has(has('name')?.value ?? has('property')?.value))));
    if (texts.length) {
      if (marked) throw new Error(`translated attribute inside a data-i18n element (at ${m.index}); put the text in the key`);
      const tagStart = m.index + 1 + tagName.length;
      for (const a of texts) {
        keys.add(normalize(a.value));
        edits.push({ start: tagStart + a.index, end: tagStart + a.index + a.length, attr: a.name, key: normalize(a.value) });
      }
    }
    const selfClosing = /\/\s*$/.test(rest);
    if (VOID.has(name) || selfClosing) continue;
    const isMarked = !!has('data-i18n');
    stack.push({ name, marked: isMarked, innerStart: m.index + whole.length });
    if (isMarked) marked++;
    if (name === 'script' || name === 'style') raw++;
  }
  if (stack.length) throw new Error(`<${stack.at(-1).name}> is never closed`);
  if (stray.length) throw new Error(`text without data-i18n:\n  ${[...new Set(stray)].join('\n  ')}`);
  edits.sort((a, b) => a.start - b.start);
  return { keys: [...keys], edits };
}

/** The address of the link preview's picture in `code`. */
export const ogImage = (code) => `${ORIGIN}/img/${code === 'en' ? 'og' : `og-${code}`}.jpg`;
/** The address of the animated link preview in `code`. */
export const ogVideo = (code) => ogImage(code).replace(/jpg$/, 'mp4');

const escAttr = (s) => s.replace(/&(?![#\w]+;)/g, '&amp;').replace(/"/g, '&quot;');

/** The og:locale tags of the page in `code`: its own locale, then every other language's as an alternate. */
export const ogLocales = (code) => LANGUAGES.map((l) => l.code === code ? `<meta property="og:locale" content="${l.og}">\n` : '')
  .concat(LANGUAGES.filter((l) => l.code !== code).map((l) => `<meta property="og:locale:alternate" content="${l.og}">\n`)).join('');

const LD_JSON = /(<script type="application\/ld\+json">\n)([\s\S]*?)(\n<\/script>)/;

/** The page's structured data (JSON-LD), parsed. */
export const structuredData = (html) => JSON.parse(html.match(LD_JSON)[2]);

const plain = (s) => normalize(s.replace(/<[^>]+>/g, ''));

/**
 * The structured data in `code`: the app's description and the questions and answers translated (they are keys of the
 * page, as its meta description and its FAQ section show them), and the language and address of the page.
 */
function translateData(data, code, dict, url, keys) {
  // A text shown with links or emphasis is a key with its markup; the structured data holds it without.
  const marked = new Map(keys.map((k) => [plain(k), k]));
  const tr = (text) => {
    const s = text in dict ? text : marked.get(text) ?? text;
    if (!(s in dict)) throw new Error(`${code}: no translation for the structured data text\n  ${s}`);
    return s === text ? dict[s] : plain(dict[s]);
  };
  for (const node of data['@graph']) {
    if (node['@type'] === 'BreadcrumbList') {
      for (const item of node.itemListElement) {
        if (item.name !== 'SkitchCraft') item.name = tr(`${item.name} · SkitchCraft`).split(' · ')[0]; // the page's title
        item.item = item.item.replace(`${ORIGIN}/`, `${ORIGIN}/${code}/`);
      }
    }
    if (node['@type'] === 'SoftwareApplication') node.description = tr(node.description);
    if (node['@type'] === 'FAQPage') {
      node.url = url;
      node.inLanguage = code;
      for (const q of node.mainEntity) {
        q.name = tr(q.name);
        q.acceptedAnswer.text = tr(q.acceptedAnswer.text);
      }
    }
  }
  // `<` is escaped so that no text can close the script element.
  return JSON.stringify(data, null, 2).replace(/</g, '\\u003c');
}

/** The page `name` (one of PAGES) in `code`, from the English page and its translations. Throws when a key has no translation. */
export function renderPage(html, page, code, dict, name = 'index') {
  const missing = page.keys.filter((k) => !(k in dict));
  if (missing.length) throw new Error(`${code}: no translation for\n  ${missing.join('\n  ')}`);
  let out = '', at = 0;
  for (const e of page.edits) {
    out += html.slice(at, e.start) + (e.attr ? `${e.attr}="${escAttr(dict[e.key])}"` : dict[e.key]);
    at = e.end;
  }
  out += html.slice(at);
  const url = `${ORIGIN}/${code}/${name === 'index' ? '' : name}`;
  const swap = (from, to) => {
    if (!out.includes(from)) throw new Error(`${code}: ${name}.html has no ${from}`);
    out = out.replace(from, to);
  };
  swap('<html lang="en">', `<html lang="${code}"${RTL.has(code) ? ' dir="rtl"' : ''}>`);
  if (name !== 'index') {
    // The page not found has no address of its own (it answers any missing one), so no canonical link.
    if (name !== '404') swap(`<link rel="canonical" href="${ORIGIN}/${name}">`, `<link rel="canonical" href="${url}">`);
    // Links stay in the language: the header's brand and section links and the way back lead to the home page in `code`.
    out = out.replaceAll('href="/"', `href="/${code}/"`).replaceAll('href="/#', `href="/${code}/#`);
    if (out.includes('property="og:url"')) swap(`<meta property="og:url" content="${ORIGIN}/${name}">`, `<meta property="og:url" content="${url}">`);
    out = out.replace(LD_JSON, (all, open, json, close) => open + translateData(JSON.parse(json), code, dict, url, page.keys) + close);
    swap('<script type="module" src="/legal.js">', `<link rel="modulepreload" href="/locales/${code}.js">\n<script type="module" src="/legal.js">`);
  } else {
    swap(`<link rel="canonical" href="${ORIGIN}/">`, `<link rel="canonical" href="${url}">`);
    swap(`<meta property="og:url" content="${ORIGIN}/">`, `<meta property="og:url" content="${url}">`);
    swap(ogLocales('en'), ogLocales(code));
    for (const tag of ['property="og:image"', 'name="twitter:image"']) swap(`<meta ${tag} content="${ORIGIN}/img/og.jpg">`, `<meta ${tag} content="${ogImage(code)}">`);
    for (const tag of ['og:video', 'og:video:secure_url']) swap(`<meta property="${tag}" content="${ogVideo('en')}">`, `<meta property="${tag}" content="${ogVideo(code)}">`);
    const ld = out.match(LD_JSON);
    if (!ld) throw new Error(`${code}: ${name}.html has no structured data`);
    out = out.replace(LD_JSON, () => ld[1] + translateData(JSON.parse(ld[2]), code, dict, url, page.keys) + ld[3]);
    swap('href="/privacy"', `href="/${code}/privacy"`);
    swap('<script type="module" src="/app.js">', `<link rel="modulepreload" href="/locales/${code}.js">\n<script type="module" src="/app.js">`);
  }
  // The other pages, in the language (swap above checked the home page has them).
  out = out.replaceAll('href="/privacy"', `href="/${code}/privacy"`).replaceAll('href="/feedback"', `href="/${code}/feedback"`)
    .replaceAll('href="/linux"', `href="/${code}/linux"`).replaceAll('href="/linux?', `href="/${code}/linux?`)
    .replaceAll('href="/cloud"', `href="/${code}/cloud"`).replaceAll('href="/cloud#', `href="/${code}/cloud#`)
    .replaceAll('href="/cloud/pricing"', `href="/${code}/cloud/pricing"`).replaceAll('href="/terms"', `href="/${code}/terms"`)
    .replaceAll('href="/assets"', `href="/${code}/assets"`)
    .replace(/href="\/(compare|changelog|faq)(?=["#?])/g, `href="/${code}/$1`);
  swap('<label class="lang-pick" data-code="en">', `<label class="lang-pick" data-code="${code}">`);
  swap('<option value="en" lang="en" selected>', '<option value="en" lang="en">');
  swap(`<option value="${code}" lang="${code}">`, `<option value="${code}" lang="${code}" selected>`);
  return out;
}

/** The keys of the page's scripts: the literal texts of t('…') calls (tr in demo.js) and of key('…'). */
export async function scriptKeys() {
  const keys = new Set();
  for (const file of (await readdir(PUBLIC)).filter((f) => f.endsWith('.js')).sort()) {
    const src = (await readFile(`${PUBLIC}${file}`, 'utf8')).split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).join('\n');
    for (const m of src.matchAll(/\b(?:t|tr|key)\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(m[1].replace(/\\(.)/g, '$1'));
  }
  return [...keys];
}

/** Every key, pages and scripts: what each locale file must hold. */
export async function allKeys() {
  const keys = new Set(await scriptKeys());
  for (const file of [...PAGES.map((name) => `${PUBLIC}${name}.html`), CARD, VIDEO]) for (const key of parsePage(await readFile(file, 'utf8')).keys) keys.add(key);
  return [...keys];
}

export async function loadLocale(code) {
  return (await import(new URL(`../public/locales/${code}.js`, import.meta.url))).default;
}

/**
 * The sitemap: every language's page, each listing all of them as alternates (as the pages' hreflang links do), so
 * that search engines which ignore hreflang (Bing, Baidu) still find every language. The header picker is a select,
 * which crawlers do not follow. The home page comes first, then the other pages in the order of INDEXED.
 */
export function sitemap() {
  const entries = INDEXED.map((name) => {
    const tail = name === 'index' ? '' : name;
    const href = (code) => `${ORIGIN}/${code === 'en' ? '' : `${code}/`}${tail}`;
    const alternates = [...LANGUAGES.map((l) => [l.code, href(l.code)]), ['x-default', href('en')]]
      .map(([lang, url]) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${url}"/>`).join('\n');
    return LANGUAGES.map((l) => `  <url>\n    <loc>${href(l.code)}</loc>\n${alternates}\n  </url>`).join('\n');
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries}
</urlset>
`;
}

/** Writes the translated pages (all of them by default) and the sitemap; returns the codes written. */
export async function build(only = []) {
  const codes = LANGUAGES.map((l) => l.code).filter((c) => c !== 'en' && (!only.length || only.includes(c)));
  for (const name of PAGES) {
    const html = await readFile(`${PUBLIC}${name}.html`, 'utf8');
    const page = parsePage(html);
    for (const code of codes) {
      const out = renderPage(html, page, code, await loadLocale(code), name);
      const file = `${PUBLIC}${code}/${name}.html`;
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, out);
    }
  }
  await writeFile(`${PUBLIC}sitemap.xml`, sitemap());
  return codes;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  build(process.argv.slice(2)).then((codes) => console.log(`Wrote the page in ${codes.length} languages.`), (error) => { console.error(error.message); process.exit(1); });
}
