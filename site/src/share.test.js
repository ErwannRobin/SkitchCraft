// SkitchCraft Cloud, stage 1: publishing, the public addresses, deletion, retention and the protections.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { DEVICE_KEY, OTHER_KEY, makeJpeg, makePng, makeShareEnv, makeWebp, publishRequest } from "./share.fakes.js";
import { inspectImage } from "./share-image.js";
import { cleanSidecar, readSidecar, SIDECAR_KINDS, SIDECAR_SCHEMA_VERSION } from "./share.js";
import { runShareJobs } from "./share-jobs.js";
import { isAllowedUsername, isNamespace, networkOf, newNamespace, newPublicId, newSlug, slugBase } from "./share-ids.js";
import { parseSharePath } from "./share-public.js";

const DAY = 24 * 3600_000;
const call = (env, request) => worker.fetch(request, env, { waitUntil: () => {} });
// Views are counted after the answer (waitUntil): this context runs them before returning.
function ctxNow() {
  const jobs = [];
  return { waitUntil: (p) => jobs.push(p), done: () => Promise.all(jobs) };
}
async function get(env, path, headers = {}) {
  const ctx = ctxNow();
  const res = await worker.fetch(new Request(`https://skitchcraft.example${path}`, { headers }), env, ctx);
  await ctx.done();
  return res;
}
async function publish(env, bytes = makePng(), options = {}) {
  const res = await call(env, publishRequest(bytes, options));
  return { res, body: await res.json() };
}
const path = (url) => new URL(url).pathname;

test("a PNG is published, without an account, and its addresses serve it", async () => {
  const env = makeShareEnv();
  const png = makePng(40, 30);
  const { res, body } = await publish(env, png);
  assert.equal(res.status, 201);
  assert.match(body.id, /^[2-9A-HJ-NP-Za-km-z]{10}$/);
  assert.match(body.url, /^https:\/\/skitchcraft\.example\/@u-[2-9a-km-z]{12}\/checkout-redesign-[2-9a-km-z]{8}$/);
  assert.equal(body.raw_url, `${body.url}.png`);
  assert.equal(body.permanent_url, `https://skitchcraft.example/s/${body.id}`);
  assert.deepEqual([body.width, body.height, body.format, body.bytes], [40, 30, "png", png.length]);

  for (const raw of [body.raw_url, body.permanent_raw_url]) {
    const r = await get(env, path(raw));
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("Content-Type"), "image/png");
    assert.equal(r.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(r.headers.get("Access-Control-Allow-Origin"), "*");
    assert.match(r.headers.get("Content-Security-Policy"), /default-src 'none'/);
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()), png, "the exact bytes");
  }
  const page = await get(env, path(body.url));
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes(`<meta property="og:url" content="${body.url}">`));
  assert.ok(html.includes(`<meta property="og:image" content="${body.raw_url}">`));
  assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image">'));
  assert.ok(html.includes(`<link rel="canonical" href="${body.url}">`));
  assert.ok(html.includes(`<img class="sc-picture" src="${body.raw_url}"`), "the picture shows without script");
  assert.ok(html.includes(`[![Checkout redesign](${body.raw_url})](${body.url})`), "embeds link back to the page");
  assert.equal(page.headers.get("X-Robots-Tag"), "noindex");
  // The permanent page is the same publication, with the same canonical address.
  assert.ok((await (await get(env, path(body.permanent_url))).text()).includes(`<link rel="canonical" href="${body.url}">`));
});

test("JPEG and WebP are published; personal metadata is removed", async () => {
  const env = makeShareEnv();
  const jpeg = await publish(env, makeJpeg(800, 600, { exif: true }), { meta: { title: "photo" } });
  assert.equal(jpeg.res.status, 201);
  assert.deepEqual([jpeg.body.format, jpeg.body.width, jpeg.body.height], ["jpeg", 800, 600]);
  assert.ok(jpeg.body.raw_url.endsWith(".jpg"));
  const jpegBytes = new Uint8Array(await (await get(env, path(jpeg.body.raw_url))).arrayBuffer());
  assert.ok(!Buffer.from(jpegBytes).includes("Exif"), "no EXIF");
  assert.ok(!Buffer.from(jpegBytes).includes("GPS"), "no position");

  const webp = await publish(env, makeWebp(10, 7, { exif: true }), { meta: { title: "modern" } });
  assert.equal(webp.res.status, 201);
  assert.deepEqual([webp.body.format, webp.body.width, webp.body.height], ["webp", 10, 7]);
  const webpRes = await get(env, path(webp.body.raw_url));
  assert.equal(webpRes.headers.get("Content-Type"), "image/webp");
  const webpBytes = Buffer.from(await webpRes.arrayBuffer());
  assert.ok(!webpBytes.includes("GPS"));
  assert.equal(webpBytes.readUInt32LE(4) + 8, webpBytes.length, "RIFF size updated");
  assert.equal(inspectImage(webpBytes).width, 10);

  const png = makePng(4, 3, { extra: [["tEXt", "Author\0Ada Lovelace"], ["eXIf", "GPS"]] });
  const p = await publish(env, png, { meta: { title: "png" } });
  const pngBytes = Buffer.from(await (await get(env, path(p.body.raw_url))).arrayBuffer());
  assert.ok(!pngBytes.includes("Ada") && !pngBytes.includes("eXIf"));
  assert.equal(p.body.bytes, pngBytes.length, "the size is the stored file's");
});

