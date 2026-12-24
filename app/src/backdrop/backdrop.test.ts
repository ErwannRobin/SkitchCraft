import { describe, expect, it } from 'vitest';
import type { Backdrop } from '../lib/types';
import { EMPTY_HISTORY, historyPush, historyRedo, historySetBackdrop, historyUndo } from '../annotate/history';
import { describeStep } from '../annotate/historyLog';
import { fingerprintOf } from '../cloud/sharedChipModel';
import { buildSidecar } from '../lib/cloud';
import { snapshotForExport } from '../lib/shortcuts';
import { baselineFrom, isDirty, shouldKeepHistory } from '../session/dirty';
import { buildRecoveryItems, restoredHistory } from '../session/recoveryItems';
import { IMAGE_COMMANDS, commandDisabledReason } from '../edit/commands';
// the same vectors as the Rust compositor (crates/sc-annotate/tests/backdrop.rs): preview and export share the geometry
import cases from '../../../crates/sc-annotate/tests/fixtures/backdrop_geometry.json';
import {
  BACKDROP_PRESETS, DEFAULT_BACKDROP, DOCUMENT_VERSION, backdropDocumentVersion, backdropGeometry, backdropHasAlpha, backdropLayout, fillCss,
  normalizeBackdrop, sameBackdrop, shadowCss, snapPicture,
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
});

describe('preview CSS', () => {
  it('writes a colour and a gradient like the export paints them', () => {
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
  it('asks for document version 2 only with a backdrop', () => {
    expect(backdropDocumentVersion(null)).toBe(1);
    expect(backdropDocumentVersion(undefined)).toBe(1);
    expect(backdropDocumentVersion(white)).toBe(2);
    expect(DOCUMENT_VERSION).toBe(2);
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
  it('wraps the canvas grown by annotations that pass the picture', () => {
    const plain = snapshotForExport(doc, { annotations: [rect('a', 390, 10)] })!;
    expect(plain.pad?.right).toBeGreaterThan(0);
    const snap = snapshotForExport(doc, { annotations: [rect('a', 390, 10)], backdrop: white })!;
    expect(snap.pad).toEqual({ ...plain.pad, backdrop: white });
    expect(snap.annotations).toEqual(plain.annotations);
    const g = backdropGeometry(white, plain.size!.width, plain.size!.height);
    expect(snap.size).toEqual({ width: g.width, height: g.height });
    expect(snap.backdropPad).toBe(g.pad);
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
