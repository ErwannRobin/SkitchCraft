import { describe, expect, it } from 'vitest';
import type { Annotation, Backdrop } from '../lib/types';
import { EMPTY_HISTORY, historyPush, historyRedo, historySetBackdrop, historySetCrop, historyUndo, isRedoOf } from '../annotate/history';
import { describeStep } from '../annotate/historyLog';
import { fingerprintOf } from '../cloud/sharedChipModel';
import { buildSidecar } from '../lib/cloud';
import { isPlainPicture } from '../lib/pdfPagePath';
import { snapshotForExport } from '../lib/shortcuts';
import { baselineFrom, isDirty, shouldKeepHistory } from '../session/dirty';
import { buildRecoveryItems, restoredHistory } from '../session/recoveryItems';
import { IMAGE_COMMANDS, commandDisabledReason } from '../edit/commands';
import { hsvToRgb } from '../ui/color';
// the same vectors as the Rust compositor (crates/sc-annotate/tests/backdrop.rs): preview and export share the geometry
import cases from '../../../crates/sc-annotate/tests/fixtures/backdrop_geometry.json';
import {
  BACKDROP_PRESETS, DEFAULT_BACKDROP, DOCUMENT_VERSION, annotationClipPath, documentVersion, backdropGeometry, backdropHasAlpha, backdropLayout, colorOnBackdrop, cornerClipPath,
  documentBackdrop, fillAt, fillCss, normalizeBackdrop, overFill, sameBackdrop, shadowCss, showsFill, snapPicture,
} from './backdrop';

const white: Backdrop = { fill: { kind: 'color', color: { r: 255, g: 255, b: 255, a: 255 } }, padding: 10, radius: 5, shadow: 50 };
const rect = (id: string, x = 10, y = 10) =>
  ({ id, kind: 'rect', bounds: { x, y, width: 20, height: 10 }, stroke: { color: { r: 255, g: 0, b: 0, a: 255 }, width: 2 } }) as never;

describe('backdropGeometry', () => {
  it('gives the numbers of the Rust compositor for the shared cases', () => {
    expect(cases.length).toBeGreaterThan(5);
    for (const c of cases) {
      const g = backdropGeometry(c.backdrop as Backdrop, c.width, c.height);
      expect(g.pad).toBe(c.geometry.pad);
      expect(g.width).toBe(c.geometry.width);
      expect(g.height).toBe(c.geometry.height);
      for (const k of ['radius', 'shadowBlur', 'shadowOffsetY', 'shadowOpacity'] as const) expect(g[k]).toBeCloseTo(c.geometry[k], 4);
    }
  });
  it('gives the layout of the Rust compositor when annotations grew the canvas around the picture', () => {
    const grown = cases.filter((c) => c.margins && c.layout);
    expect(grown.length).toBeGreaterThan(2);
    for (const c of grown) {
      const m = c.margins!, want = c.layout!;
      const l = backdropLayout(c.backdrop as Backdrop, { x: 0, y: 0, width: c.width, height: c.height },
        { x: -m.left, y: -m.top, width: c.width + m.left + m.right, height: c.height + m.top + m.bottom });
      // the lengths are the picture's, the padding goes around the grown canvas
      expect(l.geometry).toEqual(backdropGeometry(c.backdrop as Backdrop, c.width, c.height));
      expect({ width: l.frame.width, height: l.frame.height, pictureX: l.picture.x - l.frame.x, pictureY: l.picture.y - l.frame.y }).toEqual(want);
      expect(l.picture).toEqual({ x: 0, y: 0, width: c.width, height: c.height });
    }
  });
  it('handles one pixel, a very long picture and the largest radius', () => {
    const most: Backdrop = { ...white, padding: 50, radius: 50, shadow: 100 };
    expect(backdropGeometry(most, 1, 1)).toMatchObject({ pad: 1, radius: 0.5, width: 3, height: 3 });
    expect(backdropGeometry(most, 2000, 3)).toMatchObject({ pad: 2, radius: 1.5, width: 2004, height: 7 });
    expect(backdropGeometry(most, 3, 2000).shadowBlur).toBeCloseTo(0.36, 6);
    // a shadow without padding: the result is the picture's size
    expect(backdropGeometry({ ...white, padding: 0 }, 640, 480)).toMatchObject({ pad: 0, width: 640, height: 480, shadowOpacity: 0.4 });
    expect(backdropLayout({ ...white, padding: 0 }, { x: 0, y: 0, width: 640, height: 480 }).frame).toEqual({ x: 0, y: 0, width: 640, height: 480 });
  });
  it('is relative to the shorter side: a Retina capture gets the same look as a 1× one', () => {
    const one = backdropGeometry(white, 800, 600), two = backdropGeometry(white, 1600, 1200);
    expect(two.pad).toBe(one.pad * 2);
    expect(two.radius).toBe(one.radius * 2);
    expect(two.shadowBlur).toBeCloseTo(one.shadowBlur * 2, 6);
    expect(two.shadowOffsetY).toBeCloseTo(one.shadowOffsetY * 2, 6);
    expect(two.shadowOpacity).toBe(one.shadowOpacity);
  });
  it('grows the picture by the padding on each side and keeps out-of-range values inside their limits', () => {
    expect(backdropGeometry(white, 400, 200)).toMatchObject({ pad: 20, radius: 10, width: 440, height: 240 });
    const wild = backdropGeometry({ ...white, padding: 900, radius: -4, shadow: 400 }, 100, 300);
    expect(wild).toMatchObject({ pad: 50, radius: 0, width: 200, height: 400 });
    expect(wild.shadowOpacity).toBeCloseTo(0.6, 6);
    expect(backdropGeometry({ ...white, shadow: 0 }, 100, 100)).toMatchObject({ shadowBlur: 0, shadowOffsetY: 0, shadowOpacity: 0 });
  });
});

