// Every text of the video exists in every language: in promo/locales, or in the site's locales (which also hold the
// app window's texts). No promo key is left unused.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DASHBOARD_TEXT } from '../../scripts/screenshots/manifest.mjs';
import { LANGUAGES } from '../../site/public/locales/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const codes = LANGUAGES.map((l) => l.code).filter((c) => c !== 'en');
// Values that may equal the English text (the same abbreviation in some languages).
const SAME_OK = new Set(['{count} MP']);

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (['locales', 'test', 'out', '.cache', 'node_modules'].includes(e.name)) return [];
    const p = join(dir, e.name);
    return e.isDirectory() ? sources(p) : /\.m?js$/.test(e.name) ? [p] : [];
  });
}

/** The texts passed to t('…') or key('…') as literals. */
function usedTexts() {
  const out = new Set();
  for (const file of sources(root)) {
    const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1'); // comments out
    for (const m of code.matchAll(/\b(?:t|key)\('((?:[^'\\]|\\.)*)'/g)) out.add(m[1].replace(/\\'/g, "'"));
  }
  return out;
}

const load = async (p) => (await import(p)).default;
const placeholders = (s) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();

test('every text is translated in every language, with its placeholders', async () => {
  const used = usedTexts();
  assert.ok(used.size > 40, `found ${used.size} texts`);
  for (const code of codes) {
    const promo = await load(`../locales/${code}.js`), site = await load(`../../site/public/locales/${code}.js`);
    for (const s of used) {
      const v = promo[s] ?? site[s];
      assert.ok(v, `${code}: "${s}" is not translated (promo/locales/${code}.js)`);
      assert.equal(placeholders(v), placeholders(s), `${code}: "${s}" keeps its placeholders`);
      if (s in promo && !SAME_OK.has(s)) assert.notEqual(v, s, `${code}: "${s}" is translated, not copied`);
    }
  }
});

test('the promo locales have the same keys, all of them used', async () => {
  const used = usedTexts();
  const first = Object.keys(await load(`../locales/${codes[0]}.js`)).sort();
  for (const code of codes) assert.deepEqual(Object.keys(await load(`../locales/${code}.js`)).sort(), first, `${code} has the same keys as ${codes[0]}`);
  for (const k of first) assert.ok(used.has(k), `"${k}" is not used by the video: remove it from promo/locales`);
});

test('the sample contract\'s typo is in its line, so the PDF scene can fix it', async () => {
  for (const code of codes) {
    const promo = await load(`../locales/${code}.js`), site = await load(`../../site/public/locales/${code}.js`);
    const line = site['within 30 days of the invocie date, by bank transfer.'], typo = site.invocie;
    assert.ok(line.includes(typo), `${code}: the line holds "${typo}"`);
    assert.notEqual(promo.invoice, typo, `${code}: the fix differs from the typo`);
  }
});

test('the dashboard\'s marks exist in every language', () => {
  for (const { code } of LANGUAGES) assert.equal(DASHBOARD_TEXT[code]?.length, 2, code);
});
