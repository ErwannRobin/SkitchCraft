import { describe, expect, it } from 'vitest';
import type { Annotation, Color, Rect } from '../lib/types';
import { SIDECAR_KINDS } from '../lib/cloud';
import { isLiveTool, liveToolForKey } from '../record/studio';
import { shortcutGroups } from '../ui/ShortcutsSheet';
import { toolKeyRows } from '../ui/ToolKeys';
import { TOOL_LABEL } from '../ui/commands';
import { GLYPH } from '../ui/toolGlyphs';
import { canvasExtent, isGrown } from './extent';
import { annotationBounds } from './geometry';
import {
  SCALE_CHOICES, TOLERANCE, bufferReader, clampTolerance, constrainAxis, dimensionArrow, formatLength, gridPoint, itemEdges, nudgeMeasurement,
  pictureScale, placeReadout, primaryValues, rulerValues, scaleInUse, searchBounds, sizeText, stampMeasurement, toLogical, type EdgeScan, type Measurement, type StampStyle,
} from './ruler';
import { DEFAULT_STYLE, PALETTE_TOOLS, TOOL_KEYS, TOOLS_WITH_VARIANTS, paletteTools } from './toolState';

// ---------- a picture to search in ----------

type Rgba = [number, number, number, number];
const WHITE: Rgba = [255, 255, 255, 255], BLUE: Rgba = [20, 90, 220, 255], CLEAR: Rgba = [0, 0, 0, 0];

/** A picture of `w` x `h` px painted by `at(x, y)`. */
function picture(w: number, h: number, at: (x: number, y: number) => Rgba) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(at(x, y), (y * w + x) * 4);
  return { read: bufferReader(data, w, h), bounds: { x: 0, y: 0, width: w, height: h } };
}
const inBox = (x: number, y: number, r: Rect) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
const mix = (a: Rgba, b: Rgba, t: number): Rgba => [0, 1, 2, 3].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as Rgba;
const found = (s: EdgeScan | null): Rect | null => (s && 'rect' in s ? s.rect : null);