describe('backdropLayout', () => {
  it('puts the frame around the picture, at whole pixels like the export cuts a crop', () => {
    expect(snapPicture({ x: 10.4, y: 20.6, width: 99.2, height: 50 })).toEqual({ x: 10, y: 20, width: 100, height: 51 });
    const l = backdropLayout(white, { x: 30, y: 40, width: 200, height: 100 });
    expect(l.picture).toEqual({ x: 30, y: 40, width: 200, height: 100 });
    expect(l.frame).toEqual({ x: 20, y: 30, width: 220, height: 120 });
  });
  it('keeps the corners and the shadow on the picture when annotations grew the canvas, and pads the grown canvas', () => {
    // a 200 x 100 picture, an arrow reaching 100 px past its right edge: 10 px of padding (10 % of 100) around both
    const l = backdropLayout(white, { x: 0, y: 0, width: 200, height: 100 }, { x: 0, y: 0, width: 300, height: 100 });
    expect(l.picture).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    expect(l.geometry).toEqual(backdropGeometry(white, 200, 100));
    expect(l.frame).toEqual({ x: -10, y: -10, width: 320, height: 120 });
    // without a grown canvas (or with null) the frame is around the picture
    expect(backdropLayout(white, { x: 0, y: 0, width: 200, height: 100 }, null).frame).toEqual({ x: -10, y: -10, width: 220, height: 120 });
  });
});

describe('cornerClipPath', () => {
  const box = { x: 10, y: 20, width: 100, height: 50 };
  it('is the rounded box for a cropped picture: nothing is drawn outside it', () => {
    expect(cornerClipPath(box, 5)).toBe('M15,20H105A5,5 0 0 1 110,25V65A5,5 0 0 1 105,70H15A5,5 0 0 1 10,65V25A5,5 0 0 1 15,20Z');
    expect(cornerClipPath(box, 0)).toBe('M10,20H110V70H10Z');
    // the radius stops at half the shorter side
    expect(cornerClipPath(box, 400)).toBe(cornerClipPath(box, 25));
  });
  it('cuts only the four corners of the picture when annotations may pass its edge', () => {
    const d = cornerClipPath(box, 5, { x: 0, y: 0, width: 300, height: 90 })!;
    // the whole area, then the four corner pieces taken out by the even-odd rule
    expect(d.startsWith('M0,0H300V90H0Z')).toBe(true);
    expect(d.match(/Z/g)).toHaveLength(5);
    expect(d).toContain('M10,20H15A5,5 0 0 0 10,25Z');
    expect(d).toContain('M110,20V25A5,5 0 0 0 105,20Z');
    expect(d).toContain('M110,70H105A5,5 0 0 0 110,65Z');
    expect(d).toContain('M10,70V65A5,5 0 0 0 15,70Z');
    // square corners cut nothing
    expect(cornerClipPath(box, 0, { x: 0, y: 0, width: 300, height: 90 })).toBeNull();
  });
});

