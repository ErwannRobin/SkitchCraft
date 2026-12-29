// The recording studio (docs/recording-studio.md): events between the helper windows (`rec-bar`, `rec-draw`, `rec-camera`),
// the tools the bar offers, the camera bubble's geometry. The bar owns the state; the other windows follow it.
import {
  DEFAULT_STYLE, fillFor, PALETTE, shapeFillOf, shapeFillPatch, SIZE_FACTORS, STAMPS, TOOL_KEYS,
  type PlaceItem, type ShapeFill, type SizeId, type StampId, type ToolId, type ToolStyle,
} from '../annotate/toolState';
import { isTauri } from '../lib/backend';
import type { Annotation, Color, PointerMode, Rect, RecordOptions, RegionShape } from '../lib/types';
import type { SnapGuide } from '../annotate/snap';
import type { ShapeMatch, SmartShape } from '../annotate/recognize';
import { loadJson, saveJson } from '../ui/storage';
import { emojiInfo } from '../lib/emoji';
import { PEN_GLYPH, REDACT_GLYPH, SHAPE_GLYPH } from '../ui/toolGlyphs';

// ---- preferences

/** Per-viewer: record the microphone / show the camera bubble (start screen toggles; the palette and menu commands use them too). */
export const RECORD_AUDIO_KEY = 'skitch.recordAudio';
export const RECORD_CAMERA_KEY = 'skitch.recordCamera';
/** Per-viewer: record the computer's own sound (what it plays). */
export const RECORD_SYSTEM_AUDIO_KEY = 'skitch.recordSystemAudio';
/** Per-viewer: which microphone (an `AudioInput` id; null: the default input) and which camera (a media device id; null: the default one). */
export const RECORD_MIC_DEVICE_KEY = 'skitch.recordMicDevice';
export const RECORD_CAMERA_DEVICE_KEY = 'skitch.recordCameraDevice';
/** The cameras the bubble saw (it can read their names, the bar may not: a page sees them only once it uses the camera). */
export const CAMERA_DEVICES_KEY = 'skitch.cameraDevices';
/** Per-viewer: how recordings show the mouse pointer (`PointerMode`). */
export const RECORD_POINTER_KEY = 'skitch.recordPointer';
/** Per-viewer: the drawings of a recording fade out by themselves (on until the user turns it off). */
export const RECORD_FADE_KEY = 'skitch.recordFade';
/** The last tool style: written by the main window and by the bar, read by the bar to start with. */
export const TOOL_STYLE_KEY = 'skitch.toolStyle';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
export const isDeviceId = (v: unknown): v is string | null => v === null || (typeof v === 'string' && v.length > 0);

export const POINTER_MODES: readonly PointerMode[] = ['normal', 'big', 'hidden'];
export const isPointerMode = (v: unknown): v is PointerMode => typeof v === 'string' && (POINTER_MODES as readonly string[]).includes(v);
/** The stored pointer setting; `normal` where the recorder cannot leave the pointer out. */
export const loadPointer = (videoHidePointer: boolean): PointerMode => (videoHidePointer ? loadJson(RECORD_POINTER_KEY, 'normal', isPointerMode) : 'normal');

/** The stored options; each sound is only offered (and taken) where the recorder can capture it, likewise the pointer setting. */
export function loadRecordOptions(videoAudio: boolean, videoSystemAudio = false, videoHidePointer = false): RecordOptions {
  return {
    audio: videoAudio && loadJson(RECORD_AUDIO_KEY, false, isBool),
    micDevice: videoAudio ? loadJson(RECORD_MIC_DEVICE_KEY, null, isDeviceId) : null,
    systemAudio: videoSystemAudio && loadJson(RECORD_SYSTEM_AUDIO_KEY, false, isBool),
    camera: loadJson(RECORD_CAMERA_KEY, false, isBool),
    pointer: loadPointer(videoHidePointer),
  };
}
export const saveRecordPref = (key: typeof RECORD_AUDIO_KEY | typeof RECORD_CAMERA_KEY | typeof RECORD_SYSTEM_AUDIO_KEY | typeof RECORD_FADE_KEY, on: boolean) => saveJson(key, on);
export const loadFade = (): boolean => loadJson(RECORD_FADE_KEY, true, isBool);

