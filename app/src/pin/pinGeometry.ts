// Pure rules of a pinned picture's window (PinView.tsx): its size always keeps the picture's ratio, it stays where it can be
// reached, its opacity moves by steps, and a double-click that ends a drag does not close it. Lengths are logical px.

export interface Size { w: number; h: number }
export interface Box extends Size { x: number; y: number }
export interface ScaleLimits { min: number; max: number }

/** A pin is never smaller than this: its long side, and its short side while the long one still fits. Keep in sync with `pin.rs`. */
export const MIN_LONG = 64, MIN_SHORT = 16;
/** A pin is never more than this many times its real size, and never larger than the screen. */
export const MAX_ZOOM = 8;
/** One press of + or −. */
export const KEY_ZOOM = 1.1;
/** One wheel notch changes the size by at most this much. */
const WHEEL_MAX = 1.25;
/** Arrow keys move the pin by this much; with Shift, by `MOVE_BIG`. */
export const MOVE_STEP = 10, MOVE_BIG = 50;
/** This much of a pin stays on a screen, so it can always be grabbed. */
export const KEEP = 48;
/** A pin never fades below this, or it could be lost: the first mark of the opacity slider. */
export const MIN_OPACITY = 0.25;
/** Marks of the option bar's sliders (1 = 100 %), evenly spaced on the slider. */
export const SIZE_MARKS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3] as const;
export const OPACITY_MARKS = [0.25, 0.5, 0.75, 1] as const;
/** Opacities offered in the menu. */
export const OPACITY_PRESETS = [...OPACITY_MARKS].reverse();
/** A slider this close to a mark (in marks) takes its value. */
export const SNAP = 0.15;
/** The option bar, over the top of the picture: its height, and the least width it needs (it is as wide as the window). */
export const BAR: Size = { w: 440, h: 54 };
/** The pointer moved this far with the button down: a drag, not a click. */
export const DRAG_SLOP = 4;
/** A double-click this soon after a drag belongs to the drag. */
export const DRAG_GUARD_MS = 600;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * The scales a pin can take (1 = the picture's real size `natural`): large enough to grab, at most `MAX_ZOOM` and never
 * larger than `screen` (null: unknown). A tiny picture can still reach its smallest size.
 */
export function scaleLimits(natural: Size, screen: Size | null): ScaleLimits {
  const long = Math.max(natural.w, natural.h, 1e-6), short = Math.max(Math.min(natural.w, natural.h), 1e-6);
  const fit = screen ? Math.min(screen.w / Math.max(natural.w, 1e-6), screen.h / Math.max(natural.h, 1e-6)) : Infinity;
  const max = Math.min(MAX_ZOOM, fit);
  const min = Math.min(Math.max(MIN_LONG / long, MIN_SHORT / short), max);
  return { min, max };
}

export const clampScale = (scale: number, lim: ScaleLimits): number => clamp(scale, lim.min, lim.max);

/** The window's size at `scale`: both sides come from the picture's real size, so the ratio never drifts. */
export function sizeAt(natural: Size, scale: number): Size {
  return { w: Math.max(1, Math.round(natural.w * scale)), h: Math.max(1, Math.round(natural.h * scale)) };
}

/** How much a wheel step changes the size: up is larger. `pinch`: a trackpad pinch (a wheel with Ctrl), which sends small steps. */
export function wheelFactor(deltaY: number, pinch = false): number {
  if (!Number.isFinite(deltaY)) return 1;
  return clamp(Math.exp(-deltaY * (pinch ? 0.01 : 0.002)), 1 / WHEEL_MAX, WHEEL_MAX);
}

/** The scale after a wheel step. */
export const wheelScale = (scale: number, deltaY: number, lim: ScaleLimits, pinch = false): number =>
  clampScale(scale * wheelFactor(deltaY, pinch), lim);

/** The scale after + (`dir` 1) or − (`dir` -1). */
export const stepScale = (scale: number, dir: 1 | -1, lim: ScaleLimits): number =>
  clampScale(dir > 0 ? scale * KEY_ZOOM : scale / KEY_ZOOM, lim);

/** `box` with a new size, around the same center. */
export function resizeBox(box: Box, size: Size): Box {
  return { x: Math.round(box.x + (box.w - size.w) / 2), y: Math.round(box.y + (box.h - size.h) / 2), w: size.w, h: size.h };
}

/** The move an arrow key asks for (`big`: with Shift), or null for another key. */
export function arrowDelta(key: string, big: boolean): { dx: number; dy: number } | null {
  const d = big ? MOVE_BIG : MOVE_STEP;
  switch (key) {
    case 'ArrowLeft': return { dx: -d, dy: 0 };
    case 'ArrowRight': return { dx: d, dy: 0 };
    case 'ArrowUp': return { dx: 0, dy: -d };
    case 'ArrowDown': return { dx: 0, dy: d };
    default: return null;
  }
}

/**
 * `box` moved as little as needed so that `KEEP` px of it (or all of it, when smaller) are on one of `screens`: a pin
 * can go from a screen to the next, but never where no screen shows it.
 */
export function keepReachable(box: Box, screens: readonly Box[]): Box {
  const kw = Math.min(KEEP, box.w), kh = Math.min(KEEP, box.h);
  let best: Box | null = null, bestMove = Infinity;
  for (const s of screens) {
    const x = clamp(box.x, s.x - box.w + kw, s.x + s.w - kw), y = clamp(box.y, s.y - box.h + kh, s.y + s.h - kh);
    const move = Math.abs(x - box.x) + Math.abs(y - box.y);
    if (move < bestMove) { bestMove = move; best = { ...box, x, y }; }
  }
  return best ?? box;
}

/** The window's size for a picture shown at `picture`: the option bar is over it, so only a picture smaller than the bar needs more room. */
export function windowSize(picture: Size, bar: Size | null): Size {
  return bar ? { w: Math.max(picture.w, bar.w), h: Math.max(picture.h, bar.h) } : picture;
}

/**
 * The window `box` of a pin, resized for a picture shown at `picture`. Without the bar it keeps its center. With the bar
 * its top left corner stays: a slider must not move away from the pointer that drags it.
 */
export function resizePin(box: Box, picture: Size, bar: Size | null): Box {
  return bar ? { x: box.x, y: box.y, ...windowSize(picture, bar) } : resizeBox(box, picture);
}

/**
 * The window of a pin when its option bar opens over the picture. A window smaller than the bar grows down and to the
 * right, so the picture and the button just clicked do not move. Only a bar that would leave the usable area of its screen
 * (`areas`) moves the window. `shift`: how far, to undo when the bar closes.
 */
export function openBar(box: Box, bar: Size, areas: readonly Box[]): { box: Box; shift: { x: number; y: number } } {
  const overlap = (a: Box) => Math.max(0, Math.min(a.x + a.w, box.x + box.w) - Math.max(a.x, box.x)) * Math.max(0, Math.min(a.y + a.h, box.y + box.h) - Math.max(a.y, box.y));
  const area = areas.reduce<Box | null>((a, b) => (!a || overlap(b) > overlap(a) ? b : a), null);
  const at = area ? { x: clamp(box.x, area.x, area.x + area.w - bar.w), y: clamp(box.y, area.y, area.y + area.h - bar.h) } : { x: box.x, y: box.y };
  return { box: { ...at, ...windowSize(box, bar) }, shift: { x: at.x - box.x, y: at.y - box.y } };
}

/** The window of a pin when its option bar closes: the picture alone, at `picture`, where it was. */
export function closeBar(box: Box, picture: Size, shift: { x: number; y: number }): Box {
  return { x: box.x - shift.x, y: box.y - shift.y, w: picture.w, h: picture.h };
}

/** Where `value` is on a slider with `marks`: 0 at the first, 1 at the second… A value past the ends stays at the end. */
export function markPosition(value: number, marks: readonly number[]): number {
  const last = marks.length - 1;
  if (value <= marks[0]) return 0;
  for (let i = 1; i <= last; i++) if (value <= marks[i]) return i - 1 + (value - marks[i - 1]) / (marks[i] - marks[i - 1]);
  return last;
}

/** The value at `position` of a slider with `marks`: the mark when it is near (`SNAP`), else a whole percentage. */
export function sliderValue(position: number, marks: readonly number[]): number {
  const p = clamp(position, 0, marks.length - 1), near = Math.round(p);
  if (Math.abs(p - near) <= SNAP) return marks[near];
  const i = Math.floor(p);
  return Math.round((marks[i] + (p - i) * (marks[i + 1] - marks[i])) * 100) / 100;
}

/** The value a key gives a slider (arrows: 5 % steps, Page keys: from mark to mark, Home and End: the ends), or null for another key. */
export function sliderKeyValue(value: number, key: string, marks: readonly number[], rtl = false): number | null {
  const pct = percent(value), all = marks.map(percent), first = all[0], last = all[all.length - 1];
  const step = (dir: number) => clamp(dir > 0 ? Math.floor(pct / 5) * 5 + 5 : Math.ceil(pct / 5) * 5 - 5, first, last) / 100;
  switch (key) {
    case 'ArrowUp': return step(1);
    case 'ArrowDown': return step(-1);
    case 'ArrowRight': return step(rtl ? -1 : 1);
    case 'ArrowLeft': return step(rtl ? 1 : -1);
    case 'PageUp': return (all.find((m) => m > pct) ?? last) / 100;
    case 'PageDown': return ([...all].reverse().find((m) => m < pct) ?? first) / 100;
    case 'Home': return first / 100;
    case 'End': return last / 100;
    default: return null;
  }
}

/** The largest of `screens` (null: none known). */
export function largestScreen(screens: readonly Size[]): Size | null {
  return screens.reduce<Size | null>((a, s) => (!a || s.w * s.h > a.w * a.h ? s : a), null);
}

export const clampOpacity = (o: number): number => clamp(Number.isFinite(o) ? o : 1, MIN_OPACITY, 1);

/** The next opacity on the 10 % steps: `dir` 1 is more opaque, -1 more transparent. */
export function stepOpacity(opacity: number, dir: 1 | -1): number {
  const pct = Math.round(clampOpacity(opacity) * 100);
  const next = dir > 0 ? Math.floor(pct / 10) * 10 + 10 : Math.ceil(pct / 10) * 10 - 10;
  return clampOpacity(next / 100);
}

/** The opacity after a wheel step with ⌥ / Alt held: up is more opaque. */
export const wheelOpacity = (opacity: number, deltaY: number): number =>
  clampOpacity(opacity - (Number.isFinite(deltaY) ? deltaY : 0) * 0.002);

/** "80" for 0.8. */
export const percent = (v: number): number => Math.round(v * 100);

/** The pointer went from the press far enough to be a drag. */
export const isDrag = (dx: number, dy: number): boolean => Math.hypot(dx, dy) >= DRAG_SLOP;

/** A double-click closes the pin, unless a drag just ended (`lastDragAt`: when the last drag started, null: never). */
export const closesOnDoubleClick = (now: number, lastDragAt: number | null): boolean =>
  lastDragAt === null || now - lastDragAt > DRAG_GUARD_MS;

export type PinKeyAction =
  | { kind: 'close' } | { kind: 'copy' } | { kind: 'save' } | { kind: 'menu' } | { kind: 'actualSize' }
  | { kind: 'zoom'; dir: 1 | -1 } | { kind: 'opacity'; dir: 1 | -1 } | { kind: 'move'; dx: number; dy: number };

export interface PinKey { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }

/**
 * What a key does in a pin window, or null (the key is left alone: Tab, Space and Enter keep their usual meaning).
 * Every mouse gesture has its key: + / − resize, [ / ] fade, arrows move, Esc closes, the Menu key (or ⇧F10, or M) opens the menu.
 */
export function pinKeyAction(e: PinKey): PinKeyAction | null {
  const mod = e.metaKey || e.ctrlKey;
  if (mod) {
    if (e.altKey || e.shiftKey) return null;
    switch (e.key.toLowerCase()) {
      case 'w': return { kind: 'close' };
      case 'c': return { kind: 'copy' };
      case 's': return { kind: 'save' };
      default: return null;
    }
  }
  if (e.altKey) return null;
  if (e.key === 'F10' && e.shiftKey) return { kind: 'menu' };
  const move = arrowDelta(e.key, e.shiftKey);
  if (move) return { kind: 'move', ...move };
  switch (e.key) {
    case 'Escape': return { kind: 'close' };
    case 'ContextMenu': case 'm': case 'M': return { kind: 'menu' };
    case '+': case '=': return { kind: 'zoom', dir: 1 };
    case '-': case '_': case '−': return { kind: 'zoom', dir: -1 };
    case '1': case '0': return { kind: 'actualSize' };
    case ']': return { kind: 'opacity', dir: 1 };
    case '[': return { kind: 'opacity', dir: -1 };
    default: return null;
  }
}