describe('a color picked in the color picker', () => {
  it('has whole channels whatever the hue, saturation and brightness, so a document that holds it is read back', () => {
    // the picker's square and hue slider give fractions (a pointer position, 359.9 degrees): `hsvToRgb` rounds them
    for (const hsv of [{ h: 359.9, s: 0.333, v: 0.777 }, { h: 12.34, s: 0.5001, v: 0.9999 }, { h: 210, s: 0.75, v: 0.9 }, { h: 0.01, s: 1 / 3, v: 2 / 3 }]) {
      const color = hsvToRgb(hsv);
      expect([color.r, color.g, color.b, color.a].every(Number.isInteger)).toBe(true);
      const written = JSON.parse(JSON.stringify({ fill: { kind: 'gradient', from: color, to: color, angle: 135 }, padding: 8, radius: 2, shadow: 50 })) as unknown;
      expect(documentBackdrop(written)?.fill).toEqual({ kind: 'gradient', from: color, to: color, angle: 135 });
    }
    // a fraction is not a color: such a document is refused, not opened without its backdrop
    expect(() => documentBackdrop({ fill: { kind: 'color', color: { r: 12.5, g: 0, b: 0, a: 255 } }, padding: 8, radius: 2, shadow: 50 })).toThrow();
  });
});

describe('annotationClipPath', () => {
  const picture = { x: 0, y: 0, width: 200, height: 100 };
  it('cuts the annotations at the edge of the picture when the canvas has not grown, as the export does', () => {
    // a redaction that passes the picture's right edge by 30 px does not grow the canvas: it stops at x = 200
    expect(annotationClipPath(picture, 0)).toBe('M0,0H200V100H0Z');
    expect(annotationClipPath(picture, 0, null)).toBe('M0,0H200V100H0Z');
    // with rounded corners, the rounded box (the same as for a crop)
    expect(annotationClipPath(picture, 5)).toBe(cornerClipPath(picture, 5));
  });
  it('cuts them at the edge of a grown canvas, and in the corners of the picture', () => {
    const canvas = { x: -20, y: 0, width: 260, height: 100 };
    // square corners: the canvas alone (never the whole plane)
    expect(annotationClipPath(picture, 0, canvas)).toBe('M-20,0H240V100H-20Z');
    const d = annotationClipPath(picture, 5, canvas);
    expect(d).toBe(cornerClipPath(picture, 5, canvas));
    expect(d.startsWith('M-20,0H240V100H-20Z')).toBe(true);
  });
});

