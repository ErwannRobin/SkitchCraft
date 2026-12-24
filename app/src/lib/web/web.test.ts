import { describe, expect, it } from 'vitest';
import { contentBounds, encodeBmp, encodeTiff, fixRedEyes, makeTransparent, raster, removeFlatBackground, warpPerspective, type Raster } from './pixels';
import { parseExif } from './exif';
import { crc32, readZip, writeZip } from './zip';
import { stampIconsDrawn } from './canvas';
import { loadStampIcons, stampIconsState } from '../stampIcons';

const fill = (r: Raster, rgba: number[], x0 = 0, y0 = 0, x1 = r.width, y1 = r.height) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) r.data.set(rgba, (y * r.width + x) * 4);
  return r;
};
const alpha = (r: Raster, x: number, y: number) => r.data[(y * r.width + x) * 4 + 3];

describe('zip', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('reads back what it writes, mimetype first', async () => {
    const enc = new TextEncoder();
    const bytes = writeZip([{ name: 'mimetype', data: enc.encode('image/openraster') }, { name: 'data/é.png', data: new Uint8Array([1, 2, 3]) }]);
    expect(new TextDecoder().decode(bytes.subarray(30, 38))).toBe('mimetype');
    const z = readZip(bytes);
    expect(z.names).toEqual(['mimetype', 'data/é.png']);
    expect([...(await z.read('data/é.png'))!]).toEqual([1, 2, 3]);
    expect(await z.read('missing')).toBeNull();
  });
  it('inflates deflated entries (as the desktop app writes them)', async () => {
    const text = new TextEncoder().encode('{"format":"skitchcraft"}'.repeat(20));
    const stored = writeZip([{ name: 'a.json', data: text }]);
    // the same archive with the entry deflated: method 8 and the compressed bytes
    const packed = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const name = 6, local = 30 + name, head = stored.subarray(0, local), central = stored.subarray(local + text.length);
    const out = new Uint8Array(local + packed.length + central.length);
    out.set(head); out.set(packed, local); out.set(central, local + packed.length);
    const v = new DataView(out.buffer);
    v.setUint16(8, 8, true); v.setUint32(18, packed.length, true);
    const c = local + packed.length;
    v.setUint16(c + 10, 8, true); v.setUint32(c + 20, packed.length, true);
    v.setUint32(out.length - 6, c, true);
    expect(new TextDecoder().decode((await readZip(out).read('a.json'))!)).toBe(new TextDecoder().decode(text));
  });
  it('refuses a file that is not a ZIP', () => {
    expect(() => readZip(new Uint8Array(40))).toThrow();
  });
});

