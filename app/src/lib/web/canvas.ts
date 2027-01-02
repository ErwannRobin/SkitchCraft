// The picture work of the online demo, done in the page with a canvas: image edits, crop to content, export to every
// format, OpenRaster and `.skitchcraft` files. Nothing leaves the browser.
import type { Annotation, Backdrop, EditOp, ExportOptions, Padding, Rect, RegionShape } from '../types';
import { loadStampIcons } from '../stampIcons';
import { t } from '../../i18n';
import { backdropGeometry, cornerClipPath, cssColor, documentVersion, type BackdropGeometry } from '../../backdrop/backdrop';
import { adjustPixels } from '../../edit/layerEdits';
import { mockEditDims, type EditFailure } from '../../edit/editDims';
import { contentBounds, encodeBmp, encodeTiff, fixRedEyes, makeTransparent, removeFlatBackground, warpPerspective, type Raster } from './pixels';
import { writeZip, type ZipEntry } from './zip';
import { embedHandFont, handFontSettled } from '../../annotate/handFont';
import { patchesReady } from '../../annotate/patchPending';

export type Picture = HTMLImageElement | HTMLCanvasElement;

export const sizeOf = (p: Picture) => (p instanceof HTMLImageElement ? { width: p.naturalWidth, height: p.naturalHeight } : { width: p.width, height: p.height });

export function canvas(width: number, height: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width)); c.height = Math.max(1, Math.round(height));
  return { c, g: c.getContext('2d', { willReadFrequently: true })! };
}

export function rasterOf(p: Picture): Raster {
  if (p instanceof HTMLCanvasElement) return p.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, p.width, p.height);
  const { width, height } = sizeOf(p);
  const { g } = canvas(width, height);
  g.drawImage(p, 0, 0);
  return g.getImageData(0, 0, width, height);
}

