// The quality gate's security review (docs/cloud-quality-gate.md): what happens when requests cross each other
// (uploads, deletions, sign-ins), when a clean-up is interrupted, and when another site posts our forms.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { DEVICE_KEY, OTHER_KEY, fakeEmail, fakeImages, makePng, makeShareEnv, publishRequest } from "./share.fakes.js";
import { runShareJobs } from "./share-jobs.js";

const DAY = 24 * 3600_000;
const ORIGIN = "https://skitchcraft.example";
const quiet = async (work) => {
  const { error } = console;
  console.error = () => {};
  try {
    return await work();
  } finally {
    console.error = error;
  }
};

async function call(env, request) {
  const jobs = [];
  const res = await worker.fetch(request, env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return res;
}
const api = (env, path, { key = DEVICE_KEY, method = "GET", body, ip = "198.51.100.7" } = {}) =>
  call(env, new Request(`${ORIGIN}${path}`, { method, headers: { "CF-Connecting-IP": ip, Authorization: `Bearer ${key}` }, body: body ? JSON.stringify(body) : undefined }));
const publish = (env, bytes, options) => call(env, publishRequest(bytes, options));
const form = (env, path, fields, headers = { Origin: ORIGIN }) =>
  call(env, new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "CF-Connecting-IP": "198.51.100.7", "Content-Type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(fields).toString() }));
const cookieOf = (res) => /^(__Host-sc_library=[^;]+)/.exec(res.headers.get("Set-Cookie") ?? "")?.[1];
const mailedToken = (env) => /\?t=([A-Za-z0-9_-]{43})/.exec(env.EMAIL.sent.at(-1).text)[1];
const masters = (env) => [...env.SHARE.objects.keys()].filter((k) => k.startsWith("m/"));

async function signIn(env, key = DEVICE_KEY, email = "ada@example.com") {
  const { request } = await (await api(env, "/api/account/sign-in", { key, method: "POST", body: { email, device: "macOS" } })).json();
  const confirmed = await form(env, "/account/confirm", { t: mailedToken(env) });
  assert.equal((await (await api(env, `/api/account/sign-in/${request}`, { key })).json()).status, "done");
  return cookieOf(confirmed);
}

/** Runs `then` once, just after the first storage call `name` whose key starts with `prefix`. */
function after(env, name, prefix, then) {
  const original = env.SHARE[name];
  let ran = false;
  env.SHARE[name] = async (...args) => {
    const out = await original(...args);
    if (!ran && String([args[0]].flat()[0]).startsWith(prefix)) {
      ran = true;
      await then();
    }
    return out;
  };
}

function documentRequest(id, fill) {
  const text = new TextEncoder();
  // The first entry of the ZIP is the mimetype; the central directory names the document (src/share.js).
  const head = new Uint8Array(30 + 8 + 16);
  head.set([0x50, 0x4b, 3, 4]);
  head[26] = 8;
  head[18] = head[22] = 16;
  head.set(text.encode("mimetypeimage/openraster"), 30);
  const name = text.encode("skitchcraft/document.json");
  const entry = new Uint8Array(46 + name.length);
  entry.set([0x50, 0x4b, 1, 2]);
  entry[28] = name.length;
  entry.set(name, 46);
  const end = new Uint8Array(22);
  end.set([0x50, 0x4b, 5, 6]);
  const middle = text.encode(fill.repeat(64));
  const at = head.length + middle.length;
  const view = new DataView(end.buffer);
  view.setUint16(8, 1, true);
  view.setUint16(10, 1, true);
  view.setUint32(12, entry.length, true);
  view.setUint32(16, at, true);
  const body = new Uint8Array([...head, ...middle, ...entry, ...end]);
  return new Request(`${ORIGIN}/api/share/exports/${id}/document`, { method: "PUT", headers: { "CF-Connecting-IP": "198.51.100.7", Authorization: `Bearer ${DEVICE_KEY}`, "Content-Length": String(body.length) }, body, duplex: "half" });
}

test("another site cannot sign a visitor in to an account of its choice", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail() });
  await publish(env, makePng());
  await api(env, "/api/account/sign-in", { method: "POST", body: { email: "ada@example.com" } });
  const t = mailedToken(env);
  for (const headers of [{ Origin: "https://evil.example" }, { Origin: "null" }, { Origin: "null", "Sec-Fetch-Site": "cross-site" }]) {
    const res = await form(env, "/account/confirm", { t }, headers);
    assert.equal(res.status, 403);
    assert.equal(res.headers.get("Set-Cookie"), null);
  }
  assert.equal((await form(env, "/account/confirm", { t })).status, 200);
  const page = await call(env, new Request(`${ORIGIN}/account/confirm?t=${t}`));
  assert.equal(page.headers.get("Referrer-Policy"), "same-origin", "with no-referrer the browser would send Origin: null");

  await signIn(env, OTHER_KEY, "bob@example.com");
  await form(env, "/library/sign-in", { email: "bob@example.com" });
  const link = mailedToken(env);
  assert.equal((await form(env, "/library/confirm", { t: link }, { Origin: "https://evil.example" })).status, 403);
  assert.ok(cookieOf(await form(env, "/library/confirm", { t: link })), "the link was not used up by the refusal");
});

