// SkitchCraft Cloud (issue #287, 5.3 R): folders and tags on the service.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import worker from "./worker.js";
import { DEVICE_KEY, OTHER_KEY, fakeEmail, makePng, makeShareEnv, publishRequest } from "./share.fakes.js";
import { newPublicId } from "./share-ids.js";
import { claimDevice } from "./account.js";
import { ownerOfKey } from "./share.js";
import { TAG_COLORS, normaliseTag, tagKey } from "./share-folders.js";

const ORIGIN = "https://skitchcraft.example";

async function call(env, request) {
  const jobs = [];
  const res = await worker.fetch(request, env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return res;
}
const api = (env, path, { key = DEVICE_KEY, method = "GET", body } = {}) =>
  call(env, new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "CF-Connecting-IP": "198.51.100.7", ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  }));
const ok = async (res, status = 200) => {
  assert.equal(res.status, status, await res.clone().text());
  return status === 204 ? null : res.json();
};
async function publish(env, title, { key = DEVICE_KEY, bytes = makePng(40, 30) } = {}) {
  const res = await call(env, publishRequest(bytes, { key, meta: { title, app_version: "1.0.0" } }));
  assert.ok(res.status === 201 || res.status === 200, String(res.status));
  return res.json();
}
const list = async (env, query = "", key = DEVICE_KEY) => ok(await api(env, `/api/share/exports${query}`, { key }));
const titles = async (env, query) => (await list(env, query)).exports.map((p) => p.title).sort();
const folders = async (env, key = DEVICE_KEY) => (await ok(await api(env, "/api/share/folders", { key }))).folders;
const tags = async (env, key = DEVICE_KEY) => (await ok(await api(env, "/api/share/tags", { key }))).tags;
const mkdir = async (env, name, parent_id) => ok(await api(env, "/api/share/folders", { method: "POST", body: parent_id === undefined ? { name } : { name, parent_id } }), 201);
const patch = (env, id, body, key) => api(env, `/api/share/exports/${id}`, { method: "PATCH", body, key });
const error = async (res) => [res.status, (await res.json()).error];
const tagPath = (name) => `/api/share/tags/${encodeURIComponent(name)}`;

test("the migration adds folders and tags on top of 0004, and the previous Worker's writes still work", () => {
  const dir = new URL("../migrations/", import.meta.url);
  const all = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const files = all.slice(0, all.indexOf("0005_folders_tags.sql") + 1);
  assert.equal(files.at(-1), "0005_folders_tags.sql");
  const db = new DatabaseSync(":memory:");
  for (const f of files.slice(0, -1)) db.exec(readFileSync(new URL(f, dir), "utf8"));
  db.prepare("INSERT INTO owners (id, namespace, created_at) VALUES ('o1', 'u-x', 1)").run();
  const insert = `INSERT INTO publications (id, public_id, owner_id, slug, title, format, width, height, bytes, content_hash, master_key,
    rendition_key, rendition_format, rendition_width, rendition_height, rendition_bytes, rendition_version, created_at, expires_at)
    VALUES (?, ?, 'o1', ?, 't', 'png', 1, 1, 1, 'h', 'm/h', 'm/h', 'png', 1, 1, 1, 1, 1, 2)`;
  db.prepare(insert).run("p1", "AAAAAAAAAA", "s1");
  db.exec(readFileSync(new URL(files.at(-1), dir), "utf8"));
  assert.equal(db.prepare("SELECT folder_id FROM publications WHERE id = 'p1'").get().folder_id, null);
  // The previous Worker's insert (without the new column) still works.
  db.prepare(insert).run("p2", "BBBBBBBBBB", "s2");
  for (const t of ["folders", "tags", "publication_tags"]) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0);
});

test("tag names: NFC, trimmed, compared without case, limited in length", () => {
  assert.deepEqual(normaliseTag("  Café  ", 40), { name: "Café", key: "café" });
  assert.equal(normaliseTag("Cafe\u0301", 40).name, "Café", "NFD becomes NFC");
  assert.equal(tagKey("CAFE\u0301"), tagKey("café"));
  assert.equal(normaliseTag("a\tb\n c", 40).name, "a b c");
  for (const bad of ["", "   ", 3, null, "x".repeat(41)]) assert.throws(() => normaliseTag(bad, 40), /invalid_name/, String(bad));
  assert.equal(normaliseTag("ع".repeat(40), 40).name.length, 40, "characters, not bytes");
});

