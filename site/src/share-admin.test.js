// The Cloud tab of /admin: figures, the list of shared pictures, their preview, the log and the moderation actions.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { OTHER_KEY, makePng, makeShareEnv, publishRequest } from "./share.fakes.js";

const BASE = "https://skitchcraft.example";
const AUTH = { Authorization: `Basic ${btoa("admin:pw")}` };
const makeEnv = () => makeShareEnv({ ADMIN_PASSWORD: "pw" });
const call = (env, request) => worker.fetch(request, env, { waitUntil: () => {} });
const admin = (env, path, headers = AUTH) => call(env, new Request(`${BASE}/admin/api/share/${path}`, { headers }));
const adminJson = async (env, path) => (await admin(env, path)).json();
const act = (env, body) =>
  call(env, new Request(`${BASE}/admin/api/share/action`, { method: "POST", headers: { ...AUTH, Origin: BASE, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
const publish = async (env, bytes = makePng(), options = {}) => (await call(env, publishRequest(bytes, options))).json();
const report = (env, id, reason = "spam") => call(env, new Request(`${BASE}/api/share/reports`, { method: "POST", body: JSON.stringify({ id, reason, message: "look" }) }));
const views = (env) => ({ ...env.SHARE_DB.sqlite.prepare("SELECT page_views, raw_hits, last_viewed_at FROM publications").get() });

test("every Cloud route asks for the password", async () => {
  const env = makeEnv();
  const { id } = await publish(env);
  for (const path of ["stats", "publications", `publication?id=${id}`, `file?id=${id}`, "reports", "log", "health"]) {
    assert.equal((await admin(env, path, {})).status, 401, path);
    assert.equal((await admin(env, path)).status, 200, path);
  }
});

test("without a database the tab is empty, not broken", async () => {
  const env = { ADMIN_PASSWORD: "pw", WAITLIST: { get: async () => null } };
  assert.deepEqual(await adminJson(env, "stats"), { configured: false });
  assert.equal((await adminJson(env, "publications")).total, 0);
  assert.deepEqual(await adminJson(env, "log"), { events: [], blocked: [] });
});

test("the figures count pictures, stored bytes once per file, devices and reports", async () => {
  const env = makeEnv();
  const a = await publish(env, makePng(), { meta: { title: "one", app_version: "1.0" } });
  await publish(env, makePng(), { key: OTHER_KEY, meta: { title: "two" } }); // the same file
  await report(env, a.id);
  const s = await adminJson(env, "stats");
  assert.equal(s.publications.active, 2);
  assert.equal(s.stored_bytes, a.bytes);
  assert.deepEqual([s.owners.total, s.owners.publishers, s.owners.week, s.owners.suspended], [2, 2, 2, 0]);
  assert.equal(s.reports.open, 1);
  assert.deepEqual(s.per_day.uploads, [{ day: "2026-12-01", n: 2 }]);
  assert.equal(s.last_24h.attempts, 2);
  assert.equal(s.expiring_soon, 0);
  assert.equal(s.uploads_disabled, false);
});

test("pictures are listed with filters, search (also by share link) and paging", async () => {
  const env = makeEnv();
  const a = await publish(env, makePng(4, 3), { meta: { title: "Checkout redesign" } });
  env.advance(1000);
  const b = await publish(env, makePng(4, 4), { key: OTHER_KEY, meta: { title: "Login bug" } });
  await report(env, b.id);
  const titles = async (query) => (await adminJson(env, `publications?${query}`)).publications.map((p) => p.title);
  assert.deepEqual(await titles(""), ["Login bug", "Checkout redesign"]);
  assert.deepEqual(await titles("q=CHECKOUT"), ["Checkout redesign"]);
  for (const url of [a.url, a.raw_url, a.permanent_url]) assert.deepEqual(await titles(`q=${encodeURIComponent(url)}`), ["Checkout redesign"], url);
  assert.deepEqual(await titles("reported=1"), ["Login bug"]);
  assert.deepEqual(await titles("status=deleted"), []);
  assert.deepEqual(await titles("sort=today"), ["Login bug", "Checkout redesign"]);
  assert.deepEqual(await titles("sort=nonsense&offset=1"), ["Checkout redesign"]);
  const listed = await adminJson(env, "publications");
  assert.equal(listed.total, 2);
  assert.equal(listed.publications[0].open_reports, 1);
  assert.ok(!("id" in listed.publications[0]), "no internal id");
  assert.deepEqual(await titles(`owner=${listed.publications[0].namespace}`), ["Login bug"]);
});

test("the preview shows the picture without counting a view, also when its links are suspended", async () => {
  const env = makeEnv();
  const png = makePng();
  const { id } = await publish(env, png);
  const before = views(env);
  const res = await admin(env, `file?id=${id}`);
  assert.equal(res.headers.get("Content-Type"), "image/png");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.match(res.headers.get("Content-Security-Policy"), /sandbox/);
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), png);
  assert.deepEqual(views(env), before);
  await act(env, { id, action: "suspend_owner" });
  assert.equal((await admin(env, `file?id=${id}`)).status, 200);
  const detail = await adminJson(env, `publication?id=${id}`);
  assert.equal(detail.publication.owner_state, "suspended");
  assert.equal(detail.owner.publications, 1);
  await act(env, { id, action: "remove" });
  assert.equal((await admin(env, `file?id=${id}`)).status, 404, "the file is deleted");
  assert.equal((await admin(env, "file?id=../x")).status, 400);
});

test("a blocked file is listed, can be unblocked, and the log keeps both", async () => {
  const env = makeEnv();
  const { id } = await publish(env);
  await report(env, id, "abuse");
  await act(env, { id, action: "block_hash", reason: "test" });
  let log = await adminJson(env, "log");
  const [{ content_hash: hash }] = log.blocked;
  assert.equal((await adminJson(env, `publication?id=${id}`)).blocked, true);
  assert.equal((await act(env, { action: "unblock_hash", hash: "x" })).status, 400);
  assert.equal((await act(env, { action: "unblock_hash", hash })).status, 200);
  assert.equal((await act(env, { action: "unblock_hash", hash })).status, 404);
  assert.equal((await call(env, publishRequest(makePng()))).status, 201, "can be uploaded again");
  log = await adminJson(env, "log");
  assert.deepEqual(log.blocked, []);
  const kinds = log.events.map((e) => e.kind);
  assert.ok(kinds.includes("admin_block_hash") && kinds.includes("admin_unblock_hash"));
  assert.ok(!kinds.includes("attempt"));
  assert.ok(log.events.every((e) => !e.address || e.address.length === 8));
});
