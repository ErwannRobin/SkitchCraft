import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_STYLE, shapeFillOf, shapeFillPatch, STAMPS } from '../annotate/toolState';
import {
  BUBBLE_MAX, BUBBLE_MIN, BUBBLE_SLACK, barHeight, borderWidth, bubbleWindow, clampDiameter, diameterOf, enterFullscreen, exitFullscreen, fitBottom, placeBar, itemActive, itemForTool,
  isPointerMode, liveToolForKey, loadRecordOptions, nextSize, RECORD_POINTER_KEY, RECORD_MIC_DEVICE_KEY, cameraChoices, isDeskView, onRing, RECORD_AUDIO_KEY, RECORD_SYSTEM_AUDIO_KEY, ringCursor, saveRecordPref, scaleBubble, snapBubble,
  anchorAt, discOf, dragAnchor, startBubble, styleForItem, TOOL_GROUPS, TOOL_ITEMS, groupHasMenu, groupItem, wheelFactor, loadToolStyle, TOOL_STYLE_KEY, loadFade, RECORD_FADE_KEY, type Box,
  LIVE_FILLS, liveFill, loadLiveStamp, LIVE_STAMP_KEY, placeItemOf, styleForFill, toolGroups,
} from './studio';
import { saveJson } from '../ui/storage';

const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

describe('camera bubble geometry', () => {
  it('clamps the diameter to 96 .. 640', () => {
    expect(clampDiameter(10)).toBe(BUBBLE_MIN);
    expect(clampDiameter(180)).toBe(180);
    expect(clampDiameter(5000)).toBe(BUBBLE_MAX);
  });
  it('gives the window 16 points of slack on each side', () => {
    const w = bubbleWindow(500, 400, 180);
    expect(w.w).toBe(180 + 2 * BUBBLE_SLACK);
    expect(center(w)).toEqual({ x: 500, y: 400 });
    expect(diameterOf(w)).toBe(180);
  });
  it('scales around the center', () => {
    const w = bubbleWindow(300, 300, 180);
    const big = scaleBubble(w, 2);
    expect(diameterOf(big)).toBe(360);
    expect(center(big)).toEqual(center(w));
  });
  it('never scales past the limits', () => {
    const w = bubbleWindow(300, 300, 180);
    expect(diameterOf(scaleBubble(w, 0.01))).toBe(BUBBLE_MIN);
    expect(diameterOf(scaleBubble(w, 100))).toBe(BUBBLE_MAX);
    expect(center(scaleBubble(w, 100))).toEqual(center(w));
  });
  it('starts at the bottom left with a 24 point margin', () => {
    const area = { x: 100, y: 50, w: 1000, h: 700 };
    const b = startBubble(area);
    expect(b.x + BUBBLE_SLACK).toBe(area.x + 24);
    expect(b.y + b.h - BUBBLE_SLACK).toBe(area.y + area.h - 24);
    expect(diameterOf(b)).toBe(180);
  });
  it('wheel factor: scroll up grows, down shrinks, bounded', () => {
    expect(wheelFactor(-10)).toBeGreaterThan(1);
    expect(wheelFactor(10)).toBeLessThan(1);
    expect(wheelFactor(0)).toBe(1);
    expect(wheelFactor(-10000)).toBe(wheelFactor(-60));
  });
});

