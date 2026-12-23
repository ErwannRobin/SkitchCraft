// The web library's explorer (issue #287 §3.6): its JSON under /library/api/* (session cookie, Origin check, the
// owner's pictures only, paging, bulk bounds), the page without script (folders, tags, "Expiring soon", the account
// page with the storage breakdown and the devices) and the texts the script gets in the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "./worker.js";
import { DEVICE_KEY, OTHER_KEY, fakeEmail, makePng, makeShareEnv, publishRequest } from "./share.fakes.js";
import { PAGE_TEXTS, SCRIPT_TEXTS } from "../public/library-texts.js";
import { LANGUAGES } from "../public/locales/index.js";
import { allKeys } from "../scripts/i18n.mjs";

const ORIGIN = "https://skitchcraft.example";
const DAY = 24 * 3600_000;

async function call(env, request) {
  const jobs = [];
  const res = await worker.fetch(request, env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return res;
}
const api = (env, path, { key = DEVICE_KEY, method = "GET", body } = {}) =>
  call(env, new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "CF-Connecting-IP": "198.51.100.7", ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }));
/** A call of the explorer: the session cookie, and the page's Origin on changes (unless `origin` says otherwise). */
const lib = (env, path, { cookie, method = "GET", body, origin = method === "GET" ? null : ORIGIN, lang = "en" } = {}) =>
  call(env, new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      "CF-Connecting-IP": "198.51.100.7", "Accept-Language": lang, ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  }));
const form = (env, path, data, { cookie, origin = ORIGIN } = {}) =>
  call(env, new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "CF-Connecting-IP": "198.51.100.7", "Content-Type": "application/x-www-form-urlencoded", ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}) },
    body: new URLSearchParams(data).toString(),
    redirect: "manual",
  }));
async function publish(env, title, key = DEVICE_KEY, bytes = makePng(40, 30)) {
  const res = await call(env, publishRequest(bytes, { key, meta: { title, app_version: "1.0.0" } }));
  assert.ok(res.status === 201 || res.status === 200, String(res.status));
  return res.json();
}
async function cookieFor(env, key = DEVICE_KEY) {
  const { url } = await (await api(env, "/api/account/web-link", { key, method: "POST" })).json();
  const opened = await call(env, new Request(url, { redirect: "manual" }));
  return /^(__Host-sc_library=[^;]*)/.exec(opened.headers.get("Set-Cookie"))[1];
}
const pageData = (html) => JSON.parse(/<script type="application\/json" id="lib-data">([^<]*)<\/script>/.exec(html)[1]);

test("library API: the session cookie is needed, and changes need a page of this site", async () => {
  const env = makeShareEnv();
  const mine = await publish(env, "Mine");
  const cookie = await cookieFor(env);
  for (const path of ["/library/api/pictures", "/library/api/folders", "/library/api/tags", "/library/api/account"]) {
    const res = await lib(env, path);
    assert.equal(res.status, 401, path);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal((await lib(env, path, { cookie })).status, 200, path);
  }
  // A bearer key is not a session: the app's key opens nothing here.
  assert.equal((await api(env, "/library/api/pictures")).status, 401);
  // Changes from another site, or with no proof of origin, are refused before anything is read.
  const change = { ids: [mine.id], change: { delete: true } };
  assert.equal((await lib(env, "/library/api/pictures/batch", { cookie, method: "POST", body: change, origin: "https://evil.example" })).status, 403);
  assert.equal((await lib(env, "/library/api/pictures/batch", { cookie, method: "POST", body: change, origin: "null" })).status, 403);
  assert.equal((await lib(env, `/library/api/pictures/${mine.id}`, { cookie, method: "PATCH", body: { title: "x" }, origin: "https://evil.example" })).status, 403);
  assert.equal((await lib(env, "/library/api/folders", { cookie, method: "POST", body: { name: "x" }, origin: "https://evil.example" })).status, 403);
  assert.equal((await lib(env, `/library/api/pictures/${mine.id}/document`, { cookie, method: "DELETE", origin: "https://evil.example" })).status, 403);
  assert.equal((await (await api(env, "/api/share/exports")).json()).exports[0].status, "active");
  // Without a session, a change is refused too.
  assert.equal((await lib(env, "/library/api/pictures/batch", { method: "POST", body: change })).status, 401);
  assert.equal((await lib(env, "/library/api/nothing", { cookie })).status, 404);
  assert.equal((await lib(env, "/library/api/pictures", { cookie, method: "POST", body: {} })).status, 405);
});

