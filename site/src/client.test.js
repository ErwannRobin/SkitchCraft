// Client identity, richer errors, 426 upgrade_required and revoked keys (issue #287, 5.3 A, C, D, E).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { DEVICE_KEY, makePng, makeShareEnv, publishRequest } from "./share.fakes.js";
import { clientLabel, compareVersions, parseClient, upgradeGate } from "./client.js";
import { ERROR_MESSAGES, apiError, localizeError } from "./api-errors.js";

const ORIGIN = "https://skitchcraft.example";
const APP = "SkitchCraft/0.3.0 (macos; aarch64; direct)";
const call = (env, request) => worker.fetch(request, env, { waitUntil: () => {} });
const api = (env, path, { key = DEVICE_KEY, method = "GET", headers = {} } = {}) =>
  call(env, new Request(`${ORIGIN}${path}`, { method, headers: { "CF-Connecting-IP": "198.51.100.7", ...(key ? { Authorization: `Bearer ${key}` } : {}), ...headers } }));
const publishAs = (env, userAgent, options = {}) => {
  const request = publishRequest(makePng(), options);
  if (userAgent) request.headers.set("User-Agent", userAgent);
  return call(env, request);
};

test("the User-Agent of the app is read in its full and old forms; anything else is not the app", () => {
  assert.deepEqual(parseClient(APP), { version: "0.3.0", system: "macos", arch: "aarch64", channel: "direct", full: true });
  assert.deepEqual(parseClient("SkitchCraft/1.2.3-beta.4 (Windows; x86_64; direct)"), { version: "1.2.3-beta.4", system: "windows", arch: "x86_64", channel: "direct", full: true });
  assert.deepEqual(parseClient("SkitchCraft/0.4.0 (linux; x86_64; flatpak)").channel, "flatpak");
  // builds before 0.3.0
  assert.deepEqual(parseClient("SkitchCraft/0.2.0"), { version: "0.2.0", system: null, arch: null, channel: null, full: false });
  // odd values are kept apart, never trusted
  assert.deepEqual(parseClient("SkitchCraft/0.3.0 (beos; <script>; a very long channel name indeed)"), { version: "0.3.0", system: "other", arch: "other", channel: "other", full: true });
  assert.deepEqual(parseClient("SkitchCraft/0.3.0 ()"), { version: "0.3.0", system: "other", arch: "other", channel: "other", full: true });
  for (const junk of [null, undefined, "", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "SkitchCraft/", "SkitchCraft/abc", "skitchcraft/0.3.0", "tauri-plugin-updater/2.0", "SkitchCraft/0.3", 42, "x".repeat(5000)]) {
    assert.equal(parseClient(junk), null, String(junk).slice(0, 40));
  }
  assert.equal(clientLabel(parseClient(APP)), "0.3.0 macos aarch64 direct");
  assert.equal(clientLabel(parseClient("SkitchCraft/0.2.0")), "0.2.0");
  assert.equal(clientLabel(null), "");
});

test("versions compare by number, a pre-release before its release", () => {
  assert.ok(compareVersions("0.3.0", "0.10.0") < 0);
  assert.ok(compareVersions("1.0.0", "0.99.99") > 0);
  assert.equal(compareVersions("0.3.0", "0.3.0"), 0);
  assert.ok(compareVersions("0.3.0-beta.1", "0.3.0") < 0);
  assert.ok(compareVersions("0.3.0", "0.3.0-rc.1") > 0);
  assert.ok(compareVersions("0.3.0-beta.1", "0.3.0-beta.2") < 0);
});

test("every error answer has its code, a sentence and, with Retry-After, the delay in the body", async () => {
  const res = apiError("rate_limited", 429, { "Retry-After": "3600" });
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Retry-After"), "3600");
  assert.deepEqual(await res.json(), { error: "rate_limited", message: ERROR_MESSAGES.rate_limited, retry_after: 3600 });
  const more = apiError("upgrade_required", 426, {}, { action: { label: "Update SkitchCraft", url: `${ORIGIN}/` }, retryAfter: 59.5, docsUrl: `${ORIGIN}/cloud` });
  assert.equal(more.headers.get("Retry-After"), "60");
  assert.deepEqual(await more.json(), { error: "upgrade_required", message: ERROR_MESSAGES.upgrade_required, action: { label: "Update SkitchCraft", url: `${ORIGIN}/` }, retry_after: 60, docs_url: `${ORIGIN}/cloud` });
  // a code without a sentence keeps its plain shape
  assert.deepEqual(await apiError("bad_signature", 400).json(), { error: "bad_signature" });
});

test("the sentences follow the request's language when the site has them, else stay in English", async () => {
  const fr = { [ERROR_MESSAGES.not_found]: "Introuvable.", "Update SkitchCraft": "Mettre à jour SkitchCraft" };
  const t = (s) => fr[s] ?? s;
  assert.deepEqual(await (await localizeError(apiError("not_found", 404), t)).json(), { error: "not_found", message: "Introuvable." });
  const gate = apiError("upgrade_required", 426, {}, { action: { label: "Update SkitchCraft", url: "https://x.example/" } });
  const body = await (await localizeError(gate, t)).json();
  assert.equal(body.action.label, "Mettre à jour SkitchCraft");
  assert.equal(body.message, ERROR_MESSAGES.upgrade_required, "no translation yet: English");
  const ok = new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  assert.equal(await localizeError(ok, t), ok);
});

