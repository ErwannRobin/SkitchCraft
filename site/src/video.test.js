import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { byteRange, handleVideo, isVideo } from "./video.js";

const FILE = "0123456789";
const env = {
  ASSETS: {
    fetch: async (request) => (new URL(request.url).pathname === "/img/og.mp4"
      ? new Response(request.method === "HEAD" ? null : FILE, { headers: { "Content-Type": "video/mp4", "Content-Length": "10", ETag: '"a"' } })
      : new Response("lost", { status: 404 })),
  },
};
const get = (headers = {}, { path = "/img/og.mp4", method = "GET" } = {}) => handleVideo(new Request(`https://skitchcraft.com${path}`, { method, headers }), env);

test("only the videos of /img/ are answered here", () => {
  assert.ok(isVideo("/img/og.mp4"));
  assert.ok(isVideo("/img/og-fr.mp4"));
  assert.ok(!isVideo("/img/og.jpg"));
  assert.ok(!isVideo("/img/../og.mp4"));
});

test("the ranges a player asks for", () => {
  assert.deepEqual(byteRange("bytes=0-1", 10), { start: 0, end: 1 });
  assert.deepEqual(byteRange("bytes=4-", 10), { start: 4, end: 9 });
  assert.deepEqual(byteRange("bytes=-3", 10), { start: 7, end: 9 });
  assert.deepEqual(byteRange("bytes=0-99", 10), { start: 0, end: 9 });
  assert.equal(byteRange("bytes=10-", 10), false);
  assert.equal(byteRange("bytes=-0", 10), false);
  for (const ignored of [null, "bytes=-", "bytes=3-1", "bytes=0-1,4-5", "lines=0-1"]) assert.equal(byteRange(ignored, 10), null);
});

test("a part of the video", async () => {
  const res = await get({ Range: "bytes=2-4" });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Range"), "bytes 2-4/10");
  assert.equal(res.headers.get("Content-Length"), "3");
  assert.equal(res.headers.get("Content-Type"), "video/mp4");
  assert.equal(await res.text(), "234");
  assert.equal((await get({ Range: "bytes=2-4", "If-Range": '"a"' })).status, 206);
});

test("the whole video", async () => {
  for (const headers of [{}, { Range: "bytes=0-1,4-5" }, { Range: "bytes=2-4", "If-Range": '"old"' }]) {
    const res = await get(headers);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Accept-Ranges"), "bytes");
    assert.equal(await res.text(), FILE);
  }
  assert.equal((await get({ Range: "bytes=0-1" }, { method: "HEAD" })).status, 200);
});

test("a range out of the file, and a missing file", async () => {
  const res = await get({ Range: "bytes=10-" });
  assert.equal(res.status, 416);
  assert.equal(res.headers.get("Content-Range"), "bytes */10");
  assert.equal((await get({}, { path: "/img/og-xx.mp4" })).status, 404);
});

test("the Worker runs first for the videos", async () => {
  const config = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  assert.match(config, /"run_worker_first": \[[^\]]*"\/img\/\*\.mp4"/);
});
