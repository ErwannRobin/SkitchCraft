// The assets page: every listed file exists, the icons are the app's own, and the filter keeps what it should.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// assets-data.js imports the page's i18n.js, which reads the document's language.
globalThis.document = { documentElement: { lang: 'en' } };
const { LANGUAGES } = await import('../public/locales/index.js');
const { GROUPS, filtersParam, languages, matches } = await import('../public/assets-data.js');

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const APP_ASSETS = fileURLToPath(new URL('../../app/src/assets/', import.meta.url));
const page = await readFile(`${PUBLIC}assets.html`, 'utf8');

test('every listed file exists, once, and every group has its section on the page', async () => {
  const seen = new Set();
  for (const group of GROUPS) {
    assert.match(page, new RegExp(`<section id="${group.id}">`), group.id);
    for (const item of group.items) {
      const path = group.dir + item.file;
      assert.ok(!seen.has(path), `${path} is listed twice`);
      seen.add(path);
      await access(`${PUBLIC}${path.slice(1)}`);
      assert.ok(!item.theme || item.theme === 'light' || item.theme === 'dark', path);
      assert.ok(!item.lang || LANGUAGES.some((l) => l.code === item.lang), path);
    }
  }
});

test('the icons are copies of the app icons', async () => {
  const icons = GROUPS.find((g) => g.id === 'icons');
  for (const item of icons.items) {
    const copy = await readFile(`${PUBLIC}${icons.dir.slice(1)}${item.file}`);
    const source = await readFile(`${APP_ASSETS}${item.file}`);
    assert.ok(copy.equals(source), `${item.file} differs from app/src/assets/${item.file}`);
  }
});

test('the filters hide the other theme or language only, and never an icon', () => {
  const dark = { theme: 'dark', lang: 'en' }, light = { theme: 'light', lang: 'fr' }, icon = {};
  const list = (f) => [dark, light, icon].filter((i) => matches(i, f));
  assert.deepEqual(list({}), [dark, light, icon]);
  assert.deepEqual(list({ theme: 'light' }), [light, icon]);
  assert.deepEqual(list({ theme: 'dark' }), [dark, icon]);
  assert.deepEqual(list({ lang: 'fr' }), [light, icon]);
  assert.deepEqual(list({ theme: 'dark', lang: 'fr' }), [icon]);
});

test('the address sets the filters, and the language list is the pictures\'', () => {
  assert.ok(languages().length > 0);
  assert.deepEqual(filtersParam('?theme=dark'), { theme: 'dark', lang: 'all' });
  assert.deepEqual(filtersParam(`?lang=${languages()[0]}&theme=light`), { theme: 'light', lang: languages()[0] });
  assert.deepEqual(filtersParam('?theme=nope&lang=xx'), { theme: 'all', lang: 'all' });
  assert.deepEqual(filtersParam(''), { theme: 'all', lang: 'all' });
});
