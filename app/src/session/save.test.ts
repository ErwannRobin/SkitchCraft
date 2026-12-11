import { describe, expect, it } from 'vitest';
import {
  buildExportOptions, directSaveFormat, dropsAlpha, formatFromPath, normalizeExportPrefs, outputSize, overwriteDecision, recommendedDestination, reconcilePath, replaceMessage, samePath, suggestName, usesQuality,
} from './save';

describe('export options', () => {
  it('normalises preferences', () => {
    expect(normalizeExportPrefs(null, null, null)).toEqual({ format: 'png', quality: 90, lossless: false, compress: false });
    expect(normalizeExportPrefs('webp', 250, true, true)).toEqual({ format: 'webp', quality: 100, lossless: true, compress: true });
    expect(normalizeExportPrefs('gif', 0, 'yes', 'yes')).toEqual({ format: 'png', quality: 1, lossless: false, compress: false });
  });
  it('sends quality only where it applies and lossless for webp only', () => {
    expect(buildExportOptions({ format: 'png', quality: 80, lossless: true })).toEqual({ format: 'png' });
    expect(buildExportOptions({ format: 'jpeg', quality: 80, lossless: true })).toEqual({ format: 'jpeg', quality: 80 });
    expect(buildExportOptions({ format: 'webp', quality: 70, lossless: false })).toEqual({ format: 'webp', quality: 70, lossless: false });
    expect(buildExportOptions({ format: 'webp', quality: 70, lossless: true })).toEqual({ format: 'webp', lossless: true });
    expect(buildExportOptions({ format: 'tiff', quality: 70, lossless: false })).toEqual({ format: 'tiff' });
  });
  it('sends compress for a compressed png only', () => {
    expect(buildExportOptions({ format: 'png', quality: 90, lossless: false, compress: true })).toEqual({ format: 'png', compress: true });
    expect(buildExportOptions({ format: 'png', quality: 90, lossless: false, compress: false })).toEqual({ format: 'png' });
    expect(buildExportOptions({ format: 'jpeg', quality: 90, lossless: false, compress: true })).toEqual({ format: 'jpeg', quality: 90 });
    expect(reconcilePath('/o/a.jpg', { format: 'png', compress: true }).options).toEqual({ format: 'jpeg', quality: 90 });
    expect(reconcilePath('/o/a.png', { format: 'png', compress: true }).options).toEqual({ format: 'png', compress: true });
  });
  it('knows which formats use quality or drop alpha', () => {
    expect(usesQuality({ format: 'jpeg' })).toBe(true);
    expect(usesQuality({ format: 'webp', lossless: true })).toBe(false);
    expect(usesQuality({ format: 'png' })).toBe(false);
    expect(dropsAlpha('jpeg') && dropsAlpha('bmp') && !dropsAlpha('png') && !dropsAlpha('webp')).toBe(true);
  });
});

describe('paths', () => {
  it('reads the format from the extension', () => {
    expect(formatFromPath('/a/b.JPG')).toBe('jpeg');
    expect(formatFromPath('C:\\x\\y.tif')).toBe('tiff');
    expect(formatFromPath('/a.b/noext')).toBeNull();
    expect(formatFromPath('/a/b.gif')).toBeNull();
  });
  it('reconciles the dialog result with the sheet options', () => {
    const png = { format: 'png' as const };
    expect(reconcilePath('/o/a.png', png)).toEqual({ path: '/o/a.png', options: png });
    expect(reconcilePath('/o/a', png)).toEqual({ path: '/o/a.png', options: png });
    expect(reconcilePath('/o/a.gif', { format: 'jpeg', quality: 70 }).path).toBe('/o/a.gif.jpg');
    expect(reconcilePath('/o/a.webp', { format: 'png' })).toEqual({ path: '/o/a.webp', options: { format: 'webp', quality: 90, lossless: false } });
    expect(reconcilePath('/o/a.jpeg', { format: 'webp', quality: 60, lossless: false }).options).toEqual({ format: 'jpeg', quality: 60 });
  });
  it('suggests the original name with the chosen extension', () => {
    expect(suggestName('IMG_1.jpg', 'png')).toBe('IMG_1.png');
    expect(suggestName('photo.jpg', 'jpeg')).toBe('photo.jpg');
    expect(suggestName('IMG_2.HEIC', 'jpeg')).toBe('IMG_2.jpg');
    expect(suggestName('DSC_0042.NEF', 'jpeg')).toBe('DSC_0042.jpg');
    expect(suggestName('art.psd', 'png')).toBe('art.png');
    expect(suggestName('art.xcf', 'png')).toBe('art.png');
    expect(suggestName('photo.jxl', 'jpeg')).toBe('photo.jpg');
    expect(suggestName('Screenshot 2026-01-02 at 10.00.00', 'jpeg')).toBe('Screenshot 2026-01-02 at 10.00.00.jpg');
  });
  it('compares paths', () => {
    expect(samePath('/a/b.png', '/a/b.png', false)).toBe(true);
    expect(samePath('/a/B.png', '/a/b.png', false)).toBe(false);
    expect(samePath('/a/B.png', '/a/b.png', true)).toBe(true);
    expect(samePath('C:\\a\\b.png', 'C:/a/b.png', true)).toBe(true);
  });
});

