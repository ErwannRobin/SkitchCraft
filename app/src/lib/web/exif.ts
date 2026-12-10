// EXIF of a picture read in the browser (the online demo): the curated fields the inspector shows (as sc-meta gives
// them in the desktop app) and the tags they come from. JPEG (APP1), PNG (eXIf) and WebP (EXIF chunk).
import type { ImageMetadata } from '../types';

export const NO_METADATA: ImageMetadata = {
  cameraMake: null, cameraModel: null, lens: null, exposureTime: null, fNumber: null, iso: null, focalLengthMm: null,
  focalLength35mm: null, exposureBiasEv: null, flash: null, whiteBalance: null, dateTaken: null, orientation: null, gps: null,
  software: null, artist: null, copyright: null, description: null, dpi: null, entries: [],
};

type Value = string | number | number[];

/** The TIFF block holding the EXIF (from "II*\0" or "MM\0*"), or null when the file has none. */
export function findExif(bytes: Uint8Array): Uint8Array | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let at = 2; at + 4 <= bytes.length;) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1], len = v.getUint16(at + 2);
      if (marker === 0xda || marker === 0xd9) return null;
      if (marker === 0xe1 && String.fromCharCode(...bytes.subarray(at + 4, at + 8)) === 'Exif') return bytes.subarray(at + 10, at + 2 + len);
      at += 2 + len;
    }
    return null;
  }
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    for (let at = 8; at + 8 <= bytes.length;) {
      const len = v.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      if (type === 'eXIf') return bytes.subarray(at + 8, at + 8 + len);
      if (type === 'IDAT' || type === 'IEND') return null;
      at += 12 + len;
    }
    return null;
  }
  if (bytes.length > 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP') {
    for (let at = 12; at + 8 <= bytes.length;) {
      const type = String.fromCharCode(...bytes.subarray(at, at + 4)), len = v.getUint32(at + 4, true);
      if (type === 'EXIF') {
        const block = bytes.subarray(at + 8, at + 8 + len);
        return String.fromCharCode(...block.subarray(0, 4)) === 'Exif' ? block.subarray(6) : block;
      }
      at += 8 + len + (len & 1);
    }
  }
  return null;
}

const SIZES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

/** Every entry of the IFD at `at`: tag -> value (texts, numbers, or lists of numbers; rationals as numbers). */
function readIfd(t: Uint8Array, at: number, le: boolean): Map<number, Value> {
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const out = new Map<number, Value>();
  if (at <= 0 || at + 2 > t.length) return out;
  const n = v.getUint16(at, le);
  for (let k = 0; k < n; k++) {
    const e = at + 2 + k * 12;
    if (e + 12 > t.length) break;
    const tag = v.getUint16(e, le), type = v.getUint16(e + 2, le), count = v.getUint32(e + 4, le);
    const size = (SIZES[type] ?? 0) * count;
    if (!size) continue;
    const p = size <= 4 ? e + 8 : v.getUint32(e + 8, le);
    if (p + size > t.length) continue;
    if (type === 2) { out.set(tag, new TextDecoder().decode(t.subarray(p, p + count)).replace(/\0[\s\S]*$/, '').trim()); continue; }
    const nums: number[] = [];
    for (let i = 0; i < Math.min(count, 64); i++) {
      const q = p + i * SIZES[type];
      switch (type) {
        case 1: case 7: nums.push(t[q]); break;
        case 3: nums.push(v.getUint16(q, le)); break;
        case 4: nums.push(v.getUint32(q, le)); break;
        case 9: nums.push(v.getInt32(q, le)); break;
        case 5: { const d = v.getUint32(q + 4, le); nums.push(d ? v.getUint32(q, le) / d : 0); break; }
        case 10: { const d = v.getInt32(q + 4, le); nums.push(d ? v.getInt32(q, le) / d : 0); break; }
      }
    }
    out.set(tag, nums.length === 1 ? nums[0] : nums);
  }
  return out;
}

const NAMES: Record<number, [string, string]> = {
  0x010e: ['Image', 'ImageDescription'], 0x010f: ['Image', 'Make'], 0x0110: ['Image', 'Model'], 0x0112: ['Image', 'Orientation'],
  0x011a: ['Image', 'XResolution'], 0x011b: ['Image', 'YResolution'], 0x0128: ['Image', 'ResolutionUnit'], 0x0131: ['Image', 'Software'],
  0x0132: ['Image', 'DateTime'], 0x013b: ['Image', 'Artist'], 0x8298: ['Image', 'Copyright'],
  0x829a: ['Photo', 'ExposureTime'], 0x829d: ['Photo', 'FNumber'], 0x8822: ['Photo', 'ExposureProgram'], 0x8827: ['Photo', 'ISOSpeedRatings'],
  0x9003: ['Photo', 'DateTimeOriginal'], 0x9004: ['Photo', 'DateTimeDigitized'], 0x9011: ['Photo', 'OffsetTimeOriginal'],
  0x9204: ['Photo', 'ExposureBiasValue'], 0x9207: ['Photo', 'MeteringMode'], 0x9209: ['Photo', 'Flash'], 0x920a: ['Photo', 'FocalLength'],
  0xa002: ['Photo', 'PixelXDimension'], 0xa003: ['Photo', 'PixelYDimension'], 0xa403: ['Photo', 'WhiteBalance'],
  0xa405: ['Photo', 'FocalLengthIn35mmFilm'], 0xa433: ['Photo', 'LensMake'], 0xa434: ['Photo', 'LensModel'],
};
const GPS_NAMES: Record<number, string> = { 1: 'GPSLatitudeRef', 2: 'GPSLatitude', 3: 'GPSLongitudeRef', 4: 'GPSLongitude', 5: 'GPSAltitudeRef', 6: 'GPSAltitude' };