describe('itemEdges: the item under the pointer', () => {
  const button = { x: 20, y: 10, width: 40, height: 16 };

  it('finds a flat button on a flat background, from any point of it', () => {
    const p = picture(100, 50, (x, y) => (inBox(x, y, button) ? BLUE : WHITE));
    for (const at of [{ x: 21, y: 11 }, { x: 40.7, y: 18.2 }, { x: 59, y: 25 }, { x: 20, y: 10 }]) {
      expect(found(itemEdges(p.read, at, TOLERANCE.default, p.bounds)), JSON.stringify(at)).toEqual(button);
    }
  });

  it('measures the gap between two items: the background run between them', () => {
    const other = { x: 70, y: 10, width: 20, height: 16 };
    const p = picture(100, 50, (x, y) => (inBox(x, y, button) || inBox(x, y, other) ? BLUE : WHITE));
    // between the two buttons: 10 px wide; the column runs over the whole picture
    expect(found(itemEdges(p.read, { x: 64, y: 15 }, TOLERANCE.default, p.bounds))).toEqual({ x: 60, y: 0, width: 10, height: 50 });
  });

  it('leaves the anti-aliased pixels of an edge out', () => {
    // one blended pixel all around the button (half way to the background)
    const halo = { x: button.x - 1, y: button.y - 1, width: button.width + 2, height: button.height + 2 };
    const p = picture(100, 50, (x, y) => (inBox(x, y, button) ? BLUE : inBox(x, y, halo) ? mix(BLUE, WHITE, 0.5) : WHITE));
    expect(found(itemEdges(p.read, { x: 40, y: 18 }, TOLERANCE.default, p.bounds))).toEqual(button);
    // a soft edge of three steps is still an edge: each step is a jump within the last 3 pixels
    const soft = picture(100, 50, (x, y) => {
      const d = Math.max(button.x - x, x - (button.x + button.width - 1), button.y - y, y - (button.y + button.height - 1));
      return d <= 0 ? BLUE : d <= 3 ? mix(BLUE, WHITE, d / 4) : WHITE;
    });
    expect(found(itemEdges(soft.read, { x: 40, y: 18 }, TOLERANCE.default, soft.bounds))).toEqual(button);
  });

  it('follows a gradient within the tolerance, and stops at the item on it', () => {
    // a background that gets 2 levels darker per px across (0 → 198), with a button on it
    const grad = (x: number): Rgba => [255 - 2 * x, 255 - 2 * x, 255 - 2 * x, 255];
    const p = picture(100, 50, (x, y) => (inBox(x, y, button) ? BLUE : grad(x)));
    // left of the button, on the gradient: the run reaches the picture's edge and the button
    expect(found(itemEdges(p.read, { x: 8, y: 18 }, 16, p.bounds))).toEqual({ x: 0, y: 0, width: 20, height: 50 });
    // without tolerance every step of the gradient is an edge
    expect(found(itemEdges(p.read, { x: 8, y: 18 }, 0, p.bounds))).toEqual({ x: 8, y: 0, width: 1, height: 50 });
    // a gradient too steep for the tolerance (2 per px, compared 3 px back: 6) stops as well
    expect(found(itemEdges(p.read, { x: 8, y: 18 }, 4, p.bounds))?.width).toBeLessThan(20);
  });

  it('measures a 1 px line: its length and a thickness of 1', () => {
    const p = picture(60, 30, (x, y) => (y === 12 && x >= 5 && x < 45 ? BLUE : WHITE));
    expect(found(itemEdges(p.read, { x: 30.4, y: 12.9 }, TOLERANCE.default, p.bounds))).toEqual({ x: 5, y: 12, width: 40, height: 1 });
    const v = picture(60, 30, (x, y) => (x === 7 && y >= 3 && y < 20 ? BLUE : WHITE));
    expect(found(itemEdges(v.read, { x: 7, y: 10 }, TOLERANCE.default, v.bounds))).toEqual({ x: 7, y: 3, width: 1, height: 17 });
  });

  it('stops at the picture’s border for an item that touches it', () => {
    const corner = { x: 0, y: 0, width: 30, height: 12 }, end = { x: 70, y: 38, width: 30, height: 12 };
    const p = picture(100, 50, (x, y) => (inBox(x, y, corner) || inBox(x, y, end) ? BLUE : WHITE));
    expect(found(itemEdges(p.read, { x: 3, y: 3 }, TOLERANCE.default, p.bounds))).toEqual(corner);
    expect(found(itemEdges(p.read, { x: 99, y: 49 }, TOLERANCE.default, p.bounds))).toEqual(end);
    // a picture of one colour: the whole picture
    const flat = picture(8, 6, () => WHITE);
    expect(found(itemEdges(flat.read, { x: 4, y: 3 }, TOLERANCE.default, flat.bounds))).toEqual(flat.bounds);
  });

  it('stays inside the crop', () => {
    const p = picture(100, 50, () => WHITE);
    const crop = searchBounds(100, 50, { x: 10, y: 5, width: 50, height: 20 });
    expect(found(itemEdges(p.read, { x: 30, y: 10 }, TOLERANCE.default, crop))).toEqual({ x: 10, y: 5, width: 50, height: 20 });
    expect(itemEdges(p.read, { x: 80, y: 10 }, TOLERANCE.default, crop)).toBeNull();
    expect(itemEdges(p.read, { x: -1, y: 10 }, TOLERANCE.default, p.bounds)).toBeNull();
    expect(itemEdges(p.read, { x: 100, y: 10 }, TOLERANCE.default, p.bounds)).toBeNull();
  });

  it('treats transparent pixels as one colour, whatever they hide', () => {
    // an opaque icon on a transparent background whose hidden colour varies from pixel to pixel
    const icon = { x: 6, y: 4, width: 10, height: 8 };
    const p = picture(30, 20, (x, y) => (inBox(x, y, icon) ? BLUE : [(x * 37) % 256, (y * 91) % 256, 200, 0]));
    expect(found(itemEdges(p.read, { x: 10, y: 8 }, TOLERANCE.default, p.bounds))).toEqual(icon);
    // on the transparent part: the run goes to the icon and to the picture's edges
    expect(found(itemEdges(p.read, { x: 2, y: 8 }, TOLERANCE.default, p.bounds))).toEqual({ x: 0, y: 0, width: 6, height: 20 });
    // a half transparent shape on a transparent background is an item too (its opacity differs)
    const ghost = picture(30, 20, (x, y) => (inBox(x, y, icon) ? [20, 90, 220, 128] : CLEAR));
    expect(found(itemEdges(ghost.read, { x: 10, y: 8 }, TOLERANCE.default, ghost.bounds))).toEqual(icon);
  });

  it('asks for a pixel that is not loaded yet', () => {
    const p = picture(40, 20, () => WHITE);
    // only the left half is loaded
    const half = (x: number, y: number, out: number[]) => x < 20 && p.read(x, y, out);
    expect(itemEdges(half, { x: 5, y: 5 }, TOLERANCE.default, p.bounds)).toEqual({ missing: { x: 20, y: 5 } });
    expect(itemEdges(half, { x: 30, y: 5 }, TOLERANCE.default, p.bounds)).toEqual({ missing: { x: 30, y: 5 } });
  });

  it('keeps the tolerance in its range', () => {
    expect(clampTolerance(-5)).toBe(TOLERANCE.min);
    expect(clampTolerance(1000)).toBe(TOLERANCE.max);
    expect(clampTolerance(Number.NaN)).toBe(TOLERANCE.default);
    expect(clampTolerance(17.4)).toBe(17);
  });
});

