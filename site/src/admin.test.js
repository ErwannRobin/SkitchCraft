import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { basicPassword } from "./admin.js";
import { feedbackMeta, MAX_METADATA_BYTES } from "./shared.js";

const BASE = "https://skitchcraft.example";
const PASSWORD = "correct horse";

// A KV store that keeps metadata and lists keys in order, a few per page.
function makeEnv({ password = PASSWORD } = {}) {
  const store = new Map();
  const env = {
    store,
    ADMIN_PASSWORD: password,
    WAITLIST: {
      get: async (key, type) => {
        const entry = store.get(key);
        if (!entry) return null;
        return type === "arrayBuffer" ? entry.value.buffer : entry.value;
      },
      put: async (key, value, options = {}) => void store.set(key, { value, metadata: options.metadata ?? null }),
      delete: async (key) => void store.delete(key),
      list: async ({ prefix, cursor }) => {
        const names = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
        const start = Number(cursor ?? 0);
        const keys = names.slice(start, start + 2).map((name) => ({ name, metadata: store.get(name).metadata ?? undefined }));
        const done = start + 2 >= names.length;
        return { keys, list_complete: done, cursor: done ? undefined : String(start + 2) };
      },
    },
    ASSETS: { fetch: async (request) => new Response(`asset:${new URL(request.url).pathname}`, { headers: { "Cache-Control": "public" } }) },
  };
  return env;
}

const auth = (password = PASSWORD) => ({ Authorization: `Basic ${btoa(`admin:${password}`)}` });
const get = (path, headers = auth(), env = makeEnv()) => worker.fetch(new Request(`${BASE}${path}`, { headers }), env);

function signUp(env, email, extra = {}) {
  return worker.fetch(
    new Request(`${BASE}/api/waitlist`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, platform: "macos", locale: "fr", source: "hero", ...extra }) }),
    env,
  );
}

function sendFeedback(env, body) {
  return worker.fetch(
    new Request(`${BASE}/api/feedback`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "tauri://localhost" }, body: JSON.stringify(body) }),
    env,
  );
}

test("without the ADMIN_PASSWORD secret, /admin does not exist", async () => {
  const env = makeEnv({ password: "" });
  for (const path of ["/admin", "/admin/", "/admin/app.js", "/admin/api/waitlist"]) {
    assert.equal((await get(path, auth(), env)).status, 404, path);
  }
});

test("the page sends to the login form and refuses a wrong password, without a browser dialog", async () => {
  const none = await get("/admin/", {});
  assert.equal(none.status, 303);
  assert.equal(none.headers.get("Location"), "/admin/login");
  assert.equal(none.headers.get("WWW-Authenticate"), null);
  assert.equal((await get("/admin/", auth("wrong"))).status, 401);
  assert.equal((await get("/admin/", auth("wrong"))).headers.get("WWW-Authenticate"), null);
  assert.equal((await get("/admin/api/waitlist", {})).status, 401);
  assert.equal((await get("/admin/app.js", {})).status, 401);
});

test("the right password opens the page, its files and no cache", async () => {
  const res = await get("/admin/");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /^text\/html/);
  assert.match(res.headers.get("Content-Security-Policy"), /script-src 'self'/);
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.match(await res.text(), /src="\/admin\/app.js"/);
  const js = await get("/admin/app.js");
  assert.equal(await js.text(), "asset:/admin/app.js");
  assert.equal(js.headers.get("Cache-Control"), "no-store");
  assert.equal(await (await get("/admin/home.js")).text(), "asset:/admin/home.js");
  const bare = await get("/admin");
  assert.equal(bare.status, 308);
  assert.equal(bare.headers.get("Location"), `${BASE}/admin/`);
  assert.equal((await get("/admin/nope")).status, 404);
});

