import assert from "node:assert/strict";
import { test } from "node:test";
import { compareVersions, readOnline, refusal } from "./check-version.mjs";

test("versions compare by number, not as text", () => {
  assert.ok(compareVersions("0.1.10", "0.1.9") > 0);
  assert.ok(compareVersions("0.2.0", "0.10.0") < 0);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
});

test("only a new, newer version can be published", () => {
  assert.equal(refusal("0.1.1", { online: "0.1.0", published: false }), null);
  assert.equal(refusal("0.1.0", { online: null, published: false }), null);
  assert.match(refusal("0.1.0", { online: "0.1.0", published: false }), /already online/);
  assert.match(refusal("0.1.0", { online: "0.1.1", published: false }), /older than the release online \(0\.1\.1\)/);
  assert.match(refusal("0.1.1", { online: "0.1.0", published: true }), /already published/);
  assert.match(refusal("0.1.1-beta.1", { online: null, published: false }), /not a version/);
  assert.match(refusal("v0.1.1", { online: null, published: false }), /not a version/);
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
  assert.deepEqual(await readOnline("0.1.0", { base, fetchFn }), { online: "0.1.0", published: true });
  assert.deepEqual(await readOnline("0.1.1", { base, fetchFn }), { online: "0.1.0", published: false });
  assert.deepEqual(await readOnline("0.1.0", { base, fetchFn: fakeFetch({}) }), { online: null, published: false });
});

test("a server error is not taken for nothing published", async () => {
  const base = "https://example.test/download";
  await assert.rejects(readOnline("0.1.1", { base, fetchFn: fakeFetch({ [`${base}/latest.json`]: 503 }) }), /HTTP 503/);
});
