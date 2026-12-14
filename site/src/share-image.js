// Checks of an uploaded picture, from its bytes only (never from what the client says): the type from the first
// bytes, the structure, the size in pixels, and no animation. Only the blocks needed to show the picture are kept (an
// allow-list per format: image data, colour profiles and colour facts); everything else (EXIF, XMP, text, times,
// comments, thumbnails, provenance manifests, extra images, unknown blocks, bytes after the end) is removed. A Worker cannot decode pictures, so a file whose structure is sound
// but whose compressed data is damaged is not caught here: browsers then show it as broken, and nothing runs.

export const FORMATS = {
  png: { ext: "png", mime: "image/png" },
  jpeg: { ext: "jpg", mime: "image/jpeg" },
  webp: { ext: "webp", mime: "image/webp" },
};

export class ImageError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.code = code; // unsupported_format | malformed | animated
  }
}

const malformed = (why) => new ImageError("malformed", why);

/** The format named by the first bytes: "png", "jpeg", "webp", or null. */
export function sniff(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp";
  return null;
}

function ascii(bytes, at, n) {
  let s = "";
  for (let i = 0; i < n; i++) s += String.fromCharCode(bytes[at + i]);
  return s;
}
const be32 = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const be16 = (b, i) => (b[i] << 8) | b[i + 1];
const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + ((b[i + 3] << 24) >>> 0);
const le24 = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// PNG chunks kept: the critical ones and those about colour and pixel size. An unknown critical chunk is malformed.
const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB", "bKGD", "pHYs", "cICP", "mDCv", "cLLi"]);

function inspectPng(bytes) {
  const keep = [bytes.subarray(0, 8)];
  let at = 8;
  let width = 0;
  let height = 0;
  let sawData = false;
  let dropped = false;
  let first = true;
  for (;;) {
    if (at + 12 > bytes.length) throw malformed("png: truncated chunk");
    const length = be32(bytes, at);
    const type = ascii(bytes, at + 4, 4);
    const end = at + 12 + length;
    if (length > 0x7fffffff || end > bytes.length) throw malformed("png: chunk past the end");
    if (!/^[A-Za-z]{4}$/.test(type)) throw malformed("png: bad chunk type");
    if (first) {
      if (type !== "IHDR" || length !== 13) throw malformed("png: no IHDR");
      width = be32(bytes, at + 8);
      height = be32(bytes, at + 12);
      first = false;
    }
    if (type === "acTL" || type === "fcTL" || type === "fdAT") throw new ImageError("animated");
    if (type === "IDAT") sawData = true;
    if (PNG_KEEP.has(type)) keep.push(bytes.subarray(at, end));
    else if (type.charCodeAt(0) < 0x61) throw malformed("png: unknown critical chunk");
    else dropped = true;
    at = end;
    if (type === "IEND") break;
  }
  if (!sawData) throw malformed("png: no image data");
  // Anything after IEND is dropped too.
  return { width, height, bytes: dropped || at !== bytes.length ? concat(keep) : bytes };
}

// JPEG segments kept: frame and scan headers, tables, restart interval, JFIF (without a thumbnail), the ICC profile and
// Adobe's colour transform. Everything else (EXIF, XMP, IPTC, comments, MPF, provenance, other APPn) is removed, wherever
// it stands, between scans included. The image ends at the first EOI: extra images after it (MPF, gain maps) go too.
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const JPEG_TABLES = new Set([0xc4, 0xcc, 0xdb, 0xdd, 0xdc]); // DHT, DAC, DQT, DRI, DNL

function keepJpegSegment(bytes, marker, at, length) {
  if (SOF.has(marker) || JPEG_TABLES.has(marker)) return true;
  const id = (s) => length - 2 >= s.length && ascii(bytes, at + 4, s.length) === s;
  if (marker === 0xe0) return id("JFIF\0") && length >= 16 && bytes[at + 16] * bytes[at + 17] === 0; // no thumbnail
  if (marker === 0xe2) return id("ICC_PROFILE\0");
  if (marker === 0xee) return id("Adobe");
  return false;
}