test("ten wrong passwords lock an address out for an hour", async () => {
  const env = makeEnv();
  const ip = { "CF-Connecting-IP": "203.0.113.9" };
  for (let i = 0; i < 10; i++) assert.equal((await get("/admin/", { ...auth("guess"), ...ip }, env)).status, 401);
  assert.equal((await get("/admin/", { ...auth(), ...ip }, env)).status, 429);
  assert.equal((await get("/admin/", { ...auth(), "CF-Connecting-IP": "203.0.113.10" }, env)).status, 200);
  assert.ok(![...env.store.keys()].some((k) => k.includes("203.0.113")));
});

test("only GET and HEAD", async () => {
  const res = await worker.fetch(new Request(`${BASE}/admin/api/waitlist`, { method: "POST", headers: auth() }), makeEnv());
  assert.equal(res.status, 405);
});

test("the waitlist lists every sign-up from the metadata, with its e-mail", async () => {
  const env = makeEnv();
  for (const email of ["a@b.co", "c@d.co", "e@f.co"]) await signUp(env, email);
  assert.equal(env.store.get("email:a@b.co").metadata.platform, "macos");
  assert.equal(env.store.get("email:a@b.co").metadata.email, undefined); // the key holds it
  const body = await (await get("/admin/api/waitlist", auth(), env)).json();
  assert.equal(body.pending, 0);
  assert.deepEqual(body.records.map((r) => r.email), ["a@b.co", "c@d.co", "e@f.co"]);
  assert.equal(body.records[0].locale, "fr");
  assert.ok(body.records[0].createdAt);
});

test("records stored before the metadata are read once and stored again with it", async () => {
  const env = makeEnv();
  const old = JSON.stringify({ email: "old@b.co", platform: "linux", source: "", locale: "de", country: "DE", createdAt: "2026-01-02T03:04:05.000Z" });
  env.store.set("email:old@b.co", { value: old, metadata: null });
  const body = await (await get("/admin/api/waitlist", auth(), env)).json();
  assert.deepEqual(body.records, [{ email: "old@b.co", platform: "linux", locale: "de", country: "DE", source: "", createdAt: "2026-01-02T03:04:05.000Z", sentAt: null, tags: [] }]);
  assert.equal(env.store.get("email:old@b.co").value, old);
  assert.equal(env.store.get("email:old@b.co").metadata.country, "DE");
});

test("feedback: the list is short, the item is whole, the screenshot is served", async () => {
  const env = makeEnv();
  const jpeg = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3));
  await sendFeedback(env, { kind: "bug", message: "The arrow   tool\nis slow", email: "ada@example.com", diagnostics: "log", screenshot: jpeg, version: "0.2.0", platform: "windows" });
  const list = await (await get("/admin/api/feedback", auth(), env)).json();
  assert.equal(list.records.length, 1);
  const [entry] = list.records;
  assert.match(entry.key, /^feedback:/);
  assert.equal(entry.kind, "bug");
  assert.equal(entry.preview, "The arrow tool is slow");
  assert.equal(entry.shot, true);
  assert.equal(entry.diag, true);
  assert.equal(entry.message, undefined);

  const item = await (await get(`/admin/api/feedback/item?key=${encodeURIComponent(entry.key)}`, auth(), env)).json();
  assert.equal(item.message, "The arrow   tool\nis slow");
  assert.equal(item.diagnostics, "log");

  const shot = await get(`/admin/api/screenshot?key=${encodeURIComponent(item.screenshot)}`, auth(), env);
  assert.equal(shot.status, 200);
  assert.equal(shot.headers.get("Content-Type"), "image/jpeg");
  assert.deepEqual([...new Uint8Array(await shot.arrayBuffer())], [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
});

test("the item and screenshot routes only read their own keys", async () => {
  const env = makeEnv();
  await signUp(env, "a@b.co");
  assert.equal((await get("/admin/api/feedback/item?key=email:a@b.co", auth(), env)).status, 400);
  assert.equal((await get("/admin/api/screenshot?key=email:a@b.co", auth(), env)).status, 400);
  assert.equal((await get("/admin/api/feedback/item?key=feedback:missing", auth(), env)).status, 404);
});

