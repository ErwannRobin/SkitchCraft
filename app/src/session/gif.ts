// The options of a video saved as GIF. Pure but for the last options used, kept on this device.
import type { GifOptions } from '../lib/types';
import { loadJson, saveJson } from '../ui/storage';

export const GIF_FPS = [5, 10, 15] as const;
/** The widths offered, when the video is wider. */
export const GIF_WIDTHS = [1920, 1280, 960, 640, 480, 320] as const;
export const GIF_DEFAULTS: GifOptions = { fps: 10, maxWidth: 960, loop: true };
const KEY = 'skitch.gif';

const isGifOptions = (v: unknown): v is GifOptions => {
  const o = v as GifOptions | null;
  return !!o && typeof o === 'object' && (GIF_FPS as readonly number[]).includes(o.fps)
    && (o.maxWidth === 0 || (GIF_WIDTHS as readonly number[]).includes(o.maxWidth)) && typeof o.loop === 'boolean';
};

/** The options used last. */
export const gifOptions = (): GifOptions => loadJson(KEY, GIF_DEFAULTS, isGifOptions);
export const rememberGifOptions = (o: GifOptions): void => saveJson(KEY, o);

/** The widths a GIF of a video `width` pixels wide can have: never enlarged (0: the video's own width). */
export const gifWidths = (width: number): number[] => [0, ...GIF_WIDTHS.filter((w) => w < width)];

/** Size of the GIF made from frames of `width` × `height`. */
export function gifSize(width: number, height: number, maxWidth: number): { width: number; height: number } {
  if (!maxWidth || width <= maxWidth) return { width, height };
  return { width: maxWidth, height: Math.max(1, Math.round((height * maxWidth) / width)) };
}
