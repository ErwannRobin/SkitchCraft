// The page's languages: every locale file holds every key, with the same placeholders and markup, and every page
// can be written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, stat } from 'node:fs/promises';
import { allKeys, CARD, INDEXED, loadLocale, normalize, ogImage, ogLocales, ogVideo, parsePage, PUBLIC, renderPage, sitemap, structuredData, VIDEO } from '../scripts/i18n.mjs';
import { LANGUAGES, RTL } from '../public/locales/index.js';

const html = await readFile(`${PUBLIC}index.html`, 'utf8');
const keys = await allKeys();
const codes = LANGUAGES.map((l) => l.code).filter((c) => c !== 'en');
const placeholders = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join(' ');
const markup = (s) => (s.match(/<[^>]+>/g) ?? []).sort().join(' ');

const privacy = await readFile(`${PUBLIC}privacy.html`, 'utf8');
const lost = await readFile(`${PUBLIC}404.html`, 'utf8');
const feedback = await readFile(`${PUBLIC}feedback.html`, 'utf8');
const linux = await readFile(`${PUBLIC}linux.html`, 'utf8');
const cloud = await readFile(`${PUBLIC}cloud.html`, 'utf8');
const assets = await readFile(`${PUBLIC}assets.html`, 'utf8');
const pricing = await readFile(`${PUBLIC}cloud/pricing.html`, 'utf8');
const terms = await readFile(`${PUBLIC}terms.html`, 'utf8');
const video = await readFile(VIDEO, 'utf8');

test('the pages have no text outside data-i18n', () => {
  assert.doesNotThrow(() => parsePage(html));
  assert.doesNotThrow(() => parsePage(privacy));
  assert.doesNotThrow(() => parsePage(lost));
  assert.doesNotThrow(() => parsePage(feedback));
  assert.doesNotThrow(() => parsePage(linux));
  assert.doesNotThrow(() => parsePage(cloud));
  assert.doesNotThrow(() => parsePage(assets));
  assert.doesNotThrow(() => parsePage(pricing));
  assert.doesNotThrow(() => parsePage(terms));
});

test('the link preview has no text outside data-i18n, and a picture in every language', async () => {
  const card = await readFile(CARD, 'utf8');
  assert.doesNotThrow(() => parsePage(card));
  for (const { code } of LANGUAGES) await access(`${PUBLIC}img/${code === 'en' ? 'og' : `og-${code}`}.jpg`);
});

test('the animated link preview has no text outside data-i18n, and a video in every language that Messages can load', async () => {
  assert.doesNotThrow(() => parsePage(video));
  for (const { code } of LANGUAGES) {
    // Messages loads 10 MB at most for a preview: its picture, its video and the icon.
    const { size } = await stat(`${PUBLIC}img/${code === 'en' ? 'og' : `og-${code}`}.mp4`);
    assert.ok(size > 10_000 && size < 2_000_000, `${code}: ${size} bytes`);
  }
});