describe('pixels', () => {
  it('makes a colour transparent everywhere, or only where it is connected', () => {
    const split = () => fill(fill(raster(9, 3), [255, 255, 255, 255]), [255, 0, 0, 255], 4, 0, 5, 3);
    const all = split();
    makeTransparent(all, { x: 0, y: 0 }, 10, 'all');
    expect([alpha(all, 0, 0), alpha(all, 8, 2), alpha(all, 4, 1)]).toEqual([0, 0, 255]);
    const near = split();
    makeTransparent(near, { x: 0, y: 0 }, 10, 'connected');
    expect([alpha(near, 0, 0), alpha(near, 8, 2), alpha(near, 4, 1)]).toEqual([0, 255, 255]);
    expect(() => makeTransparent(split(), { x: 20, y: 0 }, 10, 'all')).toThrow();
  });
  it('removes a plain background and keeps the subject', () => {
    const r = fill(fill(raster(40, 30), [240, 240, 240, 255]), [20, 60, 200, 255], 10, 10, 30, 20);
    const notes = removeFlatBackground(r);
    expect(notes[0]).toContain('flat');
    expect(alpha(r, 0, 0)).toBe(0);
    expect(alpha(r, 20, 15)).toBe(255);
  });
  it('finds the content inside a plain or transparent background', () => {
    const plain = fill(fill(raster(20, 10), [255, 255, 255, 255]), [0, 0, 0, 255], 3, 2, 8, 6);
    expect(contentBounds(plain)).toEqual({ x: 3, y: 2, width: 5, height: 4 });
    const clear = fill(raster(20, 10), [9, 9, 9, 255], 5, 5, 6, 6);
    expect(contentBounds(clear)).toEqual({ x: 5, y: 5, width: 1, height: 1 });
    expect(contentBounds(fill(raster(4, 4), [1, 2, 3, 255]))).toBeNull();
    const corners = fill(fill(raster(4, 4), [255, 255, 255, 255]), [0, 0, 0, 255], 3, 3, 4, 4);
    expect(contentBounds(corners)).toBeNull();
  });
  it('takes the red out of red eyes only', () => {
    const r = fill(fill(raster(20, 20), [200, 30, 30, 255]), [90, 120, 90, 255], 0, 0, 20, 2);
    expect(fixRedEyes(r, [{ x: 10, y: 10, radius: 3 }])).toBe(1);
    expect([...r.data.subarray((10 * 20 + 10) * 4, (10 * 20 + 10) * 4 + 3)]).toEqual([30, 30, 30]);
    expect(r.data[(19 * 20 + 0) * 4]).toBe(200);
    expect(fixRedEyes(r, [{ x: 10, y: 0.5, radius: 1 }])).toBe(0);
  });
  it('straightens the whole picture to itself', () => {
    const src = raster(4, 4);
    for (let i = 0; i < 16; i++) src.data.set([i * 10, 0, 0, 255], i * 4);
    const out = warpPerspective(src, [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }], 4, 4);
    expect([...out.data]).toEqual([...src.data]);
  });
  it('writes a 24-bit BMP flattened onto white, bottom-up', () => {
    const r = fill(raster(3, 2), [255, 0, 0, 255]);
    r.data.set([0, 0, 255, 0], 0); // top-left: transparent blue -> white
    const b = encodeBmp(r);
    const v = new DataView(b.buffer);
    expect([b[0], b[1], v.getUint32(2, true), v.getInt32(18, true), v.getInt32(22, true), v.getUint16(28, true)]).toEqual([0x42, 0x4d, 54 + 12 * 2, 3, 2, 24]);
    // the first stored row is the bottom one (red, as BGR); the top row starts with white
    expect([...b.subarray(54, 57)]).toEqual([0, 0, 255]);
    expect([...b.subarray(54 + 12, 57 + 12)]).toEqual([255, 255, 255]);
  });
  it('writes an uncompressed RGBA TIFF', () => {
    const r = fill(raster(2, 2), [1, 2, 3, 4]);
    const t = encodeTiff(r);
    const v = new DataView(t.buffer);
    expect([t[0], t[1], v.getUint16(2, true)]).toEqual([0x49, 0x49, 42]);
    const ifd = v.getUint32(4, true), n = v.getUint16(ifd, true);
    const tag = (id: number) => { for (let k = 0; k < n; k++) if (v.getUint16(ifd + 2 + k * 12, true) === id) return v.getUint32(ifd + 10 + k * 12, true); return null; };
    expect([tag(256), tag(257), tag(279)]).toEqual([2, 2, 16]);
    expect([...t.subarray(tag(273)!, tag(273)! + 4)]).toEqual([1, 2, 3, 4]);
  });
});

describe('exif', () => {
  /** A JPEG with an EXIF block: Make, Orientation, and in the EXIF IFD the exposure, aperture, ISO and date. */
  function jpeg(): Uint8Array {
    const t = new Uint8Array(200);
    const v = new DataView(t.buffer);
    t.set([0x49, 0x49]); v.setUint16(2, 42, true); v.setUint32(4, 8, true);
    const entry = (at: number, tag: number, type: number, count: number, value: number) => {
      v.setUint16(at, tag, true); v.setUint16(at + 2, type, true); v.setUint32(at + 4, count, true); v.setUint32(at + 8, value, true);
    };
    v.setUint16(8, 3, true);
    entry(10, 0x010f, 2, 6, 120); // Make -> "Canon\0" at 120
    entry(22, 0x0112, 3, 1, 6);
    entry(34, 0x8769, 4, 1, 50);
    t.set(new TextEncoder().encode('Canon\0'), 120);
    v.setUint16(50, 4, true);
    entry(52, 0x829a, 5, 1, 130); v.setUint32(130, 1, true); v.setUint32(134, 125, true);
    entry(64, 0x829d, 5, 1, 138); v.setUint32(138, 28, true); v.setUint32(142, 10, true);
    entry(76, 0x8827, 3, 1, 200);
    entry(88, 0x9003, 2, 20, 150);
    t.set(new TextEncoder().encode('2026:07:14 18:32:05\0'), 150);
    const app1 = new Uint8Array(4 + 6 + t.length);
    app1.set([0xff, 0xe1, ((app1.length - 2) >> 8) & 0xff, (app1.length - 2) & 0xff]);
    app1.set(new TextEncoder().encode('Exif\0\0'), 4);
    app1.set(t, 10);
    return new Uint8Array([0xff, 0xd8, ...app1, 0xff, 0xd9]);
  }
  it('reads the curated fields of a JPEG', () => {
    const m = parseExif(jpeg());
    expect(m.cameraMake).toBe('Canon');
    expect(m.orientation).toBe(6);
    expect(m.exposureTime).toBe('1/125 s');
    expect(m.fNumber).toBe(2.8);
    expect(m.iso).toBe(200);
    expect(m.dateTaken).toBe('2026-07-14T18:32:05');
    expect(m.entries.some((e) => e.tag === 'Make' && e.value === 'Canon')).toBe(true);
  });
  it('has nothing for a file without EXIF', () => {
    expect(parseExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44])).cameraMake).toBeNull();
    expect(parseExif(new Uint8Array(10)).entries).toEqual([]);
  });
});

