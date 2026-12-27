// Says whether a system of a version is online, so that `make release-all` (scripts/release/all.sh) can be started
// again after a failure and skip what is done.
//
//   node scripts/release/online-state.mjs <version> macos|windows|linux|linux-arm64
//
// Prints one word:
//   online    the system's release is online
//   missing   nothing of this version is online for the system
//   partial   its upload stopped between its last two files: the version's own manifest has the system, but
//             latest.json, which the app and the site read, does not
// Exit status: 0, or 2 when the site could not be read. SC_DOWNLOAD_URL replaces https://skitchcraft.com/download (tests).
import { pathToFileURL } from "node:url";
import { compareVersions, hasSystem, readManifest, SYSTEMS, VERSION } from "./check-version.mjs";
import { BASE_URL } from "./manifest.mjs";

/** The state of `system` in `version`, from latest.json and the version's own manifest (null: none). */
export function onlineState(version, { latest, own }, system) {
  if (!hasSystem(own, system)) return "missing";
  // a newer release replaced latest.json since: this version's upload was complete
  if (latest && compareVersions(latest.version, version) > 0) return "online";
  return latest?.version === version && hasSystem(latest, system) ? "online" : "partial";
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [version = "", system = ""] = process.argv.slice(2);
  if (!VERSION.test(version) || !SYSTEMS[system]) {
    console.error(`usage: online-state.mjs <version> ${Object.keys(SYSTEMS).join("|")}`);
    process.exit(1);
  }
  const base = process.env.SC_DOWNLOAD_URL || BASE_URL;
  try {
    const latest = await readManifest("latest.json", { base });
    const own = await readManifest(`${version}/latest.json`, { base });
    console.log(onlineState(version, { latest, own }, system));
  } catch (e) {
    console.error(`cannot check which systems are online (${e.cause?.message ?? e.message})`);
    process.exit(2);
  }
}
