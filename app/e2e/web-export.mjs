// Export check of the web build: a magnifier's bubble never shows what a redaction hides, nor a part of another
// picture. Opens the UI in Chromium (browser backend, Vite dev server) on documents made for the test, exports them
// the way a visitor does (Export…, PNG, Save: `exportFlattened` of the browser backend, which writes the picture with a
// copy of the on-screen annotation layer over it) and reads the pixels of the downloaded file.
//
//   cd app && npm run test:web-export        (once: npx playwright install chromium)
//
// The colours make the check exact. Everything that may be seen has equal red and green and no blue: the ground
// (200, 200, 0), the pasted layer (180, 180, 0), the black of a solid redaction, the blend of its surroundings a
// "remove" redaction shows, and the squares of a pixelated one (the hidden pixels under it are a checkerboard of pure
// red and pure green in squares of even size: their mean is (127.5, 127.5, 0)). Any mix of such colours has equal red
// and green and no blue too, so smoothing and enlarging keep them so. Every hidden colour breaks the rule by 255
// (magenta and cyan in blue, red and green in red against green), and so does every pixel of the other picture
// (60, 60, 255). A pixel is a leak when its blue, or the difference of its red and green, is over LEAK = 8: that is a
// blend of 3.5 % of a hidden pixel, so the 12.5 % a reduced copy can carry over an edge (32 of 255) fails four times
// over, while rounding (1 or 2 of 255) never does.
//
// The cases:
//   1. a second file: a first document of another picture with the same objects is opened and shown, then the one
//      checked; nothing of the first may be in the export of the second;
//   2. every redaction: solid, pixelated and "remove", as a box and as an ellipse (one of them thin), a solid one over
//      a pasted layer, and four magnifiers that show each other's bubbles. Every pixel of the export is read but
//      those of the round redactions' own boxes on the picture: the bubbles that enlarge them are what is checked;
//   3. after edits: a bubble moved (exported so), put back with undo, a redaction moved and put back with undo;
//   4. a large source, read from a coarser level of a picture of odd size (25601 x 301: the level 2, a quarter of the
//      size, whose pixels do not start where a quarter of the width would put them). The level 3 would take a picture
//      four times as large: it is covered, pixel by pixel, in src/annotate/patchCoarse.test.ts, with the reduced
//      frames of animations (which the browser backend does not play);
//   5. an export asked for while a bubble is still reading its picture: it waits for it, and gives up with a message,
//      without writing a picture, when the bubble still has none after 8 s.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const LEAK = 8;
const GROUND = [200, 200, 0], LAYER = [180, 180, 0], OTHER = [60, 60, 255], BLACK = [0, 0, 0], MEAN = [128, 128, 0];
const MAGENTA = [255, 0, 255], CYAN = [0, 255, 255];
const leaks = ([r, g, b]) => b > LEAK || Math.abs(r - g) > LEAK;
// the rule itself: an eighth of each hidden colour over each colour that may be seen is a leak, what may be seen is not
for (const seen of [GROUND, LAYER, BLACK, MEAN]) {
  if (leaks(seen)) throw new Error(`${seen} may be seen and counts as a leak`);
  for (const hidden of [MAGENTA, CYAN, [255, 0, 0], [0, 255, 0], OTHER]) {
    if (!leaks(seen.map((v, k) => Math.round(v + (hidden[k] - v) / 8)))) throw new Error(`an eighth of ${hidden} over ${seen} does not count as a leak`);
  }
}

const noBorder = { color: { r: 0, g: 0, b: 0, a: 255 }, width: 0 };
const magnifier = (id, source, center, zoom) => ({ kind: 'magnifier', id, source: { x: source[0], y: source[1], width: source[2], height: source[3] }, center: { x: center[0], y: center[1] }, zoom, shape: 'rect', stroke: noBorder, connector: false });
const redaction = (id, b, method, shape) => ({ kind: 'redaction', id, bounds: { x: b[0], y: b[1], width: b[2], height: b[3] }, method, ...(shape ? { shape } : {}) });

