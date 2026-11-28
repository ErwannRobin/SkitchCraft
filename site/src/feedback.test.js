import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { cleanText, decodeScreenshot, sanitizeVersion } from "./feedback.js";

function makeEnv() {
  const store = new Map();
  return {
    store,
    WAITLIST: {
      get: async (key) => store.get(key) ?? null,
      put: async (key, value) => void store.set(key, value),
    },
    ASSETS: { fetch: async () => new Response("asset") },
  };
}

const feedbackKeys = (env) => [...env.store.keys()].filter((k) => k.startsWith("feedback:"));
// the store keeps what was put: a string, or the screenshot's bytes

function post(body, headers = {}) {
  return new Request("https://skitchcraft.example/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "tauri://localhost", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("feedback from the app is stored with CORS for its origin", async () => {
  const env = makeEnv();
  const res = await worker.fetch(
    post({ kind: "bug", message: "  Arrow tool is slow \u0007 ", email: " Ada@Example.com ", version: "0.1.0<x>", platform: "macos", locale: "fr", diagnostics: "SkitchCraft 0.1.0" }),
    env,
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "tauri://localhost");
  const keys = feedbackKeys(env);
  assert.equal(keys.length, 1);
  const record = JSON.parse(env.store.get(keys[0]));
  assert.equal(record.kind, "bug");
  assert.equal(record.message, "Arrow tool is slow");
  assert.equal(record.email, "ada@example.com");
  assert.equal(record.version, "0.1.0x");
  assert.equal(record.platform, "macos");
  assert.equal(record.diagnostics, "SkitchCraft 0.1.0");
  assert.equal(record.source, "app");
});

test("feedback from the site's page is stored, marked as such", async () => {
  const env = makeEnv();
  const res = await worker.fetch(post({ kind: "idea", message: "dark mode", source: "web", platform: "linux" }, { Origin: "https://skitchcraft.example" }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://skitchcraft.example");
  const key = feedbackKeys(env)[0];
  const record = JSON.parse(env.store.get(key));
  assert.equal(record.source, "web");
  assert.equal(record.platform, "linux");
});

test("Windows webview origin, unknown kind, no e-mail", async () => {
  const env = makeEnv();
  const res = await worker.fetch(post({ kind: "rant", message: "hi" }, { Origin: "http://tauri.localhost" }), env);
  assert.equal(res.status, 200);
  const record = JSON.parse(env.store.get(feedbackKeys(env)[0]));
  assert.equal(record.kind, "other");
  assert.equal(record.email, null);
  assert.equal(record.diagnostics, null);
});

test("preflight is answered for the app", async () => {
  const req = new Request("https://skitchcraft.example/api/feedback", { method: "OPTIONS", headers: { Origin: "tauri://localhost" } });
  const res = await worker.fetch(req, makeEnv());
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
});

test("foreign origins, empty messages, bad e-mails and big bodies are refused", async () => {
  const env = makeEnv();
  assert.equal((await worker.fetch(post({ message: "x" }, { Origin: "https://evil.example" }), env)).status, 403);
  assert.equal((await worker.fetch(post({ message: "   " }), env)).status, 400);
  assert.equal((await worker.fetch(post({ message: "x", email: "nope" }), env)).status, 400);
  assert.equal((await worker.fetch(post("not json"), env)).status, 400);
  assert.equal((await worker.fetch(post({ message: "x", diagnostics: "y".repeat(4.2 * 1024 * 1024) }), env)).status, 413);
  assert.equal((await worker.fetch(post({ message: "x", screenshot: btoa("GIF89a") }), env)).status, 400);
  assert.equal(feedbackKeys(env).length, 0);
});

test("an address is limited to 20 messages an hour", async () => {
  const env = makeEnv();
  for (let i = 0; i < 20; i++) assert.equal((await worker.fetch(post({ message: `m${i}` }, { "CF-Connecting-IP": "203.0.113.5" }), env)).status, 200);
  assert.equal((await worker.fetch(post({ message: "one more" }, { "CF-Connecting-IP": "203.0.113.5" }), env)).status, 429);
  assert.equal((await worker.fetch(post({ message: "other" }, { "CF-Connecting-IP": "203.0.113.6" }), env)).status, 200);
  // the address itself is never stored
  assert.ok(![...env.store.keys()].some((k) => k.includes("203.0.113")));
});

const JPEG = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3));

test("a screenshot is stored apart, as bytes, and named in the record", async () => {
  const env = makeEnv();
  const res = await worker.fetch(post({ kind: "bug", message: "look", screenshot: JPEG }), env);
  assert.equal(res.status, 200);
  const record = JSON.parse(env.store.get(feedbackKeys(env)[0]));
  assert.match(record.screenshot, /^feedback-shot:.+\.jpg$/);
  assert.deepEqual([...env.store.get(record.screenshot)], [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
});

test("helpers", () => {
  assert.equal(decodeScreenshot("not base64!"), null);
  assert.equal(decodeScreenshot(btoa("plain text")), null);
  assert.equal(decodeScreenshot(JPEG).type, "jpg");
  assert.equal(decodeScreenshot(btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 13, 10))).type, "png");
  assert.equal(sanitizeVersion("0.1.0-beta.1"), "0.1.0-beta.1");
  assert.equal(cleanText(5, 10), "");
  assert.equal(cleanText("abcdef", 3), "abc");
  assert.equal(cleanText("a\tb\nc", 10), "a\tb\nc");
});