test("refusals: too large, too many pixels, unsupported, malformed, animated, bad sidecar", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: JSON.stringify({ maxBytes: 2000 }) });
  const big = makePng(4, 3, { extra: [["teST", "x".repeat(3000)]] });
  assert.equal((await publish(env, big)).res.status, 413);
  const huge = makePng(4, 3, { fakeSize: { width: 20000, height: 6000 } });
  assert.deepEqual(await publish(env, huge).then((r) => [r.res.status, r.body.error]), [413, "too_many_pixels"]);
  assert.deepEqual(await publish(env, new TextEncoder().encode("GIF89a........")).then((r) => [r.res.status, r.body.error]), [415, "unsupported_format"]);
  assert.deepEqual(await publish(env, new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>")).then((r) => r.body.error), "unsupported_format");
  assert.deepEqual(await publish(env, makePng().slice(0, 30)).then((r) => [r.res.status, r.body.error]), [422, "malformed"]);
  assert.deepEqual(await publish(env, makeJpeg().slice(0, 25)).then((r) => r.body.error), "malformed");
  assert.deepEqual(await publish(env, makeWebp(10, 7, { animated: true })).then((r) => r.body.error), "animated");
  assert.equal((await publish(env, makePng(), { meta: "{not json" })).res.status, 400);
  assert.equal((await publish(env, makePng(), { meta: { sidecar: { schema_version: 99, annotations: [] } } })).res.status, 400);
  assert.equal(env.SHARE.objects.size, 0, "nothing stored");
});

test("management needs the device key; another device sees and deletes nothing", async () => {
  const env = makeShareEnv();
  const { body } = await publish(env);
  const noKey = await call(env, new Request("https://skitchcraft.example/api/share/exports"));
  assert.equal(noKey.status, 401);
  assert.equal((await publish(env, makePng(), { key: null })).res.status, 401);
  assert.equal((await publish(env, makePng(), { key: "short" })).res.status, 401);

  const list = async (key) => (await (await call(env, new Request("https://skitchcraft.example/api/share/exports", { headers: { Authorization: `Bearer ${key}` } }))).json()).exports;
  assert.deepEqual((await list(DEVICE_KEY)).map((e) => e.id), [body.id]);
  assert.deepEqual(await list(OTHER_KEY), []);
  const del = (key, id) => call(env, new Request(`https://skitchcraft.example/api/share/exports/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${key}` } }));
  await publish(env, makePng(), { key: OTHER_KEY }); // the other device exists
  assert.equal((await del(OTHER_KEY, body.id)).status, 404);
  assert.equal((await get(env, path(body.raw_url))).status, 200);
});

test("the device key is never stored, only its hash", async () => {
  const env = makeShareEnv();
  await publish(env);
  const dump = JSON.stringify(env.SHARE_DB.sqlite.prepare("SELECT * FROM device_keys").all()) + JSON.stringify(env.SHARE_DB.sqlite.prepare("SELECT * FROM events").all());
  assert.ok(!dump.includes(DEVICE_KEY));
  assert.ok(!dump.includes("198.51.100.7"), "no address either");
  const keys = env.SHARE_DB.sqlite.prepare("SELECT key_hash FROM device_keys").all();
  assert.equal(keys.length, 1);
  assert.match(keys[0].key_hash, /^[0-9a-f]{64}$/);
});

test("deleting makes every address answer 410 and removes the file", async () => {
  const env = makeShareEnv();
  const { body } = await publish(env);
  assert.equal(env.SHARE.objects.size, 1);
  const res = await call(env, new Request(`https://skitchcraft.example/api/share/exports/${body.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${DEVICE_KEY}` } }));
  assert.equal(res.status, 204);
  for (const url of [body.url, body.raw_url, body.permanent_url, body.permanent_raw_url, `${body.url}/raw`, `${body.permanent_url}/raw`]) {
    const r = await get(env, path(url));
    assert.equal(r.status, 410, url);
  }
  const raw = await get(env, path(body.raw_url));
  assert.match(raw.headers.get("Content-Type"), /^text\/plain/, "never HTML for a raw address");
  assert.equal(env.SHARE.objects.size, 0);
  const list = await (await call(env, new Request("https://skitchcraft.example/api/share/exports", { headers: { Authorization: `Bearer ${DEVICE_KEY}` } }))).json();
  assert.deepEqual(list.exports, []);
});

