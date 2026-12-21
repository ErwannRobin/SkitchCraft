import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { REPOSITORY_URL } from "./clicks.js";

function counted() {
  const store = new Map();
  return {
    store,
    env: {
      ASSETS: { fetch: async () => new Response("asset") },
      WAITLIST: {
        get: async (key) => store.get(key)?.value ?? null,
        put: async (key, value, options = {}) => void store.set(key, { value, metadata: options.metadata ?? null }),
      },
    },
  };
}

const fetchAs = (env, path, headers = {}, method = "GET") =>
  worker.fetch(new Request(`https://skitchcraft.example${path}`, { method, headers: { "CF-Connecting-IP": "203.0.113.7", ...headers } }), env);

test("/github redirects to the repository, without caching", async () => {
  const { env } = counted();
  const res = await fetchAs(env, "/github?src=hero");
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), REPOSITORY_URL);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal((await fetchAs(env, "/github", {}, "POST")).status, 405);
});

test("a click is counted once per address and day, without the address", async () => {
  const { store, env } = counted();
  await fetchAs(env, "/github?src=hero", { Referer: "https://www.skitchcraft.example/fr/" });
  await fetchAs(env, "/github?src=hero"); // same address, same day: not counted again
  await fetchAs(env, "/github", { "CF-Connecting-IP": "198.51.100.1" });
  await fetchAs(env, "/github", { "CF-Connecting-IP": "198.51.100.2" }, "HEAD"); // a HEAD is not a click
  assert.equal(store.size, 2);
  const [first] = [...store.values()];
  assert.deepEqual({ ...first.metadata, createdAt: "" }, { createdAt: "", target: "github", source: "hero", referrer: "skitchcraft.example", country: null });
  for (const [key, { value }] of store) {
    assert.match(key, /^click:\d{4}-\d{2}-\d{2}:[0-9a-f]{24}$/);
    assert.ok(!value.includes("203.0.113") && !value.includes("198.51.100"));
  }
});

test("without storage, the link still redirects", async () => {
  const res = await worker.fetch(new Request("https://skitchcraft.example/github"), { ASSETS: { fetch: async () => new Response("asset") } });
  assert.equal(res.status, 302);
});

test("Cloudflare runs the Worker first for /github in every config", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const file of ["wrangler.jsonc", "wrangler.preview-data.jsonc"]) {
    const text = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.ok(JSON.parse(text.replace(/^\s*\/\/.*$/gm, "")).assets.run_worker_first.includes("/github"), file);
  }
});

test("the home page's Star on GitHub link goes through the counted address", async () => {
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /<a class="starchip" href="\/github\?src=hero">/);
});