// The web export copies the page's annotation layer: `stampIconsDrawn` runs first, so that a stamp with an icon is not
// exported as an empty disc or with its built-in symbol without a word. The layer here is a list of the marks the
// stamps' discs carry (`data-stamp-icon`), changed by the test as the page would change them.
describe('stamp icons before a web export', () => {
  const WARNING = 'The stamp icons could not be loaded: stamps are drawn without their icon.';
  const page = (...marks: string[]) => {
    const p = {
      marks,
      querySelectorAll: () => p.marks.map((m) => ({ getAttribute: () => m })) as unknown as NodeListOf<Element>,
    };
    return p;
  };
  /** A pause that lets the page draw: the stamps take `mark` after `after` pauses. */
  const redraw = (p: { marks: string[] }, mark: string, after = 1) => {
    let n = 0;
    return async () => { if (++n === after) p.marks = p.marks.map(() => mark); };
  };

  it('does not load the icons for a layer without an icon stamp, or with every icon drawn', async () => {
    let loads = 0;
    const load = async () => { loads++; return {}; };
    const warnings: string[] = [];
    await stampIconsDrawn(page(), warnings, load);
    await stampIconsDrawn(page('loaded', 'loaded'), warnings, load);
    expect(loads).toBe(0);
    expect(warnings).toEqual([]);
  });

  it('idle (a stamp just added, nothing asked for yet): loads the icons, then waits for the page', async () => {
    expect(stampIconsState()).toBe('idle');
    const p = page('wait'), warnings: string[] = [];
    let pauses = 0;
    const draw = redraw(p, 'loaded', 2);
    await stampIconsDrawn(p, warnings, loadStampIcons, async () => { pauses++; await draw(); });
    expect(stampIconsState()).toBe('ready'); // the real load ran
    expect(pauses).toBe(2);
    expect(p.marks).toEqual(['loaded']);
    expect(warnings).toEqual([]);
  });

  it('loading: waits for the running load, then for the page', async () => {
    const p = page('wait', 'loaded'), warnings: string[] = [];
    let done!: (set: unknown) => void;
    const running = new Promise<unknown>((r) => { done = r; });
    let finished = false;
    const wait = stampIconsDrawn(p, warnings, () => running, redraw(p, 'loaded')).then(() => { finished = true; });
    await new Promise((r) => setTimeout(r, 5));
    expect(finished).toBe(false); // nothing is copied while the icons load
    done({});
    await wait;
    expect(p.marks).toEqual(['loaded', 'loaded']);
    expect(warnings).toEqual([]);
  });

  it('failed: tries again; the export says so when the icons still cannot be loaded', async () => {
    // an earlier load failed, the stamp shows its built-in symbol
    const p = page('failed'), warnings: string[] = [];
    let loads = 0;
    await stampIconsDrawn(p, warnings, async () => { loads++; return null; }, async () => { throw new Error('nothing to wait for'); });
    expect(loads).toBe(1);
    expect(warnings).toEqual([WARNING]);
  });

  it('failed, and the second try works: waits for the icons to replace the symbols, no warning', async () => {
    const p = page('failed', 'failed'), warnings: string[] = [];
    await stampIconsDrawn(p, warnings, async () => ({}), redraw(p, 'loaded'));
    expect(p.marks).toEqual(['loaded', 'loaded']);
    expect(warnings).toEqual([]);
  });

  it('a first load that fails: waits for the symbols to replace the empty discs, and warns', async () => {
    const p = page('wait'), warnings: string[] = [];
    await stampIconsDrawn(p, warnings, async () => null, redraw(p, 'failed'));
    expect(p.marks).toEqual(['failed']);
    expect(warnings).toEqual([WARNING]);
  });

  it('gives up with a warning when the page does not draw the stamps again (no endless wait)', async () => {
    const p = page('wait'), warnings: string[] = [];
    let pauses = 0;
    await stampIconsDrawn(p, warnings, async () => ({}), async () => { pauses++; });
    expect(pauses).toBe(40);
    expect(warnings).toEqual([WARNING]);
  });

  it('waits with timers, which a hidden tab still gets, never with an animation frame', async () => {
    // this test runs without a DOM: `requestAnimationFrame` does not exist, the default pause would throw if it used it
    expect(typeof requestAnimationFrame).toBe('undefined');
    const p = page('wait'), warnings: string[] = [];
    setTimeout(() => { p.marks = ['loaded']; }, 30);
    await stampIconsDrawn(p, warnings, async () => ({}));
    expect(warnings).toEqual([]);
  });
});