test("identical bytes share one stored object; it stays while a publication uses it", async () => {
  const env = makeShareEnv();
  const a = await publish(env, makePng(), { meta: { title: "one" } });
  const b = await publish(env, makePng(), { meta: { title: "two" } });
  assert.notEqual(a.body.id, b.body.id);
  assert.equal(env.SHARE.objects.size, 1);
  await call(env, new Request(`https://skitchcraft.example/api/share/exports/${a.body.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${DEVICE_KEY}` } }));
  assert.equal(env.SHARE.objects.size, 1);
  assert.equal((await get(env, path(b.body.raw_url))).status, 200);
});

test("publishing the same picture again returns the same link", async () => {
  const env = makeShareEnv();
  const first = await publish(env);
  const again = await publish(env);
  assert.equal(again.res.status, 200);
  assert.equal(again.body.url, first.body.url);
});

test("/raw redirects to the raw file; a wrong extension is redirected; curl -fsSLO gets the file", async () => {
  const env = makeShareEnv();
  const { body } = await publish(env);
  const r = await get(env, path(`${body.url}/raw`));
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("Location"), body.raw_url);
  const p = await get(env, `/s/${body.id}/raw`);
  assert.equal(p.headers.get("Location"), body.permanent_raw_url);
  const wrong = await get(env, `/s/${body.id}.jpg`);
  assert.equal(wrong.status, 302);
  assert.equal(wrong.headers.get("Location"), body.permanent_raw_url);
  assert.equal((await get(env, `/s/${body.id}.exe`)).status, 404);
  // What curl -fsSLO does: follow the redirect, and save under the last path segment.
  const raw = await get(env, path(r.headers.get("Location")));
  assert.equal(raw.status, 200);
  assert.match(raw.headers.get("Content-Disposition"), new RegExp(`filename="${path(body.url).split("/").pop()}\\.png"`));
  assert.equal(path(body.raw_url).split("/").pop(), `${path(body.url).split("/").pop()}.png`);
  const head = await worker.fetch(new Request(`https://skitchcraft.example${path(body.raw_url)}`, { method: "HEAD" }), env, ctxNow());
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("Content-Length"), String(body.bytes));
});

test("unknown addresses answer 404; a raw one never with HTML", async () => {
  const env = makeShareEnv();
  assert.equal((await get(env, "/s/AAAAAAAAAA.png")).status, 404);
  assert.match((await get(env, "/s/AAAAAAAAAA.png")).headers.get("Content-Type"), /^text\/plain/);
  assert.equal((await get(env, "/@u-aaaaaaaaaaaa/nothing")).status, 404);
  assert.equal((await get(env, "/@u-aaaaaaaaaaaa")).status, 404);
  assert.equal((await get(env, "/s/AAAAAAAAAA/other")).status, 404);
});

test("the profile lists nothing; a former namespace or slug redirects to the current one", async () => {
  const env = makeShareEnv();
  const { body } = await publish(env);
  const [, ns, slug] = /\/@([^/]+)\/(.+)$/.exec(path(body.url));
  const profile = await get(env, `/@${ns}`);
  assert.equal(profile.status, 200);
  assert.ok(!(await profile.text()).includes(slug), "no list of publications");

  // Stage 2 renames: the owner takes a username, the slug changes; the old addresses keep working.
  const db = env.SHARE_DB.sqlite;
  const owner = db.prepare("SELECT id FROM owners WHERE namespace = ?").get(ns).id;
  const pub = db.prepare("SELECT id FROM publications WHERE public_id = ?").get(body.id).id;
  db.prepare("INSERT INTO namespace_aliases (namespace, owner_id, created_at) VALUES (?, ?, 0)").run(ns, owner);
  db.prepare("UPDATE owners SET namespace = 'erwann' WHERE id = ?").run(owner);
  db.prepare("INSERT INTO slug_aliases (owner_id, slug, publication_id, created_at) VALUES (?, ?, ?, 0)").run(owner, slug, pub);
  db.prepare("UPDATE publications SET slug = 'checkout' WHERE id = ?").run(pub);
  const old = await get(env, `/@${ns}/${slug}.png`);
  assert.equal(old.status, 301);
  assert.equal(old.headers.get("Location"), "https://skitchcraft.example/@erwann/checkout.png");
  assert.equal((await get(env, `/@${ns}`)).headers.get("Location"), "https://skitchcraft.example/@erwann");
  const page = await (await get(env, `/s/${body.id}`)).text();
  assert.ok(page.includes('<link rel="canonical" href="https://skitchcraft.example/@erwann/checkout">'), "canonical follows the rename");
  assert.equal((await get(env, "/@erwann/checkout.png")).status, 200);
});