describe('the color picked on a backdrop', () => {
  const black = { r: 0, g: 0, b: 0, a: 255 }, whiteC = { r: 255, g: 255, b: 255, a: 255 };
  it('finds the fill at a point like the export paints it', () => {
    expect(fillAt({ kind: 'color', color: black }, 200, 100, 3, 4)).toEqual(black);
    const g = (angle: number) => ({ kind: 'gradient', from: black, to: whiteC, angle }) as const;
    // 90deg runs to the right, 180deg to the bottom, 0deg to the top
    expect(fillAt(g(90), 200, 200, 0, 100).r).toBe(0);
    expect(fillAt(g(90), 200, 200, 200, 100).r).toBe(255);
    expect(fillAt(g(90), 200, 200, 100, 7).r).toBe(128);
    expect(fillAt(g(180), 200, 200, 100, 200).r).toBe(255);
    expect(fillAt(g(0), 200, 200, 100, 200).r).toBe(0);
    // 135deg: from the top left corner to the bottom right one
    expect(fillAt(g(135), 200, 200, 0, 0).r).toBe(0);
    expect(fillAt(g(135), 200, 200, 200, 200).r).toBe(255);
    expect(fillAt(g(135), 200, 200, 200, 0).r).toBe(128);
  });
  it('puts a see-through pixel over the fill behind it, as the screen shows it', () => {
    const blue = { r: 20, g: 40, b: 200, a: 255 };
    // a fully transparent pixel shows the fill; an opaque one itself
    expect(overFill({ r: 0, g: 0, b: 0, a: 0 }, blue)).toEqual(blue);
    expect(overFill({ r: 200, g: 100, b: 50, a: 255 }, blue)).toEqual({ r: 200, g: 100, b: 50, a: 255 });
    // half of pure red (drawn multiplied by its alpha: 128, 0, 0) over blue is half and half, not dark red
    expect(overFill({ r: 128, g: 0, b: 0, a: 128 }, blue)).toEqual({ r: 138, g: 20, b: 100, a: 255 });
    // over a see-through fill only what shows counts; nothing at all gives no color
    expect(overFill({ r: 0, g: 0, b: 0, a: 0 }, { ...blue, a: 128 })).toEqual(blue);
    expect(overFill({ r: 0, g: 0, b: 0, a: 0 }, { ...blue, a: 0 })).toBeNull();
  });
  it('picks the fill on the padding, on a grown margin and in the cut corners, the picture elsewhere', () => {
    const blue = { r: 20, g: 40, b: 200, a: 255 }, red = { r: 200, g: 0, b: 0, a: 255 };
    // a 200 x 100 picture, padding 10, corner radius 20; the canvas grown 30 px to the right by an annotation
    const look = { fill: { kind: 'color', color: blue }, padding: 10, radius: 20, shadow: 0 } as const;
    const plain = backdropLayout(look, { x: 0, y: 0, width: 200, height: 100 });
    const grown = backdropLayout(look, { x: 0, y: 0, width: 200, height: 100 }, { x: 0, y: 0, width: 230, height: 100 });
    // the padding
    expect(showsFill(plain, -5, 50)).toBe(true);
    expect(showsFill(plain, 100, 105)).toBe(true);
    // outside the frame: nothing of the backdrop
    expect(showsFill(plain, -11, 50)).toBe(false);
    expect(showsFill(plain, 210, 50)).toBe(false);
    // the margin of the grown canvas, and the padding around it
    expect(showsFill(plain, 215, 50)).toBe(false);
    expect(showsFill(grown, 215, 50)).toBe(true);
    expect(showsFill(grown, 235, 50)).toBe(true);
    // the picture, up to its edges
    expect(showsFill(plain, 100, 50)).toBe(false);
    expect(showsFill(plain, 100, 0.5)).toBe(false);
    expect(showsFill(plain, 0.5, 50)).toBe(false);
    // the four cut corners (inside the picture's box, outside its rounded one), not the rounded part next to them
    for (const [x, y] of [[1, 1], [199, 1], [199, 99], [1, 99]]) expect(showsFill(plain, x, y)).toBe(true);
    for (const [x, y] of [[7, 7], [193, 7], [193, 93], [7, 93]]) expect(showsFill(plain, x, y)).toBe(false);
    // square corners cut nothing
    expect(showsFill(backdropLayout({ ...look, radius: 0 }, { x: 0, y: 0, width: 200, height: 100 }), 1, 1)).toBe(false);
    // a crop is the picture: what lies around it inside the frame is the fill, whatever the picture has there
    const cropped = backdropLayout(look, { x: 50, y: 20, width: 100, height: 60 });
    expect(showsFill(cropped, 46, 50)).toBe(true);
    expect(showsFill(cropped, 100, 50)).toBe(false);

    // the color: the fill where it shows (the hidden pixel of a cut corner does not count), the pixel elsewhere
    expect(colorOnBackdrop(plain, look.fill, -5, 50, null)).toEqual(blue);
    expect(colorOnBackdrop(plain, look.fill, 1, 1, red)).toEqual(blue);
    expect(colorOnBackdrop(plain, look.fill, 100, 50, red)).toEqual(red);
    expect(colorOnBackdrop(plain, look.fill, 100, 50, { r: 128, g: 0, b: 0, a: 128 })).toEqual({ r: 138, g: 20, b: 100, a: 255 });
    expect(colorOnBackdrop(plain, look.fill, -11, 50, null)).toBeNull();
    // a gradient: the fill at that place of the frame (220 x 120), opaque even when the fill is see-through
    const fade = { kind: 'gradient', from: { r: 0, g: 0, b: 0, a: 255 }, to: { r: 255, g: 255, b: 255, a: 255 }, angle: 90 } as const;
    expect(colorOnBackdrop(plain, fade, -10, 50, null)).toEqual({ r: 0, g: 0, b: 0, a: 255 });
    expect(colorOnBackdrop(plain, fade, 209.999, 50, null)).toEqual({ r: 255, g: 255, b: 255, a: 255 });
    expect(colorOnBackdrop(plain, { kind: 'color', color: { ...blue, a: 128 } }, -5, 50, null)).toEqual(blue);
    expect(colorOnBackdrop(plain, { kind: 'color', color: { ...blue, a: 0 } }, -5, 50, null)).toBeNull();
  });
});