const num = (v: Value | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v: Value | undefined): string | null => (typeof v === 'string' && v ? v : null);
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const show = (v: Value) => (Array.isArray(v) ? v.map((n) => round(n, 4)).join(' ') : typeof v === 'number' ? String(round(v, 4)) : v);

/** "1/125 s", "2.5 s" */
function exposure(s: number): string {
  if (s >= 1 || s <= 0) return `${round(s, 1)} s`;
  return `1/${Math.round(1 / s)} s`;
}
/** "2026:07:14 18:32:05" (+ "+02:00") -> ISO 8601. */
function isoDate(d: string | null, offset: string | null): string | null {
  const m = d?.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : ''}`;
}
function degrees(v: Value | undefined, ref: Value | undefined, negative: string): number | null {
  if (!Array.isArray(v) || v.length < 3) return null;
  const deg = v[0] + v[1] / 60 + v[2] / 3600;
  return round(text(ref)?.toUpperCase() === negative ? -deg : deg, 6);
}

/** The metadata of a picture file's bytes (all null when it has no EXIF). */
export function parseExif(bytes: Uint8Array): ImageMetadata {
  const t = findExif(bytes);
  if (!t || t.length < 8) return NO_METADATA;
  const le = t[0] === 0x49;
  if (!le && t[0] !== 0x4d) return NO_METADATA;
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const main = readIfd(t, v.getUint32(4, le), le);
  const exifAt = num(main.get(0x8769)), gpsAt = num(main.get(0x8825));
  const photo = exifAt ? readIfd(t, exifAt, le) : new Map<number, Value>();
  const gps = gpsAt ? readIfd(t, gpsAt, le) : new Map<number, Value>();
  const all = new Map([...main, ...photo]);
  const entries: ImageMetadata['entries'] = [];
  for (const [tag, value] of all) if (NAMES[tag]) entries.push({ group: NAMES[tag][0], tag: NAMES[tag][1], value: show(value) });
  for (const [tag, value] of gps) if (GPS_NAMES[tag]) entries.push({ group: 'GPS', tag: GPS_NAMES[tag], value: show(value) });

  const lat = degrees(gps.get(2), gps.get(1), 'S'), lon = degrees(gps.get(4), gps.get(3), 'W');
  const alt = num(gps.get(6));
  const flash = num(all.get(0x9209)), wb = num(all.get(0xa403)), unit = num(all.get(0x0128));
  const xr = num(all.get(0x011a)), yr = num(all.get(0x011b));
  const perInch = unit === 3 ? 2.54 : 1;
  const exp = num(all.get(0x829a));
  return {
    cameraMake: text(all.get(0x010f)), cameraModel: text(all.get(0x0110)), lens: text(all.get(0xa434)),
    exposureTime: exp ? exposure(exp) : null, fNumber: num(all.get(0x829d)) && round(num(all.get(0x829d))!, 1),
    iso: num(all.get(0x8827)) ?? (Array.isArray(all.get(0x8827)) ? (all.get(0x8827) as number[])[0] : null),
    focalLengthMm: num(all.get(0x920a)) && round(num(all.get(0x920a))!, 1), focalLength35mm: num(all.get(0xa405)) || null,
    exposureBiasEv: num(all.get(0x9204)) == null ? null : round(num(all.get(0x9204))!, 2),
    flash: flash == null ? null : flash & 1 ? 'Fired' : 'Did not fire',
    whiteBalance: wb == null ? null : wb === 0 ? 'Auto' : 'Manual',
    dateTaken: isoDate(text(all.get(0x9003)) ?? text(all.get(0x0132)), text(all.get(0x9011))),
    orientation: num(all.get(0x0112)),
    gps: lat != null && lon != null ? { latitude: lat, longitude: lon, altitudeM: alt == null ? null : round(num(gps.get(5)) === 1 ? -alt : alt, 1) } : null,
    software: text(all.get(0x0131)), artist: text(all.get(0x013b)), copyright: text(all.get(0x8298)), description: text(all.get(0x010e)),
    dpi: xr && yr ? [round(xr * perInch, 1), round(yr * perInch, 1)] : null,
    entries,
  };
}