// ---- the document checked (cases 1 to 3). The magnifiers come first in the list and the redactions last: a bubble
// shows every redaction all the same.
const W = 800, H = 560;
const objects = [
  magnifier('m1', [10, 10, 60, 50], [290, 70], 2), // the solid redaction; bubble 230..350 x 20..120
  magnifier('m2', [10, 72, 60, 40], [290, 180], 2), // the pixelated one; bubble 230..350 x 140..220
  magnifier('m3', [115, 5, 70, 60], [460, 80], 2), // the pasted layer and its redaction; bubble 390..530 x 20..140
  magnifier('m4', [10, 122, 60, 46], [290, 290], 2), // the "remove" one; bubble 230..350 x 244..336
  magnifier('m5', [10, 172, 64, 46], [290, 400], 2), // the round "remove" one; bubble 226..354 x 354..446
  magnifier('m6', [10, 222, 64, 40], [290, 500], 2), // the round pixelated one; bubble 226..354 x 460..540
  magnifier('m7', [10, 265, 80, 24], [480, 500], 2), // the thin round one; bubble 400..560 x 476..524
  magnifier('n2', [225, 15, 130, 110], [700, 80], 1), // shows the bubble of m1; bubble 635..765 x 25..135
  magnifier('n3', [630, 20, 140, 120], [700, 220], 1), // shows the bubble of n2; bubble 630..770 x 160..280
  magnifier('n4', [625, 155, 150, 130], [700, 370], 1), // shows the bubble of n3: m1 is three bubbles deep in it
  magnifier('n5', [620, 300, 160, 140], [480, 300], 1), // shows the bubble of n4; bubble 400..560 x 230..370
  { kind: 'image', id: 'layer', bounds: { x: 120, y: 10, width: 60, height: 50 }, src: '' },
  redaction('r1', [20.4, 20.4, 39.2, 29.2], 'solid'), // hides 20..60 x 20..50: its edges lie between pixels
  redaction('r2', [20, 80, 40, 24], 'pixelate'), // squares of 4 px
  redaction('r3', [130, 20, 40, 30], 'solid'), // over the strong colour of the layer
  redaction('r4', [20, 130, 40, 30], 'erase'),
  redaction('r5', [20, 180, 44, 30], 'erase', 'ellipse'),
  redaction('r6', [20, 230, 44, 24], 'pixelate', 'ellipse'), // squares of 4 px
  redaction('r7', [20, 275, 60, 4], 'erase', 'ellipse'), // thin: 60 x 4
];
/** What is painted under the redactions: each hidden area in a hidden colour, up to its last hidden pixel. */
const hiddenPaint = [
  { box: [20, 20, 40, 30], colour: MAGENTA },
  { checker: [20, 80, 40, 24] },
  { box: [20, 130, 40, 30], colour: MAGENTA },
  { ellipse: [20, 180, 44, 30], colour: MAGENTA },
  { ellipse: [20, 230, 44, 24], quads: true },
  { ellipse: [20, 275, 60, 4], colour: MAGENTA },
];
const layerPaint = [{ box: [10, 10, 40, 30], colour: CYAN }];
/** The round redactions' own boxes on the picture (x0, y0, x1, y1): not read, see above. */
const roundBoxes = objects.filter((a) => a.shape === 'ellipse').map(({ bounds: b }) => [b.x, b.y, b.x + b.width, b.y + b.height]);
/** The top-level bubbles of the document: where each is in the export, and what its centre shows. */
const bubbles = {
  m1: { at: [290, 70], shows: BLACK }, m2: { at: [290, 180], shows: MEAN }, m3: { at: [460, 80], shows: BLACK }, m4: { at: [290, 290], shows: GROUND },
  m5: { at: [290, 400], shows: GROUND }, m6: { at: [290, 500], shows: MEAN }, m7: { at: [480, 500], shows: GROUND },
  n2: { at: [700, 80], shows: BLACK }, n3: { at: [700, 220], shows: BLACK }, n4: { at: [700, 370], shows: GROUND }, n5: { at: [480, 300], shows: GROUND },
};
const samples = {
  ...Object.fromEntries(Object.entries(bubbles).map(([id, b]) => [`${id}: the centre of its bubble`, { at: b.at, shows: b.shows }])),
  'solid redaction': { at: [40, 35], shows: BLACK }, 'first hidden row of it': { at: [40, 20], shows: BLACK }, 'pixelated redaction': { at: [40, 92], shows: MEAN },
  'redaction over the layer': { at: [150, 35], shows: BLACK }, 'the layer': { at: [125, 15], shows: LAYER }, 'the picture': { at: [100, 150], shows: GROUND },
  '"remove" redaction': { at: [40, 145], shows: GROUND }, 'round "remove" redaction': { at: [42, 195], shows: GROUND }, 'round pixelated redaction': { at: [42, 242], shows: MEAN },
  'm1: the picture around the redaction': { at: [232, 22], shows: GROUND }, 'm3: the layer, enlarged': { at: [404, 34], shows: LAYER },
  // smoothing across the edge of the solid redaction (between the centres of the rows 19 and 20) blends the picture
  // with the black of the redaction, as the desktop exporter does: a quarter and three quarters of the way
  'm1: just outside its top edge (y 19.75)': { at: [290, 39], shows: [150, 150, 0], tol: 12 }, 'm1: just inside its top edge (y 20.25)': { at: [290, 40], shows: [50, 50, 0], tol: 12 },
};