describe('preview CSS', () => {
  it('writes a color and a gradient like the export paints them', () => {
    expect(fillCss(white.fill)).toBe('rgb(255, 255, 255)');
    expect(fillCss({ kind: 'color', color: { r: 1, g: 2, b: 3, a: 0 } })).toBe('rgba(1, 2, 3, 0)');
    expect(fillCss({ kind: 'gradient', from: { r: 255, g: 0, b: 0, a: 255 }, to: { r: 0, g: 0, b: 255, a: 255 }, angle: 135 }))
      .toBe('linear-gradient(135deg, rgb(255, 0, 0), rgb(0, 0, 255))');
  });
  it('scales the shadow with the zoom and leaves it out at strength 0', () => {
    const g = backdropGeometry(white, 1000, 500); // side 500: blur 30, offset 10, opacity .4
    expect(shadowCss(g, 1)).toBe('0 10px 30px rgba(0, 0, 0, 0.4)');
    expect(shadowCss(g, 0.5)).toBe('0 5px 15px rgba(0, 0, 0, 0.4)');
    expect(shadowCss(backdropGeometry({ ...white, shadow: 0 }, 1000, 500), 1)).toBeUndefined();
  });
  it('knows when the backdrop lets transparency through', () => {
    expect(backdropHasAlpha(white)).toBe(false);
    expect(backdropHasAlpha({ ...white, fill: { kind: 'color', color: { r: 0, g: 0, b: 0, a: 0 } } })).toBe(true);
  });
});

describe('presets and stored values', () => {
  it('has a few presets, each one a valid backdrop with its own name', () => {
    expect(BACKDROP_PRESETS.length).toBeGreaterThanOrEqual(4);
    expect(new Set(BACKDROP_PRESETS.map((p) => p.id)).size).toBe(BACKDROP_PRESETS.length);
    expect(new Set(BACKDROP_PRESETS.map((p) => p.label)).size).toBe(BACKDROP_PRESETS.length);
    for (const p of BACKDROP_PRESETS) expect(normalizeBackdrop(p.backdrop)).toEqual(p.backdrop);
    expect(BACKDROP_PRESETS.some((p) => p.backdrop.fill.kind === 'color')).toBe(true);
    expect(normalizeBackdrop(DEFAULT_BACKDROP)).toEqual(DEFAULT_BACKDROP);
  });
  it('refuses what is not a backdrop and brings numbers back inside their ranges', () => {
    for (const bad of [null, undefined, 3, 'x', {}, { fill: { kind: 'image' } }, { fill: { kind: 'color', color: { r: 300, g: 0, b: 0, a: 255 } } }]) {
      expect(normalizeBackdrop(bad)).toBeNull();
    }
    expect(normalizeBackdrop({ fill: white.fill, padding: 80, radius: -1, shadow: 'much' })).toEqual({ ...white, padding: 50, radius: 0, shadow: 0 });
    const g = normalizeBackdrop({ fill: { kind: 'gradient', from: white.fill.kind === 'color' ? white.fill.color : null, to: { r: 0, g: 0, b: 0, a: 255 }, angle: -90 }, padding: 4, radius: 1, shadow: 20 });
    expect(g?.fill).toMatchObject({ kind: 'gradient', angle: 270 });
  });
  it('compares backdrops by value', () => {
    expect(sameBackdrop(null, undefined)).toBe(true);
    expect(sameBackdrop(white, { ...white })).toBe(true);
    expect(sameBackdrop(white, { ...white, padding: 11 })).toBe(false);
    expect(sameBackdrop(white, null)).toBe(false);
  });
  it('refuses a document whose backdrop it cannot read instead of opening it without one', () => {
    expect(documentBackdrop(undefined)).toBeNull();
    expect(documentBackdrop(null)).toBeNull();
    expect(documentBackdrop(white)).toEqual(white);
    // a fill of a kind added later, a color that is not one, no fill at all: the next save would lose the backdrop
    for (const bad of [{ fill: { kind: 'picture', blur: 12 }, padding: 8 }, { fill: { kind: 'color', color: { r: 300, g: 0, b: 0, a: 255 } } }, { fill: { kind: 'color', color: '#fff' } }, { padding: 8 }, 'sunset', 0]) {
      let refused: unknown = null;
      try { documentBackdrop(bad); } catch (e) { refused = e; }
      expect(refused).toMatchObject({ code: 'invalid', message: expect.stringContaining('newer SkitchCraft') });
    }
  });
  it('asks for document version 2 only with a backdrop', () => {
    expect(documentVersion(null, [])).toBe(1);
    expect(documentVersion(undefined, [])).toBe(1);
    expect(documentVersion(white, [])).toBe(2);
    const at = (x: number, y: number) => ({ x, y }), C = { r: 0, g: 0, b: 0, a: 255 };
    const arrow = { kind: 'arrow' as const, id: 'a', start: at(0, 0), end: at(90, 0), via: at(30, 20), stroke: { color: C, width: 4 } };
    expect(documentVersion(null, [arrow])).toBe(1);
    expect(documentVersion(null, [{ ...arrow, via2: at(60, -20) }])).toBe(3);
    expect(documentVersion(white, [{ ...arrow, via2: at(60, -20) }])).toBe(3);
    expect(documentVersion(null, [{ ...arrow, via: null, via2: at(60, -20) }])).toBe(1); // no second bend without a first
    const triangle = { kind: 'triangle' as const, id: 't', bounds: { x: 0, y: 0, width: 9, height: 9 }, stroke: { color: C, width: 4 }, fill: null };
    expect(documentVersion(null, [triangle])).toBe(4);
    expect(documentVersion(white, [{ ...arrow, via2: at(60, -20) }, triangle])).toBe(4);
    const languages: Annotation = { kind: 'highlight', id: 'l', bounds: { x: 0, y: 0, width: 0, height: 0 }, color: { r: 0, g: 0, b: 0, a: 0 }, languages: { main: 'en', others: ['fr'] } };
    expect(documentVersion(null, [languages])).toBe(5);
    expect(DOCUMENT_VERSION).toBe(5);
  });
});