test("library API: pictures by page, searched, sorted and filtered as the app's list", async () => {
  const env = makeShareEnv();
  for (let i = 0; i < 5; i++) {
    await publish(env, `Picture ${i}`, DEVICE_KEY, makePng(10 + i, 10));
    env.advance(1000);
  }
  await publish(env, "Theirs", OTHER_KEY);
  const cookie = await cookieFor(env);
  const first = await (await lib(env, "/library/api/pictures?limit=2", { cookie })).json();
  assert.equal(first.total, 5, "the other owner's picture is not listed");
  assert.deepEqual(first.pictures.map((p) => p.title), ["Picture 4", "Picture 3"]);
  assert.ok(first.next_cursor);
  assert.ok(first.pictures[0].thumb_url.includes("/api/share/thumb/"));
  assert.match(first.pictures[0].open_url, /^skitchcraft:\/\/cloud\/open\?id=/);
  const next = await (await lib(env, `/library/api/pictures?limit=2&cursor=${encodeURIComponent(first.next_cursor)}`, { cookie })).json();
  assert.deepEqual(next.pictures.map((p) => p.title), ["Picture 2", "Picture 1"]);
  const oldest = await (await lib(env, "/library/api/pictures?sort=oldest&limit=1", { cookie })).json();
  assert.equal(oldest.pictures[0].title, "Picture 0");
  const found = await (await lib(env, "/library/api/pictures?q=picture%203", { cookie })).json();
  assert.deepEqual(found.pictures.map((p) => p.title), ["Picture 3"]);
  assert.equal((await lib(env, "/library/api/pictures?sort=nope", { cookie })).status, 400);
  assert.equal((await lib(env, "/library/api/pictures?cursor=garbage", { cookie })).status, 400);
});

test("library API: rename, move, tag and delete act on the owner's pictures only, through the service's rules", async () => {
  const env = makeShareEnv();
  const a = await publish(env, "Alpha");
  const b = await publish(env, "Beta", DEVICE_KEY, makePng(20, 20));
  const theirs = await publish(env, "Theirs", OTHER_KEY);
  const cookie = await cookieFor(env);

  // Rename: the slug follows the title (as PATCH /api/share/exports/<id>).
  const renamed = await lib(env, `/library/api/pictures/${a.id}`, { cookie, method: "PATCH", body: { title: "  Gamma\nray " } });
  assert.equal(renamed.status, 200);
  const after = await renamed.json();
  assert.equal(after.title, "Gamma ray");
  assert.notEqual(after.url, a.url);
  assert.equal((await lib(env, `/library/api/pictures/${theirs.id}`, { cookie, method: "PATCH", body: { title: "Mine now" } })).status, 404);
  assert.equal((await lib(env, `/library/api/pictures/${a.id}`, { cookie, method: "PATCH", body: "{" })).status, 400);

  // Folders and tags.
  const folder = await (await lib(env, "/library/api/folders", { cookie, method: "POST", body: { name: "Work" } })).json();
  assert.ok(folder.id);
  const moved = await (await lib(env, "/library/api/pictures/batch", { cookie, method: "POST", body: { ids: [a.id, b.id, theirs.id], change: { folder_id: folder.id, tags: ["bug"] } } })).json();
  assert.deepEqual(moved.results.map((r) => r.ok), [true, true, false], "another owner's picture is not found");
  const inFolder = await (await lib(env, `/library/api/pictures?folder=${folder.id}`, { cookie })).json();
  assert.equal(inFolder.total, 2);
  assert.deepEqual(inFolder.pictures[0].tags, ["bug"]);
  const tags = await (await lib(env, "/library/api/tags", { cookie })).json();
  assert.deepEqual(tags.tags.map((x) => [x.name, x.count]), [["bug", 2]]);
  const tagged = await (await lib(env, "/library/api/pictures?tag=bug", { cookie })).json();
  assert.equal(tagged.total, 2);
  const folders = await (await lib(env, "/library/api/folders", { cookie })).json();
  assert.deepEqual(folders.folders.map((f) => [f.name, f.count]), [["Work", 2]]);
  assert.equal((await (await api(env, "/api/share/exports", { key: OTHER_KEY })).json()).exports[0].folder_id, null);

  // Delete (the explorer's Undo waits, then sends the batch).
  const deleted = await (await lib(env, "/library/api/pictures/batch", { cookie, method: "POST", body: { ids: [b.id, theirs.id], change: { delete: true } } })).json();
  assert.deepEqual(deleted.results.map((r) => r.ok), [true, false]);
  assert.equal((await call(env, new Request(`${ORIGIN}/s/${b.id}`))).status, 410);
  assert.equal((await call(env, new Request(`${ORIGIN}/s/${theirs.id}`))).status, 200);
  const account = await (await lib(env, "/library/api/account", { cookie })).json();
  assert.equal(account.storage.count, 1);
  assert.equal(account.plan, "free");
});