describe('camera selection anchors', () => {
  const S = BUBBLE_SLACK;
  it('are the corners of the bubble\'s box', () => {
    const w = 200 + 2 * S, h = 140 + 2 * S;
    expect(anchorAt(S, S, w, h)).toBe(0);
    expect(anchorAt(w - S + 5, S - 5, w, h)).toBe(1);
    expect(anchorAt(S, h - S, w, h)).toBe(2);
    expect(anchorAt(w - S, h - S, w, h)).toBe(3);
    expect(anchorAt(w / 2, h / 2, w, h)).toBeNull();
    expect(anchorAt(w / 2, S, w, h)).toBeNull();
  });
  it('dragging one moves that corner only: the opposite one stays, the bubble may become an oval', () => {
    const start = bubbleWindow(400, 300, 180); // disc 310..490 x 210..390
    const b = dragAnchor(start, 3, 60, -20);
    expect(discOf(b)).toEqual({ w: 240, h: 160 });
    expect(b.x + S).toBe(310); expect(b.y + S).toBe(210);
    const tl = dragAnchor(start, 0, -40, 30);
    expect(tl.x + tl.w - S).toBe(490); expect(tl.y + tl.h - S).toBe(390);
    expect(discOf(tl)).toEqual({ w: 220, h: 150 });
  });
  it('Shift keeps it round (the larger side), the opposite corner still fixed', () => {
    const start = bubbleWindow(400, 300, 180);
    const b = dragAnchor(start, 1, 60, 10, true);
    expect(discOf(b)).toEqual({ w: 240, h: 240 });
    expect(b.x + S).toBe(310); expect(b.y + b.h - S).toBe(390);
  });
  it('keeps each side within the limits', () => {
    const start = bubbleWindow(400, 300, 180);
    expect(discOf(dragAnchor(start, 3, -1000, 5000))).toEqual({ w: BUBBLE_MIN, h: BUBBLE_MAX });
  });
  it('scaling keeps an oval\'s shape, or makes it round with Shift', () => {
    const oval = dragAnchor(bubbleWindow(400, 300, 180), 3, 60, 0); // 240 x 180
    expect(discOf(scaleBubble(oval, 1.5))).toEqual({ w: 360, h: 270 });
    // the smaller side stops at 96
    expect(discOf(scaleBubble(oval, 0.1))).toEqual({ w: 128, h: 96 });
    expect(discOf(scaleBubble(oval, 1, true))).toEqual({ w: 240, h: 240 });
  });
  it('the edge of an oval is grabbed along it', () => {
    const w = 240 + 2 * S, h = 120 + 2 * S;
    expect(onRing(w / 2 + 120, h / 2, w, h)).toBe(true);
    expect(onRing(w / 2, h / 2 + 60, w, h)).toBe(true);
    expect(onRing(w / 2, h / 2 + 100, w, h)).toBe(false);
  });
});

describe('fullscreen', () => {
  const area = { x: 0, y: 0, w: 1440, h: 900 };
  it('takes the area and remembers the bubble', () => {
    const bubble = bubbleWindow(200, 700, 220);
    const e = enterFullscreen(bubble, area);
    expect(e.next).toEqual(area);
    expect(e.next).not.toBe(area);
    expect(e.saved).toEqual(bubble);
  });
  it('restores the saved bubble, else the starting place', () => {
    const bubble = bubbleWindow(200, 700, 220);
    expect(exitFullscreen(bubble, area)).toEqual(bubble);
    expect(exitFullscreen(null, area)).toEqual(startBubble(area));
  });
});

describe('border width', () => {
  it('is 3 x the size factor', () => {
    expect(borderWidth('s')).toBe(3);
    expect(borderWidth('m')).toBeCloseTo(4.8);
    expect(borderWidth('xxl')).toBeCloseTo(14.4);
  });
  it('fits in the slack for every size', () => {
    for (const s of ['s', 'm', 'l', 'xl', 'xxl'] as const) expect(borderWidth(s)).toBeLessThan(BUBBLE_SLACK);
  });
});