test("folders: create, list with counts, rename, move, no cycle, a depth limit and a maximum", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: JSON.stringify({ foldersMax: 8 }) });
  await publish(env, "first");
  assert.deepEqual(await folders(env), []);
  const work = await mkdir(env, "  Work  ");
  assert.match(work.id, /^f_[A-Za-z0-9]{14}$/);
  assert.deepEqual([work.name, work.parent_id, work.count], ["Work", null, 0]);
  const clients = await mkdir(env, "Clients", work.id);
  assert.equal(clients.parent_id, work.id);
  // A parent that does not exist (deleted on another device): the folder lands in the root.
  const lost = await mkdir(env, "Lost", "f_nonexistent");
  assert.equal(lost.parent_id, null);
  assert.deepEqual((await folders(env)).map((f) => f.name), ["Clients", "Lost", "Work"]);

  const renamed = await ok(await api(env, `/api/share/folders/${clients.id}`, { method: "PATCH", body: { name: "Customers" } }));
  assert.deepEqual([renamed.name, renamed.parent_id], ["Customers", work.id], "a field left out is not touched");
  assert.deepEqual(await error(await api(env, `/api/share/folders/${work.id}`, { method: "PATCH", body: { parent_id: clients.id } })), [409, "folder_cycle"]);
  assert.deepEqual(await error(await api(env, `/api/share/folders/${work.id}`, { method: "PATCH", body: { parent_id: work.id } })), [409, "folder_cycle"]);
  assert.equal((await ok(await api(env, `/api/share/folders/${clients.id}`, { method: "PATCH", body: { parent_id: null } }))).parent_id, null);

  // Depth: 5 levels at most.
  let parent = work.id;
  const chain = [work.id];
  for (const name of ["2", "3", "4", "5"]) {
    parent = (await mkdir(env, name, parent)).id;
    chain.push(parent);
  }
  assert.deepEqual(await error(await api(env, "/api/share/folders", { method: "POST", body: { name: "6", parent_id: parent } })), [409, "folder_depth"]);
  // Clients (one level) under level 4 fits; Work (five levels) under Clients does not.
  assert.equal((await api(env, `/api/share/folders/${clients.id}`, { method: "PATCH", body: { parent_id: chain[3] } })).status, 200);
  assert.deepEqual(await error(await api(env, `/api/share/folders/${work.id}`, { method: "PATCH", body: { parent_id: lost.id } })), [409, "folder_depth"]);
  await mkdir(env, "8");
  assert.deepEqual(await error(await api(env, "/api/share/folders", { method: "POST", body: { name: "9" } })), [409, "too_many_folders"]);

  for (const body of [{ name: "" }, { name: " " }, { name: 3 }, { name: "x".repeat(121) }]) {
    assert.deepEqual(await error(await api(env, `/api/share/folders/${work.id}`, { method: "PATCH", body })), [400, "invalid_name"], JSON.stringify(body));
  }
  assert.deepEqual(await error(await api(env, "/api/share/folders/f_unknown", { method: "PATCH", body: { name: "x" } })), [404, "folder_not_found"]);
  assert.equal((await api(env, "/api/share/folders", { method: "POST", body: "{nope" })).status, 400);
  assert.equal((await api(env, "/api/share/folders", { method: "PUT", body: {} })).status, 405);
  assert.equal((await api(env, "/api/share/folders", { key: null })).status, 401);
  // Another device sees none of them and cannot change them.
  assert.deepEqual(await folders(env, OTHER_KEY), []);
  assert.equal((await api(env, `/api/share/folders/${work.id}`, { method: "PATCH", body: { name: "x" }, key: OTHER_KEY })).status, 404);
  await ok(await api(env, `/api/share/folders/${work.id}`, { method: "DELETE", key: OTHER_KEY }), 204);
  assert.equal((await folders(env)).length, 8);
});