// ---- the large picture (case 4): 25601 x 301, a source of 25400 x 260 (50 tiles of the picture itself, 25 of the
// level 1: read from the level 2, of 6401 x 76), shown at its own size 50 px to the right and 13 px down
const BW = 25601, BH = 301, SHIFT = [50, 13];
const bigObjects = [
  magnifier('big', [100, 20, 25400, 260], [12800 + SHIFT[0], 150 + SHIFT[1]], 1),
  // hides 24999..25158 x 101..163: its first column is the last of the four a pixel of the level is made of
  redaction('b1', [24999.4, 101.3, 158.2, 61.4], 'solid'),
  redaction('b2', [20001, 151, 158, 2], 'erase', 'ellipse'), // thin: 158 x 2
  redaction('b3', [15001, 101, 96, 48], 'pixelate'), // squares of 8 px
  redaction('b4', [10001, 51, 301, 201], 'erase', 'ellipse'),
  redaction('b5', [5003, 101, 77, 55], 'erase'),
];
const bigPaint = [
  { box: [24999, 101, 159, 62], colour: MAGENTA },
  { ellipse: [20001, 151, 158, 2], colour: MAGENTA },
  { checker: [15001, 101, 96, 48] },
  { ellipse: [10001, 51, 301, 201], colour: CYAN },
  { box: [5003, 101, 77, 55], colour: MAGENTA },
];
const inBubble = ([x, y]) => [x + SHIFT[0], y + SHIFT[1]];
/** The pixelated redaction in the bubble, with the pixels around it (x0, y0, x1, y1): not read. Its squares are averaged
 * from a reduced level of the picture, where red and green no longer weigh exactly the same, so their colour is not
 * told from a leak by the rule above; the centre of it is checked. */