describe('bar tools', () => {
  it('has the tools of row 2, rectangle / ellipse and pen / highlighter / smart draw sharing a button', () => {
    expect(TOOL_ITEMS.map((i) => i.id)).toEqual(['arrow', 'roundRect', 'ellipse', 'line', 'pen', 'highlighter', 'smart', 'text', 'marker', 'redact', 'emoji']);
    expect(TOOL_GROUPS.map((g) => g.items.map((i) => i.id).join('+'))).toEqual(['arrow', 'roundRect+ellipse', 'line', 'pen+highlighter+smart', 'text', 'marker', 'redact', 'emoji']);
    expect(TOOL_GROUPS.filter(groupHasMenu).map((g) => g.id)).toEqual(['box', 'draw', 'emoji']);
  });
  it('a group button shows the picked tool, else the variant of the style, else its first tool', () => {
    const box = TOOL_GROUPS.find((g) => g.id === 'box')!;
    expect(groupItem(box, 'shape', { ...DEFAULT_STYLE, shape: 'ellipse' }).id).toBe('ellipse');
    expect(groupItem(box, 'pen', { ...DEFAULT_STYLE, shape: 'ellipse' }).id).toBe('ellipse');
    expect(groupItem(box, 'shape', { ...DEFAULT_STYLE, shape: 'line' }).id).toBe('roundRect');
  });
  it('marks the shape and pen variant that is picked', () => {
    const ellipse = TOOL_ITEMS.find((i) => i.id === 'ellipse')!, rect = TOOL_ITEMS.find((i) => i.id === 'roundRect')!;
    const style = styleForItem(ellipse, DEFAULT_STYLE);
    expect(style.shape).toBe('ellipse');
    expect(itemActive(ellipse, 'shape', style)).toBe(true);
    expect(itemActive(rect, 'shape', style)).toBe(false);
    expect(itemActive(ellipse, 'pen', style)).toBe(false);
  });
  it('picking a tool leaves the other style fields alone', () => {
    const hl = TOOL_ITEMS.find((i) => i.id === 'highlighter')!;
    expect(styleForItem(hl, DEFAULT_STYLE)).toEqual({ ...DEFAULT_STYLE, pen: 'highlighter' });
    expect(styleForItem(TOOL_ITEMS[0], DEFAULT_STYLE)).toBe(DEFAULT_STYLE);
  });
  it('maps tool keys to live tools only', () => {
    expect(liveToolForKey('a')).toBe('arrow');
    expect(liveToolForKey('P')).toBe('pen');
    expect(liveToolForKey('n')).toBe('marker');
    expect(liveToolForKey('b')).toBe('redact');
    expect(liveToolForKey('c')).toBeNull(); // crop
    expect(liveToolForKey('')).toBeNull(); // the emoji tool has no key
  });
  it('a tool key keeps the current variant', () => {
    const style = { ...DEFAULT_STYLE, shape: 'line' as const };
    expect(itemForTool('shape', style)?.id).toBe('line');
    expect(itemForTool('pen', { ...DEFAULT_STYLE, pen: 'highlighter' })?.id).toBe('highlighter');
  });
  it('advanced mode adds the other shapes, their fills and the stamps; simple mode keeps its tools', () => {
    expect(toolGroups(false)).toBe(TOOL_GROUPS);
    const adv = toolGroups(true);
    expect(adv.map((g) => g.items.map((i) => i.id).join('+'))).toEqual(['arrow', 'roundRect+rect+ellipse+triangle', 'line', 'pen+highlighter+smart', 'text', 'marker', 'redact', 'emoji', 'stamp']);
    expect(adv.filter((g) => g.fills).map((g) => g.id)).toEqual(['box']);
    expect(adv.filter(groupHasMenu).map((g) => g.id)).toEqual(['box', 'draw', 'emoji', 'stamp']);
    expect(LIVE_FILLS.map((f) => f.id)).toEqual(['outline', 'filled', 'highlight', 'spotlight']);
    const triangle = { ...DEFAULT_STYLE, shape: 'triangle' as const };
    expect(itemForTool('shape', triangle, adv)?.id).toBe('triangle');
    expect(itemForTool('shape', triangle)?.id).toBe('roundRect');
  });
  it('a fill keeps the shape of the button, and never lands on the line', () => {
    const box = toolGroups(true).find((g) => g.id === 'box')!;
    const oval = styleForFill(box, 'spotlight', 'pen', { ...DEFAULT_STYLE, shape: 'ellipse' });
    expect([oval.shape, shapeFillOf(oval)]).toEqual(['ellipse', 'spotlight']);
    expect(styleForFill(box, 'filled', 'shape', { ...DEFAULT_STYLE, shape: 'line' }).shape).toBe('roundRect');
  });
  it('a magnifier set in the main window shows as an outline', () => {
    expect(liveFill({ ...DEFAULT_STYLE, ...shapeFillPatch('magnifier') })).toBe('outline');
    expect(liveFill({ ...DEFAULT_STYLE, ...shapeFillPatch('highlight') })).toBe('highlight');
  });
  it('the emoji and the stamps share the stamp tool, one of them active', () => {
    const [emoji, stamp] = toolGroups(true).slice(-2).map((g) => g.items[0]);
    expect([itemActive(emoji, 'stamp', DEFAULT_STYLE, 'emoji'), itemActive(stamp, 'stamp', DEFAULT_STYLE, 'emoji')]).toEqual([true, false]);
    expect([itemActive(emoji, 'stamp', DEFAULT_STYLE, 'stamp'), itemActive(stamp, 'stamp', DEFAULT_STYLE, 'stamp')]).toEqual([false, true]);
    expect(placeItemOf({ tool: 'stamp', style: DEFAULT_STYLE, emoji: '1f44d', stamp: 'warning' })).toEqual({ type: 'stamp', stamp: 'warning' });
    expect(placeItemOf({ tool: 'stamp', style: DEFAULT_STYLE, emoji: '1f44d' })).toEqual({ type: 'emoji', glyph: '1f44d' });
  });
  it('keeps the last stamp; one it does not know is the first', () => {
    const load = (stored: string | null) => {
      vi.stubGlobal('localStorage', { getItem: (k: string) => (k === LIVE_STAMP_KEY ? stored : null), setItem: () => {} });
      try { return loadLiveStamp(); } finally { vi.unstubAllGlobals(); }
    };
    expect(load('"love"')).toBe('love');
    expect(load('"toString"')).toBe(Object.keys(STAMPS)[0]);
    expect(load(null)).toBe(Object.keys(STAMPS)[0]);
  });
  it('size cycles S M L XL XXL', () => {
    expect(nextSize('s')).toBe('m');
    expect(nextSize('xl')).toBe('xxl');
    expect(nextSize('xxl')).toBe('s');
  });
  it('the bar is 44 points per row', () => {
    expect(barHeight(1)).toBe(44);
    expect(barHeight(2)).toBe(88);
  });
});