export function canvasOf(r: Raster): HTMLCanvasElement {
  const { c, g } = canvas(r.width, r.height);
  g.putImageData(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
  return c;
}

/** The pixels of `rect` (snapped outward, clipped to the picture); with `ellipse`, only the inscribed ellipse. */
export function regionCanvas(p: Picture, rect: Rect, shape?: RegionShape): HTMLCanvasElement {
  const { width, height } = sizeOf(p);
  const x0 = Math.max(0, Math.floor(rect.x)), y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(width, Math.ceil(rect.x + rect.width)), y1 = Math.min(height, Math.ceil(rect.y + rect.height));
  const { c, g } = canvas(Math.max(1, x1 - x0), Math.max(1, y1 - y0));
  if (shape === 'ellipse') {
    g.beginPath();
    g.ellipse(rect.x + rect.width / 2 - x0, rect.y + rect.height / 2 - y0, rect.width / 2, rect.height / 2, 0, 0, Math.PI * 2);
    g.clip();
  }
  g.drawImage(p, -x0, -y0);
  return c;
}

// ---------------------------------------------------------------- image edits

const failure = (e: unknown) => { const f = e as EditFailure; return { code: f.code ?? 'invalid', message: f.message ?? String(e) }; };

/** Runs `op` on the picture (or only inside `region`, the size kept); resolves to the new picture and notes. */
export function applyEdit(src: Picture, op: EditOp, maxPixels: number, region?: Rect | null, shape?: RegionShape): { picture: HTMLCanvasElement; notes: string[] } {
  const { width, height } = sizeOf(src);
  if (!region) return runOp(src, op, maxPixels);
  // size-keeping ops run on the whole picture (their points are in picture px); the others on the region's pixels
  let dims;
  try { dims = mockEditDims(op, width, height, maxPixels); } catch (e) { throw failure(e); }
  const same = dims.width === width && dims.height === height;
  const part = same ? null : regionCanvas(src, region);
  const done = same ? runOp(src, op, maxPixels) : runOp(part!, op, maxPixels);
  const { c, g } = canvas(width, height);
  g.drawImage(src, 0, 0);
  g.save();
  g.beginPath();
  if (shape === 'ellipse') g.ellipse(region.x + region.width / 2, region.y + region.height / 2, region.width / 2, region.height / 2, 0, 0, Math.PI * 2);
  else g.rect(region.x, region.y, region.width, region.height);
  g.clip();
  g.clearRect(0, 0, width, height);
  if (same) g.drawImage(done.picture, 0, 0);
  else {
    const r = done.picture;
    g.drawImage(r, Math.round(region.x + region.width / 2 - r.width / 2), Math.round(region.y + region.height / 2 - r.height / 2));
  }
  g.restore();
  return { picture: c, notes: done.notes };
}

function runOp(src: Picture, op: EditOp, maxPixels: number): { picture: HTMLCanvasElement; notes: string[] } {
  const { width: w, height: h } = sizeOf(src);
  let dims;
  try { dims = mockEditDims(op, w, h, maxPixels); } catch (e) { throw failure(e); }
  const { c, g } = canvas(dims.width, dims.height);
  g.imageSmoothingQuality = 'high';
  const pixels = (fn: (r: Raster) => string[]) => {
    const r = rasterOf(src);
    const notes = fn(r);
    g.putImageData(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
    return { picture: c, notes };
  };
  switch (op.op) {
    case 'rotate':
      g.translate(dims.width / 2, dims.height / 2); g.rotate(op.quarterTurns * Math.PI / 2); g.drawImage(src, -w / 2, -h / 2);
      return { picture: c, notes: [] };
    case 'flip':
      if (op.axis === 'horizontal') { g.translate(w, 0); g.scale(-1, 1); } else { g.translate(0, h); g.scale(1, -1); }
      g.drawImage(src, 0, 0);
      return { picture: c, notes: [] };
    case 'crop':
      g.drawImage(src, -Math.max(0, Math.floor(op.rect.x)), -Math.max(0, Math.floor(op.rect.y)));
      return { picture: c, notes: [] };
    case 'rotateAngle':
      g.translate(dims.width / 2, dims.height / 2); g.rotate(op.degrees * Math.PI / 180); g.drawImage(src, -w / 2, -h / 2);
      return { picture: c, notes: [] };
    case 'upscale': case 'resize':
      g.drawImage(halved(src, dims.width, dims.height), 0, 0, dims.width, dims.height);
      return { picture: c, notes: [] };
    case 'extend': {
      // the margins repeat the picture's edge pixels, softened (the desktop app fills them by content)
      const { left: l, top: t, right: r, bottom: b } = op;
      const edges: [number, number, number, number, number, number, number, number][] = [
        [0, 0, w, 1, l, 0, w, t], [0, h - 1, w, 1, l, t + h, w, b], [0, 0, 1, h, 0, t, l, h], [w - 1, 0, 1, h, l + w, t, r, h],
        [0, 0, 1, 1, 0, 0, l, t], [w - 1, 0, 1, 1, l + w, 0, r, t], [0, h - 1, 1, 1, 0, t + h, l, b], [w - 1, h - 1, 1, 1, l + w, t + h, r, b],
      ];
      g.filter = 'blur(6px)';
      for (const [sx, sy, sw, sh, dx, dy, dw, dh] of edges) if (dw > 0 && dh > 0) g.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
      g.filter = 'none';
      g.drawImage(src, l, t);
      return { picture: c, notes: ['The new margins repeat the edges of the picture.'] };
    }
    case 'perspective': {
      const out = warpPerspective(rasterOf(src), op.quad, dims.width, dims.height);
      g.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.width, out.height), 0, 0);
      return { picture: c, notes: [] };
    }
    case 'redEye': return pixels((r) => {
      const n = fixRedEyes(r, op.eyes);
      return [n ? `Corrected ${n} eye${n === 1 ? '' : 's'}` : 'No red eye found'];
    });
    case 'removeBackground':
      if (op.method === 'vision') throw { code: 'unavailable', message: 'Apple Vision is not available in a browser' };
      return pixels(removeFlatBackground);
    case 'adjust': return pixels((r) => { adjustPixels(r.data, op); return []; });
    case 'clear': return { picture: c, notes: [] };
    case 'makeTransparent': return pixels((r) => makeTransparent(r, op.point, op.tolerance, op.scope));
  }
}

