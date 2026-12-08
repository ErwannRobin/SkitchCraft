// Builds the update manifest (`latest.json`) from the files the release workflow collected.
//
//   node scripts/release/manifest.mjs <dir> <version> [notes-file] [previous-latest.json] > latest.json
//
// <dir> holds the installers and update bundles of every platform (any depth). The manifest is Tauri's static
// format (`platforms`, read by the in-app updater) plus `downloads`, the newest installer per system, which
// site/src/downloads.js turns into /download/macos, /download/windows, /download/linux, /download/linux-deb,
// /download/linux-rpm and /download/linux-flatpak (x86_64), and the same with `linux-arm64` for ARM64 (aarch64).
// Every path is relative to the bucket: `<version>/<file name>`.
//
// With a previous manifest (a release built for some systems only, such as scripts/release/mac.sh), the download
// links of the systems this release lacks are kept, so /download/windows still serves the last Windows installer.
// When the previous manifest is the same version (a system joining the release online, scripts/release/check-version.mjs),
// its updates are kept too: the release then holds both systems.
//
// The notes file may hold translations after the English (scripts/release/notes-i18n.mjs): `notes` keeps the English
// only, what Tauri's updater reads. The notes in every language are a file of their own, notes/<version>.json.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { splitNotes } from "./notes-i18n.mjs";

export const BASE_URL = "https://skitchcraft.com/download";

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/** The Linux processors, by the name Tauri gives the updater target and the prefix of their download links. */
export const LINUX_ARCHS = { x86_64: "linux", aarch64: "linux-arm64" };

/** The processor a Linux package is for, from its file name (Tauri: `_amd64`/`_arm64` .deb, `.x86_64`/`.aarch64` .rpm). */
export function linuxArch(name) {
  return /(?:^|[._-])(?:aarch64|arm64)(?=[._-])/.test(name) ? "aarch64" : "x86_64";
}

/** The update bundle and the installer of each system, by file name; Linux by processor. */
export function classify(files) {
  const find = (re, arch) => files.find((f) => re.test(basename(f)) && (!arch || linuxArch(basename(f)) === arch)) ?? null;
  const linux = (arch) => ({ appImage: find(/\.AppImage$/, arch), deb: find(/\.deb$/, arch), rpm: find(/\.rpm$/, arch), flatpak: find(/\.flatpak$/, arch) });
  return {
    macUpdate: find(/\.app\.tar\.gz$/),
    macInstaller: find(/\.dmg$/),
    windowsInstaller: find(/-setup\.exe$/),
    linux: Object.fromEntries(Object.keys(LINUX_ARCHS).map((arch) => [arch, linux(arch)])),
  };
}

export function buildManifest({ files, version, notes = "", readSignature, now = new Date() }) {
  const found = classify(files);
  const key = (file) => `${version}/${basename(file)}`;
  const platforms = {};
  const signed = (file, ...targets) => {
    if (!file || !files.includes(`${file}.sig`)) return;
    const entry = { signature: readSignature(`${file}.sig`).trim(), url: `${BASE_URL}/${key(file)}` };
    for (const target of targets) platforms[target] = entry;
  };
  // the macOS build is universal: one bundle for both processors
  signed(found.macUpdate, "darwin-aarch64", "darwin-x86_64");
  signed(found.windowsInstaller, "windows-x86_64");
  for (const [arch, f] of Object.entries(found.linux)) {
    signed(f.appImage, `linux-${arch}`);
    // an app installed from a .deb or an .rpm looks for its own kind first (`linux-x86_64-deb`), then `linux-x86_64`
    signed(f.deb, `linux-${arch}-deb`);
    signed(f.rpm, `linux-${arch}-rpm`);
  }

  const downloads = {};
  if (found.macInstaller) downloads.macos = key(found.macInstaller);
  if (found.windowsInstaller) downloads.windows = key(found.windowsInstaller);
  for (const [arch, f] of Object.entries(found.linux)) {
    const link = LINUX_ARCHS[arch];
    if (f.appImage) downloads[link] = key(f.appImage);
    if (f.deb) downloads[`${link}-deb`] = key(f.deb);
    if (f.rpm) downloads[`${link}-rpm`] = key(f.rpm);
    if (f.flatpak) downloads[`${link}-flatpak`] = key(f.flatpak);
  }

  return { version, notes: splitNotes(notes).notes, pub_date: now.toISOString(), platforms, downloads };
}

/**
 * Keeps the previous release's download links for the systems this one lacks. Its `platforms` entries are not kept:
 * an app would be offered the older bundle under the new version number, install it and be offered it again.
 */
export function keepDownloads(manifest, previous) {
  return { ...manifest, downloads: { ...(previous?.downloads ?? {}), ...manifest.downloads } };
}

/**
 * Adds this release's system to the release online of the same version: every update and download link of both, and
 * the notes of the release online when this one has none.
 */
export function joinRelease(manifest, online) {
  if (online.version !== manifest.version) throw new Error(`cannot join ${manifest.version} to the release online, ${online.version}`);
  return {
    ...manifest,
    notes: manifest.notes || (online.notes ?? ""),
    platforms: { ...(online.platforms ?? {}), ...manifest.platforms },
    downloads: { ...(online.downloads ?? {}), ...manifest.downloads },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, version, notesFile, previousFile] = process.argv.slice(2);
  if (!dir || !version) {
    console.error("usage: manifest.mjs <dir> <version> [notes-file] [previous-latest.json]");
    process.exit(2);
  }
  const notes = notesFile ? readFileSync(notesFile, "utf8") : "";
  let manifest = buildManifest({ files: walk(dir), version, notes, readSignature: (f) => readFileSync(f, "utf8") });
  if (previousFile) {
    const previous = JSON.parse(readFileSync(previousFile, "utf8"));
    manifest = previous.version === version ? joinRelease(manifest, previous) : keepDownloads(manifest, previous);
  }
  if (Object.keys(manifest.platforms).length === 0) console.error("warning: no signed update bundle, the in-app updater will not see this release");
  console.log(JSON.stringify(manifest, null, 2));
}
