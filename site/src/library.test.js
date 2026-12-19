// SkitchCraft Cloud: full sync (the editable document of a share) and the web library (/library).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { DEVICE_KEY, OTHER_KEY, fakeEmail, makePng, makeShareEnv } from "./share.fakes.js";
import { checkDocument } from "./share.js";
import { filterItems } from "./library.js";
import { runShareJobs } from "./share-jobs.js";

const ORIGIN = "https://skitchcraft.example";

async function call(env, request) {
  const jobs = [];
  const res = await worker.fetch(request, env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return res;
}

/** A `.skitchcraft` file's outline: a ZIP whose first entry is OpenRaster's stored `mimetype`, and SkitchCraft's entry. */
function makeDocument(fill = "x", size = 64) {
  const enc = new TextEncoder();
  const name = enc.encode("mimetype");
  const type = enc.encode("image/openraster");
  const head = new Uint8Array(30);
  head.set([0x50, 0x4b, 0x03, 0x04]);
  head[26] = name.length;
  const tail = enc.encode(`${fill.repeat(size)}PK\x01\x02 skitchcraft/document.json PK\x05\x06`);
  const out = new Uint8Array(head.length + name.length + type.length + tail.length);
  out.set(head, 0);
  out.set(name, 30);
  out.set(type, 30 + name.length);
  out.set(tail, 30 + name.length + type.length);
  return out;
}

/** The picture as the app sends it (multipart); `legacyDocument` adds the form part that was removed in 5.3 N. */
function publishRequest(bytes, { key = DEVICE_KEY, title = "Checkout redesign", legacyDocument = null } = {}) {
  const boundary = "skitchcraft-test-boundary";
  const text = (s) => new TextEncoder().encode(s);
  const parts = [
    text(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="picture.png"\r\nContent-Type: image/png\r\n\r\n`), bytes,
    text(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\n\r\n${JSON.stringify({ title, app_version: "1.0.0" })}`),
  ];
  if (legacyDocument) parts.push(text(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="document"; filename="document.skitchcraft"\r\nContent-Type: application/x-skitchcraft\r\n\r\n`), legacyDocument);
  parts.push(text(`\r\n--${boundary}--\r\n`));
  const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (body.set(p, at), at + p.length), 0);
  return new Request(`${ORIGIN}/api/share/exports`, {
    method: "POST",
    headers: { "CF-Connecting-IP": "198.51.100.7", "Content-Type": `multipart/form-data; boundary=${boundary}`, "Content-Length": String(body.length), Authorization: `Bearer ${key}` },
    body,
  });
}

/** PUT of an editable copy: `body` bytes (or a stream), with its length unless `length` is false or a number. */
function putDocument(id, body, { key = DEVICE_KEY, length = true, version } = {}) {
  const headers = { "CF-Connecting-IP": "198.51.100.7", "Content-Type": "application/x-skitchcraft" };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (length !== false) headers["Content-Length"] = String(length === true ? body.length : length);
  if (version !== undefined) headers["X-SkitchCraft-Document-Version"] = version;
  return new Request(`${ORIGIN}/api/share/exports/${id}/document`, { method: "PUT", headers, body, duplex: "half" });
}

/** Shares the picture, then (when given) sends its editable copy apart, as the app does: the last answer. */
async function shareWithCopy(env, bytes, document, options = {}) {
  const res = await call(env, publishRequest(bytes, options));
  if (!document || res.status >= 300) return res;
  const pub = await res.json();
  return call(env, putDocument(pub.id, document, options));
}

const api = (env, path, { key = DEVICE_KEY, method = "GET" } = {}) =>
  call(env, new Request(`${ORIGIN}${path}`, { method, headers: { "CF-Connecting-IP": "198.51.100.7", ...(key ? { Authorization: `Bearer ${key}` } : {}) } }));
const page = (env, path, { cookie, method = "GET", form, origin = ORIGIN, fetchSite } = {}) =>
  call(env, new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      "CF-Connecting-IP": "198.51.100.7", "Accept-Language": "en", ...(cookie ? { Cookie: cookie } : {}),
      ...(form ? { "Content-Type": "application/x-www-form-urlencoded", ...(origin ? { Origin: origin } : {}) } : {}),
      ...(fetchSite ? { "Sec-Fetch-Site": fetchSite } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
    redirect: "manual",
  }));
const cookieOf = (res) => /^(__Host-sc_library=[^;]*)/.exec(res.headers.get("Set-Cookie") ?? "")?.[1] ?? null;

/** The app's link opened in the browser: the session cookie. */
async function openFromApp(env, key = DEVICE_KEY) {
  const made = await api(env, "/api/account/web-link", { key, method: "POST" });
  assert.equal(made.status, 201);
  const { url } = await made.json();
  const opened = await page(env, new URL(url).pathname + new URL(url).search);
  assert.equal(opened.status, 303);
  assert.equal(opened.headers.get("Location"), "/library");
  const set = opened.headers.get("Set-Cookie");
  assert.match(set, /HttpOnly/);
  assert.match(set, /Secure/);
  assert.match(set, /SameSite=Lax/);
  return { cookie: cookieOf(opened), url };
}

test("a document must look like a .skitchcraft file", () => {
  assert.doesNotThrow(() => checkDocument(makeDocument()));
  assert.throws(() => checkDocument(makePng(4, 4)), /bad_document/);
  const notOurs = makeDocument();
  notOurs.set(new TextEncoder().encode("skitchcraft/document.json".replace("skitch", "xxxxxx")), notOurs.length - 34);
  assert.throws(() => checkDocument(notOurs), /bad_document/);
  const zip = makeDocument();
  zip.set(new TextEncoder().encode("image/png......."), 38);
  assert.throws(() => checkDocument(zip), /bad_document/);
});

test("editable copy: sent apart, stored, counted, and only its owner gets it back", async () => {
  const env = makeShareEnv();
  const doc = makeDocument("a", 1000);
  const shared = await call(env, publishRequest(makePng(40, 30)));
  assert.equal(shared.status, 201);
  const first = await shared.json();
  assert.equal(first.editable, false, "the picture comes first, alone");
  const res = await call(env, putDocument(first.id, doc, { version: "2" }));
  assert.equal(res.status, 200);
  const pub = await res.json();
  assert.equal(pub.id, first.id);
  assert.equal(pub.editable, true);
  assert.equal(pub.document_bytes, doc.length);
  assert.equal(pub.document_version, 2);
  const account = await (await api(env, "/api/account")).json();
  assert.equal(account.storage.used, makePng(40, 30).length + doc.length, "the copy counts in the storage");

  const got = await api(env, `/api/share/exports/${pub.id}/document`);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("Content-Type"), "application/x-skitchcraft");
  assert.equal(got.headers.get("Content-Length"), String(doc.length));
  assert.match(got.headers.get("Content-Disposition"), /^attachment; .*Checkout%20redesign\.skitchcraft/);
  assert.match(got.headers.get("Cache-Control"), /no-store/);
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), doc);
  assert.equal((await api(env, `/api/share/exports/${pub.id}/document`, { key: OTHER_KEY })).status, 404, "another device");
  assert.equal((await api(env, `/api/share/exports/${pub.id}/document`, { key: null })).status, 401);
  // No public address serves it.
  for (const p of [`/s/${pub.id}.skitchcraft`, `/s/${pub.id}/document`]) assert.notEqual((await page(env, p)).status, 200, p);

  // Sent again: the same result (idempotent), and a newer copy replaces the former one, which is erased.
  assert.equal((await call(env, putDocument(pub.id, doc, { version: "2" }))).status, 200);
  const newer = makeDocument("b", 500);
  assert.equal((await call(env, putDocument(pub.id, newer))).status, 200);
  assert.deepEqual(new Uint8Array(await (await api(env, `/api/share/exports/${pub.id}/document`)).arrayBuffer()), newer);
  assert.equal([...env.SHARE.objects.keys()].filter((k) => k.startsWith("d/")).length, 1, "one copy stored");
  assert.equal((await (await api(env, "/api/account")).json()).storage.used, makePng(40, 30).length + newer.length);
  const listed = (await (await api(env, "/api/share/exports")).json()).exports[0];
  assert.deepEqual([listed.editable, listed.document_bytes, listed.document_version], [true, newer.length, 1], "no version header: version 1");
  // Shared again as a picture: same link, the copy stays.
  const again = await call(env, publishRequest(makePng(40, 30)));
  assert.equal(again.status, 200);
  assert.equal((await again.json()).editable, true);

  // Deleting the picture drops the copy too.
  assert.equal((await api(env, `/api/share/exports/${pub.id}`, { method: "DELETE" })).status, 204);
  assert.equal([...env.SHARE.objects.keys()].filter((k) => k.startsWith("d/")).length, 0);
  assert.equal((await api(env, `/api/share/exports/${pub.id}/document`)).status, 404);
  assert.equal((await call(env, putDocument(pub.id, doc))).status, 404, "no copy for a deleted picture");
});

test("editable copy: the form's document part is refused with a clear code", async () => {
  const env = makeShareEnv();
  const res = await call(env, publishRequest(makePng(40, 30), { legacyDocument: makeDocument() }));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error, "document_separate");
  assert.match(body.message, /Update SkitchCraft/);
  assert.equal(env.SHARE.objects.size, 0, "nothing stored");
});

test("editable copy: limits are checked on the declared length, before the body is read", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: JSON.stringify({ maxDocumentBytes: 5000 }) });
  const pub = await (await call(env, publishRequest(makePng(40, 30)))).json();
  let pulled = 0;
  const stream = () => new ReadableStream({ pull(c) {
    pulled++;
    c.enqueue(makeDocument("z", 100));
    c.close();
  } }, { highWaterMark: 0 });
  const over = await call(env, putDocument(pub.id, stream(), { length: 5001 }));
  assert.deepEqual([over.status, (await over.json()).error], [413, "too_large"]);
  const none = await call(env, putDocument(pub.id, stream(), { length: false }));
  assert.deepEqual([none.status, (await none.json()).error], [411, "length_required"]);
  assert.equal(pulled, 0, "the body was never read");
  assert.equal((await call(env, putDocument(pub.id, makeDocument(), { version: "abc" }))).status, 400, "a malformed version");
  assert.equal((await call(env, putDocument(pub.id, makeDocument(), { version: "0" }))).status, 400);
  // Owner only: another device, no key.
  assert.equal((await call(env, putDocument(pub.id, makeDocument(), { key: OTHER_KEY }))).status, 404);
  assert.equal((await call(env, putDocument(pub.id, makeDocument(), { key: null }))).status, 401);
  assert.equal([...env.SHARE.objects.keys()].filter((k) => k.startsWith("d/")).length, 0);
});

test("editable copy: a large copy is streamed to storage and checked from its ends only", async () => {
  const env = makeShareEnv();
  const pub = await (await call(env, publishRequest(makePng(40, 30)))).json();
  const doc = makeDocument("q", 8 * 1024 * 1024);
  const chunks = Math.ceil(doc.length / (1024 * 1024));
  let sent = 0;
  const body = new ReadableStream({ pull(c) {
    if (sent >= chunks) return c.close();
    c.enqueue(doc.subarray(sent * 1024 * 1024, (sent + 1) * 1024 * 1024));
    sent++;
  } });
  const before = env.SHARE.reads;
  const res = await call(env, putDocument(pub.id, body, { length: doc.length }));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).document_bytes, doc.length);
  assert.ok(env.SHARE.reads - before < 2 * 1024 * 1024, `the check read ${env.SHARE.reads - before} bytes back`);
});

test("editable copy: a file that is not a .skitchcraft is erased, and the former copy stays", async () => {
  const env = makeShareEnv();
  const pub = await (await call(env, publishRequest(makePng(40, 30)))).json();
  const good = makeDocument("g", 100);
  assert.equal((await call(env, putDocument(pub.id, good))).status, 200);
  const res = await call(env, putDocument(pub.id, makePng(8, 8)));
  assert.deepEqual([res.status, (await res.json()).error], [400, "bad_document"]);
  assert.equal([...env.SHARE.objects.keys()].filter((k) => k.startsWith("d/")).length, 1, "the refused file is erased");
  assert.deepEqual(new Uint8Array(await (await api(env, `/api/share/exports/${pub.id}/document`)).arrayBuffer()), good);
});

test("editable copy: it counts against the plan's storage, checked before streaming", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: JSON.stringify({ freeStorageBytes: 3000 }) });
  const pub = await (await call(env, publishRequest(makePng(40, 30)))).json();
  const res = await call(env, putDocument(pub.id, makeDocument("c", 4000)));
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, "quota_exceeded");
  assert.equal([...env.SHARE.objects.keys()].filter((k) => k.startsWith("d/")).length, 0);
});

test("editable copy: DELETE removes the copy only", async () => {
  const env = makeShareEnv();
  const pub = await (await shareWithCopy(env, makePng(40, 30), makeDocument())).json();
  assert.equal(pub.editable, true);
  assert.equal((await api(env, `/api/share/exports/${pub.id}/document`, { method: "DELETE", key: OTHER_KEY })).status, 404, "owner only");
  assert.equal((await api(env, `/api/share/exports/${pub.id}/document`, { method: "DELETE" })).status, 204);
  assert.equal((await api(env, `/api/share/exports/${pub.id}/document`, { method: "DELETE" })).status, 204, "again: nothing to do");
  assert.equal([...env.SHARE.objects.keys()].filter((k) => k.startsWith("d/")).length, 0);
  const listed = (await (await api(env, "/api/share/exports")).json()).exports[0];
  assert.deepEqual([listed.id, listed.status, listed.editable, listed.document_bytes, listed.document_version], [pub.id, "active", false, 0, null]);
  assert.equal((await api(env, `/api/share/exports/${pub.id}/document`)).status, 404);
  assert.equal((await api(env, `/api/share/exports/${pub.id}/document`, { method: "POST" })).status, 405);
});

test("the web library: the app's one-time link signs the browser in, and the page lists every detail", async () => {
  const env = makeShareEnv();
  assert.equal((await api(env, "/api/account/web-link", { method: "POST" })).status, 404, "nothing shared yet");
  const pub = await (await shareWithCopy(env, makePng(40, 30), makeDocument())).json();
  await shareWithCopy(env, makePng(20, 20), null, { title: "Second <b>picture</b>" });

  const signedOut = await page(env, "/library");
  assert.equal(signedOut.status, 200);
  assert.match(await signedOut.text(), /action="\/library\/sign-in"/);

  const { cookie, url } = await openFromApp(env);
  assert.ok(cookie);
  // The link works once.
  assert.equal((await page(env, new URL(url).pathname + new URL(url).search)).status, 410);

  const lib = await page(env, "/library", { cookie });
  assert.equal(lib.status, 200);
  assert.equal(lib.headers.get("Cache-Control"), "no-store");
  const html = await lib.text();
  assert.ok(html.includes("Checkout redesign"));
  assert.ok(html.includes("Second &lt;b&gt;picture&lt;/b&gt;"), "titles are escaped");
  assert.ok(!html.includes("<b>picture</b>"));
  assert.ok(html.includes(`/library/document/${pub.id}`), "the editable file of the full-sync share");
  assert.equal(html.match(/\/library\/document\//g).length, 1, "only the full-sync share has one");
  assert.ok(html.includes(pub.permanent_url));
  assert.ok(html.includes("Full sync"));
  assert.ok(html.includes('<script type="module" src="/library.js">'));

  const search = await (await page(env, "/library?q=second&sort=oldest", { cookie })).text();
  assert.ok(search.includes("Second"));
  assert.ok(!search.includes("Checkout redesign"));

  const doc = await page(env, `/library/document/${pub.id}`, { cookie });
  assert.equal(doc.status, 200);
  assert.match(doc.headers.get("Content-Disposition"), /^attachment/);
  assert.equal((await page(env, `/library/document/${pub.id}`)).status, 303, "signed out: back to the sign-in");
});

test("the web library: changes need a page of this site, and act on the owner's pictures only", async () => {
  const env = makeShareEnv();
  const mine = await (await shareWithCopy(env, makePng(40, 30), makeDocument())).json();
  const theirs = await (await shareWithCopy(env, makePng(30, 30), null, { key: OTHER_KEY })).json();
  const { cookie } = await openFromApp(env);

  const forged = await page(env, "/library/action", { cookie, method: "POST", form: { do: "delete", id: mine.id }, origin: "https://evil.example" });
  assert.equal(forged.status, 403);
  // `Origin: null` (a strict referrer policy, a sandboxed frame) proves nothing: Sec-Fetch-Site decides.
  for (const fetchSite of [undefined, "cross-site", "same-site"]) {
    assert.equal((await page(env, "/library/action", { cookie, method: "POST", form: { do: "delete", id: mine.id }, origin: "null", fetchSite })).status, 403, String(fetchSite));
  }
  assert.equal((await (await api(env, "/api/share/exports")).json()).exports[0].status, "active");
  // The page's own referrer policy lets the browser send the real Origin on its forms.
  assert.equal((await page(env, "/library", { cookie })).headers.get("Referrer-Policy"), "same-origin");
  const fromPage = await page(env, "/library/action", { cookie, method: "POST", form: { do: "rename", id: mine.id, title: "Checkout redesign" }, origin: "null", fetchSite: "same-origin" });
  assert.equal(fromPage.status, 303);
  assert.equal((await api(env, "/api/share/exports")).status, 200);
  assert.equal((await (await api(env, "/api/share/exports")).json()).exports.length, 1);

  const renamed = await page(env, "/library/action", { cookie, method: "POST", form: { do: "rename", id: mine.id, title: "  New\ntitle  " } });
  assert.equal(renamed.status, 303);
  const [after] = (await (await api(env, "/api/share/exports")).json()).exports;
  assert.equal(after.title, "New title");
  assert.notEqual(after.url, mine.url, "the slug follows the title");
  assert.equal(after.permanent_url, mine.permanent_url, "the permanent address stays");
  const former = await page(env, new URL(mine.url).pathname);
  assert.deepEqual([former.status, former.headers.get("Location")], [301, after.url], "the former address redirects");

  // Another owner's picture: nothing happens.
  await page(env, "/library/action", { cookie, method: "POST", form: { do: "delete", id: theirs.id } });
  assert.equal((await (await api(env, "/api/share/exports", { key: OTHER_KEY })).json()).exports[0].status, "active");

  const deleted = await page(env, "/library/action", { cookie, method: "POST", form: { do: "delete", id: mine.id } });
  assert.equal(deleted.headers.get("Location"), "/library?done=deleted");
  assert.equal((await page(env, `/s/${mine.id}`)).status, 410);
  assert.equal([...env.SHARE.objects.keys()].filter((k) => k.startsWith("d/")).length, 0);

  // Pro needs an account: a device's session is sent back with a note.
  const pro = await page(env, "/library/action", { cookie, method: "POST", form: { do: "checkout-month" } });
  assert.equal(pro.headers.get("Location"), "/library?done=pro");

  const out = await page(env, "/library/action", { cookie, method: "POST", form: { do: "sign-out" } });
  assert.match(out.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.match(await (await page(env, "/library", { cookie })).text(), /action="\/library\/sign-in"/, "the old cookie no longer works");
});

test("the web library: sign-in by e-mail for an account, with a click on the link's page", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail() });
  await shareWithCopy(env, makePng(40, 30), null);
  // Make the device an account (the app's sign-in, D21).
  const asked = await call(env, new Request(`${ORIGIN}/api/account/sign-in`, { method: "POST", headers: { Authorization: `Bearer ${DEVICE_KEY}`, "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.7" }, body: JSON.stringify({ email: "ada@example.com", device: "macOS" }) }));
  const { request } = await asked.json();
  const appToken = /t=([A-Za-z0-9_-]{43})/.exec(env.EMAIL.sent.at(-1).text)[1];
  await call(env, new Request(`${ORIGIN}/account/confirm`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `t=${appToken}` }));
  await api(env, `/api/account/sign-in/${request}`);

  // An address with no account gets a mail with no link; the page says the same thing either way.
  const unknown = await page(env, "/library/sign-in", { method: "POST", form: { email: "nobody@example.com" } });
  const known = await page(env, "/library/sign-in", { method: "POST", form: { email: "Ada@Example.com" } });
  assert.equal(unknown.status, 200);
  assert.equal(known.status, 200);
  assert.equal((await unknown.text()).replace(/nobody@example\.com/g, "X"), (await known.text()).replace(/ada@example\.com/g, "X"));
  const [noLink, mail] = env.EMAIL.sent.slice(-2);
  assert.ok(!/\/library\/confirm/.test(noLink.text));
  assert.ok(!/\/library\/confirm/.test(noLink.html) && mail.html.includes("https://skitchcraft.com/img/icon.png"), "the branded layout");
  const link = /https:\/\/\S+\/library\/confirm\?t=[A-Za-z0-9_-]{43}/.exec(mail.text)[0];
  const token = new URL(link).searchParams.get("t");

  // Opening the link (a mail scanner) signs nobody in; the button's POST does, once.
  const shown = await page(env, `/library/confirm?t=${token}`);
  assert.equal(shown.status, 200);
  assert.equal(shown.headers.get("Set-Cookie"), null);
  const confirmed = await page(env, "/library/confirm", { method: "POST", form: { t: token } });
  assert.equal(confirmed.status, 303);
  const cookie = cookieOf(confirmed);
  const html = await (await page(env, "/library", { cookie })).text();
  assert.ok(html.includes("Signed in as ada@example.com"));
  assert.equal((await page(env, "/library/confirm", { method: "POST", form: { t: token } })).status, 410);
  // A sign-in from another site is refused.
  assert.equal((await page(env, "/library/sign-in", { method: "POST", form: { email: "ada@example.com" }, origin: "https://evil.example" })).status, 403);

  // The daily job forgets the sign-in links (and the addresses typed) after a day, and sessions once they end.
  await page(env, "/library/action", { cookie, method: "POST", form: { do: "sign-out" } });
  env.advance(25 * 3600_000);
  const report = await runShareJobs(env, env.NOW(), ORIGIN);
  assert.equal(report.web_sessions, 1);
  assert.ok(report.web_links >= 2);
  const left = await env.SHARE_DB.prepare("SELECT (SELECT COUNT(*) FROM web_links) AS links, (SELECT COUNT(*) FROM web_sessions) AS sessions").first();
  // Left: the session that the click on the app's sign-in page opened (still valid).
  assert.deepEqual({ ...left }, { links: 0, sessions: 1 });
});

test("the web library follows a device that later signed in to an account", async () => {
  const env = makeShareEnv({ EMAIL: fakeEmail() });
  await shareWithCopy(env, makePng(40, 30), null, { key: OTHER_KEY });
  const { cookie } = await openFromApp(env, OTHER_KEY);
  // The account is made by DEVICE_KEY, then OTHER_KEY signs in to it: its pictures move.
  for (const key of [DEVICE_KEY, OTHER_KEY]) {
    if (key === DEVICE_KEY) await shareWithCopy(env, makePng(20, 20), null, { key, title: "Mine" });
    const asked = await call(env, new Request(`${ORIGIN}/api/account/sign-in`, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.7" }, body: JSON.stringify({ email: "ada@example.com" }) }));
    const { request } = await asked.json();
    const token = /t=([A-Za-z0-9_-]{43})/.exec(env.EMAIL.sent.at(-1).text)[1];
    await call(env, new Request(`${ORIGIN}/account/confirm`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `t=${token}` }));
    await api(env, `/api/account/sign-in/${request}`, { key });
  }
  const html = await (await page(env, "/library", { cookie })).text();
  assert.ok(html.includes("Signed in as ada@example.com"));
  assert.ok(html.includes("Mine") && html.includes("Checkout redesign"));
});

test("the library's search and sort follow the app's", () => {
  const items = [
    { id: "a", title: "Beta", url: "u/a", created_at: "2026-01-02", views: 1, bytes: 10, document_bytes: 0 },
    { id: "b", title: "Alpha", url: "u/b", created_at: "2026-01-01", views: 5, bytes: 5, document_bytes: 50 },
  ];
  assert.deepEqual(filterItems(items, "", "newest").map((x) => x.id), ["a", "b"]);
  assert.deepEqual(filterItems(items, "", "views").map((x) => x.id), ["b", "a"]);
  assert.deepEqual(filterItems(items, "", "size").map((x) => x.id), ["b", "a"]);
  assert.deepEqual(filterItems(items, "", "title").map((x) => x.id), ["b", "a"]);
  assert.deepEqual(filterItems(items, "ALP", "newest").map((x) => x.id), ["b"]);
});

test("Cloudflare runs the Worker first for every library address (static files are served first otherwise)", async () => {
  const { readFile } = await import("node:fs/promises");
  const text = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  const patterns = JSON.parse(text.replace(/^\s*\/\/.*$/gm, "")).assets.run_worker_first;
  // Cloudflare's patterns: `*` matches any run of characters, `/` included.
  const matches = (path) => patterns.some((p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`).test(path));
  for (const path of ["/library", "/library/open", "/library/confirm", "/library/sign-in", "/library/action", "/library/document/abc", "/api/account/web-link"]) {
    assert.ok(matches(path), `${path} must be in assets.run_worker_first`);
  }
  // The library's script is a static file, served as such.
  assert.ok(!matches("/library.js"));
});

test("/account/done: a browser signed in on a paid plan sees that plan, any other one claims nothing", async () => {
  const env = makeShareEnv();
  assert.equal((await call(env, publishRequest(makePng(40, 30)))).status, 201);
  const { cookie } = await openFromApp(env);
  const free = await (await page(env, "/account/done", { cookie })).text();
  assert.ok(free.includes("Thank you") && !free.includes("You are on"), "still on Free: no plan claimed");
  const owner = await env.SHARE_DB.prepare("SELECT owner_id FROM web_sessions").first();
  await env.SHARE_DB.prepare("UPDATE owners SET plan = ? WHERE id = ?").bind("pro", owner.owner_id).run();
  const pro = await (await page(env, "/account/done", { cookie })).text();
  assert.ok(pro.includes("You are on Pro"), "the plan of the session");
  assert.ok(pro.includes("50 GB of storage"), "its storage, from the plan list");
  assert.ok(pro.includes('href="skitchcraft://cloud/account"'), "back to the app");
  const none = await (await page(env, "/account/done")).text();
  assert.ok(!none.includes("You are on"));
});