/** For a large reduction, the picture halved step by step first (one smooth draw would alias). */
function halved(src: Picture, width: number, height: number): Picture {
  let p: Picture = src, { width: w, height: h } = sizeOf(src);
  while (w / 2 >= width && h / 2 >= height) {
    const { c, g } = canvas(Math.ceil(w / 2), Math.ceil(h / 2));
    g.imageSmoothingQuality = 'high';
    g.drawImage(p, 0, 0, c.width, c.height);
    p = c; w = c.width; h = c.height;
  }
  return p;
}

export const findContent = (p: Picture): Rect | null => contentBounds(rasterOf(p));

// ---------------------------------------------------------------- the annotated picture

/**
 * The picture (cropped, or with its transparent margin) and, with `annotations` true, the annotations over it as the
 * page shows them (its annotation layer, without the selection and other overlays). The page only draws the picture on
 * screen, so this is the one the annotations belong to.
 */
export async function flatten(p: Picture, crop: Rect | null, pad: Padding | null, annotations: boolean, warnings?: string[]): Promise<HTMLCanvasElement> {
  const { width, height } = flatSize(p, crop, pad);
  const m = pad ?? { left: 0, top: 0, right: 0, bottom: 0 };
  const ox = crop ? -crop.x : m.left, oy = crop ? -crop.y : m.top;
  const { c, g } = canvas(width, height);
  g.drawImage(p, ox, oy);
  if (annotations) {
    const layer = await annotationLayer(width, height, ox, oy, warnings);
    if (layer) g.drawImage(layer, 0, 0);
  }
  return pad?.backdrop ? onBackdrop(c, pad.backdrop, pictureIn(p, crop, pad)) : c;
}

/** Size of the flattened picture before its backdrop: the crop, or the picture with its transparent margin. */
export function flatSize(p: Picture, crop: Rect | null, pad: Padding | null): { width: number; height: number } {
  const { width: pw, height: ph } = sizeOf(p);
  const m = pad ?? { left: 0, top: 0, right: 0, bottom: 0 };
  return { width: Math.max(1, Math.round(crop ? crop.width : pw + m.left + m.right)), height: Math.max(1, Math.round(crop ? crop.height : ph + m.top + m.bottom)) };
}

/**
 * The picture's rectangle in the flattened picture: all of it once cropped (a crop is the picture), else the picture
 * inside the transparent margin annotations grew around it (`picture_box` in app/src-tauri/src/commands.rs).
 */
export function pictureIn(p: Picture, crop: Rect | null, pad: Padding | null): Rect {
  const flat = flatSize(p, crop, pad);
  if (crop || !pad) return { x: 0, y: 0, ...flat };
  return { x: pad.left, y: pad.top, ...sizeOf(p) };
}

/** The path of the picture's rounded box `box` (in the result). */
function pictureBox(g: CanvasRenderingContext2D, geo: BackdropGeometry, box: Rect) {
  const r = Math.min(geo.radius, box.width / 2, box.height / 2);
  if (r > 0 && typeof g.roundRect === 'function') g.roundRect(box.x, box.y, box.width, box.height, r);
  else g.rect(box.x, box.y, box.width, box.height);
}

/** Cuts what is drawn next as the backdrop's corners cut the flattened picture: to the rounded box when the picture is
 *  all of it, else only in the four corners of the picture's box (what annotations drew outside it stays). */
function cutCorners(g: CanvasRenderingContext2D, geo: BackdropGeometry, box: Rect, flat: { width: number; height: number }) {
  const whole = box.width === flat.width && box.height === flat.height;
  const d = cornerClipPath(box, geo.radius, whole ? null : { x: 0, y: 0, width: flat.width + 2 * geo.pad, height: flat.height + 2 * geo.pad });
  if (d) g.clip(new Path2D(d), 'evenodd');
}

