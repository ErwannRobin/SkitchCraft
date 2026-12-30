// Export check of the web build: a magnifier never shows what a redaction hides, nor a part of another
// picture. Opens the UI in Chromium (browser backend, Vite dev server) on documents made for the test, exports them
// the way a visitor does (Export…, PNG, Save: `exportFlattened` of the browser backend, which writes the picture with a
// copy of the on-screen annotation layer over it) and reads the pixels of the downloaded file.
//
//   cd app && npm run test:web-export        (once: npx playwright install chromium)
//
// The colors make the check exact. Everything that may be seen has equal red and green and no blue: the ground
// (200, 200, 0), the pasted layer (180, 180, 0), the black of a solid redaction, the blend of its surroundings a
// "remove" redaction shows, and the squares of a pixelated one (the hidden pixels under it are a checkerboard of pure
// red and pure green in squares of even size: their mean is (127.5, 127.5, 0)). Any mix of such colors has equal red
// and green and no blue too, so smoothing and enlarging keep them so. Every hidden color breaks the rule by 255
// (magenta and cyan in blue, red and green in red against green), and so does every pixel of the other picture
// (60, 60, 255). A pixel is a leak when its blue, or the difference of its red and green, is over LEAK = 8: that is a
// blend of 3.5 % of a hidden pixel, so the 12.5 % a reduced copy can carry over an edge (32 of 255) fails four times
// over, while rounding (1 or 2 of 255) never does.
//
// The cases:
//   1. a second file: a first document of another picture with the same objects is opened and shown, then the one
//      checked; nothing of the first may be in the export of the second;
//   2. every redaction: solid, pixelated, blurred and "remove", as a box and as an ellipse (one of them thin), a solid one over
//      a pasted layer, one under a turned round magnifier, and one under four magnifiers on top of each other. Every pixel
//      of the export is read;
//   3. after edits: a magnifier moved (exported so), put back with undo, a redaction moved and put back with undo;
//   4. a large source, read from a coarser level of a picture of odd size (25601 x 301: the level 2, a quarter of the
//      size, whose pixels do not start where a quarter of the width would put them). The level 3 would take a picture
//      four times as large: it is covered, pixel by pixel, in src/annotate/patchCoarse.test.ts, with the reduced
//      frames of animations (which the browser backend does not play);
//   5. an export asked for while a magnifier is still reading its picture: it waits for it, and gives up with a message,
//      without writing a picture, when the magnifier still has none after 8 s.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const LEAK = 8;
const GROUND = [200, 200, 0], LAYER = [180, 180, 0], OTHER = [60, 60, 255], BLACK = [0, 0, 0], MEAN = [128, 128, 0];
const MAGENTA = [255, 0, 255], CYAN = [0, 255, 255];
const leaks = ([r, g, b]) => b > LEAK || Math.abs(r - g) > LEAK;
// the rule itself: an eighth of each hidden color over each color that may be seen is a leak, what may be seen is not
for (const seen of [GROUND, LAYER, BLACK, MEAN]) {
  if (leaks(seen)) throw new Error(`${seen} may be seen and counts as a leak`);
  for (const hidden of [MAGENTA, CYAN, [255, 0, 0], [0, 255, 0], OTHER]) {
    if (!leaks(seen.map((v, k) => Math.round(v + (hidden[k] - v) / 8)))) throw new Error(`an eighth of ${hidden} over ${seen} does not count as a leak`);
  }
}

const noBorder = { color: { r: 0, g: 0, b: 0, a: 255 }, width: 0 };
/** A shape that shows what is behind it `zoom` times larger about its center; no border and no halo. */
const magnifier = (id, center, size, zoom, more = {}) => ({ kind: 'rect', id, bounds: { x: center[0] - size[0] / 2, y: center[1] - size[1] / 2, width: size[0], height: size[1] }, stroke: noBorder, outline: { r: 0, g: 0, b: 0, a: 0 }, fill: null, cornerRadius: 0, magnify: zoom, ...more });
const redaction = (id, b, method, shape) => ({ kind: 'redaction', id, bounds: { x: b[0], y: b[1], width: b[2], height: b[3] }, method, ...(shape ? { shape } : {}) });