for (const code of codes) {
  test(`${code}: same keys as the page, translated with the same placeholders and markup`, async () => {
    const dict = await loadLocale(code);
    assert.deepEqual(Object.keys(dict).sort(), [...keys].sort());
    for (const key of keys) {
      assert.ok(dict[key].trim(), `${code}: empty translation for "${key}"`);
      assert.equal(placeholders(dict[key]), placeholders(key), `${code}: placeholders of "${key}"`);
      assert.equal(markup(dict[key]), markup(key), `${code}: markup of "${key}"`);
    }
  });

  test(`${code}: the sample contract holds its typo`, async () => {
    const dict = await loadLocale(code);
    assert.ok(dict['within 30 days of the invocie date, by bank transfer.'].includes(dict.invocie));
  });

  test(`${code}: the page is written`, async () => {
    const out = renderPage(html, parsePage(html), code, await loadLocale(code));
    assert.match(out, new RegExp(`<html lang="${code}"${RTL.has(code) ? ' dir="rtl"' : ''}>`));
    assert.match(out, new RegExp(`<link rel="canonical" href="https://skitchcraft.com/${code}/">`));
    assert.match(out, new RegExp(`<label class="lang-pick" data-code="${code}">`));
    assert.match(out, new RegExp(`<option value="${code}" lang="${code}" selected>`));
    assert.equal(out.match(/ selected>/g).length, 1);
    assert.match(out, new RegExp(`<a [^>]*href="/${code}/privacy"`));
    assert.ok(out.includes(ogLocales(code)), `${code}: og:locale`);
    for (const tag of ['property="og:image"', 'name="twitter:image"']) assert.ok(out.includes(`<meta ${tag} content="${ogImage(code)}">`), `${code}: ${tag}`);
    for (const tag of ['og:video', 'og:video:secure_url']) assert.ok(out.includes(`<meta property="${tag}" content="${ogVideo(code)}">`), `${code}: ${tag}`);
  });

  test(`${code}: the privacy policy is written, and its links stay in the language`, async () => {
    const out = renderPage(privacy, parsePage(privacy), code, await loadLocale(code), 'privacy');
    assert.match(out, new RegExp(`<html lang="${code}"${RTL.has(code) ? ' dir="rtl"' : ''}>`));
    assert.match(out, new RegExp(`<link rel="canonical" href="https://skitchcraft.com/${code}/privacy">`));
    assert.match(out, new RegExp(`<a class="brand" href="/${code}/"`));
    assert.doesNotMatch(out, /href="\/"/);
    assert.match(out, new RegExp(`<a data-i18n class="btn btn-ink" href="/${code}/#download">`));
    assert.match(out, new RegExp(`<label class="lang-pick" data-code="${code}">`));
    assert.match(out, new RegExp(`<option value="${code}" lang="${code}" selected>`));
    assert.equal(out.match(/ selected>/g).length, 1);
  });

  test(`${code}: the feedback page is written, and its links stay in the language`, async () => {
    const out = renderPage(feedback, parsePage(feedback), code, await loadLocale(code), 'feedback');
    assert.match(out, new RegExp(`<html lang="${code}"${RTL.has(code) ? ' dir="rtl"' : ''}>`));
    assert.match(out, new RegExp(`<link rel="canonical" href="https://skitchcraft.com/${code}/feedback">`));
    assert.doesNotMatch(out, /href="\/(privacy|feedback)?"/);
    assert.match(out, new RegExp(`<a data-i18n href="/${code}/privacy">`));
    assert.match(out, new RegExp(`<link rel="modulepreload" href="/locales/${code}.js">`));
    assert.equal(out.match(/ selected>/g).length, 1);
  });

  test(`${code}: the Linux downloads are written, and their links stay in the language`, async () => {
    const out = renderPage(linux, parsePage(linux), code, await loadLocale(code), 'linux');
    assert.match(out, new RegExp(`<html lang="${code}"${RTL.has(code) ? ' dir="rtl"' : ''}>`));
    assert.match(out, new RegExp(`<link rel="canonical" href="https://skitchcraft.com/${code}/linux">`));
    assert.doesNotMatch(out, /href="\/(privacy|feedback|linux)?"/);
    assert.match(out, new RegExp(`<link rel="modulepreload" href="/locales/${code}.js">`));
    // the downloads and the script are the same files in every language
    assert.match(out, /<a href="\/install\.sh">/);
    assert.match(out, /href="\/download\/linux-deb\?src=linux-page"/);
    assert.equal(out.match(/ selected>/g).length, 1);
  });

  test(`${code}: the Cloud page is written, and its links stay in the language`, async () => {
    const out = renderPage(cloud, parsePage(cloud), code, await loadLocale(code), 'cloud');
    assert.match(out, new RegExp(`<link rel="canonical" href="https://skitchcraft.com/${code}/cloud">`));
    assert.doesNotMatch(out, /href="\/(privacy|feedback|cloud)?"/);
    assert.match(out, new RegExp(`<a href="/${code}/privacy">`));
    assert.match(out, new RegExp(`<a data-i18n class="btn btn-line" href="/${code}/cloud/pricing">`));
    assert.match(out, new RegExp(`<a href="/${code}/terms">`));
    assert.match(out, new RegExp(`<link rel="modulepreload" href="/locales/${code}.js">`));
    assert.equal(out.match(/ selected>/g).length, 1);
  });

  test(`${code}: the pricing page is written, and its links stay in the language`, async () => {
    const out = renderPage(pricing, parsePage(pricing), code, await loadLocale(code), 'cloud/pricing');
    assert.match(out, new RegExp(`<html lang="${code}"${RTL.has(code) ? ' dir="rtl"' : ''}>`));
    assert.match(out, new RegExp(`<link rel="canonical" href="https://skitchcraft.com/${code}/cloud/pricing">`));
    assert.doesNotMatch(out, /href="\/(privacy|feedback|cloud|pricing|terms)?"/);
    assert.match(out, new RegExp(`<a href="/${code}/terms">`));
    assert.match(out, /<script type="module" src="\/cloud-site\.js">/);
    assert.equal(out.match(/ selected>/g).length, 1);
  });

  test(`${code}: the terms are written, and their links stay in the language`, async () => {
    const out = renderPage(terms, parsePage(terms), code, await loadLocale(code), 'terms');
    assert.match(out, new RegExp(`<html lang="${code}"${RTL.has(code) ? ' dir="rtl"' : ''}>`));
    assert.match(out, new RegExp(`<link rel="canonical" href="https://skitchcraft.com/${code}/terms">`));
    assert.doesNotMatch(out, /href="\/(privacy|feedback|cloud|pricing|terms)?"/);
    assert.match(out, new RegExp(`<a href="/${code}/cloud#rules">`));
    assert.match(out, new RegExp(`<a href="/${code}/cloud/pricing">`));
    assert.equal(out.match(/ selected>/g).length, 1);
  });

  test(`${code}: the page not found is written, and its links stay in the language`, async () => {
    const out = renderPage(lost, parsePage(lost), code, await loadLocale(code), '404');
    assert.match(out, new RegExp(`<html lang="${code}"${RTL.has(code) ? ' dir="rtl"' : ''}>`));
    assert.doesNotMatch(out, /rel="canonical"/);
    assert.doesNotMatch(out, /href="\/(#[^"]*)?"/);
    assert.match(out, new RegExp(`<a data-i18n class="btn btn-pink" href="/${code}/">`));
    assert.match(out, new RegExp(`<link rel="modulepreload" href="/locales/${code}.js">`));
    assert.equal(out.match(/ selected>/g).length, 1);
  });
}