describe('points and coordinates (document px = exported px)', () => {
  const doc = { x: 0, y: 0, width: 200, height: 100 };

  it('puts points on the pixel grid, inside the exported area', () => {
    expect(gridPoint({ x: 10.4, y: 19.6 }, doc)).toEqual({ x: 10, y: 20 });
    expect(gridPoint({ x: -30, y: 500 }, doc)).toEqual({ x: 0, y: 100 });
    // a crop: its edges are the limits
    expect(gridPoint({ x: 0, y: 0 }, { x: 20, y: 10, width: 50, height: 30 })).toEqual({ x: 20, y: 10 });
    expect(gridPoint({ x: 199, y: 99 }, { x: 20, y: 10, width: 50, height: 30 })).toEqual({ x: 70, y: 40 });
    // a canvas grown past the picture by annotations: points may go there (it is exported)
    expect(gridPoint({ x: -12.2, y: 110.7 }, { x: -20, y: 0, width: 240, height: 120 })).toEqual({ x: -12, y: 111 });
  });

  it('measures the same values whatever the crop: a crop moves no pixel', () => {
    const m: Measurement = { kind: 'distance', a: { x: 30, y: 20 }, b: { x: 60, y: 60 } };
    expect(rulerValues(m)).toEqual({ width: 30, height: 40, distance: 50 });
    // the same two points of a picture cropped to (20, 10): the export keeps their distance
    const crop = { x: 20, y: 10, width: 100, height: 80 };
    const inCrop: Measurement = { kind: 'distance', a: gridPoint(m.a, crop), b: gridPoint(m.b, crop) };
    expect(rulerValues(inCrop)).toEqual(rulerValues(m));
    // across the whole crop: exactly the exported size
    expect(rulerValues({ kind: 'distance', a: gridPoint({ x: -5, y: -5 }, crop), b: gridPoint({ x: 999, y: 999 }, crop) })).toMatchObject({ width: 100, height: 80 });
  });

  it('searches in the picture’s pixels inside the crop only', () => {
    expect(searchBounds(200, 100, null)).toEqual(doc);
    expect(searchBounds(200, 100, { x: 20.4, y: 9.6, width: 50, height: 30 })).toEqual({ x: 20, y: 10, width: 50, height: 30 });
    // a crop that reaches past the picture has no pixels there
    expect(searchBounds(200, 100, { x: 150, y: -10, width: 100, height: 50 })).toEqual({ x: 150, y: 0, width: 50, height: 40 });
  });

  it('⇧ keeps a distance horizontal or vertical', () => {
    const a = { x: 10, y: 10 };
    expect(constrainAxis(a, { x: 50, y: 14 })).toEqual({ x: 50, y: 10 });
    expect(constrainAxis(a, { x: 13, y: -40 })).toEqual({ x: 10, y: -40 });
    expect(constrainAxis(a, { x: 30, y: 30 })).toEqual({ x: 30, y: 10 }); // a tie goes to the horizontal
  });

  it('moves the end point with the keys, the start point with ⌥, inside the area', () => {
    const m: Measurement = { kind: 'distance', a: { x: 10, y: 10 }, b: { x: 50, y: 10 } };
    expect(nudgeMeasurement(m, 1, 0, false, doc)).toEqual({ ...m, b: { x: 51, y: 10 } });
    expect(nudgeMeasurement(m, 0, -10, false, doc)).toEqual({ ...m, b: { x: 50, y: 0 } });
    expect(nudgeMeasurement(m, -10, 0, true, doc)).toEqual({ ...m, a: { x: 0, y: 10 } });
    expect(nudgeMeasurement(m, 1000, 1000, false, doc)).toEqual({ ...m, b: { x: 200, y: 100 } });
    // an item: the pixel its edges are searched from moves, and stays on a pixel of the area
    const item: Measurement = { kind: 'item', rect: { x: 0, y: 0, width: 5, height: 5 }, at: { x: 198, y: 3 } };
    expect(nudgeMeasurement(item, 10, 0, false, doc)).toMatchObject({ kind: 'item', at: { x: 199, y: 3 } });
    expect(nudgeMeasurement(item, 0, -10, false, doc)).toMatchObject({ kind: 'item', at: { x: 198, y: 0 } });
  });
});