test("library API: a batch is bounded by the configuration's batch_max", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: JSON.stringify({ batchMax: 3 }) });
  const a = await publish(env, "Alpha");
  const cookie = await cookieFor(env);
  const ids = (n) => Array.from({ length: n }, () => a.id);
  assert.equal((await lib(env, "/library/api/pictures/batch", { cookie, method: "POST", body: { ids: ids(3), change: { tags: ["x"] } } })).status, 200);
  const over = await lib(env, "/library/api/pictures/batch", { cookie, method: "POST", body: { ids: ids(4), change: { tags: ["x"] } } });
  assert.equal(over.status, 413);
  assert.equal((await over.json()).error, "too_large");
  assert.equal((await lib(env, "/library/api/pictures/batch", { cookie, method: "POST", body: { ids: "nope", change: {} } })).status, 400);
  // The page gives the script the same bound.
  const html = await (await lib(env, "/library", { cookie })).text();
  assert.equal(pageData(html).limits.batch_max, 3);
});

test("library API: the editable copy alone can be deleted; the picture and its link stay", async () => {
  const env = makeShareEnv();
  const a = await publish(env, "Alpha");
  const doc = new TextEncoder().encode("PK\x03\x04" + "\0".repeat(22) + "\x08\0\0\0mimetypeimage/openrasterxxxxPK\x01\x02 skitchcraft/document.json PK\x05\x06");
  const put = await call(env, new Request(`${ORIGIN}/api/share/exports/${a.id}/document`, { method: "PUT", headers: { Authorization: `Bearer ${DEVICE_KEY}`, "Content-Length": String(doc.length), "Content-Type": "application/x-skitchcraft" }, body: doc, duplex: "half" }));
  assert.equal(put.status, 200);
  const cookie = await cookieFor(env);
  {
    assert.equal((await lib(env, `/library/api/pictures/${a.id}/document`, { cookie, method: "DELETE" })).status, 204);
    const [p] = (await (await lib(env, "/library/api/pictures", { cookie })).json()).pictures;
    assert.equal(p.editable, false);
    assert.equal(p.status, "active");
  }
  assert.equal((await lib(env, "/library/api/pictures/nope!/document", { cookie, method: "DELETE" })).status, 404);
});

