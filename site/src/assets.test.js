// The assets page: every listed file exists, the icons are the app's own, and the filter keeps what it should.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// assets-data.js imports the page's i18n.js, which reads the document's language.
globalThis.document = { documentElement: { lang: 'en' } };
const { GROUPS, matches, themeParam } = await import('../public/assets-data.js');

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

test('the theme filter hides the other theme only, and never an icon', () => {
  const dark = { theme: 'dark' }, light = { theme: 'light' }, icon = {};
  assert.deepEqual([dark, light, icon].filter((i) => matches(i, 'all')), [dark, light, icon]);
  assert.deepEqual([dark, light, icon].filter((i) => matches(i, 'light')), [light, icon]);
  assert.deepEqual([dark, light, icon].filter((i) => matches(i, 'dark')), [dark, icon]);
  assert.equal(themeParam('?theme=dark'), 'dark');
  assert.equal(themeParam('?theme=nope'), 'all');
  assert.equal(themeParam(''), 'all');
});
