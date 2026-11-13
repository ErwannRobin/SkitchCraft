// Renders the sample pictures and the sample PDF that the README screenshots show (into ./out/samples).
// usage: node scripts/screenshots/render-samples.mjs
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'out', 'samples');
mkdirSync(out, { recursive: true });
const file = (name, query = '') => pathToFileURL(join(here, 'samples', name)).href + query;

const LANDSCAPES = {
  'Alpine dawn.png': 'sky=%23243b6b,%23f6a57a,%23ffd9a8&sun=%23fff1c9&layers=%238b6f8f,%23664f73,%23463657,%232a1f3a&seed=7&suny=0.52',
  'Blue hour.png': 'sky=%230b1636,%23234a8a,%2375a7d9&sun=%23e9f2ff&sunr=34&layers=%231f3a66,%23182e52,%2311223e,%230a1528&seed=21&stars=1&suny=0.3&sunx=0.25',
  'Desert road.png': 'sky=%23ff9a62,%23ffd29b&sun=%23fff4d6&sunr=90&layers=%23d9774b,%23b85a3a,%238f3f2c,%235e2a20&seed=4&suny=0.6',
  'Lake at noon.png': 'sky=%233d8bd9,%23a8d8ff&sun=%23ffffff&sunr=50&layers=%2372a68a,%23558c6f,%233d6f55,%232a523e&seed=12&suny=0.22&water=%234f8fbf',
  'Northern lights.png': 'sky=%23050b1a,%23102542,%23163c55&sun=%23dff6ff&sunr=18&layers=%231c3346,%23132636,%230c1a26,%23060e16&seed=33&stars=1&aurora=1&suny=0.2&sunx=0.8',
  'Pink coast.png': 'sky=%23ffb3c7,%23ffe1c9&sun=%23fff7ef&sunr=80&layers=%23c98fb8,%23a8709e,%23845380&seed=9&suny=0.62&water=%23b77fa6',
};

const page = await launch({ width: 1600, height: 1066, scale: 1.5 });
try {
  for (const [name, query] of Object.entries(LANDSCAPES)) {
    await page.goto(file('landscape.html', `?${query}`), 400);
    await page.shot(join(out, name));
  }
  await page.size(1200, 760, 2);
  await page.goto(file('dashboard.html'), 600);
  await page.shot(join(out, 'Dashboard.png'));
  await page.goto(file('proposal.html'), 600);
  await page.pdf(join(out, 'Proposal.pdf'));
  await sleep(100);
} finally { await page.close(); }
console.log('samples written to', out);