test("a picture's folder: PATCH, the list filter, counts, a deleted folder reads as the root", async () => {
  const env = makeShareEnv();
  const a = await publish(env, "alpha");
  const b = await publish(env, "beta", { bytes: makePng(20, 20) });
  await publish(env, "gamma", { bytes: makePng(21, 20) });
  const work = await mkdir(env, "Work");
  const sub = await mkdir(env, "Sub", work.id);
  const moved = await ok(await patch(env, a.id, { folder_id: work.id }));
  assert.equal(moved.folder_id, work.id);
  assert.ok(moved.updated_at > a.updated_at || moved.updated_at === a.updated_at);
  await ok(await patch(env, b.id, { folder_id: sub.id }));
  assert.deepEqual(await titles(env, `?folder=${work.id}`), ["alpha"], "only what is directly in it");
  assert.deepEqual(await titles(env, "?folder=root"), ["gamma"]);
  assert.deepEqual(await titles(env, "?folder=none"), ["gamma"]);
  assert.deepEqual(await titles(env, ""), ["alpha", "beta", "gamma"], "no folder: every picture (S3)");
  assert.deepEqual((await folders(env)).map((f) => [f.name, f.count]), [["Sub", 1], ["Work", 1]]);
  assert.equal((await list(env, `?folder=${work.id}`, OTHER_KEY)).total, 0);

  // Into a folder that does not exist (deleted on another device): the root.
  assert.equal((await ok(await patch(env, a.id, { folder_id: "f_gone" }))).folder_id, null);
  assert.equal((await ok(await patch(env, a.id, { folder_id: work.id }))).folder_id, work.id);
  assert.equal((await ok(await patch(env, a.id, { folder_id: null }))).folder_id, null);
  await ok(await patch(env, a.id, { folder_id: work.id }));
  // Another device's folder is not one: the root.
  const theirs = await (async () => {
    await publish(env, "theirs", { key: OTHER_KEY, bytes: makePng(9, 9) });
    return ok(await api(env, "/api/share/folders", { method: "POST", body: { name: "Theirs" }, key: OTHER_KEY }), 201);
  })();
  assert.equal((await ok(await patch(env, b.id, { folder_id: theirs.id }))).folder_id, null);
  await ok(await patch(env, b.id, { folder_id: sub.id }));

  // Deleting a folder moves what it holds to its parent: Sub's picture goes to Work... and Work's to the root.
  await ok(await api(env, `/api/share/folders/${sub.id}`, { method: "DELETE" }), 204);
  assert.deepEqual(await titles(env, `?folder=${work.id}`), ["alpha", "beta"]);
  const inner = await mkdir(env, "Inner", work.id);
  await ok(await api(env, `/api/share/folders/${work.id}`, { method: "DELETE" }), 204);
  assert.deepEqual(await titles(env, "?folder=root"), ["alpha", "beta", "gamma"]);
  assert.deepEqual((await folders(env)).map((f) => [f.name, f.parent_id]), [["Inner", null]]);
  assert.equal(inner.parent_id, work.id);
  await ok(await api(env, `/api/share/folders/${work.id}`, { method: "DELETE" }), 204, "already gone: no error");

  // A folder removed while a picture moved into it (two devices): the picture reads as the root.
  await ok(await patch(env, a.id, { folder_id: inner.id }));
  env.SHARE_DB.sqlite.prepare("DELETE FROM folders WHERE id = ?").run(inner.id);
  assert.equal((await list(env, "?q=alpha")).exports[0].folder_id, null);
  assert.deepEqual(await titles(env, "?folder=root"), ["alpha", "beta", "gamma"]);
});