const isColor = (v: unknown): v is Color => !!v && typeof v === 'object' && ['r', 'g', 'b', 'a'].every((k) => typeof (v as Record<string, unknown>)[k] === 'number');
const isToolStyle = (v: unknown): v is Partial<ToolStyle> => {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return isColor(o.color) && (o.outline === undefined || isColor(o.outline)) && typeof o.size === 'string' && o.size in SIZE_FACTORS;
};
/** The variants this version can draw (each one has a glyph). */
const VARIANTS = { shape: SHAPE_GLYPH, pen: PEN_GLYPH, redact: REDACT_GLYPH };
/**
 * The stored tool style over the defaults (unreadable or missing: the defaults). Another version of the app may have
 * stored it: a value this one does not know (a new kind of pen) takes its default, or the bar could not be drawn.
 */
export function loadToolStyle(): ToolStyle {
  const s = loadJson<Partial<ToolStyle> | null>(TOOL_STYLE_KEY, null, (v): v is Partial<ToolStyle> | null => v === null || isToolStyle(v));
  const style: ToolStyle = { ...DEFAULT_STYLE, ...s };
  const known = (k: keyof typeof VARIANTS) => Object.keys(VARIANTS[k]).includes(style[k]);
  if (!known('shape')) style.shape = DEFAULT_STYLE.shape;
  if (!known('pen')) style.pen = DEFAULT_STYLE.pen;
  if (!known('redact')) style.redact = DEFAULT_STYLE.redact;
  return style;
}
export const saveToolStyle = (style: ToolStyle) => saveJson(TOOL_STYLE_KEY, style);

// ---- events

export const EV = {
  style: 'studio-style', draw: 'studio-draw', cmd: 'studio-cmd', hello: 'studio-hello', drawOff: 'studio-draw-off', cameraState: 'studio-camera-state',
  key: 'studio-key', cameraPick: 'studio-camera-pick', cameraDevice: 'studio-camera-device',
  /** bar → rec-draw: the drawings fade out by themselves (`StudioFade`). */
  fade: 'studio-fade',
  /** rec-draw → rec-ui: what to show over the drawings, out of the video (`StudioChrome`). */
  chrome: 'studio-chrome',
  /** rec-draw → bar: the selected elements, for the size button (`StudioSelection`). */
  selection: 'studio-selection',
  /** rec-draw → bar: the shapes the smart drawing brought back by an undo can become (`StudioShapes`); bar → rec-draw: the picked one (`StudioShapePick`). */
  shapes: 'studio-shapes', shapePick: 'studio-shape-pick',
  /** bar → rec-camera: the bubble is selected (`{ on }`); rec-camera → rec-ui: where its selection shows (`StudioCameraBox`). */
  cameraSelected: 'studio-camera-selected', cameraBox: 'studio-camera-box',
  /** app → bar: the global studio shortcut was pressed (switch between drawing and using the apps). */
  toggleDraw: 'studio-toggle-draw',
} as const;

// ---- sources (the bar's menus next to Microphone and Camera)

/** A camera as the menu shows it. */
export interface CameraDevice { id: string; label: string }
/** The bar asks the bubble for this camera (null: the default one). */
export interface StudioCameraDevice { id: string | null }
const isCameraList = (v: unknown): v is CameraDevice[] =>
  Array.isArray(v) && v.every((d) => !!d && typeof d === 'object' && typeof (d as CameraDevice).id === 'string' && typeof (d as CameraDevice).label === 'string');
export const loadCameraDevices = (): CameraDevice[] => loadJson(CAMERA_DEVICES_KEY, [], isCameraList);
export const saveCameraDevices = (list: CameraDevice[]) => saveJson(CAMERA_DEVICES_KEY, list);
/** macOS Desk View: a view of the desk cut from an iPhone's ultra wide camera (Continuity Camera), not a camera to film
 *  oneself with. Only its name tells it apart (the brand name stays in English in every language). */
export const isDeskView = (label: string) => /desk\s*view/i.test(label);
/** The cameras to offer: the ones this page sees (named from `seen` when it cannot read their names, else `Camera n`),
 *  or `seen` when it sees none with an id (a page that never used the camera gets no ids on WebKit). Desk View is left out. */
