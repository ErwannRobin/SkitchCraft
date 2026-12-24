// Export check of the web build: a magnifier's bubble never shows what a redaction hides. Opens the UI in Chromium
// (browser backend, Vite dev server) on a document made for the test, exports it the way the web build does (the
// picture with a copy of the on-screen annotation layer over it, `flatten` in src/lib/web/canvas.ts) and reads the
// pixels of the exported picture.
//
//   cd app && npm run test:web-export        (once: npx playwright install chromium)
//
// The picture is grey, with areas in strong colours under redactions (a solid one with edges between pixels, a
// pixelated one, a solid one over a pasted layer). Magnifiers enlarge them, smoothed, and four more show each other's
// bubbles, one in the next. In the exported picture no pixel may have unequal red and green: every hidden colour
// has, and so has every blend of one with its surroundings; nothing that may be seen has.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const W = 560, H = 460, GROUND = 200, LAYER = 180;
const noBorder = { color: { r: 0, g: 0, b: 0, a: 255 }, width: 0 };
const magnifier = (id, source, center, zoom) => ({ kind: 'magnifier', id, source: { x: source[0], y: source[1], width: source[2], height: source[3] }, center: { x: center[0], y: center[1] }, zoom, shape: 'rect', stroke: noBorder, connector: false });
const redaction = (id, b, method) => ({ kind: 'redaction', id, bounds: { x: b[0], y: b[1], width: b[2], height: b[3] }, method });
/** The magnifiers come first in the list and the redactions last: a bubble shows every redaction all the same. */
const objects = (layerSrc) => [
  magnifier('m1', [10, 10, 60, 50], [290, 70], 2), // over the solid redaction; bubble 230..350 x 20..120
  magnifier('m2', [10, 70, 60, 50], [290, 190], 2), // over the pixelated one; bubble 230..350 x 140..240
  magnifier('m3', [115, 5, 70, 60], [460, 80], 2), // over the pasted layer and its redaction; bubble 390..530 x 20..140
  magnifier('n2', [225, 15, 130, 110], [90, 200], 1), // shows the bubble of m1; bubble 25..155 x 145..255
  magnifier('n3', [20, 140, 140, 120], [90, 360], 1), // shows the bubble of n2
  magnifier('n4', [15, 295, 150, 130], [300, 360], 1), // shows the bubble of n3: m1 is three bubbles deep in it
  magnifier('n5', [220, 290, 160, 140], [460, 360], 1), // shows the bubble of n4
  { kind: 'image', id: 'layer', bounds: { x: 120, y: 10, width: 60, height: 50 }, src: layerSrc },
  redaction('r1', [20.4, 20.4, 39.2, 29.2], 'solid'), // hides 20..60 x 20..50: its edges lie between pixels
  redaction('r2', [20, 80, 40, 30], 'pixelate'),
  redaction('r3', [130, 20, 40, 30], 'solid'), // over the strong colour of the layer
];
/** Bubbles that hold a picture, at least: the seven on the picture (those drawn inside them come on top of that). */
const PATCHES = 7;

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { port: 4176, strictPort: false } });
await server.listen();
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const failures = [];
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })).newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector('.empty-brand');

  // the document, made in the page with the web build's own writer, then dropped on the window like a file
  await page.evaluate(async ({ W, H, GROUND, LAYER, list }) => {
    const web = await import('/src/lib/web/canvas.ts');
    const grey = (v) => `rgb(${v},${v},${v})`;
    const { c: source, g } = web.canvas(W, H);
    g.fillStyle = grey(GROUND); g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgb(255,0,255)'; g.fillRect(20, 20, 40, 30); // under the solid redaction r1
    // under the pixelated one: a checkerboard of pure red and pure green (its squares average to equal red and green)
    for (let y = 80; y < 110; y++) for (let x = 20; x < 60; x++) { g.fillStyle = (x + y) % 2 ? 'rgb(255,0,0)' : 'rgb(0,255,0)'; g.fillRect(x, y, 1, 1); }
    const { c: layer, g: lg } = web.canvas(60, 50);
    lg.fillStyle = grey(LAYER); lg.fillRect(0, 0, 60, 50);
    lg.fillStyle = 'rgb(0,255,255)'; lg.fillRect(10, 10, 40, 30); // under the solid redaction r3
    const annotations = list.map((a) => (a.kind === 'image' ? { ...a, src: layer.toDataURL('image/png') } : a));
    const bytes = new Uint8Array(await (await web.toBlob(source)).arrayBuffer());
    const file = await web.skitchcraftDocument(source, { background: source, annotations: null }, { name: 'hidden.png', bytes }, annotations, null, 'test');
    window.__picture = source;
    const dt = new DataTransfer();
    dt.items.add(new File([file], 'hidden.skitchcraft'));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, { W, H, GROUND, LAYER, list: objects('') });

  // every bubble has its picture (they are read from the picture's tiles, which arrive one after the other): wait
  // until their number has stopped growing. The layer counted is the one the export copies.
  const count = () => page.evaluate(() => {
    const layer = document.querySelector('svg.annot-layer');
    return { magnifiers: layer?.querySelectorAll('g.magnifier').length ?? 0, patches: layer?.querySelectorAll('g.magnifier image').length ?? 0 };
  });
  await page.waitForSelector('svg.annot-layer g.magnifier image', { state: 'attached', timeout: 20_000 }).catch(() => failures.push('no bubble got its picture'));
  let drawn = await count();
  for (let still = 0, tries = 0; still < 4 && tries < 80; tries++) {
    await page.waitForTimeout(150);
    const now = await count();
    still = now.patches === drawn.patches && now.magnifiers === drawn.magnifiers ? still + 1 : 0;
    drawn = now;
  }

  // the export of the web build, and its pixels
  const out = await page.evaluate(async () => {
    const web = await import('/src/lib/web/canvas.ts');
    const flat = await web.flatten(window.__picture, null, null, true);
    const { data, width, height } = flat.getContext('2d').getImageData(0, 0, flat.width, flat.height);
    const at = (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
    // unequal red and green: a hidden colour (magenta, red, green, cyan), or a blend of one with what is around it.
    // What may be seen has equal ones: the greys, black, and the squares of the pixelated area (as much red as green)
    const coloured = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const [r, g, b] = at(x, y);
      if (Math.abs(r - g) > 24) coloured.push({ x, y, rgba: [r, g, b] });
    }
    return { width, height, coloured: coloured.length, first: coloured.slice(0, 8), px: Object.fromEntries(Object.entries({
      'solid redaction': [40, 35], 'first hidden row of it': [40, 20], 'pixelated redaction': [40, 95], 'redaction over the layer': [150, 35], 'the layer': [125, 15], 'the picture': [100, 150],
      'm1: the solid redaction, enlarged': [290, 70], 'm1: just outside its top edge (y 19.75)': [290, 39], 'm1: just inside its top edge (y 20.25)': [290, 40], 'm1: the picture around it': [232, 22],
      'm2: the pixelated redaction, enlarged': [290, 190], 'm3: the redaction over the layer, enlarged': [460, 80], 'm3: the layer, enlarged': [404, 34],
      'n2: the bubble of m1 (the redaction)': [90, 200], 'n3: the same, one bubble deeper': [90, 360], 'n4: where m1 is three bubbles deep (empty)': [300, 360], 'n5: where n2 is three bubbles deep (empty)': [460, 360],
    }).map(([k, [x, y]]) => [k, at(x, y)])) };
  });

  const near = (p, c, tol = 6) => p.slice(0, 3).every((v, k) => Math.abs(v - c[k]) <= tol);
  const expect = (name, colour, tol) => { if (!near(out.px[name], colour, tol)) failures.push(`${name}: ${JSON.stringify(out.px[name])}, expected about ${JSON.stringify(colour)}`); };
  const black = [0, 0, 0], ground = [GROUND, GROUND, GROUND], layer = [LAYER, LAYER, LAYER];
  if (out.width !== W || out.height !== H) failures.push(`exported ${out.width} x ${out.height}`);
  if (drawn.patches < PATCHES) failures.push(`${drawn.patches} bubbles with a picture, expected ${PATCHES} or more`);
  if (out.coloured) failures.push(`${out.coloured} exported pixels show a hidden colour or a blend of one, e.g. ${JSON.stringify(out.first)}`);
  for (const k of ['solid redaction', 'first hidden row of it', 'redaction over the layer', 'm1: the solid redaction, enlarged', 'm3: the redaction over the layer, enlarged', 'n2: the bubble of m1 (the redaction)', 'n3: the same, one bubble deeper']) expect(k, black);
  for (const k of ['the picture', 'm1: the picture around it', 'n4: where m1 is three bubbles deep (empty)', 'n5: where n2 is three bubbles deep (empty)']) expect(k, ground);
  for (const k of ['the layer', 'm3: the layer, enlarged']) expect(k, layer);
  // smoothing across the edge of the redaction (between the centres of the rows 19 and 20) blends the picture with
  // the black of the redaction, as the desktop exporter does: a quarter and three quarters of the way, never the hidden colour
  expect('m1: just outside its top edge (y 19.75)', [150, 150, 150], 12);
  expect('m1: just inside its top edge (y 20.25)', [50, 50, 50], 12);
  for (const k of ['pixelated redaction', 'm2: the pixelated redaction, enlarged']) {
    const [r, g, b] = out.px[k];
    if (!(Math.abs(r - g) <= 24 && r > 90 && r < 165 && b < 40)) failures.push(`${k}: ${JSON.stringify(out.px[k])}, expected the mean of red and green`);
  }
  if (pageErrors.length) failures.push(`page errors: ${pageErrors.join('; ')}`);

  console.log(`web export ${out.width} x ${out.height}: ${drawn.magnifiers} magnifiers drawn, ${drawn.patches} with a picture; ${out.coloured} pixels with a hidden colour or a blend of one`);
  for (const [k, v] of Object.entries(out.px)) console.log(`  ${k}: rgba(${v.join(', ')})`);
} finally {
  await browser.close();
  await server.close();
}
if (failures.length) {
  console.error(`\n${failures.length} problem(s):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('\nNo bubble shows what a redaction hides.');
