// Plays an animated GIF / APNG / WebP from its decoded frames, so the app knows which frame is on screen: the
// animation under the annotations and the obscure previews (pixelate / remove) follow the same clock.
import type { AnimationInfo } from '../lib/types';

export interface FrameData { w: number; h: number; data: Uint8ClampedArray }

export interface AnimationPlayer {
  readonly path: string;
  /** Null until every frame has arrived. */
  info(): AnimationInfo | null;
  /** The frame on screen now. */
  index(): number;
  frame(i: number): FrameData | null;
  bitmap(i: number): CanvasImageSource | null;
  /** Called when the frames are ready and every time the frame on screen changes. */
  subscribe(fn: () => void): () => void;
}

type Load = (path: string) => Promise<AnimationInfo>;
type Fetch = (id: number, index: number) => Promise<ArrayBuffer>;

/** Index of the frame showing `t` ms after the start of a loop of `delays`. */
export function frameAt(delays: number[], t: number): { index: number; next: number } {
  const total = delays.reduce((a, b) => a + b, 0);
  if (!delays.length || total <= 0) return { index: 0, next: Infinity };
  let r = ((t % total) + total) % total;
  for (let i = 0; i < delays.length; i++) {
    if (r < delays[i]) return { index: i, next: delays[i] - r };
    r -= delays[i];
  }
  return { index: 0, next: delays[0] };
}

export function createPlayer(path: string, load: Load, fetchFrame: Fetch): AnimationPlayer {
  let info: AnimationInfo | null = null;
  const frames: FrameData[] = [];
  const bitmaps: CanvasImageSource[] = [];
  const subs = new Set<() => void>();
  let start = 0, current = 0, timer = 0;
  const notify = () => subs.forEach((f) => f());
  const tick = () => {
    timer = 0;
    if (!info || !subs.size) return;
    const { index, next } = frameAt(info.delays, performance.now() - start);
    if (index !== current) { current = index; notify(); }
    if (next !== Infinity) timer = window.setTimeout(tick, Math.max(4, next));
  };
  const toBitmap = (f: FrameData): CanvasImageSource => {
    const c = document.createElement('canvas');
    c.width = f.w; c.height = f.h;
    c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(f.data), f.w, f.h), 0, 0);
    return c;
  };
  void (async () => {
    try {
      const inf = await load(path);
      for (let i = 0; i < inf.delays.length; i++) {
        const f: FrameData = { w: inf.frameWidth, h: inf.frameHeight, data: new Uint8ClampedArray(await fetchFrame(inf.id, i)) };
        if (f.data.length !== f.w * f.h * 4) return;
        frames.push(f); bitmaps.push(toBitmap(f));
      }
      info = inf; start = performance.now(); current = 0;
      notify();
      if (subs.size && !timer) tick();
    } catch { /* the page keeps playing the file itself */ }
  })();
  return {
    path,
    info: () => info,
    index: () => current,
    frame: (i) => frames[i] ?? null,
    bitmap: (i) => bitmaps[i] ?? null,
    subscribe(fn) {
      subs.add(fn);
      if (info && !timer) tick();
      return () => { subs.delete(fn); if (!subs.size && timer) { window.clearTimeout(timer); timer = 0; } };
    },
  };
}