export function cameraChoices(here: { deviceId: string; label: string }[], seen: CameraDevice[], unnamed: (n: number) => string): CameraDevice[] {
  const ids = here.filter((d) => d.deviceId);
  const list = ids.length ? ids.map((d) => ({ id: d.deviceId, label: d.label || seen.find((s) => s.id === d.deviceId)?.label || '' })) : seen;
  return list.filter((c) => !isDeskView(c.label)).map((c, i) => ({ id: c.id, label: c.label || unnamed(i + 1) }));
}

/**
 * Tools the live drawing offers: no crop (it needs the picture). The overlay does not see the screen's pixels, so redact
 * covers with a solid box (not a blur), and there is no magnifier and no measure tool; `stamp` places the emoji or the
 * stamp picked in the bar.
 */
export type LiveTool = 'select' | 'arrow' | 'text' | 'shape' | 'pen' | 'marker' | 'redact' | 'stamp';
export const LIVE_TOOLS: LiveTool[] = ['select', 'arrow', 'text', 'shape', 'pen', 'marker', 'redact', 'stamp'];
export const isLiveTool = (t: ToolId): t is LiveTool => (LIVE_TOOLS as ToolId[]).includes(t);
export const START_TOOL: LiveTool = 'pen';
/** The global shortcut that switches the drawing mode from any app (Rust `STUDIO_DRAW_SHORTCUT`), as shown in tooltips. */
export const studioDrawShortcut = () => (/Mac/i.test(typeof navigator === 'undefined' ? '' : navigator.platform) ? '⌥⇧⌘D' : 'Ctrl+Alt+Shift+D');

/** What the stamp tool places. */
export type Placing = 'emoji' | 'stamp';
/** `emoji`: the emoji id the stamp tool places; `stamp`: the ready-made stamp it places instead. */
export interface StudioStyle { tool: LiveTool; style: ToolStyle; emoji?: string; stamp?: StampId }
/** What the overlay's stamp tool is armed with, or null (nothing told). */
export const placeItemOf = (p: StudioStyle): PlaceItem | null => (p.stamp ? { type: 'stamp', stamp: p.stamp } : p.emoji ? { type: 'emoji', glyph: p.emoji } : null);
export interface StudioDraw { on: boolean }
export interface StudioFade { on: boolean }
export type DrawCmd = 'undo' | 'redo' | 'clear';
export interface StudioDrawCmd { cmd: DrawCmd }
export type BubbleSize = 'S' | 'M' | 'L';
export interface StudioCameraCmd { cmd: 'fullscreen' | 'size'; size?: BubbleSize }
export interface StudioHello { label: string }
export interface StudioCameraState { fullscreen: boolean }
/** A key pressed in the bar, or in the drawing overlay (sent to the bar, which has the same shortcuts). `key` is lower case. */
export interface StudioKey { key: string; mod: boolean; shift: boolean; alt: boolean; fromOverlay?: boolean }
export type StudioLabel = 'rec-bar' | 'rec-draw' | 'rec-camera' | 'rec-ui';
/** The selection's frame and handles, the snap guides and the marquee of the drawings (overlay CSS px). */
export interface StudioChrome { sel: Annotation[]; guides: SnapGuide[]; marquee: Rect | null; marqueeShape: RegionShape }
/** The first selected element that has a size, its size step, or null (nothing selected). */
export interface StudioSelection { item: Annotation; size: SizeId | null }
/** The shapes offered in the bar, which the video leaves out; null: none (any more). */
export interface StudioShapes { matches: Pick<ShapeMatch, 'shape' | 'score'>[] | null }
/** The shape to replace the free drawing by; null: the popup was closed, the drawing stays. */
export interface StudioShapePick { shape: SmartShape | null }
/** The camera bubble's window (global logical points) while it is selected, else null. */
export interface StudioCameraBox { box: Box | null }

/** Sends an event to another studio window (nothing outside the app). */
export async function sendTo(label: StudioLabel, event: string, payload: unknown = {}): Promise<void> {
  if (!isTauri()) return;
  try { await (await import('@tauri-apps/api/event')).emitTo(label, event, payload); } catch { /* the window is gone */ }
}

/** Listens in this window; resolves to the function that stops it. Without the app (browser preview) it listens to nothing. */
export async function listenStudio<T>(event: string, cb: (payload: T) => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  return getCurrentWebviewWindow().listen<T>(event, (e) => cb(e.payload));
}

