// Where visitors come from: read on the page (public/origin.js, lang.js), named on the admin page (public/admin/origins.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { addOrigin, cleanOrigin, originOf } from '../public/origin.js';
import { downloadOrigin, originName } from '../public/admin/origins.js';

test('the origin is the tag of the address, else the other site that led here', () => {
  const own = 'skitchcraft.com';
  assert.equal(originOf('', 'https://www.google.com/', own), 'google.com');
  assert.equal(originOf('?utm_source=chatgpt.com', '', own), 'chatgpt.com');
  assert.equal(originOf('?ref=ProductHunt', 'https://www.producthunt.com/', own), 'producthunt');
  assert.equal(originOf('?from=google.fr&utm_source=x', 'https://skitchcraft.com/', own), 'google.fr');
  assert.equal(originOf('', 'https://www.skitchcraft.com/fr/', own), '');
  assert.equal(originOf('?src=hero', '', own), '');
  assert.equal(cleanOrigin('<script>É'), 'script');
  assert.equal(cleanOrigin(null), '');
});

test('the origin goes along to the pages and downloads of the site only', () => {
  const add = (href, origin = 'google.com') => addOrigin(href, origin, 'https://skitchcraft.com/fr/');
  assert.equal(add('/download/macos?src=hero'), '/download/macos?src=hero&from=google.com');
  assert.equal(add('/fr/linux?src=hero#deb'), '/fr/linux?src=hero&from=google.com#deb');
  assert.equal(add('/fr/'), '/fr/?from=google.com');
  for (const href of ['https://github.com/x', '/library', '/github?src=hero', 'mailto:a@b.co']) assert.equal(add(href), href);
  assert.equal(add('/download/macos', ''), '/download/macos');
});

test('the redirect to a language hands the referring site on', async () => {
  const src = await readFile(new URL('../public/lang.js', import.meta.url), 'utf8');
  const run = (referrer, search = '') => {
    let to = null;
    const location = { pathname: '/', search, hash: '', hostname: 'skitchcraft.com', replace: (url) => { to = url; } };
    new Function('location', 'navigator', 'localStorage', 'document', src)(location, { languages: ['fr'] }, { getItem: () => null }, { referrer });
    return to;
  };
  assert.equal(run('https://www.google.fr/'), '/fr/?from=www.google.fr');
  assert.equal(run('https://chatgpt.com/', '?utm_source=chatgpt.com'), '/fr/?utm_source=chatgpt.com');
  assert.equal(run('https://a.co/', '?arch=arm64'), '/fr/?arch=arm64&from=a.co');
  assert.equal(run('https://skitchcraft.com/faq'), '/fr/');
  assert.equal(run(''), '/fr/');
});

test('known origins have a name, whatever their country or address', () => {
  const names = {
    'google.com': 'Google', 'google.co.uk': 'Google', 'google.com.br': 'Google', google: 'Google', 'gemini.google.com': 'Gemini',
    'chatgpt.com': 'ChatGPT', 'chat.openai.com': 'ChatGPT', 'cn.bing.com': 'Bing', 'old.reddit.com': 'Reddit',
    'mail.google.com': 'mail.google.com', 'notgoogle.com': 'notgoogle.com', 'macnative.io': 'macnative.io',
  };
  for (const [origin, name] of Object.entries(names)) assert.equal(originName(origin), name, origin);
});

test('a download without an origin falls back on its referring site, unless that is ours', () => {
  const of = (record) => downloadOrigin(record, 'www.skitchcraft.com');
  assert.equal(of({ origin: 'chatgpt.com', referrer: 'skitchcraft.com' }), 'ChatGPT');
  assert.equal(of({ referrer: 'github.com' }), 'GitHub');
  assert.equal(of({ origin: '', referrer: 'skitchcraft.com' }), 'Direct or unknown');
  assert.equal(of({}), 'Direct or unknown');
});
