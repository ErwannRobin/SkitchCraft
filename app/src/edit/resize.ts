// Pure state logic of the Resize sheet: linked width / height in px and percent.
export const RESIZE_MAX_SIDE = 65_536;
export const RESIZE_PRESETS = [25, 50, 200] as const;

export type ResizeField = 'width' | 'height' | 'widthPct' | 'heightPct';
/** Raw text of the four inputs, so the user can type freely. */
export type ResizeFields = Record<ResizeField, string>;
export interface Base { width: number; height: number }

const fmtPct = (v: number) => String(Math.round(v * 100) / 100);

export function fieldsFromSize(width: number, height: number, base: Base): ResizeFields {
  return { width: String(width), height: String(height), widthPct: fmtPct((width / base.width) * 100), heightPct: fmtPct((height / base.height) * 100) };
}

export const initialFields = (base: Base) => fieldsFromSize(base.width, base.height, base);

/** The size the fields currently describe: whole pixels, or null for an empty / invalid field. */
export function parseSize(f: ResizeFields): { width: number | null; height: number | null } {
  const px = (t: string) => { const v = Number(t); return t.trim() !== '' && Number.isFinite(v) ? v : null; };
  return { width: px(f.width), height: px(f.height) };
}

/**
 * Applies an edit of one field. A percent field converts to pixels with the original size as the 100 % reference.
 * With `lock`, the other dimension follows at the original aspect ratio.
 */
export function editField(f: ResizeFields, field: ResizeField, text: string, base: Base, lock: boolean): ResizeFields {
  const next: ResizeFields = { ...f, [field]: text };
  const num = Number(text);
  if (text.trim() === '' || !Number.isFinite(num)) {
    // keep the typed text, leave the others alone
    return next;
  }
  const isW = field === 'width' || field === 'widthPct';
  const pct = field === 'widthPct' || field === 'heightPct';
  const own = isW ? base.width : base.height, other = isW ? base.height : base.width;
  const ownPx = pct ? Math.round((own * num) / 100) : Math.round(num);
  const otherPx = Math.max(1, Math.round((other * ownPx) / own));
  const set = (dim: 'width' | 'height', px: number) => {
    next[dim] = String(px);
    next[dim === 'width' ? 'widthPct' : 'heightPct'] = fmtPct((px / (dim === 'width' ? base.width : base.height)) * 100);
  };
  const ownDim = isW ? 'width' : 'height';
  // keep what the user typed in the edited field itself; fill in the sibling of the same dimension
  if (pct) next[ownDim] = String(ownPx); else next[isW ? 'widthPct' : 'heightPct'] = fmtPct((ownPx / own) * 100);
  if (lock) set(isW ? 'height' : 'width', otherPx);
  return next;
}

export const megapixels = (w: number, h: number) => (w * h) / 1e6;

/** Inline problem for the requested size, or null when it can be applied. */
export function resizeProblem(size: { width: number | null; height: number | null }, base: Base, maxPixels: number | null): string | null {
  const { width: w, height: h } = size;
  if (w === null || h === null) return 'Enter a width and a height';
  if (!Number.isInteger(w) || !Number.isInteger(h)) return 'Use whole pixels';
  if (w < 1 || h < 1 || w > RESIZE_MAX_SIDE || h > RESIZE_MAX_SIDE) return `Each side must be between 1 and ${RESIZE_MAX_SIDE} px`;
  if (maxPixels !== null && w * h > maxPixels) return `The result (${megapixels(w, h).toFixed(1)} MP) exceeds the ${Math.round(maxPixels / 1e6)} MP limit`;
  if (w === base.width && h === base.height) return 'The size is unchanged';
  return null;
}
