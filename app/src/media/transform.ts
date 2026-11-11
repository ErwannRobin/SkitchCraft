// Rotate / flip for the media viewer, as the engine applies them: an optional horizontal mirror, then a clockwise turn.
import type { MediaTransform } from '../lib/types';

export const IDENTITY: MediaTransform = { rotate: 0, flip: false };
export type MediaOp = 'rotateLeft' | 'rotateRight' | 'flipHorizontal' | 'flipVertical';

/** The transform after one more operation, as seen on screen. */
export function applyMediaOp(t: MediaTransform, op: MediaOp): MediaTransform {
  switch (op) {
    case 'rotateRight': return { rotate: (t.rotate + 90) % 360, flip: t.flip };
    case 'rotateLeft': return { rotate: (t.rotate + 270) % 360, flip: t.flip };
    // mirroring what is shown: Fh·R(r)·F = R(-r)·Fh·F
    case 'flipHorizontal': return { rotate: (360 - t.rotate) % 360, flip: !t.flip };
    // Fv = R(180)·Fh
    case 'flipVertical': return { rotate: (540 - t.rotate) % 360, flip: !t.flip };
  }
}

/** Signed change of angle between two rotations (-180..180), so a turn animates the short way. */
export function turnDelta(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

/** CSS for the transform (applied right to left: mirror first, then turn). */
export const mediaCss = (angle: number, flip: boolean) => `rotate(${angle}deg) scaleX(${flip ? -1 : 1})`;

/** Width and height once turned. */
export const turnedSize = (w: number, h: number, rotate: number): [number, number] => (rotate % 180 ? [h, w] : [w, h]);
