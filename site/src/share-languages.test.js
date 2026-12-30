// SkitchCraft Cloud, issue #258: one version of a shared picture per language. The page shows the visitor's, the lists
// show one picture, and the versions live and end with the main one.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { DEVICE_KEY, OTHER_KEY, makePng, makeShareEnv, publishRequest } from "./share.fakes.js";
import { runShareJobs } from "./share-jobs.js";

const ORIGIN = "https://skitchcraft.example";
const DAY = 24 * 3600_000;

async function call(env, request) {
  const jobs = [];
  const res = await worker.fetch(request, env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return res;
}
const get = (env, address, lang = "en", headers = {}) => call(env, new Request(new URL(address, ORIGIN), { headers: { "Accept-Language": lang, ...headers }, redirect: "manual" }));
const api = (env, address, method = "GET") => call(env, new Request(`${ORIGIN}${address}`, { method, headers: { Authorization: `Bearer ${DEVICE_KEY}` } }));
async function send(env, bytes, { meta = { title: "Shot" }, id, lang, key } = {}) {
  let request = publishRequest(bytes, { meta, key });
  if (id) request = new Request(`${ORIGIN}/api/share/exports/${id}/languages/${lang}`, { method: "PUT", headers: request.headers, body: await request.arrayBuffer() });
  return call(env, request);
}
const sidecar = (text) => ({ schema_version: 1, width: 40, height: 30, annotations: [{ kind: "text", x: 1, y: 1, width: 10, height: 5, text }] });
/** A picture in English with a French and a German version. */
async function shared(env, language = "en") {
  const main = await (await send(env, makePng(40, 30), { meta: { title: "Shot", language, languages: ["fr", "de"], sidecar: sidecar("Hello") } })).json();
  const fr = await (await send(env, makePng(41, 30), { id: main.id, lang: "fr", meta: { sidecar: sidecar("Bonjour") } })).json();
  const de = await (await send(env, makePng(42, 30), { id: main.id, lang: "de" })).json();
  return { main, fr, de };
}

test("the page shows the version in the visitor's language, else the main one", async () => {
  const env = makeShareEnv();
  const { main, fr } = await shared(env);
  assert.equal(fr.language, "fr");
  assert.equal(fr.url, `${main.url}?lang=fr`);
  const page = async (lang, address = main.url) => (await get(env, address, lang)).text();
  const french = await page("fr-CA,fr;q=0.9");
  assert.ok(french.includes(`<a href="${fr.raw_url}"><img class="sc-picture" src="${fr.raw_url}"`));
  assert.ok(french.includes("Bonjour") && !french.includes("Hello"), "the alternative text is the version's");
  assert.ok(french.includes(`<link rel="canonical" href="${main.url}">`), "one page");
  assert.ok(french.includes('<bdi dir="ltr">41 × 30</bdi>'));
  assert.ok((await page("en", fr.url)).includes(fr.raw_url), "?lang= picks it too");
  for (const lang of ["en", "ja"]) assert.ok((await page(lang)).includes(`src="${main.raw_url}"`), lang);
  assert.match((await get(env, main.url)).headers.get("Vary"), /Accept-Language/);
  const md = await (await get(env, main.url, "fr", { Accept: "text/markdown" })).text();
  assert.ok(md.includes(fr.raw_url));
});

test("a main version in another language falls back to English when there is one", async () => {
  const env = makeShareEnv();
  const main = await (await send(env, makePng(40, 30), { meta: { title: "Shot", language: "fr", languages: ["en"] } })).json();
  const en = await (await send(env, makePng(41, 30), { id: main.id, lang: "en" })).json();
  assert.ok((await (await get(env, main.url, "ja")).text()).includes(en.raw_url));
  assert.ok((await (await get(env, main.url, "fr")).text()).includes(`src="${main.raw_url}"`));
});

test("a version has its own file, and its page is the main one's", async () => {
  const env = makeShareEnv();
  const { main, fr } = await shared(env);
  const raw = await get(env, fr.raw_url);
  assert.equal(raw.status, 200);
  assert.deepEqual(new Uint8Array(await raw.arrayBuffer()), new Uint8Array(makePng(41, 30)));
  assert.equal(raw.headers.get("Link"), `<${main.url}>; rel="canonical"`);
  const page = await get(env, `/s/${fr.id}`);
  assert.equal(page.status, 302);
  assert.equal(page.headers.get("Location"), fr.url);
  const list = await (await api(env, "/api/share/exports")).json();
  assert.equal(list.exports[0].raw_hits, 1, "seen by the owner on the main picture");
});

test("lists and counts show one picture; the storage counts every version", async () => {
  const env = makeShareEnv();
  const { main } = await shared(env);
  const list = await (await api(env, "/api/share/exports")).json();
  assert.equal(list.total, 1);
  assert.deepEqual(list.exports.map((p) => p.id), [main.id]);
  const { storage } = await (await api(env, "/api/account")).json();
  assert.equal(storage.count, 1);
  assert.equal(storage.used, [40, 41, 42].reduce((n, w) => n + makePng(w, 30).length, 0));
});

test("sent again: the same version answers 200, another picture replaces it, a language left out ends", async () => {
  const env = makeShareEnv();
  const { main, fr, de } = await shared(env);
  const again = await send(env, makePng(41, 30), { id: main.id, lang: "fr" });
  assert.equal(again.status, 200);
  assert.equal((await again.json()).id, fr.id);
  const other = await send(env, makePng(43, 30), { id: main.id, lang: "fr" });
  assert.equal(other.status, 201);
  assert.equal((await get(env, fr.raw_url)).status, 410);
  assert.ok((await (await get(env, main.url, "fr")).text()).includes((await other.json()).raw_url));
  // an app that says nothing of languages changes nothing
  await send(env, makePng(40, 30), { meta: { title: "Shot" } });
  assert.equal((await get(env, de.raw_url)).status, 200);
  const less = await send(env, makePng(40, 30), { meta: { title: "Shot", language: "en", languages: ["fr"] } });
  assert.equal((await less.json()).id, main.id);
  assert.equal((await get(env, de.raw_url)).status, 410);
});

test("the versions end with the main one: deleted, or expired", async () => {
  const env = makeShareEnv();
  const { main, fr, de } = await shared(env);
  assert.equal((await api(env, `/api/share/exports/${main.id}`, "DELETE")).status, 204);
  for (const v of [fr, de]) assert.equal((await get(env, v.raw_url)).status, 410);
  assert.equal(env.SHARE_DB && (await env.SHARE_DB.prepare("SELECT COUNT(*) AS n FROM publications WHERE files_dropped = 0").first()).n, 0, "every file is dropped");

  const later = makeShareEnv();
  const s = await shared(later);
  later.advance(300 * DAY);
  await get(later, s.fr.raw_url); // a view of a version keeps the whole picture
  later.advance(200 * DAY);
  await runShareJobs(later, later.NOW(), ORIGIN);
  assert.equal((await get(later, s.de.raw_url)).status, 200);
  later.advance(400 * DAY);
  await runShareJobs(later, later.NOW(), ORIGIN);
  for (const a of [s.main.raw_url, s.fr.raw_url, s.de.raw_url]) assert.equal((await get(later, a)).status, 410);
});

test("what a version may not be: another device's, of a version, the main language, or no language", async () => {
  const env = makeShareEnv();
  const { main, fr } = await shared(env);
  const status = async (o) => (await send(env, makePng(50, 30), o)).status;
  assert.equal(await status({ id: main.id, lang: "it", key: OTHER_KEY }), 404);
  await send(env, makePng(9, 9), { key: OTHER_KEY });
  assert.equal(await status({ id: main.id, lang: "it", key: OTHER_KEY }), 404);
  assert.equal(await status({ id: fr.id, lang: "it" }), 404);
  assert.equal(await status({ id: main.id, lang: "en" }), 400);
  assert.equal(await status({ id: main.id, lang: "xx" }), 400);
  assert.equal((await send(env, makePng(5, 5, { fakeSize: undefined }).subarray(0, 20), { id: main.id, lang: "it" })).status, 422);
});
