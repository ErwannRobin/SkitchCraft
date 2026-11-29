import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { normalizeEmail, sanitizeTag } from "./worker.js";
import { isDisposableEmail } from "./shared.js";

function makeEnv() {
  const store = new Map();
  return {
    store,
    WAITLIST: {
      get: async (key) => store.get(key) ?? null,
      put: async (key, value) => void store.set(key, value),
    },
    ASSETS: { fetch: async (request) => new Response(`asset:${new URL(request.url).pathname}`) },
  };
}

const URL_BASE = "https://skitchcraft.example";

function post(body, { headers = {}, raw = false } = {}) {
  return new Request(`${URL_BASE}/api/waitlist`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: raw ? body : JSON.stringify(body),
  });
}

test("valid sign-up is stored with a normalized email", async () => {
  const env = makeEnv();
  const res = await worker.fetch(
    post({ email: "  Ada@Example.COM ", platform: "macos", source: "hero!", locale: "fr-FR", website: "" }),
    env,
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("Content-Type"), "application/json; charset=utf-8");
  const record = JSON.parse(env.store.get("email:ada@example.com"));
  assert.equal(record.email, "ada@example.com");
  assert.equal(record.platform, "macos");
  assert.equal(record.source, "hero");
  assert.equal(record.locale, "fr-FR");
  assert.equal(record.country, null);
  assert.ok(!Number.isNaN(Date.parse(record.createdAt)));
});

test("unknown platform becomes unknown and tags are truncated", async () => {
  const env = makeEnv();
  await worker.fetch(post({ email: "a@b.co", platform: "amiga", source: "x".repeat(50), locale: 5 }), env);
  const record = JSON.parse(env.store.get("email:a@b.co"));
  assert.equal(record.platform, "unknown");
  assert.equal(record.source.length, 32);
  assert.equal(record.locale, "");
});

test("duplicate sign-up keeps the first record and still succeeds", async () => {
  const env = makeEnv();
  await worker.fetch(post({ email: "a@b.co", platform: "macos" }), env);
  const first = env.store.get("email:a@b.co");
  const res = await worker.fetch(post({ email: "A@B.co", platform: "linux" }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(env.store.get("email:a@b.co"), first);
  assert.equal(env.store.size, 1);
});

test("invalid emails are rejected", async () => {
  const env = makeEnv();
  const bad = ["", "no-at.com", "a@b", "a b@c.com", "a@@b.com", "a@b..com", "a@.com", "a@b.com.", `${"a".repeat(250)}@b.com`, 42, null];
  for (const email of bad) {
    const res = await worker.fetch(post({ email }), env);
    assert.equal(res.status, 400, String(email));
    assert.deepEqual(await res.json(), { error: "invalid_email" });
  }
  assert.equal(env.store.size, 0);
});

test("disposable emails are rejected, subdomains included", async () => {
  const env = makeEnv();
  for (const email of ["a@mailinator.com", "a@MAILINATOR.com", "a@x.mailinator.com", "a@10minutemail.com"]) {
    const res = await worker.fetch(post({ email }), env);
    assert.equal(res.status, 400, email);
    assert.deepEqual(await res.json(), { error: "disposable_email" });
  }
  assert.equal(env.store.size, 0);
});

test("common providers are not disposable", () => {
  for (const domain of ["gmail.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com", "proton.me", "gmx.de", "mail.ru", "yandex.ru", "qq.com", "orange.fr", "fastmail.com"]) {
    assert.equal(isDisposableEmail(`a@${domain}`), false, domain);
  }
  assert.equal(isDisposableEmail("a@mailinator.com.example"), false);
});

test("non-JSON body is a bad request", async () => {
  const res = await worker.fetch(post("email=a@b.co", { raw: true }), makeEnv());
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "bad_request" });
});

test("honeypot looks like success but stores nothing", async () => {
  const env = makeEnv();
  const res = await worker.fetch(post({ email: "a@b.co", website: "http://spam.example" }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(env.store.size, 0);
});

test("cross-origin request is rejected", async () => {
  const env = makeEnv();
  const res = await worker.fetch(post({ email: "a@b.co" }, { headers: { Origin: "https://evil.example" } }), env);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: "forbidden" });
  assert.equal(env.store.size, 0);
});

test("same-origin request is accepted", async () => {
  const env = makeEnv();
  const res = await worker.fetch(post({ email: "a@b.co" }, { headers: { Origin: URL_BASE } }), env);
  assert.equal(res.status, 200);
  assert.equal(env.store.size, 1);
});

test("oversize body is rejected with 413", async () => {
  const env = makeEnv();
  const res = await worker.fetch(post({ email: "a@b.co", source: "x".repeat(3000) }), env);
  assert.equal(res.status, 413);
  assert.equal(env.store.size, 0);
});

test("other methods get 405 with an Allow header", async () => {
  const res = await worker.fetch(new Request(`${URL_BASE}/api/waitlist`), makeEnv());
  assert.equal(res.status, 405);
  assert.equal(res.headers.get("Allow"), "POST");
});

test("storage failure gives 500 unavailable", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const env = makeEnv();
  env.WAITLIST.get = async () => {
    throw new Error("kv down");
  };
  const res = await worker.fetch(post({ email: "a@b.co" }), env);
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "unavailable" });
  assert.deepEqual(logged.mock.calls[0].arguments, ["waitlist storage failed", "Error"]);
});

test("non-API paths go to ASSETS", async () => {
  const res = await worker.fetch(new Request(`${URL_BASE}/index.html`), makeEnv());
  assert.equal(await res.text(), "asset:/index.html");
});

test("helpers", () => {
  assert.equal(normalizeEmail(" X@Y.io "), "x@y.io");
  assert.equal(sanitizeTag("a b/c_d-e"), "abc_d-e");
});
