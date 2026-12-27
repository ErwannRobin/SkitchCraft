import type { EditOp } from '../lib/types';
import { perspectiveSize, isConvexQuad } from './geometry';

export interface EditFailure { code: 'invalid' | 'too_large'; message: string }

/** Output size of an op for the browser mock; mirrors the sc-edit contract. Throws an EditFailure when the engine would refuse. */
export function mockEditDims(op: EditOp, w: number, h: number, maxPixels: number): { width: number; height: number } {
  const out = computeDims(op, w, h);
  if (out.width < 1 || out.height < 1) throw failure('invalid', 'The result would be empty');
  if (out.width * out.height > maxPixels) throw failure('too_large', `The result (${out.width}×${out.height}) exceeds the ${Math.round(maxPixels / 1e6)} MP limit`);
  return out;
}

const failure = (code: EditFailure['code'], message: string): EditFailure => ({ code, message });

function computeDims(op: EditOp, w: number, h: number) {
  switch (op.op) {
    case 'rotate': return op.quarterTurns === 2 ? { width: w, height: h } : { width: h, height: w };
    case 'flip': case 'redEye': case 'removeBackground': case 'adjust': case 'clear': case 'makeTransparent': return { width: w, height: h };
    case 'resize': {
      if (![op.width, op.height].every((v) => Number.isInteger(v) && v >= 1 && v <= 65_536)) throw failure('invalid', 'Width and height must be whole pixels between 1 and 65536');
      return { width: op.width, height: op.height };
    }
    case 'rotateAngle': {
      if (!Number.isFinite(op.degrees) || Math.abs(op.degrees) > 360) throw failure('invalid', 'The angle must be between -360° and 360°');
      return rotateAngleDims(w, h, op.degrees, op.fill);
    }
    case 'upscale': return { width: w * op.factor, height: h * op.factor };
    case 'crop': {
      const x0 = Math.max(0, Math.floor(op.rect.x)), y0 = Math.max(0, Math.floor(op.rect.y));
      const x1 = Math.min(w, Math.ceil(op.rect.x + op.rect.width)), y1 = Math.min(h, Math.ceil(op.rect.y + op.rect.height));
      return { width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
    }
    case 'extend': {
      const { left, right, top, bottom } = op;
      if ([left, right, top, bottom].some((v) => v < 0 || !Number.isFinite(v))) throw failure('invalid', 'Margins must be non-negative');
      if (left > 2 * w || right > 2 * w || top > 2 * h || bottom > 2 * h) throw failure('invalid', 'A margin may be at most twice the image side');
      return { width: w + left + right, height: h + top + bottom };
    }
    case 'perspective': {
      if (!isConvexQuad(op.quad)) throw failure('invalid', 'The corners must form a convex quadrilateral');
      return perspectiveSize(op.quad);
    }
  }
}

/**
 * Output size of `rotateAngle` (normative, mirrored by sc-edit): `expand` = the rotated bounding box (ceil);
 * `crop` = the largest centered rectangle with the source aspect ratio inside the rotated image (floor, at least 1).
 */
export function rotateAngleDims(w: number, h: number, degrees: number, fill: 'crop' | 'expand'): { width: number; height: number } {
  // whole quarter turns swap the sides; the rest (-45..45) tilts
  const qf = degrees / 90, q = Math.abs(qf - Math.trunc(qf)) === 0.5 ? Math.trunc(qf) : Math.round(qf);
  if (((q % 2) + 2) % 2 === 1) [w, h] = [h, w];
  const t = Math.abs(degrees - q * 90) * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  if (fill === 'expand') return { width: Math.ceil(w * c + h * s - 1e-6), height: Math.ceil(w * s + h * c - 1e-6) };
  const k = Math.min(w / (w * c + h * s), h / (w * s + h * c));
  return { width: Math.max(1, Math.floor(k * w + 1e-6)), height: Math.max(1, Math.floor(k * h + 1e-6)) };
}
