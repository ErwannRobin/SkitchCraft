// The recording studio (docs/recording-studio.md): events between the helper windows (`rec-bar`, `rec-draw`, `rec-camera`),
// the tools the bar offers, the camera bubble's geometry. The bar owns the state; the other windows follow it.
import { DEFAULT_STYLE, PALETTE, SIZE_FACTORS, TOOL_KEYS, type SizeId, type ToolId, type ToolStyle } from '../annotate/toolState';
import { isTauri } from '../lib/backend';
import type { Color, PointerMode, RecordOptions } from '../lib/types';
import { loadJson, saveJson } from '../ui/storage';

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
export const saveRecordPref = (key: typeof RECORD_AUDIO_KEY | typeof RECORD_CAMERA_KEY | typeof RECORD_SYSTEM_AUDIO_KEY, on: boolean) => saveJson(key, on);

const isColor = (v: unknown): v is Color => !!v && typeof v === 'object' && ['r', 'g', 'b', 'a'].every((k) => typeof (v as Record<string, unknown>)[k] === 'number');
const isToolStyle = (v: unknown): v is Partial<ToolStyle> => {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return isColor(o.color) && (o.outline === undefined || isColor(o.outline)) && typeof o.size === 'string' && o.size in SIZE_FACTORS;
};
/** The stored tool style over the defaults (unreadable or missing: the defaults). */
export function loadToolStyle(): ToolStyle {
  const s = loadJson<Partial<ToolStyle> | null>(TOOL_STYLE_KEY, null, (v): v is Partial<ToolStyle> | null => v === null || isToolStyle(v));
  return s ? { ...DEFAULT_STYLE, ...s } : DEFAULT_STYLE;
}
export const saveToolStyle = (style: ToolStyle) => saveJson(TOOL_STYLE_KEY, style);

// ---- events

