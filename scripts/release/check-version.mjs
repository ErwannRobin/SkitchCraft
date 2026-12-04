// Refuses a version that cannot be published: one already published (its `<version>/latest.json` is in the bucket), or
// one not newer than the release online (`latest.json`). A version is published once: the installers are cached as
// immutable, and an installed app never updates to a version it already has.
//
//   node scripts/release/check-version.mjs <version>
//
// Exit status: 0 the version can be published, 1 it cannot, 2 the site could not be read.
// Used by `make version` (scripts/release/version.sh), `make release-mac`, `make release-windows` and their uploads
// (scripts/release/mac.sh, scripts/release/windows.sh, scripts/release/upload.sh) and the Release workflow. SC_DOWNLOAD_URL replaces https://skitchcraft.com/download (tests).
import { pathToFileURL } from "node:url";
import { BASE_URL } from "./manifest.mjs";

export const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Negative, zero or positive, as `a` is older than, equal to or newer than `b` (both `x.y.z`). */
export function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

/** Why `version` cannot be published, or null. `online` is the version of latest.json (null: none). */
export function refusal(version, { online, published }) {
  if (!VERSION.test(version)) return `${version} is not a version like 1.2.3 (plain numbers, no suffix)`;
  if (published) return `${version} is already published: a version is published only once, make a new one (make version)`;
  if (online && compareVersions(version, online) === 0) return `${version} is already online: a version is published only once, make a new one (make version)`;
  if (online && compareVersions(version, online) < 0) return `${version} is older than the release online (${online}): make a newer version (make version)`;
  return null;
}

/** The release online and whether `version` was ever published. Throws when the site cannot be read. */
export async function readOnline(version, { base = BASE_URL, fetchFn = fetch } = {}) {
  const get = async (path) => {
    const res = await fetchFn(`${base}/${path}`, { cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`${base}/${path}: HTTP ${res.status}`);
    return res.json();
  };
  const latest = await get("latest.json");
  const own = await get(`${version}/latest.json`);
  return { online: latest?.version ?? null, published: own !== null };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = process.argv[2] ?? "";
  const base = process.env.SC_DOWNLOAD_URL || BASE_URL;
  let state;
  try {
    state = VERSION.test(version) ? await readOnline(version, { base }) : { online: null, published: false };
  } catch (e) {
    console.error(`cannot check which versions are published (${e.cause?.message ?? e.message})`);
    process.exit(2);
  }
  const why = refusal(version, state);
  if (why) {
    console.error(why);
    process.exit(1);
  }
  console.log(`${version} can be published (online now: ${state.online ?? "nothing"})`);
}