test("deleting a folder with its pictures deletes the folders inside and every picture in them", async () => {
  const env = makeShareEnv();
  const a = await publish(env, "alpha");
  const b = await publish(env, "beta", { bytes: makePng(20, 20) });
  const c = await publish(env, "gamma", { bytes: makePng(21, 20) });
  const top = await mkdir(env, "Top");
  const sub = await mkdir(env, "Sub", top.id);
  const keep = await mkdir(env, "Keep");
  await ok(await patch(env, a.id, { folder_id: top.id }));
  await ok(await patch(env, b.id, { folder_id: sub.id }));
  await ok(await patch(env, c.id, { folder_id: keep.id }));
  const before = env.SHARE.objects.size;
  await ok(await api(env, `/api/share/folders/${top.id}?with_pictures=1`, { method: "DELETE" }), 204);
  assert.deepEqual(await titles(env, ""), ["gamma"]);
  assert.equal((await api(env, `/s/${a.id}`, { key: null })).status, 410);
  assert.equal((await api(env, `/s/${b.id}`, { key: null })).status, 410);
  assert.equal((await api(env, `/s/${c.id}`, { key: null })).status, 200);
  assert.deepEqual((await folders(env)).map((f) => f.name), ["Keep"]);
  assert.equal(env.SHARE.objects.size, before - 2, "their files are gone");
});

test("tags: set on a picture, created on first use, compared without case and normalised, filters and search", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: JSON.stringify({ tagsPerPicture: 3 }) });
  const a = await publish(env, "alpha");
  const b = await publish(env, "beta", { bytes: makePng(20, 20) });
  const set = await ok(await patch(env, a.id, { tags: ["Café", " café ", "Cafe\u0301", "Work"] }));
  assert.deepEqual(set.tags, ["Café", "Work"], "one tag per name, whatever its case or form");
  assert.deepEqual((await ok(await patch(env, b.id, { tags: ["CAFÉ"] }))).tags, ["Café"], "the existing tag keeps its name");
  const listed = await tags(env);
  assert.deepEqual(listed.map((t) => [t.name, t.count]), [["Café", 2], ["Work", 1]]);
  for (const t of listed) assert.ok(TAG_COLORS.includes(t.color), t.color);
  assert.deepEqual(await titles(env, `?tag=${encodeURIComponent("cafe\u0301")}`), ["alpha", "beta"]);
  assert.deepEqual(await titles(env, "?tag=work"), ["alpha"]);
  assert.deepEqual(await titles(env, "?tag=work&tag=caf%C3%A9"), ["alpha"], "every tag given");
  assert.deepEqual(await titles(env, "?tag=nope"), []);
  assert.deepEqual(await titles(env, "?q=WOR"), ["alpha"], "the search looks in tag names");
  assert.deepEqual(await titles(env, `?q=${encodeURIComponent("CAFÉ")}`), ["alpha", "beta"]);
  // A full replacement list; a field left out is not touched.
  assert.deepEqual((await ok(await patch(env, a.id, { title: "alpha 2" }))).tags, ["Café", "Work"]);
  assert.deepEqual((await ok(await patch(env, a.id, { tags: ["Work"] }))).tags, ["Work"]);
  assert.deepEqual((await tags(env)).map((t) => [t.name, t.count]), [["Café", 1], ["Work", 1]]);
  assert.deepEqual(await error(await patch(env, a.id, { tags: ["1", "2", "3", "4"] })), [400, "too_many_tags"]);
  assert.deepEqual(await error(await patch(env, a.id, { tags: ["x".repeat(41)] })), [400, "invalid_name"]);
  assert.deepEqual(await error(await patch(env, a.id, { tags: [""] })), [400, "invalid_name"]);
  assert.deepEqual((await list(env, "?q=alpha")).exports[0].tags, ["Work"], "a refused change changes nothing");
  assert.deepEqual(await tags(env, OTHER_KEY), []);
  // A deleted picture's tags do not count.
  await api(env, `/api/share/exports/${b.id}`, { method: "DELETE" });
  assert.deepEqual((await tags(env)).map((t) => [t.name, t.count]), [["Café", 0], ["Work", 1]]);
});