function inspectJpeg(bytes) {
  const keep = [bytes.subarray(0, 2)];
  let at = 2;
  let width = 0;
  let height = 0;
  let scans = 0;
  let changed = false;
  for (;;) {
    if (at + 2 > bytes.length) throw malformed("jpeg: no end of image");
    if (bytes[at] !== 0xff) throw malformed("jpeg: no marker");
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at++; // fill byte
      changed = true;
      continue;
    }
    if (marker === 0xd9) {
      if (!scans) throw malformed("jpeg: no image data");
      keep.push(bytes.subarray(at, at + 2));
      at += 2;
      break;
    }
    if ((marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) throw malformed("jpeg: misplaced marker");
    if (at + 4 > bytes.length) throw malformed("jpeg: truncated segment");
    const length = be16(bytes, at + 2);
    const end = at + 2 + length;
    if (length < 2 || end > bytes.length) throw malformed("jpeg: segment past the end");
    if (SOF.has(marker)) {
      if (length < 8) throw malformed("jpeg: short frame header");
      height = be16(bytes, at + 5);
      width = be16(bytes, at + 7);
    }
    if (marker === 0xda) {
      // Start of scan: entropy-coded data follows, up to the next marker that is not a stuffed byte or a restart.
      if (!width || !height) throw malformed("jpeg: no frame header");
      let i = end;
      for (;;) {
        i = bytes.indexOf(0xff, i);
        if (i < 0 || i + 1 >= bytes.length) throw malformed("jpeg: no end of image");
        const next = bytes[i + 1];
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) i += 2;
        else if (next === 0xff) i += 1;
        else break;
      }
      keep.push(bytes.subarray(at, i));
      scans++;
      at = i;
      continue;
    }
    if (keepJpegSegment(bytes, marker, at, length)) keep.push(bytes.subarray(at, end));
    else changed = true;
    at = end;
  }
  return { width, height, bytes: changed || at !== bytes.length ? concat(keep) : bytes };
}

// WebP chunks kept: the canvas, the image data, its alpha and the ICC profile.
const WEBP_KEEP = new Set(["VP8X", "VP8 ", "VP8L", "ALPH", "ICCP"]);

function inspectWebp(bytes) {
  const riffSize = le32(bytes, 4);
  if (riffSize + 8 > bytes.length || riffSize < 4) throw malformed("webp: bad RIFF size");
  const total = riffSize + 8;
  const chunks = [];
  let at = 12;
  while (at < total) {
    if (at + 8 > total) throw malformed("webp: truncated chunk");
    const type = ascii(bytes, at, 4);
    const size = le32(bytes, at + 4);
    const end = at + 8 + size + (size & 1);
    if (end > total) throw malformed("webp: chunk past the end");
    chunks.push({ type, at, size, end });
    at = end;
  }
  if (!chunks.length) throw malformed("webp: empty");
  let width = 0;
  let height = 0;
  const first = chunks[0];
  if (first.type === "VP8X") {
    if (first.size < 10) throw malformed("webp: short VP8X");
    const flags = bytes[first.at + 8];
    if (flags & 0x02 || chunks.some((c) => c.type === "ANIM" || c.type === "ANMF")) throw new ImageError("animated");
    width = le24(bytes, first.at + 12) + 1;
    height = le24(bytes, first.at + 15) + 1;
  }
  const frame = chunks.find((c) => c.type === "VP8 " || c.type === "VP8L");
  if (!frame) throw malformed("webp: no image data");
  const d = frame.at + 8;
  let fw;
  let fh;
  if (frame.type === "VP8L") {
    if (frame.size < 5 || bytes[d] !== 0x2f) throw malformed("webp: bad VP8L header");
    fw = 1 + (bytes[d + 1] | ((bytes[d + 2] & 0x3f) << 8));
    fh = 1 + (((bytes[d + 2] >> 6) | (bytes[d + 3] << 2) | ((bytes[d + 4] & 0x0f) << 10)));
  } else {
    if (frame.size < 10 || bytes[d + 3] !== 0x9d || bytes[d + 4] !== 0x01 || bytes[d + 5] !== 0x2a) throw malformed("webp: bad VP8 header");
    fw = (bytes[d + 6] | (bytes[d + 7] << 8)) & 0x3fff;
    fh = (bytes[d + 8] | (bytes[d + 9] << 8)) & 0x3fff;
  }
  if (!width) {
    width = fw;
    height = fh;
  } else if (fw !== width || fh !== height) {
    throw malformed("webp: frame and canvas sizes differ");
  }
  const dropped = chunks.filter((c) => !WEBP_KEEP.has(c.type));
  if (!dropped.length && total === bytes.length) return { width, height, bytes };
  const kept = chunks.filter((c) => WEBP_KEEP.has(c.type)).map((c) => bytes.slice(c.at, c.end));
  if (first.type === "VP8X") kept[0][8] &= ~(0x08 | 0x04); // EXIF and XMP flags
  const body = concat(kept);
  const header = new Uint8Array(12);
  header.set(bytes.subarray(0, 4), 0);
  new DataView(header.buffer).setUint32(4, body.length + 4, true);
  header.set(bytes.subarray(8, 12), 8);
  return { width, height, bytes: concat([header, body]) };
}

/**
 * Checks a picture and returns its facts and its bytes without personal metadata:
 * `{ format, width, height, bytes }`. Throws an ImageError (unsupported_format, malformed, animated).
 */
export function inspectImage(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const format = sniff(bytes);
  if (!format) throw new ImageError("unsupported_format");
  let info;
  try {
    info = format === "png" ? inspectPng(bytes) : format === "jpeg" ? inspectJpeg(bytes) : inspectWebp(bytes);
  } catch (error) {
    if (error instanceof ImageError) throw error;
    throw malformed(`${format}: ${error?.message}`);
  }
  if (!(info.width > 0 && info.height > 0)) throw malformed(`${format}: no size`);
  return { format, ...info };
}