// ---- the bar's tools and style

export interface ToolItem { id: string; label: string; tool: LiveTool; patch?: Partial<Pick<ToolStyle, 'shape' | 'pen'>>; /** Stamp tool: what it places. */ places?: Placing }
/** A button of row 2: one tool, or several of a kind (its small arrow opens a row with the others; the button shows the current one). */
export interface ToolGroup { id: string; items: ToolItem[]; /** Its popup also offers how the shapes are filled (`LIVE_FILLS`). */ fills?: boolean }
const one = (item: ToolItem): ToolGroup => ({ id: item.id, items: [item] });
/** Row 2 of the bar, in order (labels are translated where they are shown). */
export const TOOL_GROUPS: ToolGroup[] = [
  one({ id: 'arrow', label: 'Arrow', tool: 'arrow' }),
  { id: 'box', items: [
    { id: 'roundRect', label: 'Rectangle', tool: 'shape', patch: { shape: 'roundRect' } },
    { id: 'ellipse', label: 'Ellipse', tool: 'shape', patch: { shape: 'ellipse' } },
  ] },
  one({ id: 'line', label: 'Line', tool: 'shape', patch: { shape: 'line' } }),
  { id: 'draw', items: [
    { id: 'pen', label: 'Pen', tool: 'pen', patch: { pen: 'pen' } },
    { id: 'highlighter', label: 'Highlighter', tool: 'pen', patch: { pen: 'highlighter' } },
    { id: 'smart', label: 'Smart draw', tool: 'pen', patch: { pen: 'smart' } },
  ] },
  one({ id: 'text', label: 'Text', tool: 'text' }),
  one({ id: 'marker', label: 'Step marker', tool: 'marker' }),
  one({ id: 'redact', label: 'Redact', tool: 'redact' }),
  { id: 'emoji', items: [{ id: 'emoji', label: 'Emoji', tool: 'stamp', places: 'emoji' }] },
];
/** Row 2 in advanced mode: every shape and how it is filled, and the ready-made stamps. */
const ADVANCED_TOOL_GROUPS: ToolGroup[] = [
  ...TOOL_GROUPS.map((g): ToolGroup => (g.id !== 'box' ? g : { id: 'box', fills: true, items: [
    { id: 'roundRect', label: 'Rounded rectangle', tool: 'shape', patch: { shape: 'roundRect' } },
    { id: 'rect', label: 'Rectangle', tool: 'shape', patch: { shape: 'rect' } },
    { id: 'ellipse', label: 'Ellipse', tool: 'shape', patch: { shape: 'ellipse' } },
    { id: 'triangle', label: 'Triangle', tool: 'shape', patch: { shape: 'triangle' } },
  ] })),
  { id: 'stamp', items: [{ id: 'stamp', label: 'Stamp', tool: 'stamp', places: 'stamp' }] },
];
/** The tools of row 2 in the current mode. */
export const toolGroups = (advanced: boolean): ToolGroup[] => (advanced ? ADVANCED_TOOL_GROUPS : TOOL_GROUPS);
/** The fill choices of the live shapes: no magnifier, the overlay does not see what is behind it. */
export const LIVE_FILLS: { id: ShapeFill; label: string }[] = [
  { id: 'outline', label: 'Outline' }, { id: 'filled', label: 'Filled' }, { id: 'highlight', label: 'Highlight' }, { id: 'spotlight', label: 'Spotlight' },
];
/** The fill the live shapes are drawn with (a magnifier set in the main window is only an outline here). */
export const liveFill = (style: ToolStyle): ShapeFill => {
  const f = fillFor(style.shape, shapeFillOf(style));
  return f === 'magnifier' ? 'outline' : f;
};
/** The style after picking a fill in `g`'s popup: its current shape (never the line, which takes none), filled so. */
export const styleForFill = (g: ToolGroup, fill: ShapeFill, tool: LiveTool, style: ToolStyle): ToolStyle =>
  ({ ...styleForItem(groupItem(g, tool, style), style), ...shapeFillPatch(fill) });
