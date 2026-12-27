// Refuses a version that cannot be published: one already published (its `<version>/latest.json` is in the bucket), or
// one not newer than the release online (`latest.json`). A version is published once: the installers are cached as
// immutable, and an installed app never updates to a version it already has.
//
// One exception, for a release built one system at a time (`make release-mac`, `make release-windows`): a system may
// join the release online when that release has nothing for it yet. Its files are new, and nothing already online
// changes for the other systems.
//
//   node scripts/release/check-version.mjs <version> [macos|windows|linux|linux-arm64]
//
// Exit status: 0 the version can be published, 1 it cannot, 2 the site could not be read, 3 it cannot because it is
// already published (the Release workflow then does nothing for a tag pushed after a local release).
// Used by `make version` (scripts/release/version.sh), `make release-mac`, `make release-windows` and their uploads
// (scripts/release/mac.sh, scripts/release/windows.sh, scripts/release/upload.sh) and the Release workflow. SC_DOWNLOAD_URL replaces https://skitchcraft.com/download (tests).
import { pathToFileURL } from "node:url";
import { BASE_URL } from "./manifest.mjs";

export const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** The manifest keys of each system: its updater targets (`platforms`) and its download links (`downloads`). */
export const SYSTEMS = {
  macos: { platforms: ["darwin-aarch64", "darwin-x86_64"], downloads: ["macos"] },
  windows: { platforms: ["windows-x86_64"], downloads: ["windows"] },
  linux: { platforms: ["linux-x86_64", "linux-x86_64-deb", "linux-x86_64-rpm"], downloads: ["linux", "linux-deb", "linux-rpm", "linux-flatpak"] },
  // ARM64 Linux is a system of its own: one computer builds one processor (make release-linux, ARCH=aarch64)
  "linux-arm64": {
    platforms: ["linux-aarch64", "linux-aarch64-deb", "linux-aarch64-rpm"],
    downloads: ["linux-arm64", "linux-arm64-deb", "linux-arm64-rpm", "linux-arm64-flatpak"],
  },
};

/** Negative, zero or positive, as `a` is older than, equal to or newer than `b` (both `x.y.z`). */
export function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

/**
 * Whether a manifest has anything of its own version for `system`. A download link to an older version's folder does
 * not count: a release built for one system keeps the other systems' newest links (manifest.mjs `keepDownloads`).
 */
export function hasSystem(manifest, system) {
  const keys = SYSTEMS[system];
  const own = (path) => typeof path === "string" && path.startsWith(`${manifest.version}/`);
  return keys.platforms.some((k) => manifest?.platforms?.[k]) || keys.downloads.some((k) => own(manifest?.downloads?.[k]));
}

/**
 * Why `version` cannot be published, or null. `online` is the version of latest.json (null: none), `own` the
 * version's own manifest (null: never published), `system` the one system this release brings (null: all of them).
 */
export function refusal(version, { online, own }, system = null) {
  if (!VERSION.test(version)) return `${version} is not a version like 1.2.3 (plain numbers, no suffix)`;
  if (system !== null && !SYSTEMS[system]) return `unknown system ${system} (${Object.keys(SYSTEMS).join(", ")})`;
  if (online && compareVersions(version, online) < 0) return `${version} is older than the release online (${online}): make a newer version (make version)`;
  if (own) {
    if (system === null) return `${version} is already published: a version is published only once, make a new one (make version)`;
    if (hasSystem(own, system)) return `${version} is already published for ${system}: a version is published only once, make a new one (make version)`;
    if (online !== version) return `${version} is published but not the release online (${online ?? "nothing"}): make a new version (make version)`;
    return null;
  }
  if (online && compareVersions(version, online) === 0) return `${version} is already online: a version is published only once, make a new one (make version)`;
  return null;
}

/** Whether `version` is already online: its own manifest exists, or it is the version of latest.json. */
export function isPublished(version, { online, own }) {
  return Boolean(own) || online === version;
}

/** A manifest of the download site (null: there is none). Throws when the site cannot be read. */
export async function readManifest(path, { base = BASE_URL, fetchFn = fetch } = {}) {
  const res = await fetchFn(`${base}/${path}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${base}/${path}: HTTP ${res.status}`);
  return res.json();
}

/** The release online and the version's own manifest (null: never published). Throws when the site cannot be read. */
export async function readOnline(version, options = {}) {
  const latest = await readManifest("latest.json", options);
  const own = await readManifest(`${version}/latest.json`, options);
  return { online: latest?.version ?? null, own };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = process.argv[2] ?? "";
  const system = process.argv[3] || null;
  const base = process.env.SC_DOWNLOAD_URL || BASE_URL;
  let state;
  try {
    state = VERSION.test(version) ? await readOnline(version, { base }) : { online: null, own: null };
  } catch (e) {
    console.error(`cannot check which versions are published (${e.cause?.message ?? e.message})`);
    process.exit(2);
  }
  const why = refusal(version, state, system);
  if (why) {
    console.error(why);
    process.exit(isPublished(version, state) ? 3 : 1);
  }
  if (state.own) console.log(`${version} is online without ${system}: ${system} joins it`);
  else console.log(`${version} can be published (online now: ${state.online ?? "nothing"})`);
}
