// SkitchCraft Cloud (issue #287, 5.3 F, G, H): publication facts, the list by page, PATCH and the batch form, the owner's
// thumbnails and views people can trust.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { DEVICE_KEY, OTHER_KEY, makePng, makeShareEnv, publishRequest } from "./share.fakes.js";
import { newPublicId } from "./share-ids.js";

const ORIGIN = "https://skitchcraft.example";
const DAY = 24 * 3600_000;

async function call(env, request) {
  const jobs = [];
  const res = await worker.fetch(request, env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return res;
}
const api = (env, path, { key = DEVICE_KEY, method = "GET", body, headers = {} } = {}) =>
  call(env, new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "CF-Connecting-IP": "198.51.100.7", ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  }));
const list = async (env, query = "", key = DEVICE_KEY) => {
  const res = await api(env, `/api/share/exports${query}`, { key });
  assert.equal(res.status, 200, query);
  return res.json();
};
async function publish(env, title = "Checkout redesign", { key = DEVICE_KEY, bytes = makePng(40, 30) } = {}) {
  const res = await call(env, publishRequest(bytes, { key, meta: { title, app_version: "1.0.0" } }));
  assert.ok(res.status === 201 || res.status === 200, String(res.status));
  return res.json();
}
const db = (env) => env.SHARE_DB.sqlite;
const counts = (env, id) => db(env).prepare("SELECT page_views, raw_hits, last_viewed_at, expires_at FROM publications WHERE public_id = ?").get(id);

/** Copies of the owner's first publication, straight into the database (the upload limits would refuse so many). */
function addCopies(env, n, { from = 0, step = 1000 } = {}) {
  const ids = [];
  const base = db(env).prepare("SELECT * FROM publications LIMIT 1").get();
  const insert = db(env).prepare(`INSERT INTO publications (id, public_id, owner_id, slug, title, format, width, height, bytes, content_hash, master_key,
    recipe, rendition_key, rendition_format, rendition_width, rendition_height, rendition_bytes, rendition_version, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (let i = 0; i < n; i++) {
    const id = newPublicId();
    ids.push(id);
    insert.run(`copy${from + i}`, id, base.owner_id, `copy-${from + i}`, `Copy ${from + i}`, base.format, base.width, base.height, base.bytes, base.content_hash,
      base.master_key, base.recipe, base.rendition_key, base.rendition_format, base.rendition_width, base.rendition_height, base.rendition_bytes + i,
      base.rendition_version, base.created_at - (from + i + 1) * step, base.expires_at - (from + i + 1) * step);
  }
  return ids;
}

/** The app's link opened in the browser: the web library's session cookie. */
async function libraryCookie(env) {
  const { url } = await (await api(env, "/api/account/web-link", { method: "POST" })).json();
  const opened = await api(env, new URL(url).pathname + new URL(url).search, { key: null });
  return /^(__Host-sc_library=[^;]*)/.exec(opened.headers.get("Set-Cookie") ?? "")[1];
}

test("a publication tells its kind, views apart, versions, folder, tags and a thumbnail", async () => {
  const env = makeShareEnv();
  const created = await publish(env);
  assert.equal(created.kind, "image");
  assert.match(created.thumb_url, new RegExp(`^${ORIGIN}/api/share/thumb/${created.id}\\?e=\\d+&s=[A-Za-z0-9_-]{32}$`));
  // the app's link (5.3 P): identifiers only, given by the service so the web library never builds it
  assert.equal(created.open_url, `skitchcraft://cloud/open?id=${created.id}`);
  const body = await list(env);
  assert.deepEqual(Object.keys(body), ["exports", "next_cursor", "total"]);
  assert.equal(body.next_cursor, null);
  assert.equal(body.total, 1);
  const [p] = body.exports;
  // Every field of before is still there (S1).
  for (const k of ["id", "title", "status", "url", "raw_url", "permanent_url", "permanent_raw_url", "format", "width", "height", "bytes",
    "created_at", "last_viewed_at", "expires_at", "views", "watermarked", "editable", "document_bytes", "document_updated_at"]) assert.ok(k in p, k);
  assert.deepEqual([p.kind, p.page_views, p.raw_hits, p.views, p.version, p.document_version, p.folder_id, p.tags], ["image", 0, 0, 0, 1, null, null, []]);
  assert.equal(p.updated_at, p.created_at);
  await api(env, new URL(p.url).pathname, { key: null });
  await api(env, new URL(p.raw_url).pathname, { key: null });
  await api(env, new URL(p.raw_url).pathname, { key: null });
  const [after] = (await list(env)).exports;
  assert.deepEqual([after.page_views, after.raw_hits, after.views], [1, 2, 3]);
});

