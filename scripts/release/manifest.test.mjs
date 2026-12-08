import { test } from "node:test";
import assert from "node:assert/strict";
import { BASE_URL, buildManifest, joinRelease, keepDownloads, linuxArch } from "./manifest.mjs";

const files = [
  "release/macos/SkitchCraft_0.1.0_universal.dmg",
  "release/macos/SkitchCraft.app.tar.gz",
  "release/macos/SkitchCraft.app.tar.gz.sig",
  "release/windows/SkitchCraft_0.1.0_x64-setup.exe",
  "release/windows/SkitchCraft_0.1.0_x64-setup.exe.sig",
  "release/linux/SkitchCraft_0.1.0_amd64.AppImage",
  "release/linux/SkitchCraft_0.1.0_amd64.AppImage.sig",
  "release/linux/SkitchCraft_0.1.0_amd64.deb",
  "release/linux/SkitchCraft_0.1.0_amd64.deb.sig",
  "release/linux/SkitchCraft-0.1.0-1.x86_64.rpm",
  "release/linux/SkitchCraft-0.1.0-1.x86_64.rpm.sig",
  "release/linux/SkitchCraft_0.1.0_x86_64.flatpak",
];

test("every system gets its update bundle and installer", () => {
  const m = buildManifest({ files, version: "0.1.0", notes: " Fixes \n", readSignature: (f) => `sig:${f}\n`, now: new Date(0) });
  assert.equal(m.version, "0.1.0");
  assert.equal(m.notes, "Fixes");
  assert.equal(m.pub_date, "1970-01-01T00:00:00.000Z");
  assert.deepEqual(Object.keys(m.platforms).sort(), ["darwin-aarch64", "darwin-x86_64", "linux-x86_64", "linux-x86_64-deb", "linux-x86_64-rpm", "windows-x86_64"]);
  assert.equal(m.platforms["linux-x86_64"].url, `${BASE_URL}/0.1.0/SkitchCraft_0.1.0_amd64.AppImage`);
  assert.equal(m.platforms["linux-x86_64-deb"].url, `${BASE_URL}/0.1.0/SkitchCraft_0.1.0_amd64.deb`);
  assert.equal(m.platforms["linux-x86_64-rpm"].url, `${BASE_URL}/0.1.0/SkitchCraft-0.1.0-1.x86_64.rpm`);
  assert.deepEqual(m.platforms["darwin-aarch64"], {
    signature: "sig:release/macos/SkitchCraft.app.tar.gz.sig",
    url: `${BASE_URL}/0.1.0/SkitchCraft.app.tar.gz`,
  });
  assert.equal(m.platforms["windows-x86_64"].url, `${BASE_URL}/0.1.0/SkitchCraft_0.1.0_x64-setup.exe`);
  assert.deepEqual(m.downloads, {
    macos: "0.1.0/SkitchCraft_0.1.0_universal.dmg",
    windows: "0.1.0/SkitchCraft_0.1.0_x64-setup.exe",
    linux: "0.1.0/SkitchCraft_0.1.0_amd64.AppImage",
    "linux-deb": "0.1.0/SkitchCraft_0.1.0_amd64.deb",
    "linux-rpm": "0.1.0/SkitchCraft-0.1.0-1.x86_64.rpm",
    "linux-flatpak": "0.1.0/SkitchCraft_0.1.0_x86_64.flatpak",
  });
});

test("unsigned bundles are installers only", () => {
  const unsigned = files.filter((f) => !f.endsWith(".sig"));
  const m = buildManifest({ files: unsigned, version: "0.1.0", readSignature: () => assert.fail("no signature to read") });
  assert.deepEqual(m.platforms, {});
  assert.equal(m.downloads.windows, "0.1.0/SkitchCraft_0.1.0_x64-setup.exe");
});

test("a macOS-only release keeps the other systems' download links, not their updates", () => {
  const previous = buildManifest({ files, version: "0.1.0", readSignature: () => "sig" });
  const macFiles = files.filter((f) => f.startsWith("release/macos/")).map((f) => f.replace("0.1.0", "0.1.1"));
  const m = keepDownloads(buildManifest({ files: macFiles, version: "0.1.1", readSignature: () => "sig" }), previous);
  assert.deepEqual(Object.keys(m.platforms).sort(), ["darwin-aarch64", "darwin-x86_64"]);
  assert.deepEqual(m.downloads, {
    macos: "0.1.1/SkitchCraft_0.1.1_universal.dmg",
    windows: "0.1.0/SkitchCraft_0.1.0_x64-setup.exe",
    linux: "0.1.0/SkitchCraft_0.1.0_amd64.AppImage",
    "linux-deb": "0.1.0/SkitchCraft_0.1.0_amd64.deb",
    "linux-rpm": "0.1.0/SkitchCraft-0.1.0-1.x86_64.rpm",
    "linux-flatpak": "0.1.0/SkitchCraft_0.1.0_x86_64.flatpak",
  });
  assert.deepEqual(keepDownloads(m, null).downloads, m.downloads);
});