test('the structured data repeats what the page shows', () => {
  const graph = structuredData(html)['@graph'];
  const app = graph.find((n) => n['@type'] === 'SoftwareApplication');
  assert.equal(app.description, html.match(/<meta name="description" content="([^"]+)">/)[1]);
  const org = graph.find((n) => n['@type'] === 'Organization');
  for (const link of org.sameAs) assert.match(html, new RegExp(`<a href="${link}" rel="me" aria-label="[^"]+"`));
});

test('the home page names its og:locale and every other language as an alternate', () => {
  assert.ok(html.includes(ogLocales('en')));
  assert.equal(html.match(/<meta property="og:locale/g).length, LANGUAGES.length);
});

test('the privacy policy has the home page header', () => {
  const header = (s) => s.match(/<header class="top">[\s\S]*?<\/header>/)[0];
  const home = header(html)
    .replace('href="#top" aria-label="SkitchCraft, back to top"', 'href="/" aria-label="SkitchCraft, home"').replace(/href="#(\w+)"/g, 'href="/#$1"');
  assert.equal(header(privacy), home);
});

test('the feedback page has the privacy policy header', () => {
  const header = (s) => s.match(/<header class="top">[\s\S]*?<\/header>/)[0];
  assert.equal(header(feedback), header(privacy));
  assert.deepEqual([...feedback.matchAll(/<link rel="alternate" hreflang="([a-z]{2})" href="([^"]+)"/g)].map((m) => [m[1], m[2]]),
    LANGUAGES.map((l) => [l.code, `https://skitchcraft.com/${l.code === 'en' ? '' : `${l.code}/`}feedback`]));
});

test('the Linux downloads have the privacy policy header, and are in the sitemap', () => {
  const header = (s) => s.match(/<header class="top">[\s\S]*?<\/header>/)[0];
  assert.equal(header(linux), header(privacy));
  assert.doesNotMatch(linux, /<meta name="robots" content="noindex">/);
  assert.match(sitemap(), /<loc>https:\/\/skitchcraft\.com\/linux<\/loc>/);
  assert.match(sitemap(), /<loc>https:\/\/skitchcraft\.com\/fr\/linux<\/loc>/);
});

test('the Cloud and pricing pages have the privacy policy header, and stay out of search and of the sitemap', () => {
  const header = (s) => s.match(/<header class="top">[\s\S]*?<\/header>/)[0];
  for (const [name, page] of Object.entries({ cloud, 'cloud/pricing': pricing })) {
    assert.equal(header(page), header(privacy), name);
    assert.match(page, /<meta name="robots" content="noindex">/, name);
    assert.deepEqual([...page.matchAll(/<link rel="alternate" hreflang="([a-z]{2})" href="([^"]+)"/g)].map((m) => [m[1], m[2]]),
      LANGUAGES.map((l) => [l.code, `https://skitchcraft.com/${l.code === 'en' ? '' : `${l.code}/`}${name}`]), name);
  }
  assert.doesNotMatch(sitemap(), /\/cloud/);
});

test('the terms have the privacy policy header, and are in the sitemap', () => {
  const header = (s) => s.match(/<header class="top">[\s\S]*?<\/header>/)[0];
  for (const [name, page] of Object.entries({ terms })) {
    assert.equal(header(page), header(privacy), name);
    assert.match(sitemap(), new RegExp(`<loc>https://skitchcraft\\.com/${name}</loc>`));
    assert.match(sitemap(), new RegExp(`<loc>https://skitchcraft\\.com/ja/${name}</loc>`));
    assert.deepEqual([...page.matchAll(/<link rel="alternate" hreflang="([a-z]{2})" href="([^"]+)"/g)].map((m) => [m[1], m[2]]),
      LANGUAGES.map((l) => [l.code, `https://skitchcraft.com/${l.code === 'en' ? '' : `${l.code}/`}${name}`]), name);
  }
});

test('the assets page has the privacy policy header, and is in the sitemap', () => {
  const header = (s) => s.match(/<header class="top">[\s\S]*?<\/header>/)[0];
  assert.equal(header(assets), header(privacy));
  assert.match(sitemap(), /<loc>https:\/\/skitchcraft\.com\/assets<\/loc>/);
  assert.match(sitemap(), /<loc>https:\/\/skitchcraft\.com\/fr\/assets<\/loc>/);
});

test('the page not found has the privacy policy header, is kept out of search, and links only to absolute addresses', () => {
  const header = (s) => s.match(/<header class="top">[\s\S]*?<\/header>/)[0];
  assert.equal(header(lost), header(privacy));
  assert.match(lost, /<meta name="robots" content="noindex">/);
  // It is served at any missing address, so a relative link would lead somewhere else.
  for (const [, url] of lost.matchAll(/(?:href|src)="([^"]*)"/g)) assert.match(url, /^(\/|https:)/, url);
});

test('the language lists all name the same languages', async () => {
  const lang = await readFile(`${PUBLIC}lang.js`, 'utf8');
  const all = LANGUAGES.map((l) => l.code);
  assert.deepEqual(JSON.parse(lang.match(/CODES = (\[[^\]]*\])/)[1].replace(/'/g, '"')), all);
  assert.deepEqual([...html.matchAll(/<link rel="alternate" hreflang="([a-z]{2})"/g)].map((m) => m[1]), all);
  assert.deepEqual([...privacy.matchAll(/<link rel="alternate" hreflang="([a-z]{2})" href="([^"]+)"/g)].map((m) => [m[1], m[2]]),
    LANGUAGES.map((l) => [l.code, `https://skitchcraft.com/${l.code === 'en' ? '' : `${l.code}/`}privacy`]));
  assert.deepEqual([...html.matchAll(/<option value="([a-z]{2})" lang="\1"(?: selected)?>([^<]+)</g)].map((m) => [m[1], m[2]]), LANGUAGES.map((l) => [l.code, l.name]));
});

test('the sitemap lists every language of every page, each with all of them as alternates', () => {
  const xml = sitemap();
  const urls = INDEXED.flatMap((name) => LANGUAGES.map((l) => `https://skitchcraft.com/${l.code === 'en' ? '' : `${l.code}/`}${name === 'index' ? '' : name}`));
  assert.deepEqual([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), urls);
  assert.equal(xml.match(/<xhtml:link /g).length, INDEXED.length * LANGUAGES.length * (LANGUAGES.length + 1));
  assert.equal(xml.match(/hreflang="x-default" href="https:\/\/skitchcraft.com\/"/g).length, LANGUAGES.length);
  assert.equal(xml.match(/hreflang="x-default" href="https:\/\/skitchcraft.com\/privacy"/g).length, LANGUAGES.length);
  assert.doesNotMatch(xml, /404/);
});

test('robots.txt points to the sitemap', async () => {
  assert.match(await readFile(`${PUBLIC}robots.txt`, 'utf8'), /^Sitemap: https:\/\/skitchcraft\.com\/sitemap\.xml$/m);
});

test('every English page sends a visitor to their language before the first paint', async () => {
  for (const [name, page] of Object.entries({ index: html, privacy, feedback, linux, cloud, pricing, terms, assets })) {
    assert.ok(page.indexOf('<script src="/lang.js"></script>') !== -1, name);
    assert.ok(page.indexOf('<script src="/lang.js"></script>') < page.indexOf('<script src="/theme.js"></script>'), name);
  }
  // The page not found answers any address: its script says so.
  assert.ok(lost.indexOf('<script src="/lang.js" data-lost></script>') !== -1);
  assert.ok(lost.indexOf('<script src="/lang.js" data-lost></script>') < lost.indexOf('<script src="/theme.js"></script>'));
  const src = await readFile(`${PUBLIC}lang.js`, 'utf8');
  const run = (pathname, languages, picked = null, search = '', hash = '', isLost = false) => {
    let to = null;
    const location = { pathname, search, hash, replace: (url) => { to = url; } };
    const localStorage = { getItem: () => picked };
    const document = { referrer: '', currentScript: { hasAttribute: (name) => isLost && name === 'data-lost' } };
    new Function('location', 'navigator', 'localStorage', 'document', src)(location, { languages, language: languages[0] }, localStorage, document);
    return to;
  };
  assert.equal(run('/', ['fr-FR', 'en']), '/fr/');
  assert.equal(run('/privacy', ['pt-BR']), '/pt/privacy');
  assert.equal(run('/linux', ['de'], null, '?arch=arm64', '#top'), '/de/linux?arch=arm64#top');
  assert.equal(run('/feedback', ['nb-NO', 'ja']), '/ja/feedback');
  assert.equal(run('/cloud.html', ['zh-Hans-CN']), '/zh/cloud');
  assert.equal(run('/assets', ['es'], null, '?theme=dark'), '/es/assets?theme=dark');
  assert.equal(run('/cloud/pricing', ['de-DE']), '/de/cloud/pricing');
  assert.equal(run('/terms', ['ar']), '/ar/terms');
  assert.equal(run('/', ['nb-NO']), null);
  assert.equal(run('/', ['fr'], 'en'), null);
  assert.equal(run('/', ['en'], 'ko'), '/ko/');
  assert.equal(run('/fr/', ['de']), null);
  assert.equal(run('/s/abc', ['de']), null);
  const runLost = (pathname, languages, picked = null, search = '', hash = '') => run(pathname, languages, picked, search, hash, true);
  assert.equal(runLost('/nothing', ['fr-FR', 'en']), '/fr/nothing');
  assert.equal(runLost('/a/b.html', ['de'], null, '?x=1', '#top'), '/de/a/b.html?x=1#top');
  assert.equal(runLost('/nothing', ['fr'], 'en'), null);
  assert.equal(runLost('/nothing', ['fr'], 'ko'), '/ko/nothing');
  assert.equal(runLost('/nothing', ['nb-NO']), null);
  assert.equal(runLost('/fr/nothing', ['fr']), null); // no loop
  assert.equal(runLost('/fr/nothing', ['de'], 'ko'), null);
  assert.equal(runLost('//example.com', ['fr']), '/fr//example.com'); // never another site
});

test('/pricing, written in released apps, leads to the new address in every language', async () => {
  const lines = (await readFile(`${PUBLIC}_redirects`, 'utf8')).split('\n').filter((l) => l.startsWith('/'));
  assert.deepEqual(lines.sort(), LANGUAGES.map(({ code }) => (code === 'en' ? '' : `/${code}`)).map((p) => `${p}/pricing ${p}/cloud/pricing 302`).sort());
});

test('every link to a page not announced yet, outside those pages and the rules the privacy policy cites, is for a signed-in admin', async () => {
  for (const name of ['index', 'privacy', 'feedback', 'linux', 'assets', '404']) {
    const page = (await readFile(`${PUBLIC}${name}.html`, 'utf8')).replace(/<section [^>]*admin-only[\s\S]*?<\/section>/, '');
    for (const [tag] of page.matchAll(/<a [^>]*href="\/(?:cloud|pricing)(?!#rules)[^>]*>/g)) assert.match(tag, /class="[^"]*admin-only/, `${name}: ${tag}`);
  }
});

test('the comparison, the changelog and the FAQ are written in every language, their links and structured data with them', async () => {
  for (const name of ['compare', 'changelog', 'faq']) {
    const source = await readFile(`${PUBLIC}${name}.html`, 'utf8');
    const page = parsePage(source);
    for (const code of codes) {
      const out = renderPage(source, page, code, await loadLocale(code), name);
      assert.ok(out.includes(`<link rel="canonical" href="https://skitchcraft.com/${code}/${name}">`), `${code}/${name}`);
      assert.doesNotMatch(out, /<a [^>]*href="\/(compare|changelog|faq)["#?]/, `${code}/${name}`);
      const graph = structuredData(out)['@graph'];
      assert.equal(graph[0].itemListElement[1].item, `https://skitchcraft.com/${code}/${name}`);
      const faq = graph.find((n) => n['@type'] === 'FAQPage');
      if (!faq) continue;
      const text = (s) => normalize(s.replace(/<[^>]+>/g, ''));
      const shown = [...out.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>\s*<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => [text(m[1]), text(m[2])]);
      assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), shown, code);
    }
  }
});