describe('history', () => {
  it('sets, changes and removes the backdrop in one undo step each', () => {
    const drawn = historyPush(EMPTY_HISTORY, [rect('a')]);
    const set = historySetBackdrop(drawn, white);
    expect(set.backdrop).toEqual(white);
    expect(set.list).toBe(drawn.list);
    expect(set.past.length).toBe(drawn.past.length + 1);
    expect(historySetBackdrop(set, { ...white })).toBe(set); // nothing changes: no step
    const changed = historySetBackdrop(set, { ...white, padding: 20 });
    const removed = historySetBackdrop(changed, null);
    expect(removed.backdrop).toBeNull();
    const u1 = historyUndo(removed), u2 = historyUndo(u1), u3 = historyUndo(u2);
    expect(u1.backdrop?.padding).toBe(20);
    expect(u2.backdrop?.padding).toBe(10);
    expect(u3.backdrop).toBeNull();
    expect(u3.list).toEqual(drawn.list);
    expect(historyRedo(u3).backdrop).toEqual(white);
    expect(historyRedo(historyRedo(historyRedo(u3))).backdrop).toBeNull();
  });
  it('keeps the backdrop through later annotation steps', () => {
    const set = historySetBackdrop(EMPTY_HISTORY, white);
    const drawn = historyPush(set, [rect('a')]);
    expect(drawn.backdrop).toEqual(white);
    expect(historyUndo(drawn).backdrop).toEqual(white);
    expect(historyUndo(historyUndo(drawn)).backdrop).toBeNull();
  });
  it('does not take a new backdrop for a redo when the next step kept the same annotations', () => {
    // three steps: an annotation, a crop, a backdrop; then back to the first (a jump in the history)
    const crop = { x: 0, y: 0, width: 50, height: 50 };
    let h = historyPush(EMPTY_HISTORY, [rect('a')]);
    h = historySetCrop(h, crop);
    h = historySetBackdrop(h, white);
    const back = historyUndo(historyUndo(h));
    expect(back.future).toHaveLength(2);
    expect(back.future[0]).toBe(back.list); // the crop step kept the list: the list alone cannot tell
    // going forward is a redo: nothing is dropped, nothing is asked
    expect(isRedoOf(back, historyRedo(back))).toBe(true);
    // a new backdrop, a removed crop, other annotations: each drops the two later steps, so each must ask
    const other: Backdrop = { ...white, padding: 3 };
    const changed = historySetBackdrop(back, other);
    expect(changed.future).toHaveLength(0);
    expect(isRedoOf(back, changed)).toBe(false);
    expect(isRedoOf(back, historySetCrop(back, { ...crop }))).toBe(false);
    expect(isRedoOf(back, historyPush(back, [rect('b')]))).toBe(false);
    // from the crop step, where the next step is the backdrop: the same
    const mid = historyUndo(h);
    expect(isRedoOf(mid, historyRedo(mid))).toBe(true);
    expect(isRedoOf(mid, historySetBackdrop(mid, other))).toBe(false);
    expect(isRedoOf(mid, historySetCrop(mid, null))).toBe(false);
    // nothing after the current step: never a redo
    expect(isRedoOf(h, historySetBackdrop(h, other))).toBe(false);
  });
  it('names the steps', () => {
    const none = { list: [], crop: null, image: null, backdrop: null }, on = { ...none, backdrop: white };
    expect(describeStep(none, on).text).toBe('Backdrop added');
    expect(describeStep(on, { ...on, backdrop: { ...white, shadow: 0 } }).text).toBe('Backdrop changed');
    expect(describeStep(on, none).text).toBe('Backdrop removed');
  });
});