describe('values', () => {
  it('gives the width, the height and the straight distance', () => {
    expect(rulerValues({ kind: 'distance', a: { x: 0, y: 0 }, b: { x: 3, y: 4 } })).toEqual({ width: 3, height: 4, distance: 5 });
    expect(rulerValues({ kind: 'distance', a: { x: 9, y: 2 }, b: { x: 1, y: 2 } })).toEqual({ width: 8, height: 0, distance: 8 });
    expect(rulerValues({ kind: 'item', rect: { x: 4, y: 4, width: 120, height: 48 }, at: { x: 5, y: 5 } })).toEqual({ width: 120, height: 48, distance: null });
  });

  it('writes sizes as "W × H", a level distance as its length, a slanted one with its diagonal', () => {
    expect(sizeText({ width: 120, height: 48, distance: null })).toEqual({ size: '120 × 48', diagonal: null });
    expect(sizeText({ width: 120, height: 0, distance: 120 })).toEqual({ size: '120', diagonal: null });
    expect(sizeText({ width: 0, height: 33, distance: 33 })).toEqual({ size: '33', diagonal: null });
    expect(sizeText({ width: 120, height: 48, distance: Math.hypot(120, 48) })).toEqual({ size: '120 × 48', diagonal: '129.2' });
    expect(formatLength(12)).toBe('12');
    expect(formatLength(12.5)).toBe('12.5');
    expect(formatLength(40 / 3)).toBe('13.33');
  });

  it('converts to logical px with the picture’s scale', () => {
    const v = rulerValues({ kind: 'item', rect: { x: 0, y: 0, width: 176, height: 88 }, at: { x: 1, y: 1 } });
    expect(toLogical(v, 2)).toEqual({ width: 88, height: 44, distance: null });
    expect(sizeText(toLogical({ width: 121, height: 48, distance: null }, 2)).size).toBe('60.5 × 24');
    expect(toLogical({ width: 30, height: 40, distance: 50 }, 2)).toEqual({ width: 15, height: 20, distance: 25 });
  });

  it('copies and stamps logical px when the scale is not 1, the picture’s px otherwise', () => {
    const m: Measurement = { kind: 'item', rect: { x: 0, y: 0, width: 176, height: 88 }, at: { x: 1, y: 1 } };
    expect(primaryValues(m, 1)).toEqual({ values: { width: 176, height: 88, distance: null }, logical: false });
    expect(primaryValues(m, 2)).toEqual({ values: { width: 88, height: 44, distance: null }, logical: true });
    expect(sizeText(primaryValues(m, 2).values).size).toBe('88 × 44');
  });

  it('reads the scale of a picture from its name, else from a capture’s resolution', () => {
    expect(pictureScale('button@2x.png', null)).toBe(2);
    expect(pictureScale('icon@3x', null)).toBe(3);
    expect(pictureScale('Shot@2X.PNG', [72, 72])).toBe(2);
    expect(pictureScale('mail@2xyz.png', null)).toBe(1);
    expect(pictureScale('capture.png', [144, 144])).toBe(2); // a Retina capture
    expect(pictureScale('capture.png', [216, 216])).toBe(3);
    expect(pictureScale('capture.png', [192, 192])).toBe(2); // Windows at 200 %
    expect(pictureScale('capture.png', [120, 120])).toBe(1.25);
    expect(pictureScale('capture.png', [72, 72])).toBe(1);
    expect(pictureScale('capture.png', [96, 96])).toBe(1);
    // print and camera resolutions say nothing about a screen
    for (const d of [150, 180, 240, 300, 350, 600]) expect(pictureScale('photo.jpg', [d, d]), String(d)).toBe(1);
    expect(pictureScale('scan.png', [144, 72])).toBe(1);
    expect(pictureScale(null, null)).toBe(1);
    expect(pictureScale('a.png')).toBe(1);
  });

  it('uses the chosen scale, or the picture’s own when automatic', () => {
    expect(SCALE_CHOICES[0]).toBe(0);
    expect(scaleInUse(0, 2)).toBe(2);
    expect(scaleInUse(0, 1)).toBe(1);
    expect(scaleInUse(3, 2)).toBe(3);
    expect(scaleInUse(1, 2)).toBe(1);
    expect(scaleInUse(0, 0)).toBe(1);
  });
});