/** Every tool of row 2, groups opened, in order. */
export const TOOL_ITEMS: ToolItem[] = TOOL_GROUPS.flatMap((g) => g.items);
/** Whether the group's button opens a popup of choices (several tools, the emoji or the stamps). */
export const groupHasMenu = (g: ToolGroup) => g.items.length > 1 || !!g.items[0].places;
/** The item a group's button shows: the picked one, else the group's tool in the current style, else the first. */
export function groupItem(g: ToolGroup, tool: LiveTool, style: ToolStyle): ToolItem {
  return g.items.find((i) => itemActive(i, tool, style))
    ?? g.items.find((i) => (i.patch?.shape ? style.shape === i.patch.shape : i.patch?.pen ? style.pen === i.patch.pen : false))
    ?? g.items[0];
}

/** The emoji the emoji tool starts with (thumbs up); the bar's picker offers every emoji of assets/emoji. */
export const LIVE_EMOJI_START = '1f44d';
/** Per-viewer: the emoji last picked in the bar. */
export const LIVE_EMOJI_KEY = 'skitch.liveEmoji';
export const loadLiveEmoji = (): string => loadJson(LIVE_EMOJI_KEY, LIVE_EMOJI_START, (v): v is string => typeof v === 'string' && emojiInfo(v) !== null);
/** Per-viewer: the stamp last picked in the bar. */
export const LIVE_STAMP_KEY = 'skitch.liveStamp';
export const STAMP_IDS = Object.keys(STAMPS) as StampId[];
export const loadLiveStamp = (): StampId => loadJson(LIVE_STAMP_KEY, STAMP_IDS[0], (v): v is StampId => (STAMP_IDS as unknown[]).includes(v));

/** Whether `item` is the picked tool (shape and pen tools also compare their variant, the stamp tool what it places). */
export function itemActive(item: ToolItem, tool: LiveTool, style: ToolStyle, placing: Placing = 'emoji'): boolean {
  if (item.tool !== tool) return false;
  if (item.places) return item.places === placing;
  if (item.patch?.shape) return style.shape === item.patch.shape;
  if (item.patch?.pen) return style.pen === item.patch.pen;
  return true;
}
/** The style after picking `item`. */
export const styleForItem = (item: ToolItem, style: ToolStyle): ToolStyle => (item.patch ? { ...style, ...item.patch } : style);
/** Marker tool key (single letter, no modifier) to the live tool it arms; null for any other key. */
export function liveToolForKey(key: string): LiveTool | null {
  const k = key.toLowerCase();
  return k ? LIVE_TOOLS.find((t) => TOOL_KEYS[t] === k) ?? null : null;
}
/** The item a tool key lands on: the current variant of a shape / pen tool keeps its place, else the first item of that tool. */
export function itemForTool(tool: LiveTool, style: ToolStyle, groups: ToolGroup[] = TOOL_GROUPS): ToolItem | null {
  const items = groups.flatMap((g) => g.items);
  return items.find((i) => itemActive(i, tool, style)) ?? items.find((i) => i.tool === tool) ?? null;
}

/** Color swatches of row 2: Pink, Red, Orange, Yellow, Green, Blue, White. */
export const SWATCHES = ['Pink', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'White'].map((n) => PALETTE.find((p) => p.name === n)!);
export const sameColor = (a: Color, b: Color) => a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
const SIZE_ORDER: SizeId[] = ['s', 'm', 'l', 'xl', 'xxl'];
/** The size after `size` when the button cycles S, M, L, XL, XXL. */
export const nextSize = (size: SizeId): SizeId => SIZE_ORDER[(SIZE_ORDER.indexOf(size) + 1) % SIZE_ORDER.length];

/** The bar's height: 44 points per row. */
export const BAR_ROW_H = 44;
export const barHeight = (rows: number) => BAR_ROW_H * rows;

// ---- the camera bubble

/** A rectangle in logical points (global desktop space for a window). */
export interface Box { x: number; y: number; w: number; h: number }
/** Room around the disc inside its window, for the border and the soft shadow. */
export const BUBBLE_SLACK = 16;
export const BUBBLE_MIN = 96;
export const BUBBLE_MAX = 640;
export const BUBBLE_START = 180;
const BUBBLE_MARGIN = 24;
export const BUBBLE_SIZES: Record<BubbleSize, number> = { S: 120, M: BUBBLE_START, L: 280 };