test("rate limits per device, per address, new devices and the daily volume", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: { deviceHour: 2, ipHour: 3, newDevicesPerIpDay: 2, globalDailyBytes: 1e9 } });
  for (let i = 0; i < 2; i++) assert.equal((await publish(env, makePng(4, 3 + i))).res.status, 201);
  const third = await publish(env, makePng(4, 9));
  assert.deepEqual([third.res.status, third.body.error], [429, "rate_limited"]);
  assert.ok(third.res.headers.get("Retry-After"));
  // Another device on the same address: one more, then the address is full.
  assert.equal((await publish(env, makePng(5, 3), { key: OTHER_KEY })).res.status, 201);
  assert.equal((await publish(env, makePng(5, 4), { key: OTHER_KEY })).res.status, 429);
  // New device keys from one address are limited.
  assert.equal((await publish(env, makePng(6, 3), { key: "N".repeat(43) })).res.status, 429);
  // An hour later the device may publish again.
  env.advance(3601_000);
  assert.equal((await publish(env, makePng(4, 11))).res.status, 201);

  const busy = makeShareEnv({ SHARE_LIMITS: { globalDailyBytes: 10 } });
  assert.deepEqual(await publish(busy).then((r) => [r.res.status, r.body.error]), [429, "busy"]);
});

test("a suspended owner cannot publish, and their pictures answer 410", async () => {
  const env = makeShareEnv();
  const { body } = await publish(env);
  env.SHARE_DB.sqlite.prepare("UPDATE owners SET state = 'suspended'").run();
  assert.deepEqual(await publish(env, makePng(9, 9)).then((r) => [r.res.status, r.body.error]), [403, "suspended"]);
  assert.equal((await get(env, path(body.raw_url))).status, 410);
  assert.equal((await get(env, path(body.permanent_url))).status, 410);
});

test("a blocked file cannot be uploaded again", async () => {
  const env = makeShareEnv({ ADMIN_PASSWORD: "pw" });
  const { body } = await publish(env);
  const { shareAction } = await import("./share-admin.js");
  const res = await shareAction({ id: body.id, action: "block_hash", reason: "test" }, env);
  assert.equal(res.status, 200);
  assert.equal((await get(env, path(body.raw_url))).status, 410);
  assert.deepEqual(await publish(env, makePng(), { key: OTHER_KEY }).then((r) => [r.res.status, r.body.error]), [403, "refused"]);
  const log = env.SHARE_DB.sqlite.prepare("SELECT kind FROM events WHERE kind LIKE 'admin_%'").all();
  assert.equal(log.length, 1, "removal log");
});

test("reports: from the page's form and as JSON; limited per address", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: { reportsIpHour: 2 } });
  const { body } = await publish(env);
  const form = await call(env, new Request("https://skitchcraft.example/api/share/reports", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `id=${body.id}&reason=privacy&message=my+address` }));
  assert.equal(form.status, 200);
  assert.match(form.headers.get("Content-Type"), /text\/html/);
  const j = await call(env, new Request("https://skitchcraft.example/api/share/reports", { method: "POST", body: JSON.stringify({ id: body.id, reason: "spam" }) }));
  assert.equal(j.status, 201);
  const third = await call(env, new Request("https://skitchcraft.example/api/share/reports", { method: "POST", body: JSON.stringify({ id: body.id }) }));
  assert.equal(third.status, 429);
  const { shareReports } = await import("./share-admin.js");
  const listed = await (await shareReports(new Request("https://skitchcraft.example/admin/api/share/reports"), env)).json();
  assert.deepEqual(listed.reports.map((r) => r.reason).sort(), ["privacy", "spam"]);
});

test("a view moves the expiry; publications with no view for 12 months expire, then lose their files", async () => {
  const env = makeShareEnv();
  const viewed = await publish(env, makePng(4, 3), { meta: { title: "viewed" } });
  const forgotten = await publish(env, makePng(4, 4), { meta: { title: "forgotten" } });
  env.advance(200 * DAY);
  assert.equal((await get(env, path(viewed.body.url))).status, 200); // a view
  env.advance(200 * DAY);
  const at = env.NOW();
  // Too many due at once would stop the job: here 1 of 2, under the guard's minimum.
  const report = await runShareJobs(env, at);
  assert.equal(report.expired, 1);
  assert.equal((await get(env, path(forgotten.body.raw_url))).status, 410);
  assert.equal((await get(env, path(viewed.body.raw_url))).status, 200);
  assert.equal(env.SHARE.objects.size, 2, "files kept during the grace period");
  const later = await runShareJobs(env, at + 31 * DAY);
  assert.equal(later.dropped, 1);
  assert.equal(env.SHARE.objects.size, 1);
});

test("the expiry job stops when an abnormal share would expire at once", async () => {
  const env = makeShareEnv();
  for (let i = 0; i < 60; i++) env.SHARE_DB.sqlite.prepare(
    `INSERT INTO owners (id, namespace, created_at) VALUES ('o${i}', 'ns${i}', 0)`,
  ).run();
  for (let i = 0; i < 60; i++) env.SHARE_DB.sqlite.prepare(
    `INSERT INTO publications (id, public_id, owner_id, slug, format, width, height, bytes, content_hash, master_key, rendition_key, rendition_format, rendition_width, rendition_height, rendition_bytes, rendition_version, created_at, expires_at)
     VALUES ('p${i}', '${newPublicId()}', 'o${i}', 's', 'png', 1, 1, 1, 'h', 'm/h', 'm/h', 'png', 1, 1, 1, 'v', 0, 1)`,
  ).run();
  const report = await runShareJobs(env, Date.parse("2027-01-01"));
  assert.equal(report.guard, true);
  assert.equal(report.expired, 0);
});