// ---- the document checked (cases 1 to 3). The magnifiers come first in the list and the redactions last: they show every
// redaction all the same.
const W = 800, H = 560;
const objects = [
  magnifier('m1', [80, 75], [120, 100], 2), // the solid redaction
  magnifier('m2', [80, 192], [120, 80], 2), // the pixelated one
  magnifier('m3', [230, 70], [140, 120], 2), // the pasted layer and its redaction
  magnifier('m4', [80, 300], [120, 92], 2), // the "remove" one
  magnifier('m5', [80, 415], [128, 92], 2), // the round "remove" one
  magnifier('m6', [230, 200], [128, 80], 2), // the round pixelated one
  magnifier('m7', [230, 300], [160, 48], 2), // the thin round one
  magnifier('m8', [230, 400], [100, 70], 1.5, { kind: 'ellipse', rotation: 30 }), // a turned ellipse
  magnifier('m9', [510, 435], [100, 80], 2), // a redaction that sticks out above and below it
  magnifier('m10', [360, 492], [120, 80], 2), // the blurred one
  magnifier('m11', [622, 492], [128, 80], 2), // the round blurred one
  magnifier('n1', [500, 195], [120, 100], 1.5), // four on top of each other: each shows those under it
  magnifier('n2', [500, 195], [160, 140], 1.5),
  magnifier('n3', [500, 195], [200, 180], 1.5),
  magnifier('n4', [500, 195], [240, 220], 1.5),
  { kind: 'image', id: 'layer', bounds: { x: 200, y: 45, width: 60, height: 50 }, src: '' },
  redaction('r1', [60.4, 60.4, 39.2, 29.2], 'solid'), // hides 60..100 x 60..90: its edges lie between pixels
  redaction('r2', [60, 180, 40, 24], 'pixelate'), // squares of 4 px
  redaction('r3', [210, 55, 40, 30], 'solid'), // over the strong color of the layer
  redaction('r4', [60, 285, 40, 30], 'erase'),
  redaction('r5', [58, 400, 44, 30], 'erase', 'ellipse'),
  redaction('r6', [208, 188, 44, 24], 'pixelate', 'ellipse'), // squares of 4 px
  redaction('r7', [200, 298, 60, 4], 'erase', 'ellipse'), // thin: 60 x 4
  redaction('r8', [215, 390, 30, 20], 'solid'),
  redaction('r9', [500, 380, 20, 110], 'solid'),
  redaction('r10', [480, 180, 40, 30], 'solid'),
  redaction('r11', [340, 480, 40, 24], 'blur'), // the same squares, blended
  redaction('r12', [600, 480, 44, 24], 'blur', 'ellipse'),
];
const lenses = objects.filter((a) => a.magnify);
/** What is painted under the redactions: each hidden area in a hidden color, up to its last hidden pixel. */
const hiddenPaint = [
  { box: [60, 60, 40, 30], color: MAGENTA },
  { checker: [60, 180, 40, 24] },
  { box: [60, 285, 40, 30], color: MAGENTA },
  { ellipse: [58, 400, 44, 30], color: MAGENTA },
  { ellipse: [208, 188, 44, 24], quads: true },
  { ellipse: [200, 298, 60, 4], color: MAGENTA },
  { box: [215, 390, 30, 20], color: CYAN },
  { box: [500, 380, 20, 110], color: MAGENTA },
  { box: [480, 180, 40, 30], color: CYAN },
  { checker: [340, 480, 40, 24] },
  { ellipse: [600, 480, 44, 24], quads: true },
];
const layerPaint = [{ box: [10, 10, 40, 30], color: CYAN }];
const samples = {
  'm1: the solid redaction': { at: [80, 75], shows: BLACK }, 'm1: enlarged': { at: [45, 50], shows: BLACK }, 'm1: the picture around it': { at: [24, 29], shows: GROUND },
  'm2: the pixelated redaction, enlarged': { at: [45, 192], shows: MEAN }, 'm3: the redaction over the layer, enlarged': { at: [195, 45], shows: BLACK }, 'm3: the layer, enlarged': { at: [174, 24], shows: LAYER },
  'm4: the "remove" redaction': { at: [80, 300], shows: GROUND }, 'm5: the round "remove" redaction': { at: [80, 415], shows: GROUND }, 'm6: the round pixelated redaction': { at: [230, 200], shows: MEAN },
  'm7: the thin round redaction': { at: [230, 300], shows: GROUND }, 'm8: the solid redaction': { at: [230, 400], shows: BLACK }, 'm9: enlarged': { at: [493, 435], shows: BLACK },
  'the redaction beside m9': { at: [510, 385], shows: BLACK }, 'n4: the redaction': { at: [500, 195], shows: BLACK }, 'n4: enlarged at least twice': { at: [460, 195], shows: BLACK }, 'n4: the picture around it': { at: [385, 90], shows: GROUND },
  'the blurred redaction': { at: [360, 492], shows: MEAN }, 'the blurred redaction, enlarged': { at: [330, 492], shows: MEAN }, 'the round blurred redaction': { at: [622, 492], shows: MEAN },
  'the picture': { at: [700, 300], shows: GROUND },
  // smoothing across the edge of the solid redaction (between the centers of the rows 59 and 60) blends the picture
  // with the black of the redaction, as the desktop exporter does: a quarter and three quarters of the way
  'm1: just outside its top edge (y 59.75)': { at: [80, 44], shows: [150, 150, 0], tol: 12 }, 'm1: just inside its top edge (y 60.25)': { at: [80, 45], shows: [50, 50, 0], tol: 12 },
};