/**
 * `flat` on its backdrop, as crates/sc-annotate/src/backdrop.rs draws it in the desktop app: the background (a color,
 * or a gradient along the line CSS uses), the shadow of the picture's rounded box (drawn only outside it, like a CSS
 * box-shadow; the canvas blurs with sigma = blur / 2 too), then `flat` cut to the picture's rounded corners. `picture`
 * is the picture's rectangle in `flat` (all of it by default): the lengths, the corners and the shadow are its own.
 */
export function onBackdrop(flat: HTMLCanvasElement, b: Backdrop, picture?: Rect): HTMLCanvasElement {
  const inner = picture ?? { x: 0, y: 0, width: flat.width, height: flat.height };
  const geo = backdropGeometry(b, inner.width, inner.height);
  const width = flat.width + 2 * geo.pad, height = flat.height + 2 * geo.pad;
  const box = { ...inner, x: inner.x + geo.pad, y: inner.y + geo.pad };
  const { c, g } = canvas(width, height);
  if (b.fill.kind === 'color') g.fillStyle = cssColor(b.fill.color);
  else {
    const rad = (b.fill.angle * Math.PI) / 180, dx = Math.sin(rad), dy = -Math.cos(rad);
    const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2, cx = width / 2, cy = height / 2;
    const fill = g.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
    fill.addColorStop(0, cssColor(b.fill.from)); fill.addColorStop(1, cssColor(b.fill.to));
    g.fillStyle = fill;
  }
  g.fillRect(0, 0, width, height);
  if (geo.shadowOpacity > 0) {
    g.save();
    g.beginPath(); g.rect(0, 0, width, height); pictureBox(g, geo, box); g.clip('evenodd');
    g.shadowColor = `rgba(0, 0, 0, ${geo.shadowOpacity})`; g.shadowBlur = geo.shadowBlur; g.shadowOffsetY = geo.shadowOffsetY;
    g.fillStyle = '#000';
    g.beginPath(); pictureBox(g, geo, box); g.fill();
    g.restore();
  }
  g.save();
  cutCorners(g, geo, box, flat);
  g.drawImage(flat, geo.pad, geo.pad);
  g.restore();
  return c;
}

/** How long the page is given to draw its stamps again once the icons are there (or are known to be missing). */
const REDRAW_TRIES = 40, REDRAW_MS = 25;

/**
 * Makes the page's stamps show their icons before `layer` (the annotation layer) is copied. A stamp with an icon marks
 * its disc with `data-stamp-icon` (annotate/AnnotationItem.tsx): `loaded` once the icons are there, `wait` while it
 * shows an empty disc, `failed` when it shows its built-in symbol because the icons could not be loaded. The icons are
 * loaded here whatever the state: not asked for yet (a stamp just added), loading, or failed earlier (tried again).
 * Then the page is given a moment to draw the stamps again; timers, not animation frames, which a hidden tab never
 * gets. When the icons cannot be loaded, or the page does not follow, a warning is added to `warnings`: the picture is
 * then exported with the built-in symbols (or bare discs), and says so.
 */
export async function stampIconsDrawn(layer: Pick<ParentNode, 'querySelectorAll'>, warnings: string[] = [],
  load: () => Promise<unknown> = loadStampIcons, pause: () => Promise<void> = () => new Promise((done) => setTimeout(done, REDRAW_MS))): Promise<void> {
  const marks = () => [...layer.querySelectorAll('[data-stamp-icon]')].map((e) => e.getAttribute('data-stamp-icon'));
  if (marks().every((m) => m === 'loaded')) return; // no stamp with an icon, or all drawn already
  const loaded = !!(await load());
  // loaded: every stamp shows its icon (or its symbol, for a name the set does not have); not loaded: no empty disc is left
  const drawn = () => marks().every((m) => (loaded ? m === 'loaded' : m !== 'wait'));
  for (let i = 0; i < REDRAW_TRIES && !drawn(); i++) await pause();
  if (!loaded || !drawn()) warnings.push(t('The stamp icons could not be loaded: stamps are drawn without their icon.'));
}

/** How long an export waits for the magnifiers that are still reading their picture (annotate/patchPending.ts). */
const PATCH_WAIT_MS = 8000;