test("feedback metadata always fits in 1024 bytes", () => {
  const meta = feedbackMeta({ kind: "idea", message: "日本語のテキスト".repeat(500), email: `${"a".repeat(240)}@b.co`, version: "1.0.0", platform: "macos", locale: "ja", createdAt: new Date().toISOString() });
  assert.ok(new TextEncoder().encode(JSON.stringify(meta)).length <= MAX_METADATA_BYTES);
  assert.ok(meta.preview.length > 0);
});

const post = (path, body, env, headers = {}) =>
  worker.fetch(
    new Request(`${BASE}${path}`, {
      method: "POST",
      headers: { ...auth(), Origin: BASE, "Content-Type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    env,
  );

test("POST routes need the password, this origin and JSON", async () => {
  const env = makeEnv();
  await signUp(env, "a@b.co");
  const path = "/admin/api/waitlist/update";
  assert.equal((await post(path, { email: "a@b.co", sent: true }, env, { Authorization: "" })).status, 401);
  assert.equal((await post(path, { email: "a@b.co", sent: true }, env, { Origin: "https://evil.example" })).status, 403);
  assert.equal((await post(path, { email: "a@b.co", sent: true }, env, { Origin: "" })).status, 403);
  assert.equal((await post(path, { email: "a@b.co", sent: true }, env, { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await post(path, "[1]", env)).status, 400);
  assert.equal((await get(path, auth(), env)).status, 405);
  assert.equal(env.store.get("email:a@b.co").metadata.sentAt, null);
});

test("a sign-up can be marked sent, unmarked and tagged", async () => {
  const env = makeEnv();
  await signUp(env, "a@b.co");
  const path = "/admin/api/waitlist/update";
  const sent = await (await post(path, { email: "a@b.co", sent: true }, env)).json();
  assert.ok(Date.parse(sent.record.sentAt));
  assert.equal(sent.record.email, "a@b.co");
  const again = await (await post(path, { email: "a@b.co", sent: true }, env)).json();
  assert.equal(again.record.sentAt, sent.record.sentAt); // the first date stays

  const tagged = await (await post(path, { email: "a@b.co", tags: ["  Friend ", "friend", "designer", ""] }, env)).json();
  assert.deepEqual(tagged.record.tags, ["Friend", "designer"]);
  assert.equal(tagged.record.sentAt, sent.record.sentAt);
  const stored = JSON.parse(env.store.get("email:a@b.co").value);
  assert.deepEqual(stored.tags, ["Friend", "designer"]);
  assert.equal(stored.platform, "macos");

  const list = await (await get("/admin/api/waitlist", auth(), env)).json();
  assert.deepEqual(list.records[0].tags, ["Friend", "designer"]);

  const unsent = await (await post(path, { email: "a@b.co", sent: false }, env)).json();
  assert.equal(unsent.record.sentAt, null);
  assert.deepEqual(unsent.record.tags, ["Friend", "designer"]);

  // signing up again changes nothing
  await signUp(env, "a@b.co");
  assert.deepEqual(JSON.parse(env.store.get("email:a@b.co").value).tags, ["Friend", "designer"]);
});

test("tag and sent updates are checked", async () => {
  const env = makeEnv();
  await signUp(env, "a@b.co");
  const path = "/admin/api/waitlist/update";
  assert.equal((await post(path, { email: "nobody@b.co", sent: true }, env)).status, 404);
  assert.equal((await post(path, { email: "a@b.co", sent: "yes" }, env)).status, 400);
  assert.equal((await post(path, { email: "a@b.co", tags: "x" }, env)).status, 400);
  assert.equal((await post(path, { email: "a@b.co", tags: [1] }, env)).status, 400);
  assert.equal((await post(path, { email: "a@b.co", tags: ["x".repeat(25)] }, env)).status, 400);
  assert.equal((await post(path, { email: "a@b.co", tags: Array.from({ length: 9 }, (_, i) => `t${i}`) }, env)).status, 400);
  const widest = Array.from({ length: 8 }, (_, i) => `${i}${"界".repeat(23)}`);
  const res = await post(path, { email: "a@b.co", tags: widest }, env);
  assert.equal(res.status, 200);
  assert.ok(new TextEncoder().encode(JSON.stringify(env.store.get("email:a@b.co").metadata)).length <= MAX_METADATA_BYTES);
});

test("a feedback message can be deleted, with its screenshot", async () => {
  const env = makeEnv();
  const jpeg = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3));
  await sendFeedback(env, { kind: "bug", message: "test", screenshot: jpeg });
  await sendFeedback(env, { kind: "idea", message: "keep me" });
  const list = await (await get("/admin/api/feedback", auth(), env)).json();
  const victim = list.records.find((r) => r.kind === "bug");
  assert.equal((await post("/admin/api/feedback/delete", { key: "email:a@b.co" }, env)).status, 400);
  assert.equal((await post("/admin/api/feedback/delete", { key: "feedback:missing" }, env)).status, 404);
  assert.equal((await post("/admin/api/feedback/delete", { key: victim.key }, env)).status, 200);
  assert.ok(![...env.store.keys()].some((k) => k.startsWith("feedback-shot:")));
  const after = await (await get("/admin/api/feedback", auth(), env)).json();
  assert.deepEqual(after.records.map((r) => r.preview), ["keep me"]);
});

test("a feedback message can be marked done, and back", async () => {
  const env = makeEnv();
  await sendFeedback(env, { kind: "bug", message: "fix me" });
  const [{ key, doneAt }] = (await (await get("/admin/api/feedback", auth(), env)).json()).records;
  assert.equal(doneAt, null);
  const path = "/admin/api/feedback/update";
  assert.equal((await post(path, { key: "email:a@b.co", done: true }, env)).status, 400);
  assert.equal((await post(path, { key, done: "yes" }, env)).status, 400);
  assert.equal((await post(path, { key: "feedback:missing", done: true }, env)).status, 404);

  const done = await (await post(path, { key, done: true }, env)).json();
  assert.equal(done.record.key, key);
  assert.ok(Date.parse(done.record.doneAt));
  assert.equal(done.record.preview, "fix me");
  assert.equal(JSON.parse(env.store.get(key).value).doneAt, done.record.doneAt);
  const listed = (await (await get("/admin/api/feedback", auth(), env)).json()).records[0];
  assert.equal(listed.doneAt, done.record.doneAt);

  // marking it done again keeps the first time
  assert.equal((await (await post(path, { key, done: true }, env)).json()).record.doneAt, done.record.doneAt);
  const reopened = await (await post(path, { key, done: false }, env)).json();
  assert.equal(reopened.record.doneAt, null);
});

test("basicPassword", () => {
  assert.equal(basicPassword(`Basic ${btoa("u:p:q")}`), "p:q");
  assert.equal(basicPassword("Bearer x"), null);
  assert.equal(basicPassword("Basic !!!"), null);
  assert.equal(basicPassword(`Basic ${btoa("nocolon")}`), null);
  assert.equal(basicPassword(null), null);
});

test("the downloads list comes from the counted downloads", async () => {
  const env = makeEnv();
  const record = { createdAt: "2026-11-30T10:00:00.000Z", version: "0.1.1", file: "a.dmg", platform: "macos", kind: "install", source: "", referrer: "github.com", country: "FR" };
  await env.WAITLIST.put("download:2026-11-30:abc", JSON.stringify(record), { metadata: record });
  await env.WAITLIST.put("download:2026-11-29:old", JSON.stringify({ ...record, createdAt: "2026-11-29T10:00:00.000Z" }));
  const res = await get("/admin/api/downloads", auth(), env);
  const { records, pending } = await res.json();
  assert.equal(pending, 0);
  assert.equal(records.length, 2);
  assert.deepEqual(records[1], record);
  assert.equal((await get("/admin/api/downloads", {}, env)).status, 401);
});

test("the clicks on the GitHub link are listed from their metadata", async () => {
  const env = makeEnv();
  const record = { createdAt: "2026-12-21T10:00:00.000Z", target: "github", source: "hero", referrer: "skitchcraft.com", country: "FR" };
  await env.WAITLIST.put("click:2026-12-21:abc", JSON.stringify(record), { metadata: record });
  await env.WAITLIST.put("click:2026-12-20:old", JSON.stringify({ ...record, createdAt: "2026-12-20T10:00:00.000Z" }));
  const { records, pending } = await (await get("/admin/api/clicks", auth(), env)).json();
  assert.equal(pending, 0);
  assert.equal(records.length, 2);
  assert.deepEqual(records[1], record);
  assert.equal((await get("/admin/api/clicks", {}, env)).status, 401);
});

test("the releases list every version folder with its files and targets, and what /download/ serves now", async () => {
  const files = {
    "latest.json": JSON.stringify({
      version: "0.2.0",
      platforms: { "darwin-aarch64": {}, "darwin-x86_64": {}, "linux-x86_64": {} },
      downloads: { macos: "0.2.0/SkitchCraft_0.2.0_universal.dmg", linux: "0.2.0/SkitchCraft_0.2.0_amd64.AppImage", windows: "0.1.0/SkitchCraft_0.1.0_x64-setup.exe" },
    }),
    "0.2.0/latest.json": JSON.stringify({ version: "0.2.0", pub_date: "2026-11-02T10:00:00Z", platforms: { "darwin-aarch64": {}, "linux-x86_64": {}, "linux-aarch64-deb": {} } }),
    "0.2.0/SkitchCraft_0.2.0_universal.dmg": "dmg",
    "0.2.0/SkitchCraft.app.tar.gz": "bundle",
    "0.2.0/SkitchCraft_0.2.0_amd64.AppImage": "appimage",
    "0.2.0/SkitchCraft_0.2.0_arm64.deb": "deb",
    "0.10.0-beta.1/SkitchCraft_0.10.0-beta.1_x64-setup.exe": "exe",
    "0.1.0/SkitchCraft_0.1.0_x64-setup.exe": "exe",
    "0.1.0/SkitchCraft_0.1.0_x64-setup.exe.sig": "sig",
    "notes/0.2.0.json": "{}",
  };
  const object = (key) => ({ key, size: files[key].length, uploaded: new Date("2026-11-02T10:00:00Z"), text: async () => files[key] });
  const env = makeEnv();
  env.RELEASES = {
    get: async (key) => (key in files ? object(key) : null),
    list: async ({ prefix = "", delimiter }) => {
      const keys = Object.keys(files).filter((k) => k.startsWith(prefix)).sort();
      if (delimiter) return { objects: [], delimitedPrefixes: [...new Set(keys.filter((k) => k.includes("/")).map((k) => k.slice(0, k.indexOf("/") + 1)))], truncated: false };
      return { objects: keys.map(object), truncated: false };
    },
  };
  const res = await get("/admin/api/releases", auth(), env);
  assert.equal(res.status, 200);
  const { latest, releases } = await res.json();
  assert.equal(latest.version, "0.2.0");
  assert.equal(latest.downloads.windows, "0.1.0/SkitchCraft_0.1.0_x64-setup.exe");
  assert.deepEqual(latest.updates, ["macos", "linux"]);
  assert.deepEqual(releases.map((r) => r.version), ["0.10.0-beta.1", "0.2.0", "0.1.0"]);
  const [beta, current, old] = releases;
  assert.equal(beta.manifest, false);
  assert.equal(beta.date, null);
  assert.equal(current.date, "2026-11-02T10:00:00Z");
  assert.deepEqual(current.updates, ["macos", "linux", "linux-arm64-deb"]);
  assert.deepEqual(
    Object.fromEntries(current.files.map((f) => [f.name, f.link])),
    { "SkitchCraft.app.tar.gz": null, "SkitchCraft_0.2.0_amd64.AppImage": "linux", "SkitchCraft_0.2.0_arm64.deb": "linux-arm64-deb", "SkitchCraft_0.2.0_universal.dmg": "macos", "latest.json": null, "notes/0.2.0.json": null },
  );
  assert.deepEqual(current.files.map((f) => f.path).slice(-2), ["0.2.0/SkitchCraft.app.tar.gz", "notes/0.2.0.json"]);
  assert.deepEqual(old.files.map((f) => [f.name, f.path, f.link, f.size]), [
    ["SkitchCraft_0.1.0_x64-setup.exe", "0.1.0/SkitchCraft_0.1.0_x64-setup.exe", "windows", 3],
    ["SkitchCraft_0.1.0_x64-setup.exe.sig", "0.1.0/SkitchCraft_0.1.0_x64-setup.exe.sig", null, 3],
  ]);
});

test("a release file opens from the admin page without being counted as a download", async () => {
  const files = { "latest.json": "{}", "0.2.0/latest.json": "{\"version\":\"0.2.0\"}", "0.2.0/a.dmg": "dmg", "0.2.0/a.exe.sig": "sig", "notes/0.2.0.json": "{}", "other/x.bin": "x" };
  const env = makeEnv();
  env.RELEASES = { get: async (key) => (key in files ? { size: files[key].length, body: files[key] } : null), head: async (key) => (key in files ? { size: files[key].length } : null) };
  const open = (key, headers = auth()) => get(`/admin/api/releases/file?key=${encodeURIComponent(key)}`, headers, env);

  const manifest = await open("0.2.0/latest.json");
  assert.equal(manifest.status, 200);
  assert.match(manifest.headers.get("Content-Type"), /^application\/json/);
  assert.match(manifest.headers.get("Content-Disposition"), /^inline/);
  assert.equal(await manifest.text(), files["0.2.0/latest.json"]);
  const dmg = await open("0.2.0/a.dmg");
  assert.equal(dmg.headers.get("Content-Type"), "application/octet-stream");
  assert.equal(dmg.headers.get("Content-Disposition"), 'attachment; filename="a.dmg"');
  assert.match((await open("0.2.0/a.exe.sig")).headers.get("Content-Type"), /^text\/plain/);
  assert.equal((await open("notes/0.2.0.json")).status, 200);
  assert.equal((await open("latest.json")).status, 200);
  assert.equal((await open("0.2.0/missing.dmg")).status, 404);
  for (const key of ["other/x.bin", "../latest.json", "0.2.0/../latest.json", "notes/x.json", ""]) assert.equal((await open(key)).status, 400, key);
  assert.equal((await open("0.2.0/a.dmg", {})).status, 401);
  const { records } = await (await get("/admin/api/downloads", auth(), env)).json();
  assert.equal(records.length, 0);
});

test("without a bucket, the releases are empty", async () => {
  const res = await get("/admin/api/releases");
  assert.deepEqual(await res.json(), { latest: null, releases: [] });
});

const login = (password, env, headers = {}) =>
  worker.fetch(
    new Request(`${BASE}/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: BASE, ...headers },
      body: new URLSearchParams({ username: "admin", password }).toString(),
    }),
    env,
  );
const cookieOf = (res) => res.headers.get("Set-Cookie").split(";")[0];

test("the login form is open, made for password managers, and styled", async () => {
  const res = await get("/admin/login", {});
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /autocomplete="username"/);
  assert.match(html, /autocomplete="current-password"/);
  assert.match(html, /action="\/admin\/login"/);
  assert.match(res.headers.get("Content-Security-Policy"), /form-action 'self'/);
  assert.equal(await (await get("/admin/admin.css", {})).text(), "asset:/admin/admin.css");
  assert.equal((await get("/admin/app.js", {})).status, 401);
});

test("the right password gives a session cookie that opens the page and the API", async () => {
  const env = makeEnv();
  const res = await login(PASSWORD, env);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "/admin/");
  const set = res.headers.get("Set-Cookie");
  assert.match(set, /^__Host-skitchcraft-admin=\d+\.[0-9a-f]{64}; Path=\/; Max-Age=\d+; Secure; HttpOnly; SameSite=Lax$/);
  const cookie = { Cookie: `other=1; ${cookieOf(res)}` };
  assert.equal((await get("/admin/", cookie, env)).status, 200);
  assert.equal((await get("/admin/api/waitlist", cookie, env)).status, 200);
  const again = await get("/admin/login", cookie, env);
  assert.equal(again.status, 303);
  assert.equal(again.headers.get("Location"), "/admin/");
});

test("a wrong password, another origin or a forged cookie gets no session", async () => {
  const env = makeEnv();
  const wrong = await login("nope", env);
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get("Set-Cookie"), null);
  assert.match(await wrong.text(), /Wrong password/);
  assert.equal((await login(PASSWORD, env, { Origin: "https://evil.example" })).status, 403);
  const forged = `__Host-skitchcraft-admin=99999999999.${"0".repeat(64)}`;
  assert.equal((await get("/admin/api/waitlist", { Cookie: forged }, env)).status, 401);
  // A cookie signed with an older password stops working when the password changes.
  const old = cookieOf(await login(PASSWORD, env));
  assert.equal((await get("/admin/api/waitlist", { Cookie: old }, makeEnv({ password: "new one" }))).status, 401);
});

test("an expired session no longer opens the page", async () => {
  const env = makeEnv();
  const { sessionToken } = await import("./admin.js");
  const token = await sessionToken(env, Date.now() - 31 * 24 * 3600 * 1000);
  assert.equal((await get("/admin/api/waitlist", { Cookie: `__Host-skitchcraft-admin=${token}` }, env)).status, 401);
});

test("opening the page renews the session; the API and Basic auth do not set a cookie", async () => {
  const env = makeEnv();
  const { sessionToken } = await import("./admin.js");
  const token = await sessionToken(env, Date.now() - 20 * 24 * 3600 * 1000);
  const cookie = { Cookie: `__Host-skitchcraft-admin=${token}` };
  const res = await get("/admin/", cookie, env);
  assert.equal(res.status, 200);
  const expires = Number(/=(\d+)\./.exec(res.headers.get("Set-Cookie"))[1]);
  assert.ok(expires * 1000 > Date.now() + 29 * 24 * 3600 * 1000);
  assert.equal((await get("/admin/api/waitlist", cookie, env)).headers.get("Set-Cookie"), null);
});

test("the login form counts wrong passwords too", async () => {
  const env = makeEnv();
  const ip = { "CF-Connecting-IP": "203.0.113.20" };
  for (let i = 0; i < 10; i++) assert.equal((await login("guess", env, ip)).status, 401);
  const locked = await login(PASSWORD, env, ip);
  assert.equal(locked.status, 429);
  assert.equal(locked.headers.get("Set-Cookie"), null);
});

test("logout clears the cookie", async () => {
  const res = await worker.fetch(new Request(`${BASE}/admin/logout`, { method: "POST", headers: { Origin: BASE } }), makeEnv());
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), "/admin/login");
  assert.match(res.headers.get("Set-Cookie"), /^__Host-skitchcraft-admin=; .*Max-Age=0/);
  assert.equal((await worker.fetch(new Request(`${BASE}/admin/logout`, { method: "POST" }), makeEnv())).status, 403);
});

test("the admin page leaves a hint that shows the links not announced yet, and signing out removes it", async () => {
  const env = makeEnv();
  const session = cookieOf(await login(PASSWORD, env));
  const page = await get("/admin/", { Cookie: session }, env);
  assert.match(page.headers.getSetCookie().at(-1), /^sc-admin=1; Path=\/; Max-Age=\d+; Secure; SameSite=Lax$/);
  // The hint alone opens nothing.
  const refused = await get("/admin/", { Cookie: "sc-admin=1" }, env);
  assert.equal(refused.headers.get("Location"), "/admin/login");
  assert.match(refused.headers.get("Set-Cookie"), /^sc-admin=; Path=\/; Max-Age=0;/);
  const out = await worker.fetch(new Request(`${BASE}/admin/logout`, { method: "POST", headers: { Origin: BASE, Cookie: session } }), env);
  assert.deepEqual(out.headers.getSetCookie().map((c) => c.split(";")[0]), ["__Host-skitchcraft-admin=", "sc-admin="]);
});