export const EV = {
  style: 'studio-style', draw: 'studio-draw', cmd: 'studio-cmd', hello: 'studio-hello', drawOff: 'studio-draw-off', cameraState: 'studio-camera-state',
  key: 'studio-key', cameraPick: 'studio-camera-pick', cameraDevice: 'studio-camera-device',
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

/** Tools the live drawing offers: no redact and no crop (they need the picture's pixels). */
export type LiveTool = 'select' | 'arrow' | 'text' | 'shape' | 'pen' | 'marker';
export const LIVE_TOOLS: LiveTool[] = ['select', 'arrow', 'text', 'shape', 'pen', 'marker'];
export const isLiveTool = (t: ToolId): t is LiveTool => (LIVE_TOOLS as ToolId[]).includes(t);
export const START_TOOL: LiveTool = 'pen';

export interface StudioStyle { tool: LiveTool; style: ToolStyle }
export interface StudioDraw { on: boolean }
export type DrawCmd = 'undo' | 'redo' | 'clear';
export interface StudioDrawCmd { cmd: DrawCmd }
export type BubbleSize = 'S' | 'M' | 'L';
export interface StudioCameraCmd { cmd: 'fullscreen' | 'size'; size?: BubbleSize }
export interface StudioHello { label: string }
export interface StudioCameraState { fullscreen: boolean }
/** A key pressed in the bar, or in the drawing overlay (sent to the bar, which has the same shortcuts). `key` is lower case. */
export interface StudioKey { key: string; mod: boolean; shift: boolean; alt: boolean; fromOverlay?: boolean }
export type StudioLabel = 'rec-bar' | 'rec-draw' | 'rec-camera';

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

export interface ToolItem { id: string; label: string; tool: LiveTool; patch?: Partial<Pick<ToolStyle, 'shape' | 'pen'>> }
/** Row 2 of the bar, in order (labels are translated where they are shown). */
export const TOOL_ITEMS: ToolItem[] = [
  { id: 'arrow', label: 'Arrow', tool: 'arrow' },
  { id: 'roundRect', label: 'Rectangle', tool: 'shape', patch: { shape: 'roundRect' } },
  { id: 'ellipse', label: 'Ellipse', tool: 'shape', patch: { shape: 'ellipse' } },
  { id: 'line', label: 'Line', tool: 'shape', patch: { shape: 'line' } },
  { id: 'pen', label: 'Pen', tool: 'pen', patch: { pen: 'pen' } },
  { id: 'highlighter', label: 'Highlighter', tool: 'pen', patch: { pen: 'highlighter' } },
  { id: 'text', label: 'Text', tool: 'text' },
  { id: 'marker', label: 'Step marker', tool: 'marker' },
];

/** Whether `item` is the picked tool (shape and pen tools also compare their variant). */
export function itemActive(item: ToolItem, tool: LiveTool, style: ToolStyle): boolean {
  if (item.tool !== tool) return false;
  if (item.patch?.shape) return style.shape === item.patch.shape;
  if (item.patch?.pen) return style.pen === item.patch.pen;
  return true;
}
/** The style after picking `item`. */
export const styleForItem = (item: ToolItem, style: ToolStyle): ToolStyle => (item.patch ? { ...style, ...item.patch } : style);
/** Marker tool key (single letter, no modifier) to the live tool it arms; null for any other key. */
export function liveToolForKey(key: string): LiveTool | null {
  const k = key.toLowerCase();
  return LIVE_TOOLS.find((t) => TOOL_KEYS[t] === k) ?? null;
}
/** The item a tool key lands on: the current variant of a shape / pen tool keeps its place, else the first item of that tool. */
export function itemForTool(tool: LiveTool, style: ToolStyle): ToolItem | null {
  return TOOL_ITEMS.find((i) => itemActive(i, tool, style)) ?? TOOL_ITEMS.find((i) => i.tool === tool) ?? null;
}

/** Colour swatches of row 2: Pink, Red, Orange, Yellow, Green, Blue, White. */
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
/** The window of a disc of diameter `d` (clamped) centred at (cx, cy). */
export function bubbleWindow(cx: number, cy: number, d: number): Box {
  const side = clampDiameter(d) + 2 * BUBBLE_SLACK;
  return { x: cx - side / 2, y: cy - side / 2, w: side, h: side };
}
/** The disc's diameter in a window. */
export const diameterOf = (win: Box) => Math.min(win.w, win.h) - 2 * BUBBLE_SLACK;
/** The window scaled by `factor` around its centre, the disc staying within 96 .. 640. */
export function scaleBubble(win: Box, factor: number): Box {
  return bubbleWindow(win.x + win.w / 2, win.y + win.h / 2, diameterOf(win) * factor);
}
/** Same centre, the disc at `d`. */
export const resizeBubble = (win: Box, d: number): Box => bubbleWindow(win.x + win.w / 2, win.y + win.h / 2, d);
/** Where the bubble starts: bottom-left of the recorded area, 24 points from the edges. */
export function startBubble(area: Box, d = BUBBLE_START): Box {
  const dd = clampDiameter(d);
  return { x: area.x + BUBBLE_MARGIN - BUBBLE_SLACK, y: area.y + area.h - BUBBLE_MARGIN - dd - BUBBLE_SLACK, w: dd + 2 * BUBBLE_SLACK, h: dd + 2 * BUBBLE_SLACK };
}
/** How close (points) a dragged bubble comes to a snapping line before it sticks to it. */
export const SNAP_DIST = 14;
/**
 * Snaps a bubble window being dragged inside `area`: the disc's sides to the area's sides (24 points in, like its first
 * place) and its centre to the area's vertical or horizontal centre line, each axis on its own; else it stays where it is.
 */
export function snapBubble(win: Box, area: Box, dist = SNAP_DIST): Box {
  const d = diameterOf(win);
  const axis = (pos: number, start: number, size: number) => {
    const disc = pos + BUBBLE_SLACK;
    const lines = [start + BUBBLE_MARGIN, start + size - BUBBLE_MARGIN - d, start + size / 2 - d / 2];
    let best = disc, gap = dist + 1e-9;
    for (const l of lines) { const g = Math.abs(l - disc); if (g <= gap) { best = l; gap = g; } }
    return best - BUBBLE_SLACK;
  };
  return { ...win, x: axis(win.x, area.x, area.w), y: axis(win.y, area.y, area.h) };
}
/** Width (points) of the band around the disc's edge that resizes it instead of moving it. */
export const RING_GRAB = 10;
/** Whether a press at (x, y) in a bubble window of `w` x `h` is on the disc's edge (resize), not inside it (move). */
export function onRing(x: number, y: number, w: number, h: number, grab = RING_GRAB): boolean {
  const r = (Math.min(w, h) - 2 * BUBBLE_SLACK) / 2;
  return Math.abs(Math.hypot(x - w / 2, y - h / 2) - r) <= grab;
}
/** The resize cursor for a point at angle (x, y) from the disc's centre. */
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
 * Where the control bar goes (logical points, global): centred on the recorded `area`, just above it when there is room on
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
