import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";

function bucket(files) {
  const object = (key) => ({ size: files[key].length, httpEtag: `"${key}"`, body: files[key], text: async () => files[key] });
  return {
    get: async (key) => (key in files ? object(key) : null),
    head: async (key) => (key in files ? object(key) : null),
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