test("a Windows build joins the macOS-only release of the same version", () => {
  const mac = buildManifest({ files: files.filter((f) => f.startsWith("release/macos/")), version: "0.1.0", notes: "Mac notes", readSignature: () => "mac-sig" });
  const win = buildManifest({ files: files.filter((f) => f.startsWith("release/windows/")), version: "0.1.0", readSignature: () => "win-sig" });
  const m = joinRelease(win, mac);
  assert.deepEqual(Object.keys(m.platforms).sort(), ["darwin-aarch64", "darwin-x86_64", "windows-x86_64"]);
  assert.equal(m.platforms["darwin-aarch64"].signature, "mac-sig");
  assert.equal(m.platforms["windows-x86_64"].signature, "win-sig");
  assert.deepEqual(m.downloads, { macos: "0.1.0/SkitchCraft_0.1.0_universal.dmg", windows: "0.1.0/SkitchCraft_0.1.0_x64-setup.exe" });
  assert.equal(m.notes, "Mac notes");
  assert.equal(joinRelease({ ...win, notes: "Own notes" }, mac).notes, "Own notes");
  assert.throws(() => joinRelease({ ...win, version: "0.1.1" }, mac), /cannot join/);
});

test("the manifest keeps the English notes only: the translations are notes/<version>.json", () => {
  const notes = "- ✨ New\n  Details\n\n--- fr\n- ✨ Nouveau\n  Détails\n";
  const m = buildManifest({ files, version: "0.1.0", notes, readSignature: () => "sig" });
  assert.equal(m.notes, "- ✨ New\n  Details");
  assert.equal("notes_i18n" in m, false);
});

const arm = [
  "release/linux-arm64/SkitchCraft_0.1.0_aarch64.AppImage",
  "release/linux-arm64/SkitchCraft_0.1.0_aarch64.AppImage.sig",
  "release/linux-arm64/SkitchCraft_0.1.0_arm64.deb",
  "release/linux-arm64/SkitchCraft_0.1.0_arm64.deb.sig",
  "release/linux-arm64/SkitchCraft-0.1.0-1.aarch64.rpm",
  "release/linux-arm64/SkitchCraft-0.1.0-1.aarch64.rpm.sig",
  "release/linux-arm64/SkitchCraft_0.1.0_aarch64.flatpak",
];

test("the processor of a Linux package comes from its file name", () => {
  for (const f of arm) assert.equal(linuxArch(f.split("/").pop()), "aarch64", f);
  for (const f of files.filter((f) => f.startsWith("release/linux/"))) assert.equal(linuxArch(f.split("/").pop()), "x86_64", f);
});

test("ARM64 Linux gets its own updates and download links, beside x86_64", () => {
  // the ARM64 files first: the x86_64 entries must not take them
  const m = buildManifest({ files: [...arm, ...files], version: "0.1.0", readSignature: (f) => `sig:${f}` });
  assert.equal(m.platforms["linux-x86_64"].url, `${BASE_URL}/0.1.0/SkitchCraft_0.1.0_amd64.AppImage`);
  assert.equal(m.platforms["linux-aarch64"].url, `${BASE_URL}/0.1.0/SkitchCraft_0.1.0_aarch64.AppImage`);
  assert.equal(m.platforms["linux-aarch64-deb"].url, `${BASE_URL}/0.1.0/SkitchCraft_0.1.0_arm64.deb`);
  assert.equal(m.platforms["linux-aarch64-rpm"].signature, "sig:release/linux-arm64/SkitchCraft-0.1.0-1.aarch64.rpm.sig");
  assert.equal(m.downloads["linux-deb"], "0.1.0/SkitchCraft_0.1.0_amd64.deb");
  assert.equal(m.downloads["linux-arm64"], "0.1.0/SkitchCraft_0.1.0_aarch64.AppImage");
  assert.equal(m.downloads["linux-arm64-deb"], "0.1.0/SkitchCraft_0.1.0_arm64.deb");
  assert.equal(m.downloads["linux-arm64-rpm"], "0.1.0/SkitchCraft-0.1.0-1.aarch64.rpm");
  assert.equal(m.downloads["linux-arm64-flatpak"], "0.1.0/SkitchCraft_0.1.0_aarch64.flatpak");

  // an ARM64-only build joins the x86_64 release of the same version
  const x86 = buildManifest({ files, version: "0.1.0", readSignature: () => "x86" });
  const joined = joinRelease(buildManifest({ files: arm, version: "0.1.0", readSignature: () => "arm" }), x86);
  assert.equal(joined.platforms["linux-x86_64"].signature, "x86");
  assert.equal(joined.platforms["linux-aarch64"].signature, "arm");
  assert.equal(joined.downloads.linux, "0.1.0/SkitchCraft_0.1.0_amd64.AppImage");
  assert.equal(joined.downloads["linux-arm64"], "0.1.0/SkitchCraft_0.1.0_aarch64.AppImage");
});