/** The page's annotation layer drawn in picture pixels (offset by `ox`, `oy`), as a picture; null when there is none.
 * What could not be drawn as on a complete page (stamp icons that do not load) is added to `warnings`. */
export async function annotationLayer(width: number, height: number, ox: number, oy: number, warnings?: string[]): Promise<HTMLImageElement | null> {
  const layer = document.querySelector<SVGSVGElement>('svg.annot-layer');
  if (!layer) return null;
  await stampIconsDrawn(layer, warnings);
  // texts written by hand are placed for good once their font is there; the page then draws them again at once
  await handFontSettled();
  // a magnifier whose picture is still being read would be copied empty: wait for it, and fail rather than write a
  // picture without it
  if (!await patchesReady(PATCH_WAIT_MS)) throw { code: 'unavailable', message: t('A magnifier is still loading its picture. Try again in a moment.') };
  const svg = layer.cloneNode(true) as SVGSVGElement;
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.setAttribute('width', String(width)); svg.setAttribute('height', String(height));
  svg.removeAttribute('style'); svg.removeAttribute('class');
  // the corners of a backdrop are cut once, when the layer is drawn on it (`cutCorners`), not also as the screen shows them
  svg.querySelectorAll('[data-backdrop-cut]').forEach((n) => n.removeAttribute('clip-path'));
  const view = svg.querySelector(':scope > g');
  if (view) {
    view.setAttribute('transform', `translate(${ox} ${oy})`);
    // the first group holds the annotations; the rest is the selection, guides and crop box
    [...view.children].slice(1).forEach((n) => n.remove());
  }
  // a picture drawn from an SVG loads nothing: its images (emoji, pixelate previews) are put inside it
  await Promise.all([...svg.querySelectorAll('image')].map(async (img) => {
    const href = img.getAttribute('href');
    if (!href || href.startsWith('data:')) return;
    const blob = await (await fetch(href)).blob();
    img.setAttribute('href', await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(blob); }));
  }));
  await embedHandFont(svg);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const out = new Image(); out.src = url; await out.decode(); return out;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

export const toBlob = (c: HTMLCanvasElement, type = 'image/png', quality?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej({ code: 'io', message: 'the picture could not be encoded' })), type, quality));

const onWhite = (c: HTMLCanvasElement) => {
  const { c: out, g } = canvas(c.width, c.height);
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(c, 0, 0);
  return out;
};

/** The flattened picture in the export format (`layers`: the background and annotations apart, for OpenRaster). */
export async function encode(flat: HTMLCanvasElement, options: ExportOptions, layers?: { background: HTMLCanvasElement; annotations: HTMLCanvasElement | null }): Promise<{ blob: Blob; warnings: string[] }> {
  const warnings: string[] = [];
  switch (options.format) {
    case 'png':
      if (options.compress) warnings.push('The browser writes a full-color PNG (no color reduction).');
      return { blob: await toBlob(flat), warnings };
    case 'jpeg': return { blob: await toBlob(onWhite(flat), 'image/jpeg', (options.quality ?? 90) / 100), warnings };
    case 'webp': {
      const blob = await toBlob(flat, 'image/webp', options.lossless ? 1 : (options.quality ?? 90) / 100);
      // Safari writes PNG instead
      if (blob.type !== 'image/webp') throw { code: 'unsupported', message: 'This browser cannot write WebP pictures. Choose PNG or JPEG.' };
      if (options.lossless) warnings.push('The browser writes WebP at its highest quality, not lossless.');
      return { blob, warnings };
    }
    case 'bmp': return { blob: new Blob([encodeBmp(rasterOf(flat)) as BlobPart], { type: 'image/bmp' }), warnings };
    case 'tiff': return { blob: new Blob([encodeTiff(rasterOf(flat)) as BlobPart], { type: 'image/tiff' }), warnings };
    case 'ora': return { blob: await openRaster(flat, layers ?? { background: flat, annotations: null }), warnings };
  }
}