/** The bubble's border: `3 x` the size step's factor, in px. */
export const borderWidth = (size: SizeId) => 3 * SIZE_FACTORS[size];
export const clampDiameter = (d: number) => Math.min(BUBBLE_MAX, Math.max(BUBBLE_MIN, d));
/** The window of a disc of diameter `d` (clamped) centered at (cx, cy). */
export function bubbleWindow(cx: number, cy: number, d: number): Box {
  const side = clampDiameter(d) + 2 * BUBBLE_SLACK;
  return { x: cx - side / 2, y: cy - side / 2, w: side, h: side };
}
/** The disc's diameter in a window: its smaller side (the bubble can be an oval). */
export const diameterOf = (win: Box) => Math.min(win.w, win.h) - 2 * BUBBLE_SLACK;
/** The bubble's width and height (the oval in the window). */
export const discOf = (win: Box) => ({ w: win.w - 2 * BUBBLE_SLACK, h: win.h - 2 * BUBBLE_SLACK });
/** The window of a `w` x `h` bubble centered at (cx, cy). */
const ovalWindow = (cx: number, cy: number, w: number, h: number): Box =>
  ({ x: cx - w / 2 - BUBBLE_SLACK, y: cy - h / 2 - BUBBLE_SLACK, w: w + 2 * BUBBLE_SLACK, h: h + 2 * BUBBLE_SLACK });
/**
 * The window scaled by `factor` around its center, keeping its shape (`round`: a circle of the larger side), each side
 * staying within 96 .. 640 where the shape allows it.
 */
export function scaleBubble(win: Box, factor: number, round = false): Box {
  let { w, h } = discOf(win);
  if (round) w = h = Math.max(w, h);
  const lo = BUBBLE_MIN / Math.min(w, h), hi = BUBBLE_MAX / Math.max(w, h);
  const f = Math.min(Math.max(factor, lo), Math.max(lo, hi));
  return ovalWindow(win.x + win.w / 2, win.y + win.h / 2, w * f, h * f);
}
/** Same center and shape, the smaller side at `d`. */
export const resizeBubble = (win: Box, d: number): Box => scaleBubble(win, d / diameterOf(win));

/** The corners of the bubble's box, where its selection's anchors are: 0 top left, 1 top right, 2 bottom left, 3 bottom right. */
export type Corner = 0 | 1 | 2 | 3;
/**
 * The window after dragging anchor `corner` of the bubble's box (window `start`) by (dx, dy): only that corner moves, the
 * opposite one stays put. Each side stays within 96 .. 640; `round` (Shift) keeps it a circle (the larger side).
 */
export function dragAnchor(start: Box, corner: Corner, dx: number, dy: number, round = false): Box {
  const x0 = start.x + BUBBLE_SLACK, y0 = start.y + BUBBLE_SLACK, x1 = start.x + start.w - BUBBLE_SLACK, y1 = start.y + start.h - BUBBLE_SLACK;
  const left = corner === 0 || corner === 2, top = corner === 0 || corner === 1;
  // the opposite corner is fixed; the dragged one may not cross it
  const fx = left ? x1 : x0, fy = top ? y1 : y0;
  const clamp = (v: number) => Math.min(BUBBLE_MAX, Math.max(BUBBLE_MIN, v));
  let w = clamp(left ? x1 - (x0 + dx) : x1 + dx - x0), h = clamp(top ? y1 - (y0 + dy) : y1 + dy - y0);
  if (round) w = h = Math.max(w, h);
  const x = left ? fx - w : fx, y = top ? fy - h : fy;
  return { x: x - BUBBLE_SLACK, y: y - BUBBLE_SLACK, w: w + 2 * BUBBLE_SLACK, h: h + 2 * BUBBLE_SLACK };
}
/** Where the bubble starts: bottom-left of the recorded area, 24 points from the edges. */
export function startBubble(area: Box, d = BUBBLE_START): Box {
  const dd = clampDiameter(d);
  return { x: area.x + BUBBLE_MARGIN - BUBBLE_SLACK, y: area.y + area.h - BUBBLE_MARGIN - dd - BUBBLE_SLACK, w: dd + 2 * BUBBLE_SLACK, h: dd + 2 * BUBBLE_SLACK };
}
/** How close (points) a dragged bubble comes to a snapping line before it sticks to it. */
export const SNAP_DIST = 14;
/**
 * Snaps a bubble window being dragged inside `area`: the disc's sides to the area's sides (24 points in, like its first
 * place) and its center to the area's vertical or horizontal center line, each axis on its own; else it stays where it is.
 */