describe('unsaved changes and recovery', () => {
  it('counts a backdrop as an unsaved change', () => {
    const set = historySetBackdrop(EMPTY_HISTORY, white);
    expect(isDirty(set, baselineFrom(EMPTY_HISTORY))).toBe(true);
    expect(isDirty(set, baselineFrom(set))).toBe(false);
    expect(isDirty(historySetBackdrop(set, null), baselineFrom(set))).toBe(true);
    expect(shouldKeepHistory(set, baselineFrom(EMPTY_HISTORY))).toBe(true);
  });
  it('survives a recovery snapshot', () => {
    const set = historySetBackdrop(EMPTY_HISTORY, white);
    const [item] = buildRecoveryItems([{ navKey: '/p/a.png', history: set, origin: null, stat: null }], new Map());
    expect(item.backdrop).toEqual(white);
    const back = restoredHistory({ annotations: item.annotations, crop: item.crop ?? null, image: null, backdrop: JSON.parse(JSON.stringify(item.backdrop)) });
    expect(back.backdrop).toEqual(white);
    expect(restoredHistory({ annotations: [], crop: null, image: null, backdrop: { nonsense: true } as never }).backdrop).toBeNull();
    expect(restoredHistory({ annotations: [], crop: null, image: null }).backdrop).toBeNull();
  });
});

describe('export snapshot', () => {
  const doc = { docId: 1, width: 400, height: 200 };
  it('rides in the padding value every output path already sends', () => {
    const snap = snapshotForExport(doc, { annotations: [], backdrop: white })!;
    expect(snap.pad).toEqual({ left: 0, top: 0, right: 0, bottom: 0, backdrop: white });
    expect(snap.backdropPad).toBe(20);
    expect(snap.size).toEqual({ width: 440, height: 240 });
  });
  it('wraps the crop', () => {
    const snap = snapshotForExport(doc, { annotations: [], crop: { x: 10, y: 10, width: 100, height: 50 }, backdrop: white })!;
    expect(snap.crop).toEqual({ x: 10, y: 10, width: 100, height: 50 });
    expect(snap.pad).toMatchObject({ left: 0, top: 0, right: 0, bottom: 0, backdrop: white });
    expect(snap.backdropPad).toBe(5);
    expect(snap.size).toEqual({ width: 110, height: 60 });
  });
  it('keeps the look of the picture when annotations grew the canvas, and pads the grown canvas', () => {
    const plain = snapshotForExport(doc, { annotations: [rect('a', 390, 10)] })!;
    expect(plain.pad?.right).toBeGreaterThan(0);
    const snap = snapshotForExport(doc, { annotations: [rect('a', 390, 10)], backdrop: white })!;
    // the margins say where the picture is in the grown canvas: the export puts the corners and the shadow there
    expect(snap.pad).toEqual({ ...plain.pad, backdrop: white });
    expect(snap.annotations).toEqual(plain.annotations);
    // the lengths are those of the picture alone (400 x 200: 20 px), around the grown canvas
    const g = backdropGeometry(white, doc.width, doc.height);
    expect(snap.backdropPad).toBe(g.pad);
    expect(snap.backdropPad).toBe(20);
    expect(snap.size).toEqual({ width: plain.size!.width + 40, height: plain.size!.height + 40 });
    // the same as the preview's frame
    const l = backdropLayout(white, { x: 0, y: 0, width: 400, height: 200 }, { x: 0, y: 0, width: plain.size!.width, height: plain.size!.height });
    expect(snap.size).toEqual({ width: l.frame.width, height: l.frame.height });
  });
  it('is left out where it does not apply (PDF pages, animations) and adds nothing without one', () => {
    const off = snapshotForExport(doc, { annotations: [], backdrop: white }, undefined, { grow: false })!;
    expect(off.pad).toBeNull();
    expect(off.backdrop).toBeUndefined();
    expect(snapshotForExport(doc, { annotations: [], backdrop: null })).toEqual(snapshotForExport(doc, { annotations: [] }));
  });
});