test("the library without script: folders, tags and Expiring soon are links; the forms move and delete", async () => {
  const env = makeShareEnv();
  const a = await publish(env, "Alpha");
  const b = await publish(env, "Beta", DEVICE_KEY, makePng(20, 20));
  const cookie = await cookieFor(env);
  const folder = await (await lib(env, "/library/api/folders", { cookie, method: "POST", body: { name: "Work <b>" } })).json();
  await lib(env, "/library/api/pictures/batch", { cookie, method: "POST", body: { ids: [b.id], change: { tags: ["ui"] } } });

  const html = await (await lib(env, "/library", { cookie })).text();
  assert.ok(html.includes(`href="/library?folder=${folder.id}"`));
  assert.ok(html.includes("Work &lt;b&gt;") && !html.includes("Work <b>"));
  assert.ok(html.includes('href="/library?tag=ui"'));
  assert.ok(html.includes('href="/library?scope=expiring"'), "Free: Expiring soon");
  assert.ok(html.includes('href="/library/account"'));
  assert.ok(html.includes(`href="${a.open_url ?? `skitchcraft://cloud/open?id=${a.id}`}"`), "Open in SkitchCraft without script");
  assert.ok(!/<script(?![^>]*(?:src=|type="application\/json"))/.test(html), "no inline script");
  assert.ok(!/ style="/.test(html), "no style attribute (the page's policy)");

  // Move without script.
  const moved = await form(env, "/library/action", { do: "move", id: a.id, folder: folder.id }, { cookie });
  assert.equal(moved.headers.get("Location"), "/library?done=moved");
  const inside = await (await lib(env, `/library?folder=${folder.id}`, { cookie })).text();
  assert.ok(inside.includes("Alpha") && !inside.includes(">Beta<"));
  assert.equal(pageData(inside).query.folder, folder.id);
  const tagged = await (await lib(env, "/library?tag=ui", { cookie })).text();
  assert.ok(tagged.includes("Beta") && !tagged.includes(`id="p-${a.id}"`));

  // Expiring soon: none now, then the one close to its expiry (Free).
  assert.ok(!(await (await lib(env, "/library?scope=expiring", { cookie })).text()).includes(`id="p-${a.id}"`));
  env.SHARE_DB.sqlite.prepare("UPDATE publications SET expires_at = ? WHERE public_id = ?").run(env.NOW() + 5 * DAY, a.id);
  const soon = await (await lib(env, "/library?scope=expiring", { cookie })).text();
  assert.ok(soon.includes(`id="p-${a.id}"`) && !soon.includes(`id="p-${b.id}"`));
  const soonApi = await (await lib(env, "/library/api/pictures?scope=expiring", { cookie })).json();
  assert.deepEqual(soonApi.pictures.map((p) => p.id), [a.id]);

  // Paging without script: a "More pictures" link with the cursor.
  const many = makeShareEnv({ SHARE_LIMITS: JSON.stringify({ listMax: 1 }) });
  await publish(many, "One");
  await publish(many, "Two", DEVICE_KEY, makePng(21, 20));
  const c2 = await cookieFor(many);
  const pageOne = await (await lib(many, "/library", { cookie: c2 })).text();
  const more = /href="(\/library\?cursor=[^"]+)"/.exec(pageOne);
  assert.ok(more, "a link to the next page");
  const pageTwo = await (await lib(many, more[1].replace(/&amp;/g, "&"), { cookie: c2 })).text();
  const titles = (html) => (html.match(/lib-title">([^<]*)/g) ?? []).map((m) => m.slice(11));
  assert.equal(titles(pageOne).length, 1);
  assert.deepEqual([...titles(pageOne), ...titles(pageTwo)].sort(), ["One", "Two"]);
});

test("the account page: storage apart (pictures, editable copies), largest first, plan, devices, mails", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail() });
  const a = await publish(env, "Big one", DEVICE_KEY, makePng(60, 60));
  await publish(env, "Small one", DEVICE_KEY, makePng(5, 5));
  // Make the device an account (the app's sign-in).
  const asked = await call(env, new Request(`${ORIGIN}/api/account/sign-in`, { method: "POST", headers: { Authorization: `Bearer ${DEVICE_KEY}`, "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.7" }, body: JSON.stringify({ email: "ada@example.com", device: "macOS" }) }));
  const { request } = await asked.json();
  const token = /t=([A-Za-z0-9_-]{43})/.exec(env.EMAIL.sent.at(-1).text)[1];
  await call(env, new Request(`${ORIGIN}/account/confirm`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/x-www-form-urlencoded" }, body: `t=${token}` }));
  await api(env, `/api/account/sign-in/${request}`);
  const cookie = await cookieFor(env);

  assert.equal((await lib(env, "/library/account")).status, 303, "signed out: to the sign-in");
  const res = await lib(env, "/library/account", { cookie });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const html = await res.text();
  for (const text of ["Storage and account", "Pictures", "Editable copies", "Free space", "Largest first", "Devices", "E-mail preferences", "ada@example.com", 'href="/library/delete-account"']) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(html.indexOf("Big one") < html.indexOf("Small one"), "largest first");
  assert.match(html, /role="meter"/);
  assert.ok(!/ style="/.test(html), "no style attribute");

  // Sign a device out from the web: its key answers key_revoked from now on.
  const id = /name="do" value="sign-out-device"><input type="hidden" name="id" value="([0-9a-f]{16})"/.exec(html)[1];
  assert.equal((await form(env, "/library/action", { do: "sign-out-device", id, back: "/library/account" }, { cookie, origin: "https://evil.example" })).status, 403);
  const out = await form(env, "/library/action", { do: "sign-out-device", id, back: "/library/account" }, { cookie });
  assert.equal(out.headers.get("Location"), "/library/account?done=device");
  const revoked = await api(env, "/api/share/exports");
  assert.equal(revoked.status, 401);
  assert.equal((await revoked.json()).error, "key_revoked");
  // The pictures stay with the account.
  assert.ok((await (await lib(env, "/library", { cookie })).text()).includes("Big one"));

  // Delete a picture from the storage list (back to the account page).
  const del = await form(env, "/library/action", { do: "delete", id: a.id, back: "/library/account" }, { cookie });
  assert.equal(del.headers.get("Location"), "/library/account?done=deleted");
  assert.equal((await call(env, new Request(`${ORIGIN}/s/${a.id}`))).status, 410);
  // A `back` elsewhere is not followed.
  const elsewhere = await form(env, "/library/action", { do: "delete-copy", id: a.id, back: "https://evil.example/" }, { cookie });
  assert.equal(elsewhere.headers.get("Location"), "/library?done=copy");
});

test("the library's texts: every text of the script is sent in the page, and every language has them", async () => {
  const env = makeShareEnv();
  await publish(env, "Alpha");
  const cookie = await cookieFor(env);
  const src = readFileSync(new URL("../public/library.js", import.meta.url), "utf8");
  const used = new Set([...src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1].replace(/\\(.)/g, "$1")));
  for (const s of used) assert.ok(SCRIPT_TEXTS.includes(s), `not in SCRIPT_TEXTS: ${s}`);
  const keys = new Set(await allKeys());
  for (const s of [...SCRIPT_TEXTS, ...PAGE_TEXTS]) assert.ok(keys.has(s), `not a key: ${s}`);
  for (const { code } of LANGUAGES) {
    const html = await (await lib(env, "/library", { cookie, lang: code })).text();
    const data = pageData(html);
    assert.deepEqual(Object.keys(data.strings).sort(), [...new Set(SCRIPT_TEXTS)].sort(), code);
    assert.equal(data.lang, code);
    if (code !== "en") assert.notEqual(data.strings["Open in SkitchCraft"], undefined);
    assert.match(html, new RegExp(`<html lang="${code}"`));
  }
  const ar = await (await lib(env, "/library", { cookie, lang: "ar" })).text();
  assert.match(ar, /<html lang="ar" dir="rtl">/);
  // No figure inside a text: counts and sizes are placeholders filled with Intl.
  // (The legal delay of the backups is written in the legal texts: decision 146.)
  const legal = new Set(["Links stop working at once. Copies in our backups are erased within 30 days.", "Your account is deleted. Copies in our backups are erased within 30 days."]);
  for (const s of [...SCRIPT_TEXTS, ...PAGE_TEXTS]) if (!legal.has(s)) assert.ok(!/\d/.test(s.replace(/\{\w+\}/g, "")), `a figure in "${s}"`);
});