export function snapBubble(win: Box, area: Box, dist = SNAP_DIST): Box {
  const disc = discOf(win);
  const axis = (pos: number, start: number, size: number, d: number) => {
    const disc = pos + BUBBLE_SLACK;
    const lines = [start + BUBBLE_MARGIN, start + size - BUBBLE_MARGIN - d, start + size / 2 - d / 2];
    let best = disc, gap = dist + 1e-9;
    for (const l of lines) { const g = Math.abs(l - disc); if (g <= gap) { best = l; gap = g; } }
    return best - BUBBLE_SLACK;
  };
  return { ...win, x: axis(win.x, area.x, area.w, disc.w), y: axis(win.y, area.y, area.h, disc.h) };
}
/** Width (points) of the band around the disc's edge that resizes it instead of moving it. */
export const RING_GRAB = 10;
/** Whether a press at (x, y) in a bubble window of `w` x `h` is on the bubble's edge (resize), not inside it (move). */
export function onRing(x: number, y: number, w: number, h: number, grab = RING_GRAB): boolean {
  const rx = (w - 2 * BUBBLE_SLACK) / 2, ry = (h - 2 * BUBBLE_SLACK) / 2;
  if (!(rx > 0 && ry > 0)) return false;
  const dx = x - w / 2, dy = y - h / 2, d = Math.hypot(dx, dy);
  if (d < 1e-9) return Math.min(rx, ry) <= grab;
  // the distance to the oval along the ray from its center (exact for a circle): the edge is at d / k on that ray
  const k = Math.hypot(dx / rx, dy / ry);
  return Math.abs(d - d / k) <= grab;
}
/** The anchor of the bubble's selection under a press at (x, y) in a bubble window of `w` x `h` (a corner of its box), or null. */
export function anchorAt(x: number, y: number, w: number, h: number, grab = RING_GRAB): Corner | null {
  const s = BUBBLE_SLACK, pts: [number, number][] = [[s, s], [w - s, s], [s, h - s], [w - s, h - s]];
  const i = pts.findIndex(([cx, cy]) => Math.abs(x - cx) <= grab && Math.abs(y - cy) <= grab);
  return i < 0 ? null : (i as Corner);
}
/** The resize cursor for a point at angle (x, y) from the disc's center. */
export function ringCursor(dx: number, dy: number): string {
  const a = ((Math.atan2(dy, dx) * 180) / Math.PI + 180) % 180;
  return a < 22.5 || a >= 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize';
}
/** Scale step of a wheel event (trackpad pinch arrives as a wheel with ctrlKey): about 1 % per delta unit, bounded. */
export const wheelFactor = (deltaY: number) => Math.exp(-Math.max(-60, Math.min(60, deltaY)) * 0.01);
/** Fullscreen: the window becomes `area`; `saved` is what Esc / a second toggle restores. */
export const enterFullscreen = (current: Box, area: Box): { saved: Box; next: Box } => ({ saved: current, next: { ...area } });
/** What comes back from fullscreen: the saved bubble, else the starting place. */
export const exitFullscreen = (saved: Box | null, area: Box): Box => saved ?? startBubble(area);
export const sameBox = (a: Box, b: Box) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** This window's box in logical points (global). */
export async function currentBox(): Promise<Box> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const w = getCurrentWindow();
  const [pos, size, scale] = await Promise.all([w.outerPosition(), w.innerSize(), w.scaleFactor()]);
  const p = pos.toLogical(scale), s = size.toLogical(scale);
  return { x: p.x, y: p.y, w: s.width, h: s.height };
}
/** Moves and resizes this window (logical points). */
export async function applyBox(b: Box): Promise<void> {
  const { getCurrentWindow, LogicalPosition, LogicalSize } = await import('@tauri-apps/api/window');
  const w = getCurrentWindow();
  await Promise.all([w.setPosition(new LogicalPosition(b.x, b.y)), w.setSize(new LogicalSize(b.w, b.h))]);
}

/** Where a window of height `h` whose top is at `y` must start so it stays above `bottom` (and below `top`). */
export const fitBottom = (y: number, h: number, top: number, bottom: number) => Math.max(top, Math.min(y, bottom - h));