// ---- the large picture (case 4): 25601 x 301, nearly all of it behind one magnifier, which reads it from the level 2
// (6401 x 76). Its zoom is small, so that all the redactions stay in it
const BW = 25601, BH = 301, BIG_CENTER = [12800, 150], BIG_ZOOM = 1.02;
const bigObjects = [
  magnifier('big', BIG_CENTER, [25400, 260], BIG_ZOOM),
  // hides 24999..25158 x 101..163: its first column is the last of the four a pixel of the level is made of
  redaction('b1', [24999.4, 101.3, 158.2, 61.4], 'solid'),
  redaction('b2', [20001, 151, 158, 2], 'erase', 'ellipse'), // thin: 158 x 2
  redaction('b3', [15001, 101, 96, 48], 'pixelate'), // squares of 8 px
  redaction('b4', [10001, 51, 301, 201], 'erase', 'ellipse'),
  redaction('b5', [5003, 101, 77, 55], 'erase'),
];
const bigPaint = [
  { box: [24999, 101, 159, 62], color: MAGENTA },
  { ellipse: [20001, 151, 158, 2], color: MAGENTA },
  { checker: [15001, 101, 96, 48] },
  { ellipse: [10001, 51, 301, 201], color: CYAN },
  { box: [5003, 101, 77, 55], color: MAGENTA },
];
/** Where the magnifier shows a point of the picture. */
const enlarged = (p) => p.map((v, k) => Math.round(BIG_CENTER[k] + (v - BIG_CENTER[k]) * BIG_ZOOM));
/** The pixelated redaction in the magnifier, with the pixels around it (x0, y0, x1, y1): not read. Its squares are averaged
 * from a reduced level of the picture, where red and green no longer weigh exactly the same, so their color is not
 * told from a leak by the rule above; the center of it is checked. */
