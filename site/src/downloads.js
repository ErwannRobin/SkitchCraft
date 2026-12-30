// /download/*: the beta builds, from the R2 bucket bound as RELEASES (filled by .github/workflows/release.yml).
//
//   /download/latest.json         the updater manifest (Tauri static format, plus a `downloads` map)
//   /download/releases.json       every version: its date, release notes and their translations (notes/<version>.json), newest first (read by the
//                                 app's Release Notes window, so any origin may read it)
//   /download/macos|windows|linux|linux-deb|linux-rpm|linux-flatpak
//                                 a redirect to the newest installer for that system (Linux: x86_64)
//   /download/linux-arm64|linux-arm64-deb|linux-arm64-rpm|linux-arm64-flatpak
//                                 the same for ARM64 (aarch64) Linux
//   /download/<version>/<file>    an installer or update bundle
//
// Each GET of an installer or update bundle is counted for the admin page (src/admin.js) under a `download:` key, at
// most once per address, file and day: the key holds a hash of the day, the address and the file, so a retry or a
// second click the same day is not counted again, and no stored value links an address across days. The address
// itself is not stored. `?src=<tag>` on a link (kept through the platform redirects) names where it was posted; when a
// download counted without a tag is followed the same day by one from a tagged link, the record takes that tag.
// `?from=<site>`, kept the same way, names the site that led the visitor to ours (public/origin.js adds it).
import { cleanOrigin } from "../public/origin.js";
import { downloadMeta, json, sanitizeTag } from "./shared.js";

const MANIFEST = "latest.json";
const RELEASES = "releases.json";
/** A version folder of the bucket: `0.1.4`, `1.0.0-beta.2`. */
const VERSION = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/;
const FILE_PATH = /^[0-9][0-9A-Za-z.+-]*\/[0-9A-Za-z][0-9A-Za-z._+-]*$/;
const LINUX_LINKS = ["linux", "linux-deb", "linux-rpm", "linux-flatpak"];
export const PLATFORM_LINKS = new Set(["macos", "windows", ...LINUX_LINKS, ...LINUX_LINKS.map((l) => l.replace("linux", "linux-arm64"))]);

function notFound() {
  return json({ error: "not_found" }, 404);
}

async function readManifest(bucket) {
  const object = await bucket.get(MANIFEST);
  return object === null ? null : JSON.parse(await object.text());
}

/** Sorts versions newest first: numbers compared as numbers, and a pre-release before its release. */
export function compareVersionsDesc(a, b) {
  const split = (v) => {
    const [core, pre = ""] = v.split(/-(.*)/s);
    return { nums: core.split(".").map(Number), pre };
  };
  const x = split(a);
  const y = split(b);
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return y.nums[i] - x.nums[i];
  if (x.pre === y.pre) return 0;
  if (!x.pre) return -1;
  if (!y.pre) return 1;
  return y.pre.localeCompare(x.pre, "en", { numeric: true });
}