/** Room left at the top of a screen for the bar: the macOS menu bar, else a margin. */
export const BAR_TOP_INSET = /Mac/i.test(typeof navigator === 'undefined' ? '' : navigator.platform) ? 40 : 12;
const BAR_MARGIN = 12;

/**
 * Where the control bar goes (logical points, global): centered on the recorded `area`, just above it when there is room on
 * its `screen` (below `topInset`), else just below it, else inside it at the top (a whole screen, a full-screen app).
 */
export function placeBar(bar: { w: number; h: number }, area: Box, screen: Box, topInset = BAR_TOP_INSET): { x: number; y: number } {
  const m = BAR_MARGIN;
  const minX = screen.x + m, maxX = screen.x + screen.w - bar.w - m;
  const x = Math.max(minX, Math.min(area.x + (area.w - bar.w) / 2, Math.max(minX, maxX)));
  const minY = screen.y + topInset, maxY = screen.y + screen.h - m;
  const above = area.y - m - bar.h, below = area.y + area.h + m;
  let y: number;
  if (above >= minY) y = above;
  else if (below + bar.h <= maxY) y = below;
  else y = Math.max(area.y + m, minY);
  return { x: Math.round(x), y: Math.round(Math.min(y, maxY - bar.h)) };
}

/**
 * Makes room in the bar's window for a popup `w` x `h` points next to the bar (`bar`: its size): under it, or above it
 * when its screen has no room below (the window then moves up by `h`). Resolves to true when the popup goes above.
 */
export async function growForPopup(bar: { w: number; h: number }, w: number, h: number): Promise<boolean> {
  if (!isTauri()) return false;
  const { currentMonitor, getCurrentWindow, LogicalPosition, LogicalSize } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();
  const [pos, scale, mon] = await Promise.all([win.outerPosition(), win.scaleFactor(), currentMonitor().catch(() => null)]);
  const p = pos.toLogical(scale);
  let up = false;
  if (mon) {
    const ms = mon.scaleFactor, top = mon.position.y / ms, bottom = top + mon.size.height / ms;
    up = p.y + bar.h + h > bottom && p.y - h >= top;
  }
  await win.setSize(new LogicalSize(Math.max(bar.w, w), bar.h + h));
  if (up) await win.setPosition(new LogicalPosition(p.x, p.y - h));
  return up;
}
/** Back to the bar alone after `growForPopup` (`up`: the popup was above, `h`: its room). */
export async function shrinkAfterPopup(bar: { w: number; h: number }, up: boolean, h: number): Promise<void> {
  if (!isTauri()) return;
  const { getCurrentWindow, LogicalPosition, LogicalSize } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();
  if (up) {
    const p = (await win.outerPosition()).toLogical(await win.scaleFactor());
    await win.setPosition(new LogicalPosition(p.x, p.y + h));
  }
  await win.setSize(new LogicalSize(bar.w, bar.h));
}

/**
 * Resizes this window to `w` x `h` logical points. With `area` (the bar): placed by `placeBar` over that area on this
 * window's monitor. Without: its top-left corner stays where it is, except that it moves up when the new height would run
 * past the bottom of its monitor. `hold()` true (the user is dragging or has moved the window): the position is left alone.
 */
export async function resizeWindow(w: number, h: number, hold: () => boolean = () => false, area: Box | null = null): Promise<void> {
  const { currentMonitor, getCurrentWindow, LogicalPosition, LogicalSize } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();
  const [pos, scale, mon] = await Promise.all([win.outerPosition(), win.scaleFactor(), currentMonitor().catch(() => null)]);
  const before = pos.toLogical(scale);
  await win.setSize(new LogicalSize(w, h));
  if (hold()) return;
  let x = before.x, y = before.y;
  if (mon) {
    const ms = mon.scaleFactor;
    const screen = { x: mon.position.x / ms, y: mon.position.y / ms, w: mon.size.width / ms, h: mon.size.height / ms };
    if (area) ({ x, y } = placeBar({ w, h }, area, screen));
    else y = fitBottom(y, h, screen.y, screen.y + screen.h);
  }
  const after = (await win.outerPosition()).toLogical(scale);
  if (Math.abs(after.x - x) > 0.5 || Math.abs(after.y - y) > 0.5) await win.setPosition(new LogicalPosition(x, y));
}