test("tags by name in the path: percent-encoded spaces, slashes and Arabic; rename, recolour, merge, delete", async () => {
  const env = makeShareEnv();
  const a = await publish(env, "alpha");
  const b = await publish(env, "beta", { bytes: makePng(20, 20) });
  const names = ["To do", "a/b", "عمل", "100%"];
  await ok(await patch(env, a.id, { tags: names }));
  await ok(await patch(env, b.id, { tags: ["Done", "a/b"] }));
  for (const name of names) {
    const res = await ok(await api(env, tagPath(name.toUpperCase()), { method: "PATCH", body: { color: "#ABCDEF" } }));
    assert.deepEqual(res, { name, color: "#abcdef", count: name === "a/b" ? 2 : 1 });
  }
  assert.deepEqual(await titles(env, `?tag=${encodeURIComponent("a/b")}`), ["alpha", "beta"]);
  // Rename: on every picture; the old name is not kept.
  const renamed = await ok(await api(env, tagPath("عمل"), { method: "PATCH", body: { name: "Travail" } }));
  assert.deepEqual(renamed, { name: "Travail", color: "#abcdef", count: 1 });
  assert.deepEqual((await list(env, "?q=alpha")).exports[0].tags.sort(), ["100%", "Travail", "To do", "a/b"].sort());
  assert.deepEqual(await error(await api(env, tagPath("عمل"), { method: "PATCH", body: { name: "x" } })), [404, "tag_not_found"]);
  // A new case only.
  assert.equal((await ok(await api(env, tagPath("travail"), { method: "PATCH", body: { name: "TRAVAIL" } }))).name, "TRAVAIL");
  // Rename onto an existing name: merged, keeping the existing tag's colour.
  const merged = await ok(await api(env, tagPath("To do"), { method: "PATCH", body: { name: "done" } }));
  assert.deepEqual([merged.name, merged.count, merged.color], ["done", 2, (await tags(env)).find((t) => t.name === "done").color]);
  assert.deepEqual((await tags(env)).map((t) => t.name), ["100%", "a/b", "done", "TRAVAIL"]);
  assert.deepEqual(await titles(env, "?tag=done"), ["alpha", "beta"]);
  // Delete: from every picture.
  await ok(await api(env, tagPath("A/B"), { method: "DELETE" }), 204);
  await ok(await api(env, tagPath("A/B"), { method: "DELETE" }), 204, "already gone");
  assert.deepEqual((await list(env, "?q=beta")).exports[0].tags, ["done"]);
  assert.deepEqual(await error(await api(env, tagPath("100%"), { method: "PATCH", body: { color: "red" } })), [400, "bad_request"]);
  assert.deepEqual(await error(await api(env, tagPath("100%"), { method: "PATCH", body: { name: " " } })), [400, "invalid_name"]);
  assert.deepEqual(await error(await api(env, "/api/share/tags/%E0%A4%A", { method: "DELETE" })), [400, "bad_request"]);
  assert.equal((await api(env, "/api/share/tags", { method: "POST", body: {} })).status, 405);
  assert.equal((await api(env, tagPath("done"), { method: "PATCH", body: { name: "x" }, key: OTHER_KEY })).status, 404);
});

test("signing in moves the device's folders and tags into the account; same-named tags become one", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail() });
  const mine = await publish(env, "mine");
  const theirs = await publish(env, "theirs", { key: OTHER_KEY, bytes: makePng(20, 20) });
  await ok(await patch(env, mine.id, { tags: ["Work", "Mine"] }));
  await ok(await patch(env, theirs.id, { tags: ["work", "Theirs"] }, OTHER_KEY));
  const folder = await mkdir(env, "From the device");
  await ok(await patch(env, mine.id, { folder_id: folder.id }));
  // OTHER_KEY's owner becomes the account; then this device signs in to it.
  const account = await ownerOfKey(env, OTHER_KEY);
  await claimDevice(env, null, ORIGIN, account, "ada@example.com");
  await claimDevice(env, null, ORIGIN, await ownerOfKey(env, DEVICE_KEY), "ada@example.com");
  for (const key of [DEVICE_KEY, OTHER_KEY]) {
    assert.deepEqual((await folders(env, key)).map((f) => [f.name, f.count]), [["From the device", 1]]);
    assert.deepEqual((await tags(env, key)).map((t) => [t.name, t.count]), [["Mine", 1], ["Theirs", 1], ["work", 2]]);
  }
  assert.deepEqual(await titles(env, "?tag=WORK"), ["mine", "theirs"]);
  assert.deepEqual(await titles(env, `?folder=${folder.id}`), ["mine"]);
});

