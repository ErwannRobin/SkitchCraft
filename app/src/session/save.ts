// Save / Save As logic (docs/p0-completion.md "Save semantics"). Pure: no React, no backend.
import type { ExportFormatId, ExportOptions, FileStat, Rect } from '../lib/types';

export const FORMATS: { id: ExportFormatId; label: string; ext: string }[] = [
  { id: 'png', label: 'PNG', ext: 'png' },
  { id: 'jpeg', label: 'JPEG', ext: 'jpg' },
  { id: 'webp', label: 'WebP', ext: 'webp' },
  { id: 'tiff', label: 'TIFF', ext: 'tiff' },
  { id: 'bmp', label: 'BMP', ext: 'bmp' },
  { id: 'ora', label: 'OpenRaster (.ora)', ext: 'ora' },
];
const EXT_FORMAT: Record<string, ExportFormatId> = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', tif: 'tiff', tiff: 'tiff', bmp: 'bmp', ora: 'ora' };
export const DEFAULT_QUALITY = 90;

export const extFor = (f: ExportFormatId): string => FORMATS.find((x) => x.id === f)!.ext;
export const isFormat = (v: unknown): v is ExportFormatId => FORMATS.some((f) => f.id === v);
export const usesQuality = (o: { format: ExportFormatId; lossless?: boolean }): boolean => o.format === 'jpeg' || (o.format === 'webp' && !o.lossless);
/** Formats without an alpha channel: transparency is flattened onto white. */
export const dropsAlpha = (f: ExportFormatId): boolean => f === 'jpeg' || f === 'bmp';

const clampQuality = (q: number) => Math.min(100, Math.max(1, Math.round(q)));

/** Defaults from the stored preferences; anything invalid falls back to PNG / 90 / lossy / not compressed. */
export function normalizeExportPrefs(format: unknown, quality: unknown, lossless: unknown, compress: unknown = null): Required<ExportOptions> {
  return {
    format: isFormat(format) ? format : 'png',
    quality: typeof quality === 'number' && Number.isFinite(quality) ? clampQuality(quality) : DEFAULT_QUALITY,
    lossless: lossless === true,
    compress: compress === true,
  };
}

/** Options sent to the backend: quality only where it applies, `lossless` for WebP only, `compress` for a compressed PNG only. */
export function buildExportOptions(s: { format: ExportFormatId; quality: number; lossless: boolean; compress?: boolean }): ExportOptions {
  const o: ExportOptions = { format: s.format };
  if (usesQuality(s)) o.quality = clampQuality(s.quality);
  if (s.format === 'webp') o.lossless = s.lossless;
  if (s.format === 'png' && s.compress) o.compress = true;
  return o;
}

/** Format named by a file name's extension; null when unknown or absent. */
export function formatFromPath(path: string): ExportFormatId | null {
  const m = /\.([A-Za-z0-9]+)$/.exec(path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1));
  return m ? EXT_FORMAT[m[1].toLowerCase()] ?? null : null;
}

/**
 * The path and options to export with after the native dialog. The dialog may have switched the file type: the extension
 * wins (the backend refuses an extension that does not belong to the format). A missing or unknown extension gets the
 * sheet's format appended.
 */
export function reconcilePath(path: string, opts: ExportOptions): { path: string; options: ExportOptions } {
  const f = formatFromPath(path);
  if (!f) return { path: `${path}.${extFor(opts.format)}`, options: opts };
  if (f === opts.format) return { path, options: opts };
  return { path, options: buildExportOptions({ format: f, quality: opts.quality ?? DEFAULT_QUALITY, lossless: opts.lossless ?? false, compress: opts.compress }) };
}

/** File name without an image extension (capture names such as "Screenshot 2026-01-02 at 10.00.00" keep their dots). */
export const stemOf = (fileName: string): string => fileName.replace(/\.(png|jpe?g|webp|gif|bmp|tiff?|svgz?|ora|heic|heif|hif|avif|jxl|ico|tga|exr|hdr|qoi|psd|xcf|pdf|dng|cr[23w]|nef|nrw|arw|sr[f2]|raf|orf|rw[2l]|pef|srw|x3f|erf|3fr|fff|iiq|mos|mef|mrw|kdc|dcr)$/i, '') || fileName;
/** Name proposed by Save As: the original stem with the chosen format's extension (`photo.jpg` → `photo.png`). */
export const suggestName = (fileName: string, format: ExportFormatId): string => `${stemOf(fileName)}.${extFor(format)}`;