test("the list with no parameter is today's: the newest first, up to 500, then pages follow the cursor", async () => {
  const env = makeShareEnv();
  const first = await publish(env);
  const copies = addCopies(env, 520);
  const one = await list(env);
  assert.equal(one.total, 521);
  assert.equal(one.exports.length, 500, "the first page is as long as the old list");
  assert.equal(one.exports[0].id, first.id, "newest first");
  const created = one.exports.map((x) => x.created_at);
  assert.deepEqual(created, [...created].sort().reverse());
  assert.ok(one.next_cursor);
  const two = await list(env, `?cursor=${encodeURIComponent(one.next_cursor)}`);
  assert.equal(two.exports.length, 21);
  assert.equal(two.next_cursor, null);
  const seen = [...one.exports, ...two.exports].map((x) => x.id);
  assert.equal(new Set(seen).size, 521, "no picture twice");
  assert.deepEqual(new Set(seen), new Set([first.id, ...copies]), "no picture left out");
  // A larger limit is cut to the largest page of the configuration.
  assert.equal((await list(env, "?limit=10000")).exports.length, 500);
  assert.equal((await (await api(env, "/api/share/config", { key: null })).json()).limits.page_max, 500);
});

test("a cursor stays right while pictures are added and deleted", async () => {
  const env = makeShareEnv();
  await publish(env);
  addCopies(env, 30);
  const before = (await list(env, "?limit=100")).exports.map((x) => x.id);
  const page1 = await list(env, "?limit=10");
  assert.deepEqual(page1.exports.map((x) => x.id), before.slice(0, 10));
  // A new picture (the newest) and a deleted one on the first page do not move the next page.
  await publish(env, "Newer", { bytes: makePng(12, 12) });
  assert.equal((await api(env, `/api/share/exports/${before[3]}`, { method: "DELETE" })).status, 204);
  const page2 = await list(env, `?limit=10&cursor=${encodeURIComponent(page1.next_cursor)}`);
  assert.deepEqual(page2.exports.map((x) => x.id), before.slice(10, 20));
  const page3 = await list(env, `?limit=10&cursor=${encodeURIComponent(page2.next_cursor)}`);
  assert.deepEqual(page3.exports.map((x) => x.id), before.slice(20, 30));
});

