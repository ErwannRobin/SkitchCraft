import assert from "node:assert/strict";
import { test } from "node:test";
import { compareVersions, hasSystem, isPublished, readOnline, refusal } from "./check-version.mjs";

test("versions compare by number, not as text", () => {
  assert.ok(compareVersions("0.1.10", "0.1.9") > 0);
  assert.ok(compareVersions("0.2.0", "0.10.0") < 0);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
});

test("only a new, newer version can be published", () => {
  assert.equal(refusal("0.1.1", { online: "0.1.0", own: null }), null);
  assert.equal(refusal("0.1.0", { online: null, own: null }), null);
  assert.match(refusal("0.1.0", { online: "0.1.0", own: null }), /already online/);
  assert.match(refusal("0.1.0", { online: "0.1.1", own: null }), /older than the release online \(0\.1\.1\)/);
  assert.match(refusal("0.1.1", { online: "0.1.0", own: { version: "0.1.1" } }), /already published/);
  assert.match(refusal("0.1.1-beta.1", { online: null, own: null }), /not a version/);
  assert.match(refusal("v0.1.1", { online: null, own: null }), /not a version/);
});

const macOnly = {
  version: "0.1.3",
  platforms: { "darwin-aarch64": { url: "u", signature: "s" }, "darwin-x86_64": { url: "u", signature: "s" } },
  downloads: { macos: "0.1.3/SkitchCraft_0.1.3_universal.dmg" },
};

test("a system joins the release online when that release has nothing for it", () => {
  assert.equal(refusal("0.1.3", { online: "0.1.3", own: macOnly }, "windows"), null);
  assert.equal(refusal("0.1.3", { online: "0.1.3", own: macOnly }, "linux"), null);
  assert.equal(refusal("0.1.3", { online: "0.1.3", own: macOnly }, "linux-arm64"), null);
  assert.match(refusal("0.1.3", { online: "0.1.3", own: macOnly }, "macos"), /already published for macos/);
  assert.match(refusal("0.1.3", { online: "0.1.3", own: macOnly }), /already published/);
  assert.match(refusal("0.1.3", { online: "0.1.4", own: macOnly }, "windows"), /older than the release online/);
  assert.match(refusal("0.1.3", { online: "0.1.3", own: macOnly }, "beos"), /unknown system/);
  // the other systems' download links carried over from an older version do not count
  const windowsOnly = {
    version: "0.1.4",
    platforms: { "windows-x86_64": { url: "u", signature: "s" } },
    downloads: { macos: "0.1.3/SkitchCraft_0.1.3_universal.dmg", windows: "0.1.4/SkitchCraft_0.1.4_x64-setup.exe" },
  };
  assert.equal(refusal("0.1.4", { online: "0.1.4", own: windowsOnly }, "macos"), null);
  assert.match(refusal("0.1.4", { online: "0.1.4", own: windowsOnly }, "windows"), /already published for windows/);
  // a new version needs no joining
  assert.equal(refusal("0.1.4", { online: "0.1.3", own: null }, "windows"), null);
});

test("a system is in a manifest by its update or its download link", () => {
  assert.ok(hasSystem(macOnly, "macos"));
  assert.ok(!hasSystem(macOnly, "windows"));
  assert.ok(hasSystem({ version: "0.1.3", downloads: { "linux-deb": "0.1.3/x.deb" } }, "linux"));
  assert.ok(!hasSystem({ version: "0.1.4", downloads: { "linux-deb": "0.1.3/x.deb" } }, "linux"));
  assert.ok(hasSystem({ version: "0.1.4", downloads: { "linux-flatpak": "0.1.4/x.flatpak" } }, "linux"));
  assert.ok(hasSystem({ platforms: { "windows-x86_64": {} } }, "windows"));
  assert.ok(hasSystem({ version: "0.1.4", downloads: { "linux-arm64-deb": "0.1.4/x_arm64.deb" } }, "linux-arm64"));
  assert.ok(!hasSystem({ version: "0.1.4", downloads: { "linux-arm64-deb": "0.1.4/x_arm64.deb" } }, "linux"));
  assert.ok(!hasSystem({ version: "0.1.4", downloads: { "linux-deb": "0.1.4/x_amd64.deb" } }, "linux-arm64"));
  assert.ok(!hasSystem(null, "windows"));
});

function fakeFetch(files) {
  return async (url) => {
    const body = files[url];
    if (body === undefined) return { ok: false, status: 404 };
    if (typeof body === "number") return { ok: false, status: body };
    return { ok: true, status: 200, json: async () => body };
  };
}

test("reads the release online and the version's own manifest", async () => {
  const base = "https://example.test/download";
  const fetchFn = fakeFetch({ [`${base}/latest.json`]: { version: "0.1.0" }, [`${base}/0.1.0/latest.json`]: { version: "0.1.0" } });
  assert.deepEqual(await readOnline("0.1.0", { base, fetchFn }), { online: "0.1.0", own: { version: "0.1.0" } });
  assert.deepEqual(await readOnline("0.1.1", { base, fetchFn }), { online: "0.1.0", own: null });
  assert.deepEqual(await readOnline("0.1.0", { base, fetchFn: fakeFetch({}) }), { online: null, own: null });
});

test("a server error is not taken for nothing published", async () => {
  const base = "https://example.test/download";
  await assert.rejects(readOnline("0.1.1", { base, fetchFn: fakeFetch({ [`${base}/latest.json`]: 503 }) }), /HTTP 503/);
});

test("a version is published when it has its own manifest or is the release online", () => {
  assert.equal(isPublished("0.1.1", { online: "0.1.0", own: null }), false);
  assert.equal(isPublished("0.1.1", { online: null, own: null }), false);
  assert.equal(isPublished("0.1.1", { online: "0.1.1", own: null }), true);
  assert.equal(isPublished("0.1.1", { online: "0.1.2", own: { version: "0.1.1" } }), true);
});