test("limits hold when requests come at the same moment", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail(), SHARE_LIMITS: { deviceHour: 3, signInsEmailHour: 2 } });
  await publish(env, makePng(9, 9));
  const uploads = await Promise.all(Array.from({ length: 8 }, (_, i) => publish(env, makePng(4 + i, 3))));
  assert.equal(uploads.filter((r) => r.status === 201).length, 2);
  assert.equal(uploads.filter((r) => r.status === 429).length, 6);
  const mails = await Promise.all(Array.from({ length: 6 }, (_, i) => api(env, "/api/account/sign-in", { key: String(i).repeat(43), ip: `203.0.${i}.9`, method: "POST", body: { email: "ada@example.com" } })));
  assert.equal(mails.filter((r) => r.status === 202).length, 2);
  assert.equal(env.EMAIL.sent.length, 2, "no more mails than the limit");
});

test("a deletion that crosses an upload of the same picture leaves no broken link", async () => {
  const env = makeShareEnv({ IMAGES: fakeImages() });
  const bytes = makePng(40, 30);
  const first = await (await publish(env, bytes)).json();
  // The second upload saw the file in storage; it is deleted with the first picture before the second is recorded.
  after(env, "head", "m/", () => api(env, `/api/share/exports/${first.id}`, { method: "DELETE" }));
  const second = await publish(env, bytes, { key: OTHER_KEY });
  assert.equal(second.status, 201);
  const { raw_url } = await second.json();
  const raw = await call(env, new Request(raw_url));
  assert.equal(raw.status, 200);
  assert.ok((await raw.arrayBuffer()).byteLength > 0);
  assert.equal(masters(env).length, 1);
});

test("an upload that crosses the deletion of its account is not published", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail() });
  await publish(env, makePng());
  await signIn(env);
  after(env, "put", "m/", () => api(env, "/api/account", { method: "DELETE" }));
  const late = await publish(env, makePng(20, 20));
  assert.equal(late.status, 503);
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT COUNT(*) AS n FROM publications").get().n, 0);
  assert.deepEqual([...env.SHARE.objects.keys()], []);
  assert.equal((await publish(env, makePng(20, 20))).status, 401, "the next try learns that the key is revoked");
});

test("two editable copies sent at the same moment leave one file; a deletion that crosses one leaves none", async () => {
  const env = makeShareEnv();
  const { id } = await (await publish(env, makePng())).json();
  const copies = () => [...env.SHARE.objects.keys()].filter((k) => k.startsWith("d/"));
  after(env, "put", "d/", async () => assert.equal((await call(env, documentRequest(id, "b"))).status, 200));
  assert.equal((await call(env, documentRequest(id, "a"))).status, 200);
  assert.equal(copies().length, 1);
  after(env, "put", "d/", () => api(env, `/api/share/exports/${id}`, { method: "DELETE" }));
  assert.equal((await call(env, documentRequest(id, "c"))).status, 404);
  assert.deepEqual([...env.SHARE.objects.keys()], []);
});

test("a picture's file goes when its last link ends, also after another copy of it expired", async () => {
  const env = makeShareEnv();
  const bytes = makePng();
  await publish(env, bytes, { meta: { title: "One" } });
  env.advance(300 * DAY);
  const two = await (await publish(env, bytes, { meta: { title: "Two" } })).json();
  env.advance(100 * DAY); // the first expires
  await runShareJobs(env, env.NOW(), ORIGIN);
  env.advance(40 * DAY); // and its grace period ends
  await runShareJobs(env, env.NOW(), ORIGIN);
  assert.equal(masters(env).length, 1, "the second link still needs the file");
  await api(env, `/api/share/exports/${two.id}`, { method: "DELETE" });
  assert.equal(masters(env).length, 0);
});

test("an interrupted clean-up is finished by the daily job: a deleted picture, a deleted account", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail() });
  const { id } = await (await publish(env, makePng())).json();
  await publish(env, makePng(8, 8));
  const { delete: erase } = env.SHARE;
  const down = async () => { throw new Error("storage down"); };
  env.SHARE.delete = down;
  await quiet(() => api(env, `/api/share/exports/${id}`, { method: "DELETE" }));
  await signIn(env);
  assert.equal((await quiet(() => api(env, "/api/account", { method: "DELETE" }))).status, 204);
  assert.equal(masters(env).length, 2);
  env.SHARE.delete = erase;
  env.advance(DAY);
  const report = await runShareJobs(env, env.NOW(), ORIGIN);
  assert.equal(report.trash, 1);
  assert.deepEqual([...env.SHARE.objects.keys()], []);
});