test("sort orders, search and filters", async () => {
  const env = makeShareEnv();
  await publish(env, "banana");
  env.advance(1000);
  await publish(env, "Apple", { bytes: makePng(20, 20) });
  env.advance(1000);
  await publish(env, "cherry 100%", { bytes: makePng(30, 30) });
  const ids = Object.fromEntries((await list(env)).exports.map((x) => [x.title, x.id]));
  db(env).prepare("UPDATE publications SET page_views = 5 WHERE title = 'banana'").run();
  db(env).prepare("UPDATE publications SET rendition_bytes = 99999 WHERE title = 'cherry 100%'").run();
  db(env).prepare("UPDATE publications SET expires_at = expires_at - 1000000000 WHERE title = 'cherry 100%'").run();
  const order = async (q) => (await list(env, q)).exports.map((x) => x.title);
  assert.deepEqual(await order(""), ["cherry 100%", "Apple", "banana"]);
  assert.deepEqual(await order("?sort=oldest"), ["banana", "Apple", "cherry 100%"]);
  assert.deepEqual(await order("?sort=title"), ["Apple", "banana", "cherry 100%"], "titles without case");
  assert.equal((await order("?sort=views"))[0], "banana", "the most viewed first");
  assert.equal((await order("?sort=size"))[0], "cherry 100%", "the largest first");
  assert.equal((await order("?sort=expiry"))[0], "cherry 100%", "the soonest to expire first");
  // Paging works in every order.
  for (const sort of ["title", "views", "size", "expiry", "oldest"]) {
    const a = await list(env, `?sort=${sort}&limit=2`);
    const b = await list(env, `?sort=${sort}&limit=2&cursor=${encodeURIComponent(a.next_cursor)}`);
    assert.deepEqual([...a.exports, ...b.exports].map((x) => x.title), await order(`?sort=${sort}`), sort);
    assert.equal(b.next_cursor, null);
  }
  assert.deepEqual(await order("?q=APPLE"), ["Apple"], "search without case");
  assert.deepEqual(await order("?q=100%25"), ["cherry 100%"], "% is a character, not a wildcard");
  assert.deepEqual(await order("?q=1%25"), []);
  assert.deepEqual(await order(`?q=${ids.banana}`), ["banana"], "by its id");
  assert.equal((await list(env, "?q=anan")).total, 1, "a part of a title (long enough not to meet an address's random end)");
  // Folders and tags (share-folders.test.js has the rest): nothing filed yet, so the root holds every picture.
  assert.equal((await list(env, "?folder=root")).total, 3);
  assert.equal((await list(env, "?folder=none")).total, 3);
  assert.equal((await list(env, "?folder=f123")).total, 0);
  assert.equal((await list(env, "?tag=work")).total, 0);
  // Values that cannot be read.
  for (const q of ["?sort=random", "?limit=0", "?limit=abc", "?cursor=nonsense"]) {
    const res = await api(env, `/api/share/exports${q}`);
    assert.deepEqual([res.status, (await res.json()).error], [400, "bad_request"], q);
  }
  const cursor = (await list(env, "?limit=1")).next_cursor;
  assert.equal((await api(env, `/api/share/exports?sort=title&cursor=${encodeURIComponent(cursor)}`)).status, 400, "a cursor of another order");
});

