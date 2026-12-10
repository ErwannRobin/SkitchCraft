import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { cleanText, decodeScreenshot, sanitizeVersion } from "./feedback.js";
import { issueBody, issueLabels, issueTitle, plain } from "./github.js";

function makeEnv() {
  const store = new Map();
  const meta = new Map();
  return {
    store,
    meta,
    WAITLIST: {
      get: async (key) => store.get(key) ?? null,
      put: async (key, value, options = {}) => {
        store.set(key, value);
        meta.set(key, options.metadata ?? null);
      },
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

test("the browser demo on GitHub Pages may send feedback; it is marked as coming from the demo", async () => {
  const env = makeEnv();
  for (const origin of ["https://skitchcraft.app", "https://erwannrobin.github.io"]) {
    const res = await worker.fetch(post({ kind: "praise", message: "nice demo", source: "web" }, { Origin: origin }), env);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), origin);
  }
  assert.deepEqual(feedbackKeys(env).map((k) => JSON.parse(env.store.get(k)).source), ["demo", "demo"]);
  const other = await worker.fetch(post({ message: "x" }, { Origin: "https://someone.github.io" }), env);
  assert.equal(other.status, 403);
});

// GitHub issues

function githubEnv() {
  return { ...makeEnv(), GITHUB_TOKEN: "token", GITHUB_REPO: "owner/repo" };
}

/** Replaces fetch for the test; answers each call with the next of `statuses` (201 at the end). */
function stubGitHub(t, statuses = []) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const status = statuses.shift() ?? 201;
    return new Response(JSON.stringify(status === 201 ? { html_url: "https://github.com/owner/repo/issues/7" } : { message: "no" }), { status });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  return calls;
}