describe('cloud', () => {
  it('moves the notes of a share page by the padding, so they stay on the picture', () => {
    const flat = buildSidecar([rect('a', 10, 10)], null, 400, 200);
    const framed = buildSidecar([rect('a', 10, 10)], null, 440, 240, 20);
    expect(flat.annotations[0]).toMatchObject({ x: 10, y: 10 });
    expect(framed.annotations[0]).toMatchObject({ x: 30, y: 30 });
    const cropped = buildSidecar([rect('a', 10, 10)], { x: 5, y: 5, width: 100, height: 50 }, 110, 60, 5);
    expect(cropped.annotations[0]).toMatchObject({ x: 10, y: 10 });
  });
  it('makes a shared link "changed" when the backdrop changes, and leaves older fingerprints as they were', () => {
    const base = { list: [], crop: null, image: null };
    expect(fingerprintOf({ ...base, backdrop: null })).toBe(fingerprintOf(base));
    expect(fingerprintOf({ ...base, backdrop: white })).not.toBe(fingerprintOf(base));
    expect(fingerprintOf({ ...base, backdrop: { ...white, padding: 12 } })).not.toBe(fingerprintOf({ ...base, backdrop: white }));
  });
});

describe('what has a backdrop', () => {
  it('is a plain picture: one test for the panel, the preview and every export', () => {
    const pdfPages = new Set(['/tmp/SkitchCraft-pdf/7/Report p0003.png']), animated = new Set(['/pictures/loop.gif']);
    expect(isPlainPicture('/pictures/shot.png', pdfPages, animated)).toBe(true);
    expect(isPlainPicture('/pictures/loop.gif', pdfPages, animated)).toBe(false);
    expect(isPlainPicture('/tmp/SkitchCraft-pdf/7/Report p0003.png', pdfPages, animated)).toBe(false);
    // the picture of a PDF page opened without its PDF: not a page of an open PDF, still not a plain picture
    expect(isPlainPicture('/tmp/SkitchCraft-pdf/7/Report p0004.png', pdfPages, animated)).toBe(false);
    expect(isPlainPicture('C:\\Temp\\SkitchCraft-pdf\\7\\Report p0004.png', new Set(), new Set())).toBe(false);
  });
});

describe('the command', () => {
  it('sits beside Extend canvas and stays available while layers are selected', () => {
    const ids = IMAGE_COMMANDS.map((c) => c.id);
    expect(ids.indexOf('backdrop')).toBe(ids.indexOf('extend') + 1);
    const doc = { docId: 1, path: '/a.png', fileName: 'a.png', width: 400, height: 200, hasAlpha: false } as never;
    expect(commandDisabledReason('backdrop', { doc, busy: false, capabilities: null })).toBeNull();
    expect(commandDisabledReason('backdrop', { doc, busy: false, capabilities: null, layers: 2 })).toBeNull();
    expect(commandDisabledReason('extend', { doc, busy: false, capabilities: null, layers: 2 })).not.toBeNull();
    expect(commandDisabledReason('backdrop', { doc: null, busy: false, capabilities: null })).not.toBeNull();
  });
});