/** An OpenRaster file (as crates/sc-ora writes it): the background and annotation layers, merged image, thumbnail. */
export async function openRaster(flat: HTMLCanvasElement, layers: { background: HTMLCanvasElement; annotations: HTMLCanvasElement | null }, extras: ZipEntry[] = []): Promise<Blob> {
  const bytes = async (c: HTMLCanvasElement) => new Uint8Array(await (await toBlob(c)).arrayBuffer());
  const stack = [layers.annotations && { name: 'Annotations', c: layers.annotations }, { name: 'Background', c: layers.background }].filter((l): l is { name: string; c: HTMLCanvasElement } => !!l);
  const k = Math.min(1, 256 / Math.max(flat.width, flat.height));
  const { c: thumb, g } = canvas(Math.max(1, Math.round(flat.width * k)), Math.max(1, Math.round(flat.height * k)));
  g.imageSmoothingQuality = 'high'; g.drawImage(flat, 0, 0, thumb.width, thumb.height);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<image w="${flat.width}" h="${flat.height}" version="0.0.5">\n <stack>\n`
    + stack.map((l, i) => `  <layer src="data/layer${i}.png" name="${l.name}" x="0" y="0" opacity="1" visibility="visible" composite-op="svg:src-over"/>\n`).join('')
    + ' </stack>\n</image>\n';
  const enc = new TextEncoder();
  const entries: ZipEntry[] = [
    { name: 'mimetype', data: enc.encode('image/openraster') },
    { name: 'stack.xml', data: enc.encode(xml) },
    ...await Promise.all(stack.map(async (l, i) => ({ name: `data/layer${i}.png`, data: await bytes(l.c) }))),
    { name: 'mergedimage.png', data: await bytes(flat) },
    { name: 'Thumbnails/thumbnail.png', data: await bytes(thumb) },
    ...extras,
  ];
  return new Blob([writeZip(entries) as BlobPart], { type: 'image/openraster' });
}

/** The annotations alone over a transparent picture of the flattened size (an OpenRaster layer). With a backdrop the
 *  layer has the size of the result: the annotations are moved by the padding and cut like the flattened picture
 *  (`picture`: the picture's rectangle in it, all of it by default). */
export async function annotationsOnly(width: number, height: number, ox: number, oy: number, backdrop?: Backdrop | null, picture?: Rect): Promise<HTMLCanvasElement | null> {
  const layer = await annotationLayer(width, height, ox, oy);
  if (!layer) return null;
  if (backdrop) {
    const inner = picture ?? { x: 0, y: 0, width, height };
    const geo = backdropGeometry(backdrop, inner.width, inner.height);
    const { c, g } = canvas(width + 2 * geo.pad, height + 2 * geo.pad);
    cutCorners(g, geo, { ...inner, x: inner.x + geo.pad, y: inner.y + geo.pad }, { width, height });
    g.drawImage(layer, geo.pad, geo.pad);
    return c;
  }
  const { c, g } = canvas(width, height);
  g.drawImage(layer, 0, 0);
  return c;
}

/** A `.skitchcraft` document (see app/src-tauri/src/commands.rs): an OpenRaster file that also holds the picture
 *  itself and every annotation as editable data. */
export async function skitchcraftDocument(flat: HTMLCanvasElement, layers: { background: HTMLCanvasElement; annotations: HTMLCanvasElement | null },
  source: { name: string; bytes: Uint8Array }, annotations: Annotation[], crop: Rect | null, version: string, backdrop: Backdrop | null = null): Promise<Blob> {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(source.name)?.[1]?.toLowerCase() ?? 'png';
  const entry = `skitchcraft/source.${ext}`;
  // `backdrop` is written only when there is one; the version is the lowest that reads the document (documentVersion)
  const json = JSON.stringify({ format: 'skitchcraft', version: documentVersion(backdrop, annotations), app: `SkitchCraft ${version}`, source: { entry, name: source.name }, annotations, crop, ...(backdrop ? { backdrop } : {}) }, null, 2);
  return openRaster(flat, layers, [{ name: 'skitchcraft/document.json', data: new TextEncoder().encode(json) }, { name: entry, data: source.bytes }]);
}