test("PATCH changes the title: the slug follows, the former address redirects, the permanent one stays", async () => {
  const env = makeShareEnv();
  const p = await publish(env);
  env.advance(60_000);
  const res = await api(env, `/api/share/exports/${p.id}`, { method: "PATCH", body: { title: "  New\nname  ", unknown: 1 } });
  assert.equal(res.status, 200);
  const after = await res.json();
  assert.equal(after.title, "New name");
  assert.match(after.url, /\/new-name-[2-9a-km-z]{8}$/);
  assert.equal(after.permanent_url, p.permanent_url);
  assert.notEqual(after.updated_at, after.created_at);
  assert.ok(after.thumb_url);
  for (const [from, to] of [[p.url, after.url], [p.raw_url, after.raw_url]]) {
    const r = await api(env, new URL(from).pathname, { key: null });
    assert.deepEqual([r.status, r.headers.get("Location")], [301, to]);
  }
  assert.equal((await api(env, new URL(after.url).pathname, { key: null })).status, 200);
  // A title with the same words keeps the slug; a field left out is untouched.
  const same = await (await api(env, `/api/share/exports/${p.id}`, { method: "PATCH", body: { title: "New Name!" } })).json();
  assert.equal(same.url, after.url);
  const none = await (await api(env, `/api/share/exports/${p.id}`, { method: "PATCH", body: {} })).json();
  assert.equal(none.title, "New Name!");
  // Renamed back: the first slug was an alias; nothing breaks.
  const back = await (await api(env, `/api/share/exports/${p.id}`, { method: "PATCH", body: { title: "Checkout redesign" } })).json();
  assert.equal((await api(env, new URL(back.url).pathname, { key: null })).status, 200);
  assert.equal((await api(env, new URL(after.url).pathname, { key: null })).headers.get("Location"), back.url);

  // A wrong folder or tag list refuses the whole change.
  for (const body of [{ title: "x", tags: "a" }, { folder_id: 3 }, { title: "x", tags: [" "] }]) {
    const r = await api(env, `/api/share/exports/${p.id}`, { method: "PATCH", body });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  assert.equal((await list(env)).exports[0].title, "Checkout redesign");
  for (const body of ["{nope", JSON.stringify({ title: 3 }), "[]"]) {
    assert.equal((await api(env, `/api/share/exports/${p.id}`, { method: "PATCH", body })).status, 400, body);
  }
  assert.equal((await api(env, `/api/share/exports/${p.id}`, { method: "PATCH", body: { title: "x" }, key: OTHER_KEY })).status, 404, "another device's");
  assert.equal((await api(env, `/api/share/exports/${p.id}`, { method: "PATCH", body: { title: "x" }, key: null })).status, 401);
  assert.equal((await api(env, `/api/share/exports/${p.id}`, { method: "PUT", body: {} })).status, 405);
  await api(env, `/api/share/exports/${p.id}`, { method: "DELETE" });
  assert.equal((await api(env, `/api/share/exports/${p.id}`, { method: "PATCH", body: { title: "x" } })).status, 404, "a deleted picture");
});

test("the batch form: one change for many, each id's result, and a maximum", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: JSON.stringify({ batchMax: 4 }) });
  const a = await publish(env, "one");
  const b = await publish(env, "two", { bytes: makePng(20, 20) });
  const theirs = await publish(env, "theirs", { key: OTHER_KEY, bytes: makePng(30, 30) });
  const batch = (body, key) => api(env, "/api/share/exports/batch", { method: "POST", body, key });

  const renamed = await batch({ ids: [a.id, theirs.id, "not an id", b.id], change: { title: "Same" } });
  assert.equal(renamed.status, 200);
  assert.deepEqual((await renamed.json()).results, [
    { id: a.id, ok: true }, { id: theirs.id, ok: false, error: "not_found" }, { id: "not an id", ok: false, error: "not_found" }, { id: b.id, ok: true },
  ]);
  assert.deepEqual((await list(env)).exports.map((x) => x.title), ["Same", "Same"]);
  assert.equal((await list(env, "", OTHER_KEY)).exports[0].title, "theirs");

  const tooMany = await batch({ ids: [a.id, b.id, a.id, b.id, a.id], change: { delete: true } });
  assert.deepEqual([tooMany.status, (await tooMany.json()).error], [413, "too_large"]);
  assert.deepEqual((await (await batch({ ids: [a.id], change: { tags: [] } })).json()).results, [{ id: a.id, ok: true }]);
  for (const body of [{ ids: a.id, change: { delete: true } }, { ids: [a.id] }, { ids: [a.id], change: { delete: true, title: "x" } }, { ids: [a.id], change: { delete: "yes" } }]) {
    assert.equal((await batch(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await api(env, "/api/share/exports/batch")).status, 405);

  const deleted = await batch({ ids: [a.id, theirs.id], change: { delete: true } });
  assert.deepEqual((await deleted.json()).results, [{ id: a.id, ok: true }, { id: theirs.id, ok: false, error: "not_found" }]);
  assert.equal((await api(env, `/s/${a.id}`, { key: null })).status, 410);
  assert.equal((await api(env, `/s/${theirs.id}`, { key: null })).status, 200);
  assert.deepEqual((await list(env)).exports.map((x) => x.id), [b.id]);
  // Deleting again is no error (DELETE answers 204 too); a deleted picture cannot be renamed.
  assert.deepEqual((await (await batch({ ids: [a.id], change: { delete: true } })).json()).results, [{ id: a.id, ok: true }]);
  assert.deepEqual((await (await batch({ ids: [a.id], change: { title: "x" } })).json()).results, [{ id: a.id, ok: false, error: "not_found" }]);
});