test("a rate-limited upload says when to try again, in the header and the body", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: JSON.stringify({ deviceHour: 1 }) });
  assert.equal((await publishAs(env, APP)).status, 201);
  const res = await publishAs(env, APP, { meta: { title: "Again" } });
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Retry-After"), "3600");
  const body = await res.json();
  assert.equal(body.error, "rate_limited");
  assert.equal(body.retry_after, 3600);
  assert.equal(typeof body.message, "string");
});

test("the app's version, system, architecture and channel are counted in the events", async () => {
  const env = makeShareEnv();
  assert.equal((await publishAs(env, APP, { meta: { title: "No version in meta" } })).status, 201);
  const events = env.SHARE_DB.sqlite.prepare("SELECT kind, detail FROM events WHERE kind IN ('register', 'attempt') ORDER BY id").all().map((r) => ({ ...r }));
  assert.deepEqual(events, [{ kind: "register", detail: "0.3.0 macos aarch64 direct" }, { kind: "attempt", detail: "0.3.0 macos aarch64 direct" }]);
  // with no app_version in the meta, the publication keeps the version of the User-Agent
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT app_version FROM publications").get().app_version, "0.3.0");
});

test("426 upgrade_required for an app older than MIN_APP_VERSION, and only for apps that understand it", async () => {
  const env = makeShareEnv({ MIN_APP_VERSION: "0.4.0" });
  const old = await api(env, "/api/share/exports", { headers: { "User-Agent": APP } });
  assert.equal(old.status, 426);
  const body = await old.json();
  assert.equal(body.error, "upgrade_required");
  assert.equal(body.message, ERROR_MESSAGES.upgrade_required);
  assert.deepEqual(body.action, { label: "Update SkitchCraft", url: `${ORIGIN}/` });
  assert.equal((await api(env, "/api/account", { headers: { "User-Agent": APP } })).status, 426);
  assert.equal((await api(env, "/api/account/web-link", { method: "POST", headers: { "User-Agent": APP } })).status, 426);
  // recent enough
  assert.equal((await api(env, "/api/share/exports", { headers: { "User-Agent": "SkitchCraft/0.4.0 (linux; x86_64; direct)" } })).status, 200);
  assert.equal((await api(env, "/api/share/exports", { headers: { "User-Agent": "SkitchCraft/1.0.0 (windows; x86_64; direct)" } })).status, 200);
  // not gated: browsers, the web library, builds that send the old short form, no User-Agent
  for (const ua of ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", "SkitchCraft/0.2.0", "garbage", null]) {
    assert.equal((await api(env, "/api/share/exports", { headers: ua ? { "User-Agent": ua } : {} })).status, 200, String(ua));
  }
  // no gate without the variable, or with a value that is not a version
  for (const MIN_APP_VERSION of [undefined, "", "latest"]) {
    assert.equal((await api(makeShareEnv({ MIN_APP_VERSION }), "/api/share/exports", { headers: { "User-Agent": "SkitchCraft/0.0.1 (macos; aarch64; direct)" } })).status, 200);
  }
});

test("the Mac App Store build is sent to the App Store to update", async () => {
  const request = (ua) => new Request(`${ORIGIN}/api/share/exports`, { headers: { "User-Agent": ua } });
  const env = { MIN_APP_VERSION: "1.0.0", APP_STORE_URL: "https://apps.apple.com/app/id000" };
  assert.equal((await upgradeGate(request("SkitchCraft/0.3.0 (macos; aarch64; appstore)"), env).json()).action.url, env.APP_STORE_URL);
  assert.equal((await upgradeGate(request("SkitchCraft/0.3.0 (macos; aarch64; direct)"), env).json()).action.url, `${ORIGIN}/`);
  // without a store address, the site
  assert.equal((await upgradeGate(request("SkitchCraft/0.3.0 (macos; aarch64; appstore)"), { MIN_APP_VERSION: "1.0.0" }).json()).action.url, `${ORIGIN}/`);
});

test("a revoked key gets 401 key_revoked; a key never seen keeps today's answers", async () => {
  const env = makeShareEnv();
  // never seen: an empty list, and the first upload registers it
  assert.deepEqual(await (await api(env, "/api/share/exports")).json(), { exports: [], next_cursor: null, total: 0 });
  assert.equal((await publishAs(env, APP)).status, 201);
  env.SHARE_DB.sqlite.prepare("UPDATE device_keys SET revoked_at = 1").run();
  for (const [path, method] of [["/api/share/exports", "GET"], ["/api/share/exports/AAAAAAAAAA", "DELETE"], ["/api/account", "GET"]]) {
    const res = await api(env, path, { method });
    assert.equal(res.status, 401, path);
    assert.equal(res.headers.get("WWW-Authenticate"), "Bearer");
    const body = await res.json();
    assert.equal(body.error, "key_revoked");
    assert.equal(body.message, ERROR_MESSAGES.key_revoked);
  }
  assert.equal((await publishAs(env, APP)).status, 401, "a revoked key never registers again");
  // no key at all keeps its code
  assert.equal((await (await api(env, "/api/share/exports", { key: null })).json()).error, "unauthorized");
});
