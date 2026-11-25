// The page's languages: every locale file holds every key, with the same placeholders and markup, and every page
// can be written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { allKeys, loadLocale, parsePage, PUBLIC, renderPage, sitemap } from '../scripts/i18n.mjs';
import { LANGUAGES, RTL } from '../public/locales/index.js';

const html = await readFile(`${PUBLIC}index.html`, 'utf8');
const keys = await allKeys();
const codes = LANGUAGES.map((l) => l.code).filter((c) => c !== 'en');
const placeholders = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join(' ');
const markup = (s) => (s.match(/<[^>]+>/g) ?? []).sort().join(' ');

test('the page has no text outside data-i18n', () => {
  assert.doesNotThrow(() => parsePage(html));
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
  });
}

test('the language lists all name the same languages', async () => {
  const lang = await readFile(`${PUBLIC}lang.js`, 'utf8');
  const all = LANGUAGES.map((l) => l.code);
  assert.deepEqual(JSON.parse(lang.match(/CODES = (\[[^\]]*\])/)[1].replace(/'/g, '"')), all);
  assert.deepEqual([...html.matchAll(/<link rel="alternate" hreflang="([a-z]{2})"/g)].map((m) => m[1]), all);
  assert.deepEqual([...html.matchAll(/<option value="([a-z]{2})" lang="\1"(?: selected)?>([^<]+)</g)].map((m) => [m[1], m[2]]), LANGUAGES.map((l) => [l.code, l.name]));
});

test('the sitemap lists every language, each with all of them as alternates', () => {
  const xml = sitemap();
  const urls = LANGUAGES.map((l) => `https://skitchcraft.com/${l.code === 'en' ? '' : `${l.code}/`}`);
  assert.deepEqual([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), urls);
  assert.equal(xml.match(/<xhtml:link /g).length, LANGUAGES.length * (LANGUAGES.length + 1));
  assert.equal(xml.match(/hreflang="x-default" href="https:\/\/skitchcraft.com\/"/g).length, LANGUAGES.length);
});

test('robots.txt points to the sitemap', async () => {
  assert.match(await readFile(`${PUBLIC}robots.txt`, 'utf8'), /^Sitemap: https:\/\/skitchcraft\.com\/sitemap\.xml$/m);
});