/** Every version folder of the bucket. */
async function listVersions(bucket) {
  const versions = [];
  let cursor;
  do {
    const page = await bucket.list({ delimiter: "/", cursor });
    for (const prefix of page.delimitedPrefixes ?? []) {
      const version = prefix.replace(/\/$/, "");
      if (VERSION.test(version)) versions.push(version);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return versions;
}

/** The notes of a version by language code (`en` and its translations), from its notes/<version>.json
 * (scripts/release/notes-i18n.mjs); {} when it has none or it cannot be read. */
export async function readNotes(bucket, version) {
  try {
    const object = await bucket.get(`notes/${version}.json`);
    if (object === null) return {};
    const notes = JSON.parse(await object.text())?.notes;
    if (!notes || typeof notes !== "object" || Array.isArray(notes)) return {};
    return Object.fromEntries(Object.entries(notes).flatMap(([code, text]) =>
      /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(code) && typeof text === "string" && text.trim() ? [[code, text.trim()]] : []));
  } catch {
    return {};
  }
}

/** The release notes of every published version, from each version's own `<version>/latest.json`, newest first, with
 * their translations from notes/<version>.json (which also replaces the English of the manifest, so notes can be fixed
 * after the release). A folder without a readable manifest (an upload in progress) is left out. */
export async function readReleases(bucket) {
  const versions = (await listVersions(bucket)).sort(compareVersionsDesc);
  const releases = await Promise.all(versions.map(async (version) => {
    try {
      const object = await bucket.get(`${version}/${MANIFEST}`);
      if (object === null) return null;
      const manifest = JSON.parse(await object.text());
      const { en, ...i18n } = await readNotes(bucket, version);
      return {
        version,
        date: typeof manifest.pub_date === "string" ? manifest.pub_date : null,
        notes: en ?? (typeof manifest.notes === "string" ? manifest.notes.trim() : ""),
        notes_i18n: i18n,
      };
    } catch {
      return null;
    }
  }));
  return releases.filter(Boolean);
}

/** The download link (`macos`, `linux-arm64-deb`…) each target of the in-app updater (scripts/release/manifest.mjs) belongs to. */
export function updaterLink(target) {
  if (/^darwin-/.test(target)) return "macos";
  if (/^windows-/.test(target)) return "windows";
  const linux = /^linux-(x86_64|aarch64)(?:-(deb|rpm))?$/.exec(target);
  if (!linux) return null;
  return `${linux[1] === "aarch64" ? "linux-arm64" : "linux"}${linux[2] ? `-${linux[2]}` : ""}`;
}

/** The files of one version folder: [{ name, size, uploaded }], by name. */
async function listFiles(bucket, version) {
  const files = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix: `${version}/`, cursor });
    for (const object of page.objects ?? []) {
      const name = object.key.slice(version.length + 1);
      if (name && !name.includes("/")) files.push({ name, size: object.size ?? null, uploaded: object.uploaded ? new Date(object.uploaded).toISOString() : null });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * What the bucket holds, for the admin page: the links /download/<link> serves now (from latest.json), and every
 * version folder, newest first, with its date, its files (with their bucket `path`, and the version's
 * notes/<version>.json last) and the download link each installer is for, and the links its own manifest offers to
 * the in-app updater (`updates`).
 */
export async function readCatalog(bucket) {
  const current = await readManifest(bucket).catch(() => null);
  const versions = (await listVersions(bucket)).sort(compareVersionsDesc);
  const notes = new Map((await listFiles(bucket, "notes")).map((f) => [f.name, f]));
  const releases = await Promise.all(versions.map(async (version) => {
    // the macOS update bundle is not an installer: only the .dmg is served as /download/macos
    const files = (await listFiles(bucket, version)).map((f) => ({ ...f, path: `${version}/${f.name}`, link: /\.app\.tar\.gz$/.test(f.name) ? null : classifyFile(f.name) }));
    const note = notes.get(`${version}.json`);
    if (note) files.push({ ...note, name: `notes/${note.name}`, path: `notes/${note.name}`, link: null });
    let manifest = null;
    try {
      const object = await bucket.get(`${version}/${MANIFEST}`);
      if (object !== null) manifest = JSON.parse(await object.text());
    } catch {
      // a folder without a readable manifest (an upload in progress) is still listed
    }
    const updates = [...new Set(Object.keys(manifest?.platforms ?? {}).map(updaterLink).filter(Boolean))];
    return { version, date: typeof manifest?.pub_date === "string" ? manifest.pub_date : null, manifest: manifest !== null, files, updates };
  }));
  return {
    latest: current ? { version: typeof current.version === "string" ? current.version : null, downloads: current.downloads ?? {}, updates: [...new Set(Object.keys(current.platforms ?? {}).map(updaterLink).filter(Boolean))] } : null,
    releases,
  };
}

/** Whether the admin page may open this bucket key: a file of a version folder, a version's notes, or latest.json. */
export function isCatalogKey(key) {
  if (key === MANIFEST) return true;
  const notes = /^notes\/(.+)\.json$/.exec(key);
  if (notes) return VERSION.test(notes[1]);
  return FILE_PATH.test(key) && !key.includes("..") && VERSION.test(key.slice(0, key.indexOf("/")));
}

/** The installer or update bundle a file name is, or null for a file that is not counted (signatures). */
export function classifyFile(name) {
  if (/\.app\.tar\.gz$/.test(name)) return "macos";
  if (/\.dmg$/.test(name)) return "macos";
  if (/\.(exe|msi)$/.test(name)) return "windows";
  // Linux by processor, as scripts/release/manifest.mjs names the files' download links
  const linux = /(?:^|[._-])(?:aarch64|arm64)(?=[._-])/.test(name) ? "linux-arm64" : "linux";
  if (/\.AppImage$/.test(name)) return linux;
  if (/\.deb$/.test(name)) return `${linux}-deb`;
  if (/\.rpm$/.test(name)) return `${linux}-rpm`;
  if (/\.flatpak$/.test(name)) return `${linux}-flatpak`;
  return null;
}

/** The part of an address that names one device or home: the address for IPv4, its /64 network for IPv6. */
export function addressKey(address) {
  if (!address) return null;
  if (!address.includes(":")) return address;
  const [head, tail = ""] = address.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = address.includes("::") ? [...left, ...Array(Math.max(8 - left.length - right.length, 0)).fill("0"), ...right] : left;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

/** The host of the Referer header, without "www.", or "". */
export function referrerHost(request) {
  try {
    return new URL(request.headers.get("Referer") ?? "").hostname.replace(/^www\./, "").slice(0, 64);
  } catch {
    return "";
  }
}

export const linkSource = (url) => sanitizeTag(url.searchParams.get("src") ?? url.searchParams.get("utm_source") ?? url.searchParams.get("ref") ?? "");

/** The site that led the visitor to ours, as the page's links tell it (public/origin.js), or "". */
const linkOrigin = (url) => cleanOrigin(url.searchParams.get("from"));

export async function hashHex(text, bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...digest.slice(0, bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Stores one download, unless this address already got this file today. Never throws. */
export async function countDownload(request, env, path, now = new Date()) {
  try {
    const store = env.WAITLIST;
    const name = path.slice(path.indexOf("/") + 1);
    const platform = classifyFile(name);
    if (!store || !platform) return;
    const address = addressKey(request.headers.get("CF-Connecting-IP"));
    const day = now.toISOString().slice(0, 10);
    // Without an address (local preview), every download counts.
    const id = address ? await hashHex(`skitchcraft-download:${day}:${address}:${path}`, 12) : crypto.randomUUID();
    const key = `download:${day}:${id}`;
    const source = linkSource(new URL(request.url));
    const origin = linkOrigin(new URL(request.url));
    const seen = address ? await store.get(key) : null;
    if (seen !== null) {
      // Already counted today: not counted again, but a tagged link fills in the source or the origin the first click lacked.
      const counted = JSON.parse(seen);
      if ((!source || counted.source) && (!origin || counted.origin)) return;
      const tagged = { ...counted, source: counted.source || source, origin: counted.origin || origin, referrer: counted.referrer || referrerHost(request) };
      await store.put(key, JSON.stringify(tagged), { metadata: downloadMeta(tagged) });
      return;
    }
    const userAgent = request.headers.get("User-Agent") ?? "";
    const record = {
      createdAt: now.toISOString(),
      version: path.slice(0, path.indexOf("/")),
      file: name,
      platform,
      // The in-app updater (tauri-plugin-updater) names itself; anything else is a person downloading.
      kind: /^tauri-plugin-updater\//.test(userAgent) ? "update" : "install",
      source,
      origin,
      referrer: referrerHost(request),
      country: request.cf?.country ?? null,
    };
    await store.put(key, JSON.stringify(record), { metadata: downloadMeta(record) });
  } catch (error) {
    console.error("download count failed", error?.name);
  }
}

export async function handleDownload(request, env, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
  const bucket = env.RELEASES;
  if (!bucket) return notFound(); // no bucket bound (local preview, tests)
  const url = new URL(request.url);
  let path;
  try {
    path = decodeURIComponent(url.pathname.slice("/download/".length));
  } catch {
    return notFound(); // malformed escape
  }

  if (path === MANIFEST) {
    const object = await bucket.get(MANIFEST);
    if (object === null) return notFound();
    return new Response(request.method === "HEAD" ? null : object.body, {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60" },
    });
  }

  if (path === RELEASES) {
    const releases = await readReleases(bucket);
    return json({ releases }, 200, { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });
  }

  if (PLATFORM_LINKS.has(path)) {
    const manifest = await readManifest(bucket);
    const key = manifest?.downloads?.[path];
    if (typeof key !== "string" || !FILE_PATH.test(key)) return notFound();
    const source = linkSource(url);
    const origin = linkOrigin(url);
    const query = new URLSearchParams({ ...(source && { src: source }), ...(origin && { from: origin }) }).toString();
    const location = `/download/${key}${query && `?${query}`}`;
    return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
  }

  if (!FILE_PATH.test(path) || path.includes("..")) return notFound();
  const object = request.method === "HEAD" ? await bucket.head(path) : await bucket.get(path);
  if (object === null) return notFound();
  if (request.method === "GET") {
    const counting = countDownload(request, env, path);
    if (ctx?.waitUntil) ctx.waitUntil(counting);
    else await counting;
  }
  const name = path.slice(path.lastIndexOf("/") + 1);
  return new Response(request.method === "HEAD" ? null : object.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(object.size),
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: object.httpEtag,
    },
  });
}