test("the per-picture daily ceiling answers 429 on the raw file", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: { publicationDailyHits: 2 } });
  const { body } = await publish(env);
  assert.equal((await get(env, path(body.raw_url))).status, 200);
  assert.equal((await get(env, path(body.raw_url))).status, 200);
  assert.equal((await get(env, path(body.raw_url))).status, 429);
  env.advance(DAY);
  assert.equal((await get(env, path(body.raw_url))).status, 200);
});

test("ETag revalidation answers 304", async () => {
  const env = makeShareEnv();
  const { body } = await publish(env);
  const first = await get(env, path(body.raw_url));
  const again = await get(env, path(body.raw_url), { "If-None-Match": first.headers.get("ETag") });
  assert.equal(again.status, 304);
});

test("a stage 1 publication can be served with a watermark by changing its recipe only", async () => {
  const env = makeShareEnv();
  const { body } = await publish(env);
  const marked = makePng(40, 36); // the picture with a strip under it, made from the master
  await env.SHARE.put("r/hash/watermark-v1", marked);
  env.SHARE_DB.sqlite.prepare("UPDATE publications SET recipe = 'watermark-v1', rendition_key = 'r/hash/watermark-v1', rendition_width = 40, rendition_height = 36, rendition_bytes = ?, rendition_version = 'v2' WHERE public_id = ?").run(marked.length, body.id);
  const res = await get(env, path(body.raw_url));
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), marked, "same address, new rendition");
  assert.equal(res.headers.get("ETag"), '"v2"', "a new ETag, so caches take the new bytes");
  const master = env.SHARE_DB.sqlite.prepare("SELECT master_key FROM publications WHERE public_id = ?").get(body.id).master_key;
  assert.ok(env.SHARE.objects.has(master), "the master is kept");
});

test("the sidecar keeps known fields only, and nothing of a redaction but its place", () => {
  const sidecar = cleanSidecar({
    schema_version: 1,
    annotations: [
      { kind: "arrow", x: 1.234, y: 2, width: 10, height: 5, color: "#ff0000", stroke_width: 4, points: [[1, 2], [3, 4], "x"], secret: "drop me" },
      { kind: "redaction", x: 5, y: 6, width: 7, height: 8, method: "solid", text: "4111 1111 1111 1111", color: "#000" },
      { kind: "text", x: 0, y: 0, text: "fix this margin" },
    ],
  }, { width: 100, height: 50 });
  assert.deepEqual(sidecar.image, { width: 100, height: 50 });
  assert.deepEqual(sidecar.annotations[0], { order: 0, kind: "arrow", color: "#ff0000", x: 1.23, y: 2, width: 10, height: 5, stroke_width: 4, points: [[1, 2], [3, 4]] });
  assert.deepEqual(sidecar.annotations[1], { order: 1, kind: "redaction", method: "solid", x: 5, y: 6, width: 7, height: 8 });
  assert.equal(sidecar.annotations[2].text, "fix this margin");
  assert.throws(() => cleanSidecar({ schema_version: 1, annotations: [{}] }, { width: 1, height: 1 }));
});

test("the sidecar keeps a spotlight: its place, its shape and its dimming", () => {
  const sidecar = cleanSidecar({
    schema_version: 1,
    annotations: [{ kind: "spotlight", x: 4, y: 5, width: 20, height: 10, shape: "ellipse", opacity: 0.55, rotation: 30, color: "#fff" }],
  }, { width: 100, height: 50 });
  assert.ok(SIDECAR_KINDS.has("spotlight"));
  assert.deepEqual(sidecar.annotations[0], { order: 0, kind: "spotlight", color: "#fff", shape: "ellipse", x: 4, y: 5, width: 20, height: 10, rotation: 30, opacity: 0.55 });
});

test("the sidecar keeps a magnifier: its bubble, its shape and its colour", () => {
  const sidecar = cleanSidecar({
    schema_version: 1,
    annotations: [{ kind: "magnifier", x: 75, y: 10, width: 40, height: 20, shape: "ellipse", color: "#ff0000" }],
  }, { width: 200, height: 100 });
  assert.ok(SIDECAR_KINDS.has("magnifier"));
  assert.deepEqual(sidecar.annotations[0], { order: 0, kind: "magnifier", color: "#ff0000", shape: "ellipse", x: 75, y: 10, width: 40, height: 20 });
});

test("the sidecar is stored with the picture", async () => {
  const env = makeShareEnv();
  await publish(env, makePng(), { meta: { title: "x", sidecar: { schema_version: 1, annotations: [{ kind: "text", x: 1, y: 1, text: "hi" }] } } });
  const key = [...env.SHARE.objects.keys()].find((k) => k.startsWith("x/"));
  const stored = JSON.parse(new TextDecoder().decode(env.SHARE.objects.get(key).bytes));
  assert.equal(stored.schema_version, 1);
  assert.equal(stored.annotations[0].text, "hi");
});