describe('bar growth', () => {
  it('moves up only as far as needed to stay on the screen', () => {
    expect(fitBottom(100, 88, 0, 900)).toBe(100);
    expect(fitBottom(850, 88, 0, 900)).toBe(812);
    expect(fitBottom(-20, 88, 0, 900)).toBe(0);
  });
});

describe('snapBubble', () => {
  const area = { x: 0, y: 0, w: 1000, h: 800 };
  const win = (x: number, y: number) => ({ x, y, w: 212, h: 212 }); // a 180 disc
  it('sticks the disc 24 points from a side when close', () => {
    expect(snapBubble(win(24 - 16 + 9, 300), area).x).toBe(8);
    expect(snapBubble(win(1000 - 24 - 180 - 16 - 5, 300), area).x).toBe(1000 - 24 - 180 - 16);
  });
  it('sticks the center to the center lines', () => {
    const b = snapBubble(win(500 - 106 + 10, 400 - 106 - 6), area);
    expect(b.x + b.w / 2).toBe(500);
    expect(b.y + b.h / 2).toBe(400);
  });
  it('stays where it is away from every line', () => {
    expect(snapBubble(win(200, 150), area)).toEqual(win(200, 150));
  });
});

describe('onRing / ringCursor', () => {
  it('finds the disc edge, not its inside', () => {
    // 212 window: disc radius 90, center 106
    expect(onRing(106 + 90, 106, 212, 212)).toBe(true);
    expect(onRing(106 + 95, 106, 212, 212)).toBe(true);
    expect(onRing(106, 106, 212, 212)).toBe(false);
    expect(onRing(106 + 60, 106, 212, 212)).toBe(false);
  });
  it('points the cursor along the radius', () => {
    expect(ringCursor(10, 0)).toBe('ew-resize');
    expect(ringCursor(0, 10)).toBe('ns-resize');
    expect(ringCursor(10, 10)).toBe('nwse-resize');
    expect(ringCursor(-10, 10)).toBe('nesw-resize');
  });
});