test("thumbnails: a signed address, never counted as a view, for live pictures only", async () => {
  const env = makeShareEnv();
  const png = makePng(40, 30);
  const p = await publish(env, "Checkout redesign", { bytes: png });
  const before = counts(env, p.id);
  const thumb = new URL((await list(env)).exports[0].thumb_url);
  const res = await api(env, thumb.pathname + thumb.search, { key: null });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/png");
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(res.headers.get("Cache-Control"), /^private/);
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), png);
  assert.deepEqual(counts(env, p.id), before, "no view counted, the expiry does not move");
  // The same address all day long.
  env.advance(60_000);
  assert.equal((await list(env)).exports[0].thumb_url, thumb.href);

  const forged = new URL(thumb);
  forged.searchParams.set("e", String(Number(thumb.searchParams.get("e")) + 86400));
  assert.equal((await api(env, forged.pathname + forged.search, { key: null })).status, 404, "a changed expiry");
  const other = await publish(env, "Other", { bytes: makePng(20, 20) });
  assert.equal((await api(env, `/api/share/thumb/${other.id}${thumb.search}`, { key: null })).status, 404, "another picture");
  env.advance(3 * DAY);
  assert.equal((await api(env, thumb.pathname + thumb.search, { key: null })).status, 404, "too old");
  const fresh = new URL((await list(env)).exports.find((x) => x.id === p.id).thumb_url);
  assert.equal((await api(env, fresh.pathname + fresh.search, { key: null })).status, 200);
  await api(env, `/api/share/exports/${p.id}`, { method: "DELETE" });
  assert.equal((await api(env, fresh.pathname + fresh.search, { key: null })).status, 404, "a deleted picture");
});

test("the owner's own views are not counted; everybody else's are", async () => {
  const env = makeShareEnv();
  const p = await publish(env);
  const cookie = await libraryCookie(env);
  await api(env, new URL(p.url).pathname, { key: null, headers: { Cookie: cookie } });
  await api(env, new URL(p.raw_url).pathname, { key: null, headers: { Cookie: cookie } });
  assert.deepEqual([counts(env, p.id).page_views, counts(env, p.id).raw_hits], [0, 0]);
  // Another owner's library session, or a cookie that means nothing, counts.
  await publish(env, "theirs", { key: OTHER_KEY, bytes: makePng(20, 20) });
  const { url } = await (await api(env, "/api/account/web-link", { method: "POST", key: OTHER_KEY })).json();
  const opened = await api(env, new URL(url).pathname + new URL(url).search, { key: null });
  const theirCookie = /^(__Host-sc_library=[^;]*)/.exec(opened.headers.get("Set-Cookie"))[1];
  await api(env, new URL(p.url).pathname, { key: null, headers: { Cookie: theirCookie } });
  await api(env, new URL(p.url).pathname, { key: null, headers: { Cookie: "__Host-sc_library=nonsense" } });
  await api(env, new URL(p.raw_url).pathname, { key: null });
  assert.deepEqual([counts(env, p.id).page_views, counts(env, p.id).raw_hits], [2, 1]);
  // The web library shows thumbnails through the signed address, not the raw file.
  const html = await (await api(env, "/library", { key: null, headers: { Cookie: cookie, "Accept-Language": "en" } })).text();
  assert.ok(html.includes(`/api/share/thumb/${p.id}?e=`));
  assert.ok(!html.includes(`<img src="${p.raw_url}"`));
});

test("an editable copy tells its .skitchcraft version", async () => {
  const env = makeShareEnv();
  const p = await publish(env);
  db(env).prepare("UPDATE publications SET document_bytes = 10, document_updated_at = created_at + 5000 WHERE public_id = ?").run(p.id);
  let [x] = (await list(env)).exports;
  assert.equal(x.document_version, 1, "copies sent before the version was recorded are version 1");
  assert.equal(x.updated_at, new Date(Date.parse(x.created_at) + 5000).toISOString(), "a new copy is a change");
  db(env).prepare("UPDATE publications SET document_version = 2 WHERE public_id = ?").run(p.id);
  [x] = (await list(env)).exports;
  assert.equal(x.document_version, 2);
});