/** Paths compare equal ignoring separators; case-insensitively on macOS and Windows file systems. */
export function samePath(a: string, b: string, caseInsensitive: boolean): boolean {
  const n = (p: string) => { const s = p.replace(/\\/g, '/').replace(/\/+$/, ''); return caseInsensitive ? s.toLowerCase() : s; };
  return n(a) === n(b);
}

/** Size of the exported image: the crop when there is one, else the document. */
export function outputSize(doc: { width: number; height: number }, crop: Rect | null): { width: number; height: number } {
  return crop ? { width: Math.max(1, Math.round(crop.width)), height: Math.max(1, Math.round(crop.height)) } : { width: doc.width, height: doc.height };
}

/** Where an item was last written, and what the file looked like right after. */
export interface SaveTarget { path: string; size: number; modifiedMs: number | null; options: ExportOptions }

/**
 * Whether Save may write to its target straight away. A target changed by another application (size or mtime differs from
 * what we wrote) needs a confirmation; a target that vanished is simply recreated.
 */
export function overwriteDecision(t: Pick<SaveTarget, 'size' | 'modifiedMs'>, now: Pick<FileStat, 'exists' | 'size' | 'modifiedMs'>): 'write' | 'confirm' {
  if (!now.exists) return 'write';
  if (now.size !== t.size) return 'confirm';
  if (t.modifiedMs != null && now.modifiedMs != null && now.modifiedMs !== t.modifiedMs) return 'confirm';
  return 'write';
}

export const ORA_MERGE_NOTE = 'This OpenRaster file’s layers will be merged into one Background layer.';
/** Message of the "Replace the original image?" prompt; an OpenRaster original also loses its layers. */
export const replaceMessage = (sourceFormat: string | null | undefined): string =>
  sourceFormat?.toLowerCase() === 'ora' ? `The original pixels cannot be recovered, and its layers will be merged into one Background layer.` : 'The original pixels cannot be recovered.';

/** Picture formats a plain Save may write straight over a source file (OpenRaster has layers: it goes through Save As). */
const DIRECT_FORMATS: ExportFormatId[] = ['png', 'jpeg', 'webp', 'tiff', 'bmp'];

/**
 * Where a first Save of an item with no earlier target goes: the item's own file, in the format its extension names, when
 * that is a picture format we can write (no sheet, no dialog). Anything else (HEIC, PDF, animation, ORA, captures and
 * pastes without a file) returns null and goes through Save As.
 */
export function directSaveFormat(sourcePath: string | null | undefined, dest: { kind: string }): ExportFormatId | null {
  if (!sourcePath || dest.kind !== 'picture') return null;
  const f = formatFromPath(sourcePath);
  return f && DIRECT_FORMATS.includes(f) ? f : null;
}

/** The destination the simple export sheet recommends: a document extra, or a picture format. */
export type Recommended = { kind: 'extra'; id: 'pdf' | 'animation' } | { kind: 'picture'; format: ExportFormatId };

const PHOTO_SOURCES = new Set(['jpg', 'jpeg', 'heic', 'heif', 'avif', 'jxl', 'raw']);

/**
 * The one format the simple export sheet shows. A PDF page goes to its PDF and an animation to its own format; a photo
 * source (JPEG, HEIC, HEIF, AVIF, JPEG XL, camera RAW) to JPEG, unless it has transparency; everything else (screenshots, PNG, captures,
 * clipboard) to PNG.
 */
export function recommendedDestination(o: { kind: string; sourceFormat?: string | null; hasAlpha: boolean }): Recommended {
  if (o.kind === 'pdf') return { kind: 'extra', id: 'pdf' };
  if (o.kind === 'animation') return { kind: 'extra', id: 'animation' };
  const photo = PHOTO_SOURCES.has((o.sourceFormat ?? '').toLowerCase());
  return { kind: 'picture', format: photo && !o.hasAlpha ? 'jpeg' : 'png' };
}