const bigSquares = [[...enlarged([15001 - 8, 101 - 8]), ...enlarged([15097 + 8, 149 + 8])]];
const bigSamples = {
  'enlarged: the solid redaction': { at: enlarged([25078, 132]), shows: BLACK }, 'enlarged: the pixelated redaction': { at: enlarged([15049, 125]), shows: MEAN, tol: 16 },
  'enlarged: the round "remove" redaction': { at: enlarged([10151, 151]), shows: GROUND }, 'enlarged: the "remove" redaction': { at: enlarged([5041, 128]), shows: GROUND },
  'enlarged: the picture': { at: enlarged([12000, 150]), shows: GROUND }, 'the picture beside the magnifier': { at: [60, 150], shows: GROUND },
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
    /** A picture of one color with `ops` painted pixel by pixel (no smoothing: a hidden color ends where its area does). */
    const picture = (w, h, color, ops) => {
      const { c, g } = web.canvas(w, h), img = g.createImageData(w, h), d = img.data;
      const set = (x, y, [r, gr, b]) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const o = (y * w + x) * 4; d[o] = r; d[o + 1] = gr; d[o + 2] = b; d[o + 3] = 255; };
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, color);
      const RED = [255, 0, 0], GREEN = [0, 255, 0];
      for (const op of ops) {
        const [x0, y0, bw, bh] = op.box ?? op.checker ?? op.ellipse;
        // the pixels an ellipse hides: those whose center is in it (as the exporter decides)
        const inside = (x, y) => !op.ellipse || ((x + 0.5 - (x0 + bw / 2)) / (bw / 2)) ** 2 + ((y + 0.5 - (y0 + bh / 2)) / (bh / 2)) ** 2 <= 1;
        for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) {
          if (op.quads) {
            // red and green in whole 2 x 2 groups that are hidden entirely: every square of the pixelation holds as much of each
            const qx = x0 + Math.floor((x - x0) / 2) * 2, qy = y0 + Math.floor((y - y0) / 2) * 2;
            if (inside(qx, qy) && inside(qx + 1, qy) && inside(qx, qy + 1) && inside(qx + 1, qy + 1)) set(x, y, (x + y) % 2 ? RED : GREEN);
          } else if (inside(x, y)) set(x, y, op.checker ? ((x + y) % 2 ? RED : GREEN) : op.color);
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

  /** The top-level magnifiers on the page (not the copies of them inside others): how many, and how many have their picture. */
  const shown = () => page.evaluate(() => {
    const top = [...document.querySelectorAll('svg.annot-layer g.magnifier')].filter((m) => !m.parentElement.closest('g.magnifier'));
    return { magnifiers: top.length, pictures: top.filter((m) => m.querySelector(':scope > g[clip-path] > g > image[href]')).length };
  });
  /** Waits until the `n` top-level magnifiers of the document called `name` are on the page, each with its picture. */
  const settled = async (name, n) => {
    await page.waitForFunction((t) => document.title.includes(t), name, { timeout: 30_000 }).catch(() => failures.push(`${name}: not opened (${page.url()})`));
    await page.waitForFunction((count) => {
      const top = [...document.querySelectorAll('svg.annot-layer g.magnifier')].filter((m) => !m.parentElement.closest('g.magnifier'));
      return top.length === count && top.every((m) => m.querySelector(':scope > g[clip-path] > g > image[href]'));
    }, n, { timeout: 30_000 }).catch(() => {});
    const now = await shown();
    if (now.magnifiers !== n || now.pictures !== n) failures.push(`${name}: ${now.pictures} of ${now.magnifiers} magnifiers have their picture, expected ${n} of ${n}`);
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
    if (out.count) failures.push(`${what}: ${out.count} exported pixels show a hidden color, another picture or a blend of one (within ${out.within}), e.g. ${JSON.stringify(out.first)}`);
    for (const [k, p] of Object.entries(points)) {
      if (!out.px[k].slice(0, 3).every((v, i) => Math.abs(v - p.shows[i]) <= (p.tol ?? 6))) failures.push(`${what}, ${k}: ${JSON.stringify(out.px[k])}, expected about ${JSON.stringify(p.shows)}`);
    }
    report.push(`${what}: ${out.width} x ${out.height}, ${out.count} leaking pixels`);
    await page.waitForSelector('.send-tile', { state: 'detached' }).catch(() => {});
    return out;
  };

  // ---- 1. a first document: another picture, the same objects at the same places
  const n = lenses.length;
  await open('first', W, H, OTHER, [], { ground: OTHER, paint: [] }, objects);
  await settled('first', n);
  // ---- 1, 2. the document checked, opened after it
  await open('hidden', W, H, GROUND, hiddenPaint, { ground: LAYER, paint: layerPaint }, objects);
  const drawn = await settled('hidden', n);
  const base = await exported('opened after another picture', W, H, samples);

  // ---- 3. edits, then the export again
  // while things change the magnifiers are drawn by the live scene (src/annotate/LiveScene.tsx): the layer has them again after
  const place = () => page.waitForSelector('.live-scene', { state: 'detached' }).then(() => page.evaluate(() => {
    const layer = document.querySelector('svg.annot-layer'), m = layer.querySelector(':scope > g').getScreenCTM();
    const top = [...layer.querySelectorAll('g.magnifier')].filter((g) => !g.parentElement.closest('g.magnifier'));
    const clip = top[0].querySelector(':scope > clipPath rect'), redactions = [...layer.querySelectorAll('rect.redaction-solid')];
    return { ctm: [m.a, m.d, m.e, m.f], redactions: redactions.map((r) => `${r.getAttribute('x')},${r.getAttribute('y')}`).join(' '), lens: [Number(clip.getAttribute('x')), Number(clip.getAttribute('y'))] };
  }));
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
  // m1, moved 24 px right and 14 px down: it shows what is behind it now
  await drag([80, 75], [24, 14]);
  const moved = await place();
  if (same(moved.lens, start.lens)) failures.push('m1 was not moved');
  await page.keyboard.press('Escape');
  await settled('hidden', n);
  await exported('a magnifier moved', W, H, { 'm1, moved: the redaction, enlarged': { at: [84, 79], shows: BLACK }, 'm1, moved: the picture': { at: [130, 110], shows: GROUND }, 'm2': samples['m2: the pixelated redaction, enlarged'] });
  // moved again and exported in the same instant, while the layer does not hold the magnifiers: the export waits for them
  await drag([104, 89], [4, 0]);
  if (!await page.evaluate(() => !!document.querySelector('.live-scene'))) failures.push('the live scene did not draw the magnifier being moved');
  await exported('exported in the instant of a move', W, H, { 'm1, moved again: the redaction, enlarged': { at: [84, 79], shows: BLACK }, 'm1, moved again: the picture': { at: [130, 110], shows: GROUND }, 'm2': samples['m2: the pixelated redaction, enlarged'] });
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(([x, y]) => { const c = document.querySelector('svg.annot-layer g.magnifier > clipPath rect'); return !!c && Number(c.getAttribute('x')) === x && Number(c.getAttribute('y')) === y; }, start.lens, { timeout: 10_000 }).catch(() => failures.push('the move of the magnifier was not undone'));
  // the redaction that sticks out of m9, moved 17 px right and 6 px down (what it hid shows, on the picture and in m9), then
  // put back
  await drag([510, 385], [17, 6]);
  const uncovered = await place();
  if (uncovered.redactions === start.redactions) failures.push('the solid redaction was not moved');
  await settled('hidden', n);
  await page.keyboard.press('Control+z');
  await page.waitForFunction((was) => [...document.querySelectorAll('svg.annot-layer rect.redaction-solid')].map((r) => `${r.getAttribute('x')},${r.getAttribute('y')}`).join(' ') === was, start.redactions, { timeout: 10_000 }).catch(() => failures.push('the move of the redaction was not undone'));
  await page.keyboard.press('Escape');
  await settled('hidden', n);
  await exported('a redaction moved and put back', W, H, samples);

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
  if (!patch) failures.push('large: the magnifier has no picture');
  else if (Math.abs(patch.doc / patch.px - 4) > 1e-9) failures.push(`large: the patch is ${patch.px} px for ${patch.doc} px of the picture, expected the level 2 (one for four)`);

  // ---- 5. an export while a magnifier is still reading its picture. The page counts those magnifiers
  // (src/annotate/patchPending.ts); the test adds one to the count, as one whose tiles are slow to come would
  const hold = () => page.evaluate(async () => { window.__held = (await import('/src/annotate/patchPending.ts')).patchWaiting(); });
  const release = () => page.evaluate(() => window.__held());
  let written = 0;
  page.on('download', () => { written++; });
  await hold();
  const late = page.waitForEvent('download', { timeout: 60_000 });
  await ask();
  await page.waitForTimeout(1500);
  if (written) failures.push('an export was written while a magnifier was still reading its picture');
  await release();
  await exported('an export that waited for a magnifier', BW, BH, bigSamples, bigSquares, late);
  // and one that waits in vain: a message, no picture
  await hold();
  written = 0;
  await ask();
  await page.getByText('A magnifier is still loading its picture. Try again in a moment.').first().waitFor({ timeout: 15_000 })
    .catch(() => failures.push('no message for an export given up because a magnifier still had no picture'));
  if (written) failures.push('an export was written though a magnifier still had no picture');
  await release();
  report.push(`an export given up after its wait: ${written} pictures written`);

  if (pageErrors.length) failures.push(`page errors: ${pageErrors.join('; ')}`);
  console.log(`${drawn.magnifiers} magnifiers on the picture, ${drawn.pictures} with their picture; the large source: ${patch ? `${patch.px} px read for ${patch.doc} px of the picture` : 'no picture'}`);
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
console.log('\nNo magnifier shows what a redaction hides, nor another picture.');