test("sidecar versions: every one up to the service's is accepted and stored with its number; a newer one is refused", async () => {
  const image = { width: 100, height: 50 };
  // A service that knows version 3 still takes versions 1 and 2, and keeps their number.
  for (const v of [1, 2, 3]) assert.equal(cleanSidecar({ schema_version: v, annotations: [] }, image, 3).schema_version, v);
  assert.throws(() => cleanSidecar({ schema_version: 4, annotations: [] }, image, 3), /sidecar_too_new/);
  for (const v of [0, -1, 1.5, "1", null, undefined]) assert.throws(() => cleanSidecar({ schema_version: v, annotations: [] }, image), /bad_sidecar/, String(v));

  const env = makeShareEnv();
  const ok = await publish(env, makePng(), { meta: { title: "x", sidecar: { schema_version: SIDECAR_SCHEMA_VERSION, annotations: [{ kind: "text", x: 1, y: 1, text: "hi" }] } } });
  assert.equal(ok.res.status, 201);
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT sidecar_version FROM publications").get().sidecar_version, SIDECAR_SCHEMA_VERSION);
  const newer = await publish(env, makePng(), { meta: { sidecar: { schema_version: SIDECAR_SCHEMA_VERSION + 1, annotations: [] } } });
  assert.deepEqual([newer.res.status, newer.body.error], [400, "sidecar_too_new"]);
  assert.match(newer.body.message, /newer SkitchCraft/);
  const bad = await publish(env, makePng(), { meta: { sidecar: { schema_version: "1", annotations: [] } } });
  assert.deepEqual([bad.res.status, bad.body.error], [400, "bad_sidecar"]);
});

test("an annotation of a kind the service does not know is stored, and read back as a generic one", async () => {
  const env = makeShareEnv();
  const sidecar = { schema_version: 1, annotations: [{ kind: "callout", x: 2, y: 3, width: 10, height: 5, text: "new kind", color: "#00ff00" }, { kind: "arrow", x: 1, y: 1, points: [[1, 1], [5, 5]] }] };
  await publish(env, makePng(), { meta: { title: "x", sidecar } });
  const key = [...env.SHARE.objects.keys()].find((k) => k.startsWith("x/"));
  const text = new TextDecoder().decode(env.SHARE.objects.get(key).bytes);
  assert.equal(JSON.parse(text).annotations[0].kind, "callout", "stored as it came");
  const read = readSidecar(text);
  assert.deepEqual(read.annotations[0], { order: 0, kind: "generic", original_kind: "callout", x: 2, y: 3, width: 10, height: 5, text: "new kind", color: "#00ff00" });
  assert.equal(read.annotations[1].kind, "arrow");
});

test("readers upgrade an old sidecar step by step and never throw", () => {
  const upgrades = { 1: (d) => ({ ...d, annotations: d.annotations.map((a) => ({ ...a, colour_space: "srgb" })) }), 2: (d) => ({ ...d, note: "v3" }) };
  const read = readSidecar({ schema_version: 1, image: { width: 4, height: 3 }, annotations: [{ kind: "rect", x: 0, y: 0 }] }, { current: 3, upgrades });
  assert.equal(read.schema_version, 3);
  assert.equal(read.note, "v3");
  assert.equal(read.annotations[0].colour_space, "srgb");
  // No number: a file from before versioning, read as version 1.
  assert.equal(readSidecar({ image: { width: 1, height: 1 }, annotations: [] }).schema_version, 1);
  // A newer file (after a rollback) is read as far as it can be; its unknown kinds become generic.
  const newer = readSidecar({ schema_version: 9, image: { width: 1, height: 1 }, annotations: [{ kind: "hologram" }, "junk", null] });
  assert.deepEqual(newer.annotations, [{ kind: "generic", original_kind: "hologram" }]);
  for (const junk of ["{not json", "null", "[]", 42, { schema_version: 0 }, { schema_version: "x" }]) assert.equal(readSidecar(junk), null, String(junk));
  // A missing upgrade step is not guessed.
  assert.equal(readSidecar({ schema_version: 1, annotations: [] }, { current: 2, upgrades: {} }), null);
});

test("oEmbed and Markdown answers", async () => {
  const env = makeShareEnv();
  const { body } = await publish(env);
  const o = await (await get(env, `/api/share/oembed?url=${encodeURIComponent(body.url)}`)).json();
  assert.deepEqual([o.type, o.url, o.width], ["photo", body.raw_url, 4]);
  const md = await get(env, path(body.permanent_url), { Accept: "text/markdown" });
  assert.match(md.headers.get("Content-Type"), /text\/markdown/);
  assert.ok((await md.text()).includes(`curl -fsSLO ${body.raw_url}`));
});