describe('record options', () => {
  it('takes each sound only where the recorder can record it', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
    try {
      const pointer = 'normal';
      expect(loadRecordOptions(true, true)).toEqual({ audio: false, micDevice: null, systemAudio: false, camera: false, pointer });
      saveRecordPref(RECORD_AUDIO_KEY, true);
      saveRecordPref(RECORD_SYSTEM_AUDIO_KEY, true);
      expect(loadRecordOptions(true, true)).toEqual({ audio: true, micDevice: null, systemAudio: true, camera: false, pointer });
      expect(loadRecordOptions(true, false)).toEqual({ audio: true, micDevice: null, systemAudio: false, camera: false, pointer });
      expect(loadRecordOptions(false, true)).toEqual({ audio: false, micDevice: null, systemAudio: true, camera: false, pointer });
      // the pointer setting only where the recorder can leave the pointer out
      saveJson(RECORD_POINTER_KEY, 'big');
      expect(loadRecordOptions(false, false, true).pointer).toBe('big');
      expect(loadRecordOptions(false, false, false).pointer).toBe('normal');
      saveJson(RECORD_POINTER_KEY, 'huge');
      expect(loadRecordOptions(false, false, true).pointer).toBe('normal');
      // the picked microphone, only where the microphone can be recorded
      saveJson(RECORD_MIC_DEVICE_KEY, 'usb-mic');
      expect(loadRecordOptions(true).micDevice).toBe('usb-mic');
      expect(loadRecordOptions(false).micDevice).toBeNull();
      saveJson(RECORD_MIC_DEVICE_KEY, '');
      expect(loadRecordOptions(true).micDevice).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names the cameras the bar offers', () => {
    const seen = [{ id: 'a', label: 'FaceTime HD Camera' }, { id: 'b', label: 'iPhone Camera' }];
    const n = (i: number) => `Camera ${i}`;
    // this page sees the ids but not the names: the names the bubble saw
    expect(cameraChoices([{ deviceId: 'a', label: '' }, { deviceId: 'c', label: '' }], seen, n))
      .toEqual([{ id: 'a', label: 'FaceTime HD Camera' }, { id: 'c', label: 'Camera 2' }]);
    expect(cameraChoices([{ deviceId: 'b', label: 'Studio Display Camera' }], seen, n)).toEqual([{ id: 'b', label: 'Studio Display Camera' }]);
    // no ids at all (WebKit, the camera never used here): what the bubble saw
    expect(cameraChoices([{ deviceId: '', label: '' }], seen, n)).toEqual(seen);
  });

  it('leaves Desk View out of the cameras', () => {
    const seen = [{ id: 'a', label: 'FaceTime HD Camera' }, { id: 'd', label: 'Desk View Camera' }];
    const n = (i: number) => `Camera ${i}`;
    expect(cameraChoices([], seen, n)).toEqual([{ id: 'a', label: 'FaceTime HD Camera' }]);
    // named here, or only by what the bubble saw
    expect(cameraChoices([{ deviceId: 'd', label: 'Caméra Desk View' }, { deviceId: 'x', label: '' }], [], n)).toEqual([{ id: 'x', label: 'Camera 1' }]);
    expect(cameraChoices([{ deviceId: 'd', label: '' }, { deviceId: 'a', label: '' }], seen, n)).toEqual([{ id: 'a', label: 'FaceTime HD Camera' }]);
    expect(isDeskView('iPhone Desk View') && isDeskView('DeskView') && !isDeskView('FaceTime HD Camera')).toBe(true);
  });

  it('knows the pointer settings', () => {
    expect(isPointerMode('big') && !isPointerMode('huge') && !isPointerMode(1)).toBe(true);
  });
});

describe('bar placement', () => {
  const screen = { x: 0, y: 0, w: 1440, h: 900 };
  const bar = { w: 600, h: 88 };
  it('sits centered just above the area when there is room', () => {
    expect(placeBar(bar, { x: 400, y: 300, w: 400, h: 300 }, screen, 40)).toEqual({ x: 300, y: 200 });
  });
  it('goes below the area when there is no room above, inside at the top when neither fits', () => {
    expect(placeBar(bar, { x: 400, y: 60, w: 400, h: 300 }, screen, 40)).toEqual({ x: 300, y: 372 });
    expect(placeBar(bar, screen, screen, 40)).toEqual({ x: 420, y: 40 });
  });
  it('stays on the screen', () => {
    expect(placeBar(bar, { x: 0, y: 300, w: 100, h: 100 }, screen, 40).x).toBe(12);
    expect(placeBar(bar, { x: 1400, y: 300, w: 40, h: 100 }, screen, 40).x).toBe(1440 - 600 - 12);
  });
});

describe('stored tool style', () => {
  const load = (stored: unknown) => {
    vi.stubGlobal('localStorage', { getItem: (k: string) => (k === TOOL_STYLE_KEY ? JSON.stringify(stored) : null) });
    try { return loadToolStyle(); } finally { vi.unstubAllGlobals(); }
  };
  it('keeps what this version knows', () => {
    const style = { ...DEFAULT_STYLE, size: 's', shape: 'ellipse', pen: 'highlighter', redact: 'erase' };
    expect(load(style)).toEqual(style);
  });
  it('replaces only the variants another version stored, so the bar can always be drawn', () => {
    expect(load({ ...DEFAULT_STYLE, size: 's', shape: 'ellipse', pen: 'unknownPen' })).toEqual({ ...DEFAULT_STYLE, size: 's', shape: 'ellipse' });
    expect(load({ ...DEFAULT_STYLE, shape: 'unknownShape', pen: null, redact: 'toString' })).toEqual(DEFAULT_STYLE);
  });
});

describe('fade out', () => {
  const load = (stored: string | null) => {
    vi.stubGlobal('localStorage', { getItem: (k: string) => (k === RECORD_FADE_KEY ? stored : null) });
    try { return loadFade(); } finally { vi.unstubAllGlobals(); }
  };
  it('is on by default, and stays off once turned off', () => {
    expect(load(null)).toBe(true);
    expect(load('false')).toBe(false);
  });
});