describe('outputSize', () => {
  it('applies the crop', () => {
    expect(outputSize({ width: 100, height: 50 }, null)).toEqual({ width: 100, height: 50 });
    expect(outputSize({ width: 100, height: 50 }, { x: 1, y: 1, width: 20.4, height: 9.6 })).toEqual({ width: 20, height: 10 });
  });
});

describe('overwriteDecision', () => {
  const t = { size: 100, modifiedMs: 5000 };
  it('writes when the file is as we left it', () => expect(overwriteDecision(t, { exists: true, size: 100, modifiedMs: 5000 })).toBe('write'));
  it('asks when size or mtime changed', () => {
    expect(overwriteDecision(t, { exists: true, size: 101, modifiedMs: 5000 })).toBe('confirm');
    expect(overwriteDecision(t, { exists: true, size: 100, modifiedMs: 5001 })).toBe('confirm');
  });
  it('recreates a deleted file', () => expect(overwriteDecision(t, { exists: false, size: 0, modifiedMs: null })).toBe('write'));
  it('ignores an unknown mtime but still checks the size', () => {
    expect(overwriteDecision({ size: 100, modifiedMs: null }, { exists: true, size: 100, modifiedMs: 1 })).toBe('write');
    expect(overwriteDecision({ size: 100, modifiedMs: 5 }, { exists: true, size: 100, modifiedMs: null })).toBe('write');
  });
});

describe('OpenRaster export', () => {
  it('accepts ora, hides quality and keeps the name for an ora source', () => {
    expect(normalizeExportPrefs('ora', null, null).format).toBe('ora');
    expect(usesQuality({ format: 'ora' })).toBe(false);
    expect(formatFromPath('/a/b.ORA')).toBe('ora');
    expect(suggestName('photo.ora', 'ora')).toBe('photo.ora');
  });
  it('warns about merged layers when replacing an ora original', () => {
    expect(replaceMessage('ora')).toMatch(/merged/);
    expect(replaceMessage('png')).not.toMatch(/merged/);
  });
});

describe('directSaveFormat', () => {
  const pic = { kind: 'picture' };
  it('writes straight over a source we can write as a picture', () => {
    expect(directSaveFormat('/a/b.png', pic)).toBe('png');
    expect(directSaveFormat('/a/b.JPG', pic)).toBe('jpeg');
    expect(directSaveFormat('/a/b.jpeg', pic)).toBe('jpeg');
    expect(directSaveFormat('/a/b.webp', pic)).toBe('webp');
    expect(directSaveFormat('C:\\x\\y.tif', pic)).toBe('tiff');
    expect(directSaveFormat('/a/b.bmp', pic)).toBe('bmp');
  });
  it('leaves everything else to Save As', () => {
    expect(directSaveFormat(null, pic)).toBeNull();
    expect(directSaveFormat('/a/b.heic', pic)).toBeNull();
    expect(directSaveFormat('/a/b.ora', pic)).toBeNull();
    expect(directSaveFormat('/a/b.pdf', pic)).toBeNull();
    expect(directSaveFormat('/a/b.gif', pic)).toBeNull();
    expect(directSaveFormat('/a/noext', pic)).toBeNull();
    expect(directSaveFormat('/a/b.png', { kind: 'pdf' })).toBeNull();
    expect(directSaveFormat('/a/b.webp', { kind: 'animation' })).toBeNull();
  });
});

describe('recommendedDestination', () => {
  it('sends a PDF page to its PDF and an animation to its own format', () => {
    expect(recommendedDestination({ kind: 'pdf', sourceFormat: 'pdf', hasAlpha: false })).toEqual({ kind: 'extra', id: 'pdf' });
    expect(recommendedDestination({ kind: 'animation', sourceFormat: 'gif', hasAlpha: true })).toEqual({ kind: 'extra', id: 'animation' });
  });
  it('picks JPEG for photo sources and PNG for the rest', () => {
    for (const f of ['jpeg', 'JPG', 'heic', 'heif', 'avif', 'jxl', 'raw']) expect(recommendedDestination({ kind: 'picture', sourceFormat: f, hasAlpha: false })).toEqual({ kind: 'picture', format: 'jpeg' });
    for (const f of ['png', 'webp', 'tiff', 'ora', 'psd', 'xcf', 'exr', 'qoi', null, undefined]) expect(recommendedDestination({ kind: 'picture', sourceFormat: f, hasAlpha: false })).toEqual({ kind: 'picture', format: 'png' });
  });
  it('keeps transparency: PNG even for a photo source', () => {
    expect(recommendedDestination({ kind: 'picture', sourceFormat: 'heic', hasAlpha: true })).toEqual({ kind: 'picture', format: 'png' });
  });
});