test("ids, namespaces and slugs", () => {
  assert.equal(new Set(Array.from({ length: 2000 }, newPublicId)).size, 2000);
  assert.ok(isNamespace(newNamespace()));
  assert.equal(slugBase("  Écran — Checkout redesign (final).png "), "ecran-checkout-redesign-final-png");
  assert.equal(slugBase("截图"), "");
  assert.match(newSlug("截图"), /^[2-9a-km-z]{12}$/);
  assert.ok(slugBase("a".repeat(200)).length <= 48);
  for (const name of ["admin", "u-abcdefghjkmn", "skitchcraft-team", "support2", "ab", "Erwann"]) assert.equal(isAllowedUsername(name), false, name);
  assert.equal(isAllowedUsername("erwann"), true);
  assert.deepEqual(parseSharePath("/s/abc"), null, "too short to be an id");
  assert.equal(parseSharePath("/@admin/x.png").kind, "slug");
});

// ---- Fixes from the security review ----

const del = (env, id, key = DEVICE_KEY) => call(env, new Request(`https://skitchcraft.example/api/share/exports/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${key}` } }));

test("an upload must declare its length; the API does not run without the address salt", async () => {
  const env = makeShareEnv();
  assert.deepEqual(await call(env, publishRequest(makePng(), { length: false })).then(async (r) => [r.status, (await r.json()).error]), [411, "length_required"]);
  const unsalted = makeShareEnv({ SHARE_SALT: undefined });
  assert.equal((await call(unsalted, publishRequest(makePng()))).status, 503);
});

test("refused uploads count toward the limits", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: { deviceHour: 2 } });
  assert.equal((await publish(env, makePng().slice(0, 30))).res.status, 422);
  assert.equal((await publish(env, makePng().slice(0, 30))).res.status, 422);
  assert.equal((await publish(env, makePng())).res.status, 429);
});

test("nothing is stored when the cleaned sidecar is too large", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: { maxSidecarBytes: 100 } });
  const annotations = Array.from({ length: 10 }, () => ({ kind: "text", x: 1, y: 1, text: "a" }));
  const r = await publish(env, makePng(), { meta: { title: "x", sidecar: { schema_version: 1, annotations } } });
  assert.deepEqual([r.res.status, r.body.error], [400, "bad_sidecar"]);
  assert.equal(env.SHARE.objects.size, 0, "no orphan file");
});

test("JPEG: only the allowed segments stay, between scans too, and nothing after the first EOI", () => {
  const seg = (marker, payload) => {
    const p = Buffer.from(payload, "latin1");
    const s = Buffer.alloc(4 + p.length);
    s.writeUInt16BE(marker, 0);
    s.writeUInt16BE(p.length + 2, 2);
    p.copy(s, 4);
    return s;
  };
  const sof = Buffer.from([0xff, 0xc2, 0x00, 0x0b, 0x08, 0x00, 0x20, 0x00, 0x30, 0x01, 0x01, 0x11, 0x00]);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]);
  const data = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]); // a stuffed 0xFF and a restart marker
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xffe0, "JFIF\0\x01\x01\0\0\x01\0\x01\0\0"),
    seg(0xffe0, "JFIF\0\x01\x01\0\0\x01\0\x01\x02\x02" + "THUMB".repeat(3) + "x".repeat(-3 + 12)),
    seg(0xffe2, "ICC_PROFILE\0\x01\x01profile"),
    seg(0xffe2, "MPF\0GPS-mpf"),
    seg(0xffeb, "JP\0\0C2PA GPS-c2pa"),
    seg(0xfffe, "comment GPS-com"),
    sof, sos, data,
    seg(0xffe1, "Exif\0\0GPS-between-scans"),
    sos, data,
    Buffer.from([0xff, 0xd9]),
    Buffer.from([0xff, 0xd8]), seg(0xffe1, "Exif\0\0GPS-second-image"), Buffer.from([0xff, 0xd9]),
  ]);
  const out = Buffer.from(inspectImage(jpeg).bytes);
  assert.ok(!out.includes("GPS"), "no metadata left");
  assert.ok(!out.includes("THUMB"), "no thumbnail");
  assert.ok(out.includes("ICC_PROFILE") && out.includes("JFIF"), "colour profile and JFIF kept");
  assert.equal(out.indexOf(data), out.lastIndexOf(data) - data.length - sos.length, "both scans kept whole");
  assert.deepEqual([...out.subarray(-2)], [0xff, 0xd9]);
  assert.deepEqual([inspectImage(jpeg).width, inspectImage(jpeg).height], [48, 32]);
});

test("PNG: unknown chunks go, an unknown critical chunk is malformed", () => {
  const out = Buffer.from(inspectImage(makePng(4, 3, { extra: [["caBX", "c2pa GPS"], ["iCCP", "icc\0\0data"]] })).bytes);
  assert.ok(!out.includes("caBX") && !out.includes("GPS"));
  assert.ok(out.includes("iCCP"));
  assert.throws(() => inspectImage(makePng(4, 3, { extra: [["ABCD", "x"]] })), /critical/);
});