/** Counts the database and storage calls made through `env`. */
function counting(env) {
  const calls = { d1: 0, r2: 0 };
  const db = env.SHARE_DB;
  const wrap = (s) => ({ ...s, bind: (...v) => wrap(s.bind(...v)), first: (...a) => (calls.d1++, s.first(...a)), all: () => (calls.d1++, s.all()), run: () => (calls.d1++, s.run()) });
  env.SHARE_DB = { ...db, prepare: (sql) => wrap(db.prepare(sql)), batch: (statements) => (calls.d1++, db.batch(statements)) };
  const r2 = env.SHARE;
  env.SHARE = { ...r2, ...Object.fromEntries(["get", "head", "put", "delete"].map((m) => [m, (...a) => (calls.r2++, r2[m](...a))])) };
  return calls;
}

/** `n` pictures of the owner, straight into the database, each with its own stored files. */
function addPictures(env, n, prefix) {
  const db = env.SHARE_DB.sqlite;
  const base = db.prepare("SELECT * FROM publications LIMIT 1").get();
  const insert = db.prepare(`INSERT INTO publications (id, public_id, owner_id, slug, title, format, width, height, bytes, content_hash, master_key,
    recipe, rendition_key, rendition_format, rendition_width, rendition_height, rendition_bytes, rendition_version, sidecar_key, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const ids = [];
  for (let i = 0; i < n; i++) {
    const id = newPublicId();
    ids.push(id);
    const master = `m/${prefix}${i}`;
    env.SHARE.objects.set(master, { bytes: new Uint8Array(1) });
    env.SHARE.objects.set(`x/${prefix}${i}.json`, { bytes: new Uint8Array(1) });
    insert.run(`${prefix}${i}`, id, base.owner_id, `${prefix}-${i}`, `${prefix} ${i}`, base.format, base.width, base.height, base.bytes, `h${prefix}${i}`, master,
      base.recipe, master, base.rendition_format, base.rendition_width, base.rendition_height, base.rendition_bytes, base.rendition_version,
      `x/${prefix}${i}.json`, base.created_at - i - 1, base.expires_at);
  }
  return ids;
}

test("a 500-picture batch and a folder deleted with its pictures make a bounded number of calls", async () => {
  const env = makeShareEnv();
  await publish(env, "first");
  const ids = addPictures(env, 500, "p");
  const folder = await mkdir(env, "Big");
  const calls = counting(env);
  const batch = async (change) => ok(await api(env, "/api/share/exports/batch", { method: "POST", body: { ids, change } }));
  const bounded = async (what, fn, d1, r2 = 0) => {
    calls.d1 = calls.r2 = 0;
    await fn();
    assert.ok(calls.d1 <= d1, `${what}: ${calls.d1} database calls`);
    assert.ok(calls.r2 <= r2, `${what}: ${calls.r2} storage calls`);
  };
  await bounded("move", async () => assert.ok((await batch({ folder_id: folder.id })).results.every((r) => r.ok)), 15);
  await bounded("tag", async () => assert.ok((await batch({ tags: ["Bulk", "Two"] })).results.every((r) => r.ok)), 15);
  assert.equal((await list(env, `?folder=${folder.id}&tag=bulk&limit=1`)).total, 500);
  await bounded("title", async () => assert.ok((await batch({ title: "Renamed" })).results.every((r) => r.ok)), 15);
  assert.equal((await list(env, "?q=Renamed&limit=1")).total, 500);
  await bounded("delete with the folder", async () => ok(await api(env, `/api/share/folders/${folder.id}?with_pictures=1`, { method: "DELETE" }), 204), 12, 2);
  assert.equal((await list(env)).total, 1);
  assert.ok(![...env.SHARE.objects.keys()].some((k) => k.startsWith("m/p") || k.startsWith("x/p")), "every file of theirs is gone");

  const more = addPictures(env, 500, "q");
  await bounded("delete", async () => {
    const res = await ok(await api(env, "/api/share/exports/batch", { method: "POST", body: { ids: more, change: { delete: true } } }));
    assert.ok(res.results.every((r) => r.ok));
  }, 15, 2);
  assert.equal((await list(env)).total, 1);
  assert.equal((await api(env, `/s/${more[499]}`, { key: null })).status, 410);
});