describe('the readout’s place', () => {
  const vp = { width: 800, height: 600 }, size = { width: 150, height: 44 };
  const insideView = (p: { x: number; y: number }, s = size, v = vp) => p.x >= 0 && p.y >= 0 && p.x + s.width <= v.width && p.y + s.height <= v.height;

  it('sits below and right of the point, and on the other side near an edge', () => {
    expect(placeReadout({ x: 100, y: 100 }, size, vp)).toEqual({ x: 114, y: 114 });
    expect(placeReadout({ x: 780, y: 100 }, size, vp)).toEqual({ x: 780 - 14 - 150, y: 114 });
    expect(placeReadout({ x: 100, y: 590 }, size, vp)).toEqual({ x: 114, y: 590 - 14 - 44 });
  });

  it('never leaves the visible area, wherever the point is', () => {
    for (let x = -50; x <= 850; x += 25) {
      for (let y = -50; y <= 650; y += 25) expect(insideView(placeReadout({ x, y }, size, vp)), `${x},${y}`).toBe(true);
    }
    // a view barely larger than the readout
    const small = { width: 170, height: 60 };
    for (let x = 0; x <= 170; x += 10) expect(insideView(placeReadout({ x, y: 30 }, size, small), size, small), String(x)).toBe(true);
  });

  it('starts at the margin when the view is smaller than the readout', () => {
    expect(placeReadout({ x: 50, y: 20 }, size, { width: 100, height: 30 })).toEqual({ x: 6, y: 6 });
  });
});

