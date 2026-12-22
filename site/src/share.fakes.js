// Test doubles for SkitchCraft Cloud: D1 on node:sqlite with the real migrations, R2 in memory, and small pictures.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const MIGRATIONS = new URL("../migrations/", import.meta.url);

export function fakeD1() {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  const statement = (sql, args = []) => ({
    bind: (...values) => {
      if (values.some((v) => v === undefined)) throw new Error(`D1_TYPE_ERROR: undefined bound in ${sql}`);
      return statement(sql, values);
    },
    first: async (column) => {
      const row = db.prepare(sql).get(...args);
      return row ? (column ? row[column] : { ...row }) : null;
    },
    all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    exec: () => db.prepare(sql).run(...args),
  });
  return {
    sqlite: db,
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      db.exec("BEGIN");
      try {
        for (const s of statements) s.exec();
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return statements.map(() => ({ success: true }));
    },
  };
}

export function fakeR2() {
  const objects = new Map();
  // `reads`: the bytes given back by get (whole objects or ranges), to check that a large file is not read whole.
  const r2 = { objects, reads: 0 };
  const view = (key, range) => {
    const o = objects.get(key);
    if (!o) return null;
    let bytes = o.bytes;
    if (range?.suffix !== undefined) bytes = bytes.subarray(Math.max(0, bytes.length - range.suffix));
    else if (range) bytes = bytes.subarray(range.offset ?? 0, (range.offset ?? 0) + (range.length ?? bytes.length));
    const read = () => ((r2.reads += bytes.length), bytes.slice());
    return {
      key, size: o.bytes.length, httpMetadata: o.httpMetadata, customMetadata: o.customMetadata,
      arrayBuffer: async () => read().buffer,
      text: async () => new TextDecoder().decode(read()),
      get body() {
        return new Blob([read()]).stream();
      },
    };
  };
  return Object.assign(r2, {
    put: async (key, value, options = {}) => {
      // A stream is read to its end, as R2 does (a body of known length).
      const bytes = typeof value === "string" ? new TextEncoder().encode(value)
        : value instanceof ReadableStream ? new Uint8Array(await new Response(value).arrayBuffer()) : new Uint8Array(value);
      objects.set(key, { bytes: bytes.slice(), httpMetadata: options.httpMetadata ?? {}, customMetadata: options.customMetadata ?? {} });
    },
    get: async (key, options = {}) => view(key, options.range),
    head: async (key) => view(key),
    list: async ({ prefix = "", limit = 1000 } = {}) => ({ objects: [...objects.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit).map((key) => ({ key })), truncated: false }),
    // One key or a list of keys (R2 takes up to 1000 a call).
    delete: async (keys) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
  });
}

export function makeShareEnv(extra = {}) {
  let clock = Date.parse("2026-12-01T12:00:00Z");
  return {
    SHARE_DB: fakeD1(),
    SHARE: fakeR2(),
    SHARE_SALT: "test-salt",
    WAITLIST: { get: async () => null, put: async () => {} },
    ASSETS: { fetch: async (request) => new Response(`asset ${new URL(request.url).pathname}`, { headers: { "Content-Type": "text/html" } }) },
    NOW: () => clock,
    advance: (ms) => {
      clock += ms;
    },
    ...extra,
  };
}

// ---- pictures ----

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** A real PNG of `width` × `height` red pixels, with optional extra chunks before IDAT. */
export function makePng(width = 4, height = 3, { extra = [], fakeSize } = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(fakeSize?.width ?? width, 0);
  ihdr.writeUInt32BE(fakeSize?.height ?? height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw[y * (width * 3 + 1) + 1 + x * 3] = 255;
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    ...extra.map(([type, data]) => pngChunk(type, Buffer.from(data))),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]));
}

/** A JPEG's structure (SOI, optional EXIF, SOF0 with the size, SOS, data, EOI). */
export function makeJpeg(width = 640, height = 480, { exif = false } = {}) {
  const parts = [Buffer.from([0xff, 0xd8]), Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])];
  if (exif) {
    const payload = Buffer.from("Exif\0\0GPS 48.8566N 2.3522E camera");
    const seg = Buffer.alloc(4 + payload.length);
    seg.writeUInt16BE(0xffe1, 0);
    seg.writeUInt16BE(payload.length + 2, 2);
    payload.copy(seg, 4);
    parts.push(seg);
  }
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  parts.push(sof, Buffer.from([0xff, 0xda, 0x00, 0x0c, 0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00]), Buffer.from([0x12, 0x34, 0x56, 0x78]), Buffer.from([0xff, 0xd9]));
  return new Uint8Array(Buffer.concat(parts));
}

