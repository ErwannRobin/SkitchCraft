import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { compareVersionsDesc } from "./downloads.js";

function bucket(files) {
  const object = (key) => ({ size: files[key].length, httpEtag: `"${key}"`, body: files[key], text: async () => files[key] });
  return {
    get: async (key) => (key in files ? object(key) : null),
    head: async (key) => (key in files ? object(key) : null),
    // one folder per page, to go through the cursor
    list: async ({ delimiter, cursor }) => {
      assert.equal(delimiter, "/");
      const folders = [...new Set(Object.keys(files).filter((k) => k.includes("/")).map((k) => k.slice(0, k.indexOf("/") + 1)))].sort();
      const i = cursor ? Number(cursor) : 0;
      const truncated = i + 1 < folders.length;
      return { objects: [], delimitedPrefixes: folders.slice(i, i + 1), truncated, cursor: truncated ? String(i + 1) : undefined };
    },
  };
}

const manifest = JSON.stringify({
  version: "0.1.0",
  platforms: {},
  downloads: { macos: "0.1.0/SkitchCraft_0.1.0_universal.dmg", windows: "../etc/passwd" },
});
const env = {
  RELEASES: bucket({ "latest.json": manifest, "0.1.0/SkitchCraft_0.1.0_universal.dmg": "dmg-bytes" }),
  ASSETS: { fetch: async () => new Response("asset") },
};
const get = (path, method = "GET") => worker.fetch(new Request(`https://skitchcraft.example${path}`, { method }), env);

test("the manifest is served with a short cache", async () => {
  const res = await get("/download/latest.json");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=60");
  assert.equal(JSON.parse(await res.text()).version, "0.1.0");
});