describe('stamping a measurement', () => {
  const PINK: Color = { r: 240, g: 50, b: 110, a: 255 }, WHITE_C: Color = { r: 255, g: 255, b: 255, a: 255 };
  const area = { x: 0, y: 0, width: 400, height: 300 };
  const measure = (s: string, size: number) => s.length * size * 0.6;
  const style: StampStyle = { color: PINK, outline: WHITE_C, arrowWidth: 12, textSize: 16, area, measure };
  const labels = { width: '120 px', height: '48 px', distance: '200 px' };
  const arrows = (l: Annotation[]) => l.filter((a): a is Extract<Annotation, { kind: 'arrow' }> => a.kind === 'arrow');
  const texts = (l: Annotation[]) => l.filter((a): a is Extract<Annotation, { kind: 'text' }> => a.kind === 'text');
  const textBox = (a: Extract<Annotation, { kind: 'text' }>): Rect => ({ x: a.position.x, y: a.position.y, width: measure(a.content, a.size), height: 1.25 * a.size });
  const within = (r: Rect, o: Rect) => r.x >= o.x - 1e-6 && r.y >= o.y - 1e-6 && r.x + r.width <= o.x + o.width + 1e-6 && r.y + r.height <= o.y + o.height + 1e-6;

  it('makes a dimension arrow of two arrows from the middle and a label', () => {
    const a = { x: 100, y: 150 }, b = { x: 300, y: 150 };
    const list = stampMeasurement({ kind: 'distance', a, b }, labels, style);
    expect(list.map((x) => x.kind)).toEqual(['arrow', 'arrow', 'text']);
    const [l, r] = arrows(list);
    // a head at each end, the tails meet in the middle
    expect(l.start).toEqual({ x: 200, y: 150 }); expect(l.end).toEqual(a);
    expect(r.start).toEqual({ x: 200, y: 150 }); expect(r.end).toEqual(b);
    expect(l.head).toBeUndefined(); // a real arrow head, not a plain line
    expect(l.stroke.color).toEqual(PINK);
    expect(l.stroke.width).toBeCloseTo(7.2); // thinner than a pointing arrow (0.6 x)
    expect(l.outline).toEqual(WHITE_C);
    // the label: the distance, above the middle of the line
    const [label] = texts(list);
    expect(label.content).toBe('200 px');
    const box = textBox(label);
    expect(box.x + box.width / 2).toBeCloseTo(200);
    expect(box.y + box.height).toBeLessThan(150);
  });

  it('uses only kinds every version of the document format knows', () => {
    const list = [
      ...stampMeasurement({ kind: 'distance', a: { x: 10, y: 10 }, b: { x: 200, y: 120 } }, labels, style),
      ...stampMeasurement({ kind: 'item', rect: { x: 100, y: 100, width: 120, height: 48 }, at: { x: 110, y: 110 } }, labels, style),
    ];
    for (const a of list) expect(SIDECAR_KINDS).toContain(a.kind);
    expect(new Set(list.map((a) => a.id)).size).toBe(list.length);
  });

  it('thins the arrows of a short distance and puts a vertical one’s label on its right', () => {
    const list = stampMeasurement({ kind: 'distance', a: { x: 200, y: 100 }, b: { x: 200, y: 140 } }, labels, style);
    expect(arrows(list)[0].stroke.width).toBe(2); // 40 px / 20
    expect(texts(list)[0].position.x).toBeGreaterThan(200);
    // under 2 px there is nothing to draw
    expect(stampMeasurement({ kind: 'distance', a: { x: 5, y: 5 }, b: { x: 6, y: 5 } }, labels, style)).toEqual([]);
    expect(stampMeasurement({ kind: 'distance', a: { x: 5, y: 5 }, b: { x: 5, y: 5 } }, labels, style)).toEqual([]);
  });

  it('keeps the label inside the exported area', () => {
    // along the top edge: no room above, the label goes below
    const top = stampMeasurement({ kind: 'distance', a: { x: 100, y: 2 }, b: { x: 300, y: 2 } }, labels, style);
    expect(textBox(texts(top)[0]).y).toBeGreaterThan(2);
    // along the right edge: no room on the right, the label goes left
    const right = stampMeasurement({ kind: 'distance', a: { x: 398, y: 50 }, b: { x: 398, y: 250 } }, labels, style);
    expect(textBox(texts(right)[0]).x + textBox(texts(right)[0]).width).toBeLessThan(398);
    // a picture too small for the label on either side: moved inside
    const tiny: StampStyle = { ...style, area: { x: 0, y: 0, width: 120, height: 24 } };
    const squeezed = stampMeasurement({ kind: 'distance', a: { x: 0, y: 12 }, b: { x: 120, y: 12 } }, labels, tiny);
    expect(within(textBox(texts(squeezed)[0]), tiny.area)).toBe(true);
    for (const list of [top, right]) for (const t of texts(list)) expect(within(textBox(t), area)).toBe(true);
    // away from the edges nothing reaches past the picture: the canvas does not grow
    const mid = stampMeasurement({ kind: 'distance', a: { x: 100, y: 150 }, b: { x: 300, y: 150 } }, labels, style);
    expect(isGrown(canvasExtent(area.width, area.height, mid, null, measure), area.width, area.height)).toBe(false);
  });

  it('stamps an item as its width above and its height on the left', () => {
    const rect = { x: 150, y: 120, width: 120, height: 48 };
    const list = stampMeasurement({ kind: 'item', rect, at: { x: 160, y: 130 } }, labels, style);
    expect(list.map((x) => x.kind)).toEqual(['arrow', 'arrow', 'text', 'arrow', 'arrow', 'text']);
    const [w1, w2, h1, h2] = arrows(list), [wl, hl] = texts(list);
    // the width: a level arrow over the item, as wide as it
    expect(w1.end.y).toBe(w2.end.y); expect(w1.end.y).toBeLessThan(rect.y);
    expect([w1.end.x, w2.end.x]).toEqual([rect.x, rect.x + rect.width]);
    expect(wl.content).toBe('120 px'); expect(textBox(wl).y + textBox(wl).height).toBeLessThan(w1.end.y);
    // the height: an upright arrow left of the item, as high as it
    expect(h1.end.x).toBe(h2.end.x); expect(h1.end.x).toBeLessThan(rect.x);
    expect([h1.end.y, h2.end.y]).toEqual([rect.y, rect.y + rect.height]);
    expect(hl.content).toBe('48 px'); expect(textBox(hl).x + textBox(hl).width).toBeLessThan(h1.end.x);
    // nothing covers the item itself
    for (const a of list) {
      const b = annotationBounds(a, measure);
      expect(b.x + b.width <= rect.x + 1e-6 || b.y + b.height <= rect.y + 1e-6, a.kind).toBe(true);
    }
  });

  it('moves an item’s arrows to the other side, or across it, when the area has no room', () => {
    // in the top-left corner: below and on the right
    const corner = { x: 0, y: 0, width: 120, height: 48 };
    const list = stampMeasurement({ kind: 'item', rect: corner, at: { x: 5, y: 5 } }, labels, style);
    const [w1, , h1] = arrows(list);
    expect(w1.end.y).toBeGreaterThan(corner.y + corner.height);
    expect(h1.end.x).toBeGreaterThan(corner.x + corner.width);
    // an item that fills the picture: across its middle
    const full = stampMeasurement({ kind: 'item', rect: area, at: { x: 5, y: 5 } }, labels, style);
    const [fw, , fh] = arrows(full);
    expect(fw.end.y).toBe(150); expect(fh.end.x).toBe(200);
    for (const l of [list, full]) {
      for (const t of texts(l)) expect(within(textBox(t), area)).toBe(true);
      expect(isGrown(canvasExtent(area.width, area.height, l, null, measure), area.width, area.height)).toBe(false);
    }
  });

  it('takes the side it is given, or nothing when `strict` and the label does not fit there', () => {
    const a = { x: 100, y: 10 }, b = { x: 300, y: 10 };
    expect(dimensionArrow(a, b, '200 px', { x: 0, y: -1 }, style, true)).toBeNull();
    expect(dimensionArrow(a, b, '200 px', { x: 0, y: 1 }, style, true)).toHaveLength(3);
  });
});