test("the sidecar tells nothing the picture does not show", () => {
  const sidecar = cleanSidecar({
    schema_version: 1,
    annotations: [
      { kind: "text", x: 500, y: 400, text: "cropped secret" },
      { kind: "rect", x: -30, y: 10, width: 40, height: 10 },
      { kind: "pen", stroke_width: 2, points: [[10, 10], [400, 10], [20, 20]] },
      { kind: "pen", stroke_width: 2, points: [[300, 300]] },
      { kind: "text", x: -50, y: 5, text: "long words reaching into the picture" },
    ],
  }, { width: 100, height: 50 });
  assert.deepEqual(sidecar.annotations.map((a) => a.order), [1, 2, 4]);
  assert.deepEqual(sidecar.annotations[1].points, [[10, 10], [20, 20]]);
});

test("blocking a file removes every publication of it", async () => {
  const env = makeShareEnv();
  const a = await publish(env, makePng(), { meta: { title: "one" } });
  const b = await publish(env, makePng(), { key: OTHER_KEY, meta: { title: "two" } });
  const { shareAction } = await import("./share-admin.js");
  await shareAction({ id: a.body.id, action: "block_hash" }, env);
  assert.equal((await get(env, path(b.body.raw_url))).status, 410);
  assert.equal(env.SHARE.objects.size, 0, "the shared file is gone");
});

test("an owner's delete keeps a moderator's removal and its reason", async () => {
  const env = makeShareEnv();
  const { body } = await publish(env);
  const { shareAction } = await import("./share-admin.js");
  await shareAction({ id: body.id, action: "remove", reason: "abuse" }, env);
  assert.equal((await del(env, body.id)).status, 204);
  const row = env.SHARE_DB.sqlite.prepare("SELECT status, end_reason FROM publications").get();
  assert.deepEqual({ ...row }, { status: "removed", end_reason: "abuse" });
});

test("the Markdown answer escapes the title and sends nosniff", async () => {
  const env = makeShareEnv();
  const { body } = await publish(env, makePng(), { meta: { title: "a](https://evil.example) <b>x</b>" } });
  const md = await get(env, path(body.permanent_url), { Accept: "text/markdown" });
  const text = await md.text();
  assert.ok(!text.includes("](https://evil") && !text.includes("<b>"));
  assert.equal(md.headers.get("X-Content-Type-Options"), "nosniff");
});

test("the daily ceiling covers the page too", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: { publicationDailyHits: 2 } });
  const { body } = await publish(env);
  assert.equal((await get(env, path(body.url))).status, 200);
  assert.equal((await get(env, path(body.url))).status, 200);
  assert.equal((await get(env, path(body.url))).status, 429);
});

test("an IPv6 address counts by its /64", () => {
  assert.equal(networkOf("2001:db8:1:2:3:4:5:6"), "2001:db8:1:2::/64");
  assert.equal(networkOf("2001:db8:1:2::9"), "2001:db8:1:2::/64");
  assert.equal(networkOf("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(networkOf("203.0.113.9"), "203.0.113.9");
  assert.equal(networkOf("::ffff:203.0.113.9"), "::ffff:203.0.113.9");
});

test("the upload form is read without copying the picture (5.3 N)", async () => {
  const { parseMultipart } = await import("./share.js");
  const enc = new TextEncoder();
  const body = enc.encode('--b\r\nContent-Disposition: form-data; name="image"; filename="p.png"\r\nContent-Type: image/png\r\n\r\nPIC\r\n-b\r\n--b\r\nContent-Disposition: form-data; name="meta"\r\n\r\n{"title":"é"}\r\n--b--\r\n');
  for (const type of ["multipart/form-data; boundary=b", 'multipart/form-data; boundary="b"']) {
    const parts = parseMultipart(body, type);
    const image = parts.get("image");
    assert.equal(new TextDecoder().decode(image.data), "PIC\r\n-b");
    assert.equal(image.file, true);
    assert.equal(image.data.buffer, body.buffer, "a view, not a copy");
    assert.equal(new TextDecoder().decode(parts.get("meta").data), '{"title":"é"}');
    assert.equal(parts.get("meta").file, false);
  }
  for (const [bytes, type] of [[body, "text/plain"], [body, "multipart/form-data"], [enc.encode("--b\r\nno head"), "multipart/form-data; boundary=b"], [enc.encode('--b\r\nContent-Disposition: form-data; name="x"\r\n\r\nnever closed'), "multipart/form-data; boundary=b"]]) {
    assert.throws(() => parseMultipart(bytes, type), /bad_request/);
  }
});

test("a form above the picture's limit is refused before it is read (the copy travels apart)", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: JSON.stringify({ maxBytes: 1000 }) });
  const request = publishRequest(makePng());
  const headers = Object.fromEntries(request.headers);
  headers["content-length"] = String(1000 + 256 * 1024 + 64 * 1024 + 1);
  const res = await call(env, new Request(request.url, { method: "POST", headers, body: await request.arrayBuffer() }));
  assert.deepEqual([res.status, (await res.json()).error], [413, "too_large"]);
});