test("the release notes of every version are listed, newest first", async () => {
  const release = (version, notes) => JSON.stringify({ version, notes, pub_date: `2026-12-0${version.at(-1)}T10:00:00Z`, platforms: {} });
  const res = await worker.fetch(new Request("https://skitchcraft.example/download/releases.json"), {
    ...env,
    RELEASES: bucket({
      "latest.json": release("0.1.10", "ten"),
      "0.1.2/latest.json": release("0.1.2", "  - two\n"),
      "0.1.10/latest.json": release("0.1.10", "ten"),
      "notes/0.1.10.json": JSON.stringify({ version: "0.1.10", notes: { en: "ten, fixed", fr: " dix\n", "zh-Hant": "十", de: "", xx_YY: "bad code", es: 3 } }),
      "notes/0.2.0-beta.1.json": "{ not json",
      "0.1.9/latest.json": "{ not json",
      "0.1.3/SkitchCraft.dmg": "uploading, no manifest yet",
      "0.2.0-beta.1/latest.json": release("0.2.0-beta.1", "beta"),
      "notes/latest.json": release("9.9.9", "not a version folder"),
    }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=300");
  const { releases } = JSON.parse(await res.text());
  assert.deepEqual(releases.map((r) => r.version), ["0.2.0-beta.1", "0.1.10", "0.1.2"]);
  assert.deepEqual(releases[2], { version: "0.1.2", date: "2026-12-02T10:00:00Z", notes: "- two", notes_i18n: {} });
  assert.deepEqual(releases[1], { version: "0.1.10", date: "2026-12-00T10:00:00Z", notes: "ten, fixed", notes_i18n: { fr: "dix", "zh-Hant": "十" } });
  assert.deepEqual(releases[0].notes_i18n, {});
});

test("versions sort newest first, a pre-release before its release", () => {
  const sorted = ["0.1.2", "1.0.0", "0.1.10", "1.0.0-beta.2", "1.0.0-beta.10"].sort(compareVersionsDesc);
  assert.deepEqual(sorted, ["1.0.0", "1.0.0-beta.10", "1.0.0-beta.2", "0.1.10", "0.1.2"]);
});

test("a platform link redirects to its newest installer", async () => {
  const res = await get("/download/macos");
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), "/download/0.1.0/SkitchCraft_0.1.0_universal.dmg");
  // a manifest entry that is not a plain file path is ignored
  assert.equal((await get("/download/windows")).status, 404);
  assert.equal((await get("/download/linux")).status, 404);
});

test("files are served as attachments", async () => {
  const res = await get("/download/0.1.0/SkitchCraft_0.1.0_universal.dmg");
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "dmg-bytes");
  assert.match(res.headers.get("Content-Disposition"), /attachment; filename="SkitchCraft_0.1.0_universal.dmg"/);
  const head = await get("/download/0.1.0/SkitchCraft_0.1.0_universal.dmg", "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("Content-Length"), "9");
});

test("unknown, odd and traversal paths are 404; other methods 405", async () => {
  for (const p of ["/download/0.1.0/missing.exe", "/download/0.1.0/..%2Flatest.json", "/download/%E0%A4%A", "/download/a/b/c", "/download/"]) {
    assert.equal((await get(p)).status, 404, p);
  }
  assert.equal((await get("/download/latest.json", "POST")).status, 405);
});

test("without a bucket, downloads are 404", async () => {
  const res = await worker.fetch(new Request("https://skitchcraft.example/download/latest.json"), { ASSETS: env.ASSETS });
  assert.equal(res.status, 404);
});

// ---- counting ----

function counted() {
  const store = new Map();
  return {
    store,
    env: {
      ...env,
      RELEASES: bucket({
        "latest.json": manifest,
        "0.1.0/SkitchCraft_0.1.0_universal.dmg": "dmg-bytes",
        "0.1.0/SkitchCraft.app.tar.gz": "update-bytes",
        "0.1.0/SkitchCraft.app.tar.gz.sig": "sig",
      }),
      WAITLIST: {
        get: async (key) => store.get(key)?.value ?? null,
        put: async (key, value, options = {}) => void store.set(key, { value, metadata: options.metadata ?? null }),
      },
    },
  };
}

const fetchAs = (target, path, headers = {}, method = "GET") =>
  worker.fetch(new Request(`https://skitchcraft.example${path}`, { method, headers: { "CF-Connecting-IP": "203.0.113.7", ...headers } }), target);

test("a download is counted once per address, file and day, without the address", async () => {
  const { store, env: target } = counted();
  const dmg = "/download/0.1.0/SkitchCraft_0.1.0_universal.dmg";
  await fetchAs(target, `${dmg}?src=newsletter`, { Referer: "https://www.skitchcraft.example/fr/" });
  await fetchAs(target, dmg); // same address, same day: not counted again
  await fetchAs(target, dmg, { "CF-Connecting-IP": "198.51.100.1" });
  await fetchAs(target, dmg, {}, "HEAD"); // a HEAD is not a download
  assert.equal(store.size, 2);
  const [first] = [...store.values()];
  assert.deepEqual({ ...first.metadata, createdAt: "" }, {
    createdAt: "",
    version: "0.1.0",
    file: "SkitchCraft_0.1.0_universal.dmg",
    platform: "macos",
    kind: "install",
    source: "newsletter",
    origin: "",
    referrer: "skitchcraft.example",
    country: null,
  });
  for (const [key, { value }] of store) {
    assert.match(key, /^download:\d{4}-\d{2}-\d{2}:[0-9a-f]{24}$/);
    assert.ok(!value.includes("203.0.113") && !value.includes("198.51.100"));
  }
});

test("a tagged click after an untagged download the same day adds its source, without counting again", async () => {
  const { store, env: target } = counted();
  const dmg = "/download/0.1.0/SkitchCraft_0.1.0_universal.dmg";
  await fetchAs(target, dmg);
  await fetchAs(target, `${dmg}?src=beta-wave1`, { Referer: "https://reddit.example/r/x" });
  await fetchAs(target, `${dmg}?src=later-tag`); // the first tag stays
  assert.equal(store.size, 1);
  const [{ value, metadata }] = [...store.values()];
  assert.equal(metadata.source, "beta-wave1");
  assert.equal(metadata.referrer, "reddit.example");
  assert.equal(JSON.parse(value).source, "beta-wave1");
  assert.equal(metadata.createdAt, JSON.parse(value).createdAt);
});

test("the in-app updater's downloads are updates; signatures and the manifest are not counted", async () => {
  const { store, env: target } = counted();
  await fetchAs(target, "/download/0.1.0/SkitchCraft.app.tar.gz", { "User-Agent": "tauri-plugin-updater/2.14.1" });
  await fetchAs(target, "/download/0.1.0/SkitchCraft.app.tar.gz.sig");
  await fetchAs(target, "/download/latest.json");
  assert.equal(store.size, 1);
  assert.equal([...store.values()][0].metadata.kind, "update");
});

test("a platform link keeps its source tag through the redirect", async () => {
  const res = await get("/download/macos?src=Twitter%20post!");
  assert.equal(res.headers.get("Location"), "/download/0.1.0/SkitchCraft_0.1.0_universal.dmg?src=Twitterpost");
  const both = await get("/download/macos?src=hero&from=www.Google.com");
  assert.equal(both.headers.get("Location"), "/download/0.1.0/SkitchCraft_0.1.0_universal.dmg?src=hero&from=google.com");
});

test("the origin of the visitor is counted, and fills in a download counted without it the same day", async () => {
  const { store, env: target } = counted();
  const dmg = "/download/0.1.0/SkitchCraft_0.1.0_universal.dmg";
  await fetchAs(target, `${dmg}?src=hero`);
  await fetchAs(target, `${dmg}?src=footer&from=chatgpt.com`);
  await fetchAs(target, `${dmg}?from=google.com`); // the first origin stays
  assert.equal(store.size, 1);
  const [{ metadata }] = [...store.values()];
  assert.equal(metadata.source, "hero");
  assert.equal(metadata.origin, "chatgpt.com");
});

test("an IPv6 address is counted by its /64 network", async () => {
  const { addressKey } = await import("./downloads.js");
  assert.equal(addressKey("2001:db8:0:1::5"), addressKey("2001:0db8:0000:0001:ffff:1:2:3"));
  assert.equal(addressKey("2001:db8::1"), "2001:db8:0:0");
  assert.equal(addressKey("203.0.113.7"), "203.0.113.7");
});

test("a failing store never breaks the download", async () => {
  const { env: target } = counted();
  target.WAITLIST = { get: async () => { throw new Error("down"); }, put: async () => {} };
  const res = await fetchAs(target, "/download/0.1.0/SkitchCraft_0.1.0_universal.dmg");
  assert.equal(res.status, 200);
});

test("every Linux package is counted under its own system", async () => {
  const { classifyFile } = await import("./downloads.js");
  assert.equal(classifyFile("SkitchCraft_0.1.0_amd64.AppImage"), "linux");
  assert.equal(classifyFile("SkitchCraft_0.1.0_amd64.deb"), "linux-deb");
  assert.equal(classifyFile("SkitchCraft-0.1.0-1.x86_64.rpm"), "linux-rpm");
  assert.equal(classifyFile("SkitchCraft_0.1.0_x86_64.flatpak"), "linux-flatpak");
  assert.equal(classifyFile("SkitchCraft_0.1.0_amd64.AppImage.sig"), null);
  assert.equal(classifyFile("SkitchCraft_0.1.0_aarch64.AppImage"), "linux-arm64");
  assert.equal(classifyFile("SkitchCraft_0.1.0_arm64.deb"), "linux-arm64-deb");
  assert.equal(classifyFile("SkitchCraft-0.1.0-1.aarch64.rpm"), "linux-arm64-rpm");
  assert.equal(classifyFile("SkitchCraft_0.1.0_aarch64.flatpak"), "linux-arm64-flatpak");
});