test("a bug report without an e-mail becomes a GitHub issue labelled with its system and version, not a KV record", async (t) => {
  const env = githubEnv();
  const calls = stubGitHub(t);
  const body = { kind: "bug", message: "Arrow tool is slow\nwhen zoomed", version: "0.9.3", platform: "macos", locale: "fr", diagnostics: "SkitchCraft 0.9.3" };
  const res = await worker.fetch(post(body), env);
  assert.equal(res.status, 200);
  assert.equal(feedbackKeys(env).length, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.github.com/repos/owner/repo/issues");
  assert.equal(calls[0].init.headers.Authorization, "Bearer token");
  assert.equal(calls[0].body.title, "[Bug] Arrow tool is slow");
  assert.deepEqual(calls[0].body.labels, ["feedback", "bug", "os:macos", "version:0.9.3"]);
  assert.match(calls[0].body.body, /> Arrow tool is slow\n> when zoomed/);
  assert.match(calls[0].body.body, /\| Reply \| no e-mail given \|/);
  assert.match(calls[0].body.body, /<summary>Diagnostics<\/summary>/);
});

test("with an e-mail, the issue links to a private copy in KV, and the copy to the issue; the e-mail stays out of GitHub", async (t) => {
  const env = githubEnv();
  const calls = stubGitHub(t);
  const res = await worker.fetch(post({ kind: "bug", message: "Arrow tool is slow", email: "Ada@Example.com", platform: "macos" }), env);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.ok(!JSON.stringify(calls[0].body).toLowerCase().includes("ada@example.com"));
  const [key] = feedbackKeys(env);
  assert.ok(key);
  const link = `https://skitchcraft.example/admin/#feedback/${encodeURIComponent(key)}`;
  assert.ok(calls[0].body.body.includes(`| Reply | the sender left an e-mail, kept private: [admin page](${link}) |`));
  const record = JSON.parse(env.store.get(key));
  assert.equal(record.email, "ada@example.com");
  assert.equal(record.issue, "https://github.com/owner/repo/issues/7");
  assert.equal(env.meta.get(key).issue, "https://github.com/owner/repo/issues/7");
});

test("with an e-mail and a failing GitHub, the message is kept once in KV, without an issue", async (t) => {
  const env = githubEnv();
  stubGitHub(t, [500]);
  t.mock.method(console, "error", () => {});
  assert.equal((await worker.fetch(post({ kind: "idea", message: "dark mode", email: "ada@example.com" }), env)).status, 200);
  const keys = feedbackKeys(env);
  assert.equal(keys.length, 1);
  const record = JSON.parse(env.store.get(keys[0]));
  assert.equal(record.email, "ada@example.com");
  assert.equal(record.issue, undefined);
});

test("crashes and ideas go to GitHub too; praise and other stay in KV", async (t) => {
  const env = githubEnv();
  const calls = stubGitHub(t);
  for (const kind of ["crash", "idea", "praise", "other"]) assert.equal((await worker.fetch(post({ kind, message: kind, platform: "windows" }), env)).status, 200);
  assert.deepEqual(calls.map((c) => c.body.labels), [["feedback", "bug", "crash", "os:windows"], ["feedback", "enhancement", "os:windows"]]);
  const kinds = feedbackKeys(env).map((k) => JSON.parse(env.store.get(k)).kind).sort();
  assert.deepEqual(kinds, ["other", "praise"]);
});

test("the screenshot of an issue stays in KV and the issue shows it from its public address", async (t) => {
  const env = githubEnv();
  const calls = stubGitHub(t);
  assert.equal((await worker.fetch(post({ kind: "bug", message: "look", screenshot: JPEG }), env)).status, 200);
  const shot = [...env.store.keys()].find((k) => k.startsWith("feedback-shot:"));
  assert.ok(shot);
  const address = `https://skitchcraft.example/api/feedback/screenshot/${shot.slice("feedback-shot:".length)}`;
  assert.ok(calls[0].body.body.includes(`| Screenshot | [open](${address}) (below) |`));
  assert.ok(calls[0].body.body.includes(`<details><summary>Screenshot</summary>\n\n![Screenshot](${address})\n\n</details>`));
  const res = await worker.fetch(new Request(address), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/jpeg");
  assert.match(res.headers.get("Cache-Control"), /^public\b/);
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const head = await worker.fetch(new Request(address, { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("Content-Length"), "7");
});

test("the public screenshot route serves screenshots only", async () => {
  const env = makeEnv();
  const name = "2026-12-09T20:24:49.626Z:81fbb0bf-3a5a-4891-88d5-1b77a19ef2ad";
  env.store.set(`feedback-shot:${name}.png`, new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  env.store.set(`feedback:${name}`, JSON.stringify({ email: "a@b.co" }));
  const get = (path, init) => worker.fetch(new Request(`https://skitchcraft.example/api/feedback/screenshot/${path}`, init), env);
  const png = await get(`${name}.png`);
  assert.equal(png.status, 200);
  assert.equal(png.headers.get("Content-Type"), "image/png");
  assert.equal((await get(encodeURIComponent(`${name}.png`))).status, 200);
  assert.equal((await get(`${name}.jpg`)).status, 404); // not stored
  assert.equal((await get(name)).status, 404); // the record, not a screenshot
  assert.equal((await get(`../${name}.png`)).status, 404);
  assert.equal((await get("%E0%A4%A.png")).status, 404);
  assert.equal((await get(`${name}.png`, { method: "POST" })).status, 405);
});

test("labels GitHub refuses are dropped; a failing GitHub keeps the message in KV", async (t) => {
  const env = githubEnv();
  const calls = stubGitHub(t, [422, 201, 500]);
  assert.equal((await worker.fetch(post({ kind: "bug", message: "one", version: "1.0.0" }), env)).status, 200);
  assert.deepEqual(calls[1].body.labels, []);
  assert.equal(feedbackKeys(env).length, 0);
  t.mock.method(console, "error", () => {});
  assert.equal((await worker.fetch(post({ kind: "bug", message: "two" }), env)).status, 200);
  assert.equal(JSON.parse(env.store.get(feedbackKeys(env)[0])).message, "two");
});

test("without a token, bug reports stay in KV", async (t) => {
  const env = makeEnv();
  const calls = stubGitHub(t);
  assert.equal((await worker.fetch(post({ kind: "bug", message: "x" }), env)).status, 200);
  assert.equal(calls.length, 0);
  assert.equal(feedbackKeys(env).length, 1);
});

test("issue texts", () => {
  const record = { kind: "idea", message: `\n  ${"a".repeat(100)}`, platform: "", version: "", source: "web", createdAt: "2026-12-09T00:00:00Z" };
  assert.equal(issueTitle(record).length, 80);
  assert.ok(issueTitle(record).startsWith("[Idea] aaa"));
  assert.ok(issueTitle(record).endsWith("…"));
  assert.deepEqual(issueLabels(record), ["feedback", "enhancement", "os:unknown"]);
  assert.equal(plain("@ada <b>hi</b>"), "@\u200bada \\<b\\>hi\\</b\\>");
  const body = issueBody({ ...record, message: "m", diagnostics: "log ```` end" }, "https://site");
  assert.ok(body.includes("`````text\nlog ```` end\n`````"));
  assert.ok(body.includes("| From | the feedback page of the site |"));
  assert.ok(body.includes("| Screenshot | none |"));
  assert.ok(body.includes("| Reply | no e-mail given |"));
  assert.ok(issueBody({ ...record, message: "m", source: "demo" }, "https://site").includes("| From | the browser demo |"));
  assert.ok(!issueBody({ ...record, message: "m", email: "ada@example.com" }, "https://site").includes("ada@example.com"));
});