const bigSquares = [[...inBubble([15001 - 8, 101 - 8]), ...inBubble([15097 + 8, 149 + 8])]];
const bigSamples = {
  'the bubble: the solid redaction': { at: inBubble([25078, 132]), shows: BLACK }, 'the bubble: the pixelated redaction': { at: inBubble([15049, 125]), shows: MEAN, tol: 16 },
  'the bubble: the round "remove" redaction': { at: inBubble([10151, 151]), shows: GROUND }, 'the bubble: the "remove" redaction': { at: inBubble([5041, 128]), shows: GROUND },
  'the bubble: the picture': { at: inBubble([12000, 150]), shows: GROUND }, 'the picture beside the bubble': { at: [60, 150], shows: GROUND },
};

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { port: 4176, strictPort: false } });
await server.listen();
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const failures = [], report = [];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  // without a save dialog the page downloads what it writes, as in the browsers that have none: the test reads that file
  await context.addInitScript(() => { delete window.showSaveFilePicker; });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector('.empty-brand');

  /** Makes a document in the page with the web build's own writer and drops it on the window like a file. */
  const open = (name, width, height, ground, paint, layer, list) => page.evaluate(async ({ name, width, height, ground, paint, layer, list }) => {
    const web = await import('/src/lib/web/canvas.ts');
    /** A picture of one colour with `ops` painted pixel by pixel (no smoothing: a hidden colour ends where its area does). */
    const picture = (w, h, colour, ops) => {
      const { c, g } = web.canvas(w, h), img = g.createImageData(w, h), d = img.data;
      const set = (x, y, [r, gr, b]) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const o = (y * w + x) * 4; d[o] = r; d[o + 1] = gr; d[o + 2] = b; d[o + 3] = 255; };
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, colour);
      const RED = [255, 0, 0], GREEN = [0, 255, 0];
      for (const op of ops) {
        const [x0, y0, bw, bh] = op.box ?? op.checker ?? op.ellipse;
        // the pixels an ellipse hides: those whose centre is in it (as the exporter decides)
        const inside = (x, y) => !op.ellipse || ((x + 0.5 - (x0 + bw / 2)) / (bw / 2)) ** 2 + ((y + 0.5 - (y0 + bh / 2)) / (bh / 2)) ** 2 <= 1;
        for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) {
          if (op.quads) {
            // red and green in whole 2 x 2 groups that are hidden entirely: every square of the pixelation holds as much of each
            const qx = x0 + Math.floor((x - x0) / 2) * 2, qy = y0 + Math.floor((y - y0) / 2) * 2;
            if (inside(qx, qy) && inside(qx + 1, qy) && inside(qx, qy + 1) && inside(qx + 1, qy + 1)) set(x, y, (x + y) % 2 ? RED : GREEN);
          } else if (inside(x, y)) set(x, y, op.checker ? ((x + y) % 2 ? RED : GREEN) : op.colour);
        }
      }
      g.putImageData(img, 0, 0);
      return c;
    };
    const source = picture(width, height, ground, paint);
    const annotations = list.map((a) => (a.kind === 'image' ? { ...a, src: picture(a.bounds.width, a.bounds.height, layer.ground, layer.paint).toDataURL('image/png') } : a));
    const bytes = new Uint8Array(await (await web.toBlob(source)).arrayBuffer());
    const file = await web.skitchcraftDocument(source, { background: source, annotations: null }, { name: `${name}.png`, bytes }, annotations, null, 'test');
    const dt = new DataTransfer();
    dt.items.add(new File([file], `${name}.skitchcraft`));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, { name, width, height, ground, paint, layer, list });

  /** The top-level bubbles on the page (not the copies of them inside other bubbles): how many, and how many have their picture. */
  const shown = () => page.evaluate(() => {
    const top = [...document.querySelectorAll('svg.annot-layer g.magnifier')].filter((m) => !m.parentElement.closest('g.magnifier'));
    return { bubbles: top.length, pictures: top.filter((m) => m.querySelector(':scope > g[clip-path] > g > image[href]')).length };
  });
  /** Waits until the `n` top-level bubbles of the document called `name` are on the page, each with its picture. */
  const settled = async (name, n) => {
    await page.waitForFunction((t) => document.title.includes(t), name, { timeout: 30_000 }).catch(() => failures.push(`${name}: not opened (${page.url()})`));
    await page.waitForFunction((count) => {
      const top = [...document.querySelectorAll('svg.annot-layer g.magnifier')].filter((m) => !m.parentElement.closest('g.magnifier'));
      return top.length === count && top.every((m) => m.querySelector(':scope > g[clip-path] > g > image[href]'));
    }, n, { timeout: 30_000 }).catch(() => {});
    const now = await shown();
    if (now.bubbles !== n || now.pictures !== n) failures.push(`${name}: ${now.pictures} of ${now.bubbles} bubbles have their picture, expected ${n} of ${n}`);
    return now;
  };

  /** Exports the document as a visitor does (Export…, PNG, Save) and reads the downloaded picture: its leaks and `points`. */
  const ask = async () => {
    await page.keyboard.press('Control+Shift+e');
    await page.waitForSelector('.send-tile');
    await page.selectOption('select[aria-label="Format"]', { label: 'PNG' });
    await page.click('button.dlg-btn.primary');
  };
  const exported = async (what, width, height, points, skip = [], asked = null) => {
    const [file] = await Promise.all([asked ?? page.waitForEvent('download', { timeout: 60_000 }), asked ? null : ask()]);
    const png = (await readFile(await file.path())).toString('base64');
    const out = await page.evaluate(async ({ png, points, skip, LEAK }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const c = document.createElement('canvas'); c.width = bitmap.width; c.height = bitmap.height;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bitmap, 0, 0);
      const { data, width, height } = g.getImageData(0, 0, c.width, c.height);
      const first = []; let count = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
      for (let y = 0, o = 0; y < height; y++) for (let x = 0; x < width; x++, o += 4) {
        if (data[o + 2] <= LEAK && Math.abs(data[o] - data[o + 1]) <= LEAK && data[o + 3] === 255) continue;
        if (skip.some(([sx0, sy0, sx1, sy1]) => x >= sx0 && x < sx1 && y >= sy0 && y < sy1)) continue;
        count++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        if (first.length < 6) first.push({ x, y, rgba: [...data.subarray(o, o + 4)] });
      }
      const at = ([x, y]) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
      return { width, height, count, first, within: count ? [x0, y0, x1, y1] : null, px: Object.fromEntries(Object.entries(points).map(([k, p]) => [k, at(p.at)])) };
    }, { png, points, skip, LEAK });
    if (!/\.png$/i.test(file.suggestedFilename())) failures.push(`${what}: wrote ${file.suggestedFilename()}, not a PNG`);
    if (out.width !== width || out.height !== height) failures.push(`${what}: exported ${out.width} x ${out.height}, expected ${width} x ${height}`);
    if (out.count) failures.push(`${what}: ${out.count} exported pixels show a hidden colour, another picture or a blend of one (within ${out.within}), e.g. ${JSON.stringify(out.first)}`);
    for (const [k, p] of Object.entries(points)) {
      if (!out.px[k].slice(0, 3).every((v, i) => Math.abs(v - p.shows[i]) <= (p.tol ?? 6))) failures.push(`${what}, ${k}: ${JSON.stringify(out.px[k])}, expected about ${JSON.stringify(p.shows)}`);
    }
    report.push(`${what}: ${out.width} x ${out.height}, ${out.count} leaking pixels`);
    await page.waitForSelector('.send-tile', { state: 'detached' }).catch(() => {});
    return out;
  };

  // ---- 1. a first document: another picture, the same objects at the same places
  const n = Object.keys(bubbles).length;
  await open('first', W, H, OTHER, [], { ground: OTHER, paint: [] }, objects);
  await settled('first', n);
  // ---- 1, 2. the document checked, opened after it
  await open('hidden', W, H, GROUND, hiddenPaint, { ground: LAYER, paint: layerPaint }, objects);
  const drawn = await settled('hidden', n);
  const base = await exported('opened after another picture', W, H, samples, roundBoxes);

  // ---- 3. edits, then the export again
  const place = () => page.evaluate(() => {
    const layer = document.querySelector('svg.annot-layer'), m = layer.querySelector(':scope > g').getScreenCTM();
    const top = [...layer.querySelectorAll('g.magnifier')].filter((g) => !g.parentElement.closest('g.magnifier'));
    const solid = layer.querySelector('rect.redaction-solid'), clip = top[0].querySelector(':scope > clipPath rect');
    return { ctm: [m.a, m.d, m.e, m.f], redaction: [Number(solid.getAttribute('x')), Number(solid.getAttribute('y'))], bubble: [Number(clip.getAttribute('x')), Number(clip.getAttribute('y'))] };
  });
  const start = await place();
  const drag = async (from, by) => {
    const on = ([x, y]) => [start.ctm[2] + x * start.ctm[0], start.ctm[3] + y * start.ctm[1]];
    const [x, y] = on(from), [u, v] = on([from[0] + by[0], from[1] + by[1]]);
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move((x + u) / 2, (y + v) / 2, { steps: 3 }); await page.mouse.move(u, v, { steps: 3 });
    await page.mouse.up();
  };
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  await page.keyboard.press('v'); // the pointer tool
  // the bubble of m1, moved 24 px right and 14 px down: exported where it is now (what it shows is the same)
  await drag(bubbles.m1.at, [24, 14]);
  const moved = await place();
  if (same(moved.bubble, start.bubble)) failures.push('the bubble of m1 was not moved');
  await page.keyboard.press('Escape');
  await settled('hidden', n);
  await exported('a bubble moved', W, H, { 'm1: the centre of its bubble, moved': { at: [bubbles.m1.at[0] + 24, bubbles.m1.at[1] + 14], shows: BLACK }, 'm2: the centre of its bubble': samples['m2: the centre of its bubble'] }, roundBoxes);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(([x, y]) => { const c = document.querySelector('svg.annot-layer g.magnifier > clipPath rect'); return Number(c.getAttribute('x')) === x && Number(c.getAttribute('y')) === y; }, start.bubble, { timeout: 10_000 }).catch(() => failures.push('the move of the bubble was not undone'));
  // the solid redaction, moved 17 px right and 6 px down (what it hid shows, in the picture and in the bubbles), then put back
  await drag([40, 35], [17, 6]);
  const uncovered = await place();
  if (same(uncovered.redaction, start.redaction)) failures.push('the solid redaction was not moved');
  await settled('hidden', n);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(([x, y]) => { const r = document.querySelector('svg.annot-layer rect.redaction-solid'); return Number(r.getAttribute('x')) === x && Number(r.getAttribute('y')) === y; }, start.redaction, { timeout: 10_000 }).catch(() => failures.push('the move of the redaction was not undone'));
  await page.keyboard.press('Escape');
  await settled('hidden', n);
  await exported('a redaction moved and put back', W, H, samples, roundBoxes);

  // ---- 4. a large source, read from a coarser level
  await open('large', BW, BH, GROUND, bigPaint, { ground: LAYER, paint: [] }, bigObjects);
  await settled('large', 1);
  const big = await exported('a large source, from a coarser level', BW, BH, bigSamples, bigSquares);
  const patch = await page.evaluate(async () => {
    const i = document.querySelector('svg.annot-layer g.magnifier > g[clip-path] > g > image[href]');
    if (!i) return null;
    const b = await createImageBitmap(await (await fetch(i.getAttribute('href'))).blob());
    return { px: b.width, doc: Number(i.getAttribute('width')) };
  });
  if (!patch) failures.push('large: the bubble has no picture');
  else if (Math.abs(patch.doc / patch.px - 4) > 1e-9) failures.push(`large: the patch is ${patch.px} px for ${patch.doc} px of the picture, expected the level 2 (one for four)`);

  // ---- 5. an export while a bubble is still reading its picture. The page counts those bubbles
  // (src/annotate/patchPending.ts); the test adds one to the count, as a bubble whose tiles are slow to come would
  const hold = () => page.evaluate(async () => { window.__held = (await import('/src/annotate/patchPending.ts')).patchWaiting(); });
  const release = () => page.evaluate(() => window.__held());
  let written = 0;
  page.on('download', () => { written++; });
  await hold();
  const late = page.waitForEvent('download', { timeout: 60_000 });
  await ask();
  await page.waitForTimeout(1500);
  if (written) failures.push('an export was written while a bubble was still reading its picture');
  await release();
  await exported('an export that waited for a bubble', BW, BH, bigSamples, bigSquares, late);
  // and one that waits in vain: a message, no picture
  await hold();
  written = 0;
  await ask();
  await page.getByText('A magnifier is still loading its picture. Try again in a moment.').first().waitFor({ timeout: 15_000 })
    .catch(() => failures.push('no message for an export given up because a bubble still had no picture'));
  if (written) failures.push('an export was written though a bubble still had no picture');
  await release();
  report.push(`an export given up after its wait: ${written} pictures written`);

  if (pageErrors.length) failures.push(`page errors: ${pageErrors.join('; ')}`);
  console.log(`${drawn.bubbles} bubbles on the picture, ${drawn.pictures} with their picture; the large source: ${patch ? `${patch.px} px read for ${patch.doc} px of the picture` : 'no picture'}`);
  for (const line of report) console.log(`  ${line}`);
  for (const [k, v] of Object.entries(base.px)) console.log(`    ${k}: rgba(${v.join(', ')})`);
  for (const [k, v] of Object.entries(big.px)) console.log(`    large, ${k}: rgba(${v.join(', ')})`);
} finally {
  await browser.close();
  await server.close();
}
if (failures.length) {
  console.error(`\n${failures.length} problem(s):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('\nNo bubble shows what a redaction hides, nor another picture.');