test("a failed account deletion leaves the account as it was", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail() });
  await publish(env, makePng());
  await signIn(env);
  const { put } = env.SHARE;
  env.SHARE.put = async () => { throw new Error("storage down"); };
  assert.equal((await quiet(() => api(env, "/api/account", { method: "DELETE" }))).status, 503);
  env.SHARE.put = put;
  assert.equal((await publish(env, makePng(30, 30))).status, 201);
  assert.equal((await (await api(env, "/api/account")).json()).storage.count, 2);
});

test("signing a device out ends the browsers' sessions too, except the one that asks", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail() });
  await publish(env, makePng());
  const lost = await signIn(env);
  const mine = await signIn(env, OTHER_KEY);
  const open = async (Cookie) => (await (await call(env, new Request(`${ORIGIN}/library`, { headers: { Cookie } }))).text()).includes("lib-data");
  assert.ok((await open(lost)) && (await open(mine)));
  const { devices } = await (await api(env, "/api/account/devices")).json();
  const [one, two] = [devices.find((d) => !d.current), devices.find((d) => d.current)];
  await form(env, "/library/action", { do: "sign-out-device", id: one.id }, { Origin: ORIGIN, Cookie: mine });
  assert.deepEqual([await open(lost), await open(mine)], [false, true]);
  await signIn(env, "Q".repeat(43));
  await api(env, `/api/account/devices/${two.id}`, { key: "Q".repeat(43), method: "DELETE" });
  assert.equal(await open(mine), false, "from the app: every browser");
});

test("deleting an account ends the sessions of the devices merged into it", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail() });
  await publish(env, makePng());
  await signIn(env);
  await publish(env, makePng(7, 7), { key: OTHER_KEY });
  const { url } = await (await api(env, "/api/account/web-link", { key: OTHER_KEY, method: "POST" })).json();
  const Cookie = cookieOf(await call(env, new Request(url)));
  await signIn(env, OTHER_KEY);
  await api(env, "/api/account", { method: "DELETE" });
  const page = await (await call(env, new Request(`${ORIGIN}/library`, { headers: { Cookie } }))).text();
  assert.ok(!page.includes("lib-data"), "the sign-in form");
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT COUNT(*) AS n FROM web_sessions").get().n, 0);
});

test("a payment made after the account was deleted is stopped, and noted for a refund", async () => {
  const calls = [];
  const env = makeShareEnv({
    EMAIL: fakeEmail(), STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", STRIPE_PRICE_MONTH: "price_m", STRIPE_PRICE_YEAR: "price_y",
    STRIPE_FETCH: async (url, init) => {
      calls.push(`${init.method} ${new URL(url).pathname}`);
      return new Response(JSON.stringify({ id: "sub_late", status: "active", customer: "cus_late", metadata: { owner_id: owner } }));
    },
  });
  await publish(env, makePng());
  await signIn(env);
  const owner = env.SHARE_DB.sqlite.prepare("SELECT owner_id FROM accounts").get().owner_id;
  await api(env, "/api/account", { method: "DELETE" });
  const payload = JSON.stringify({ id: "evt_late", type: "checkout.session.completed", data: { object: { mode: "subscription", client_reference_id: owner, customer: "cus_late", subscription: "sub_late" } } });
  const t = Math.floor(env.NOW() / 1000);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("whsec_x"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const v1 = Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`))).toString("hex");
  const res = await quiet(() => call(env, new Request(`${ORIGIN}/api/stripe/webhook`, { method: "POST", headers: { "Stripe-Signature": `t=${t},v1=${v1}` }, body: payload })));
  assert.equal(res.status, 200);
  assert.deepEqual(calls, ["GET /v1/subscriptions/sub_late", "DELETE /v1/subscriptions/sub_late"]);
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT detail FROM events WHERE kind = 'refund_due'").get().detail, "sub_late");
});

test("a client that asks for many unknown addresses waits a minute, without a database read; others do not", async () => {
  let misses = 0;
  const env = makeShareEnv({ MISS_LIMIT: { limit: async () => ({ success: ++misses <= 3 }) } });
  const { raw_url } = await (await publish(env, makePng())).json();
  const open = (path, ip = "192.0.2.44") => call(env, new Request(new URL(path, ORIGIN), { headers: { "CF-Connecting-IP": ip } }));
  for (let i = 0; i < 4; i++) assert.equal((await open("/s/Ab3dEf7hJk")).status, 404);
  const { prepare } = env.SHARE_DB;
  env.SHARE_DB.prepare = () => assert.fail("no database read");
  const page = await open("/s/Ab3dEf7hJk");
  assert.equal(page.status, 429);
  assert.equal(page.headers.get("Retry-After"), "60");
  assert.ok((await page.text()).includes("Too many requests"));
  assert.equal((await open("/s/Ab3dEf7hJk.png")).headers.get("Content-Type"), "text/plain; charset=utf-8");
  env.SHARE_DB.prepare = prepare;
  assert.equal((await open(raw_url, "192.0.2.45")).status, 200);
  env.advance(61_000);
  assert.equal((await open(raw_url)).status, 200);
});