describe('the tool', () => {
  it('is in the palette with its own key, without variants', () => {
    expect(PALETTE_TOOLS).toContain('measure');
    expect(TOOLS_WITH_VARIANTS).not.toContain('measure');
    expect(TOOL_KEYS.measure).toBe('m');
    const keys = Object.values(TOOL_KEYS).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain('e'); // E opens the stickers
    expect(keys).not.toContain('d'); // D toggles drawing in the recording studio
    expect(TOOL_LABEL.measure).toBe('Measure');
    expect(GLYPH.measure.length).toBeGreaterThan(0);
  });

  it('is offered in advanced mode only, and simple mode keeps every other tool', () => {
    expect(paletteTools(true)).toEqual(PALETTE_TOOLS);
    expect(paletteTools(false)).toEqual(PALETTE_TOOLS.filter((id) => id !== 'measure'));
    const simple = shortcutGroups(true, false).find((g) => g.title === 'Tools')!.rows;
    expect(simple.map(([, label]) => label)).not.toContain('Measure');
  });

  it('is listed in the shortcuts sheet and explains its keys', () => {
    const tools = shortcutGroups(true, true).find((g) => g.title === 'Tools')!.rows;
    expect(tools).toContainEqual(['M', 'Measure']);
    const rows = toolKeyRows('measure', 'rect', false);
    expect(rows.map(([k]) => k)).toEqual(expect.arrayContaining(['Drag', '⇧ + drag', 'Click', 'Arrows', '↩', 'Space / ⇧↩', 'Esc']));
  });

  it('is not a live-recording draw tool', () => {
    expect(isLiveTool('measure')).toBe(false);
    expect(liveToolForKey('m')).toBeNull();
  });

  it('starts with the default tolerance and the automatic scale', () => {
    expect(DEFAULT_STYLE.measureTolerance).toBe(TOLERANCE.default);
    expect(DEFAULT_STYLE.measureScale).toBe(0);
  });
});