/** A lossless WebP's structure (VP8L header with the size), optionally in VP8X with an EXIF chunk. */
export function makeWebp(width = 10, height = 7, { exif = false, animated = false } = {}) {
  const vp8l = Buffer.alloc(10);
  vp8l[0] = 0x2f;
  const w = width - 1;
  const h = height - 1;
  vp8l[1] = w & 0xff;
  vp8l[2] = ((w >> 8) & 0x3f) | ((h & 0x03) << 6);
  vp8l[3] = (h >> 2) & 0xff;
  vp8l[4] = (h >> 10) & 0x0f;
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, "latin1");
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  };
  const chunks = [];
  if (exif || animated) {
    const x = Buffer.alloc(10);
    x[0] = (exif ? 0x08 : 0) | (animated ? 0x02 : 0);
    x.writeUIntLE(w, 4, 3);
    x.writeUIntLE(h, 7, 3);
    chunks.push(chunk("VP8X", x));
  }
  chunks.push(chunk("VP8L", vp8l));
  if (exif) chunks.push(chunk("EXIF", Buffer.from("GPS 48.8566N 2.3522E")));
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "latin1");
  return new Uint8Array(Buffer.concat([head, body]));
}

export const DEVICE_KEY = "A".repeat(20) + "b".repeat(20) + "c_-";
export const OTHER_KEY = "Z".repeat(43);

export function publishRequest(bytes, { key = DEVICE_KEY, meta = { title: "Checkout redesign", app_version: "0.9.0" }, ip = "198.51.100.7", type = "image/png", length = true } = {}) {
  // Multipart by hand, as the app sends it: with a Content-Length (FormData bodies have none until they are sent).
  const boundary = "skitchcraft-test-boundary";
  const text = (t) => new TextEncoder().encode(t);
  const parts = [text(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="picture"\r\nContent-Type: ${type}\r\n\r\n`), bytes];
  if (meta) parts.push(text(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\n\r\n${typeof meta === "string" ? meta : JSON.stringify(meta)}`));
  parts.push(text(`\r\n--${boundary}--\r\n`));
  const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (body.set(p, at), at + p.length), 0);
  const headers = { "CF-Connecting-IP": ip, "Content-Type": `multipart/form-data; boundary=${boundary}` };
  if (length) headers["Content-Length"] = String(body.length);
  if (key) headers.Authorization = `Bearer ${key}`;
  return new Request("https://skitchcraft.example/api/share/exports", { method: "POST", headers, body });
}

/**
 * The Cloudflare Images binding, enough for the strip and the smaller copies (src/share-plans.js): it reads the input's
 * size, adds the bottom border, scales down to a `width`/`height` box and answers a picture of the asked format and size. `calls` keeps what was asked; `fail` makes it throw.
 */
export function fakeImages() {
  const images = { calls: [], fail: false };
  const read = async (stream) => new Uint8Array(await new Response(stream).arrayBuffer());
  const transformer = (source) => {
    const ops = [];
    const self = {
      transform: (t) => (ops.push(["transform", t]), self),
      draw: (image, options) => (ops.push(["draw", options]), self),
      output: async ({ format }) => {
        if (images.fail) throw new Error("images failed");
        images.calls.push({ ops, format });
        const { inspectImage } = await import("./share-image.js");
        const input = inspectImage(await read(source));
        let [width, height] = [input.width, input.height];
        for (const [kind, t] of ops) {
          if (kind !== "transform") continue;
          height += t.border?.bottom ?? 0;
          if (t.width || t.height) {
            const scale = Math.min(1, (t.width ?? Infinity) / width, (t.height ?? Infinity) / height);
            [width, height] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
          }
        }
        const make = { "image/png": makePng, "image/webp": makeWebp, "image/jpeg": makeJpeg }[format];
        const bytes = make(width, height);
        return { contentType: () => format, image: () => new Blob([bytes]).stream(), response: () => new Response(bytes) };
      },
    };
    return self;
  };
  images.input = (stream) => transformer(stream);
  images.text = () => transformer(null);
  return images;
}

/** Cloudflare Email Service: the messages sent. */
export function fakeEmail() {
  const sent = [];
  return { sent, send: async (message) => void sent.push(message) };
}
