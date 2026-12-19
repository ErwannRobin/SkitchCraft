// Every public address form since stage 1, with the status it must answer (issue #287, 5.4). Links already shared
// depend on these forms forever (docs/cloud-compatibility.md, section 2 and rule S7): this table is never shortened,
// only added to. A new form is reviewed as permanent and gets its rows here the day it ships.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { runShareJobs } from "../src/share-jobs.js";
import { DEVICE_KEY, OTHER_KEY, fakeEmail, fakeImages, makePng, makeShareEnv, publishRequest } from "../src/share.fakes.js";

const ORIGIN = "https://skitchcraft.example";
const DAY = 24 * 3600_000;

async function call(env, request) {
  const jobs = [];
  const res = await worker.fetch(request, env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return res;
}
const api = (env, path, key, method = "GET", body) =>
  call(env, new Request(`${ORIGIN}${path}`, { method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }));
async function publish(env, bytes, title, key = DEVICE_KEY) {
  const res = await call(env, publishRequest(bytes, { key, meta: { title } }));
  assert.ok(res.status === 201, `publish ${title}: ${res.status}`);
  return res.json();
}
async function signIn(env, key, email) {
  const { request } = await (await api(env, "/api/account/sign-in", key, "POST", { email, device: "macOS", locale: "en" })).json();
  const code = /\b(\d{6})\b/.exec(env.EMAIL.sent.at(-1).text)[1];
  assert.equal((await api(env, `/api/account/sign-in/${request}/code`, key, "POST", { code })).status, 200);
}
const path = (url) => new URL(url).pathname;

/**
 * The service in the state the table needs: `live` (a picture), `renamed` (its title changed: a former slug),
 * `merged` (published by a second device that then signed in to the same account: a former namespace), `deleted`,
 * `expired` (a year without views), and the owner's signed thumbnail of `live`.
 */
async function world() {
  const env = makeShareEnv({ EMAIL: fakeEmail(), IMAGES: fakeImages() });
  const expired = await publish(env, makePng(44, 30), "Old screenshot");
  env.advance(366 * DAY);
  await runShareJobs(env, env.NOW());
  const live = await publish(env, makePng(40, 30), "Release notes");
  const renamed = await publish(env, makePng(41, 30), "First name");
  const afterRename = await (await api(env, `/api/share/exports/${renamed.id}`, DEVICE_KEY, "PATCH", { title: "Second name" })).json();
  const deleted = await publish(env, makePng(42, 30), "Deleted one");
  assert.equal((await api(env, `/api/share/exports/${deleted.id}`, DEVICE_KEY, "DELETE")).status, 204);
  const merged = await publish(env, makePng(43, 30), "From the laptop", OTHER_KEY);
  await signIn(env, DEVICE_KEY, "ada@example.com");
  await signIn(env, OTHER_KEY, "ada@example.com");
  const list = (await (await api(env, "/api/share/exports", DEVICE_KEY)).json()).exports;
  const mergedNow = list.find((p) => p.id === merged.id);
  const liveNow = list.find((p) => p.id === live.id);
  assert.notEqual(path(mergedNow.url), path(merged.url), "the merged picture moved to the account's namespace");
  return { env, live: liveNow, renamed, afterRename, deleted, merged, mergedNow, expired };
}

const page = (p) => path(p.url); // /@<namespace>/<slug>
const ns = (p) => page(p).split("/")[1]; // @<namespace>
const id = (p) => `/s/${p.id}`;
const enc = encodeURIComponent;

/**
 * The table: an address (built from the world), the method, the status, and where a redirect goes. Kept forever.
 * Forms: /s/<id>, /s/<id>.<ext>, /s/<id>/raw, /@<namespace>, /@<namespace>/<slug>, /@<namespace>/<slug>.<ext>,
 * /@<namespace>/<slug>/raw, a former slug, a former namespace, /api/share/oembed?url=…, /api/share/thumb/<id>?e=&s=,
 * /s/<id>.webp?w=640|1280|1920 and /s/<id>.jpg?w=1200 (smaller copies, package 2).
 */
const TABLE = [
  // A live picture: every form.
  { form: "/s/<id>", address: (w) => id(w.live), status: 200, type: /^text\/html/ },
  { form: "/s/<id>", method: "HEAD", address: (w) => id(w.live), status: 200 },
  { form: "/s/<id>.<ext>", address: (w) => `${id(w.live)}.png`, status: 200, type: /^image\/png/ },
  { form: "/s/<id>.<ext> (another known extension)", address: (w) => `${id(w.live)}.jpg`, status: 302, location: (w) => `${id(w.live)}.png` },
  { form: "/s/<id>.<ext> (an unknown extension)", address: (w) => `${id(w.live)}.gif`, status: 404 },
  { form: "/s/<id>/raw", address: (w) => `${id(w.live)}/raw`, status: 302, location: (w) => `${id(w.live)}.png` },
  { form: "/@<namespace>/<slug>", address: (w) => page(w.live), status: 200, type: /^text\/html/ },
  { form: "/@<namespace>/<slug>.<ext>", address: (w) => `${page(w.live)}.png`, status: 200, type: /^image\/png/ },
  { form: "/@<namespace>/<slug>/raw", address: (w) => `${page(w.live)}/raw`, status: 302, location: (w) => `${page(w.live)}.png` },
  { form: "/@<namespace>", address: (w) => `/${ns(w.live)}`, status: 200, type: /^text\/html/ },
  { form: "/@<namespace>/ (trailing slash)", address: (w) => `/${ns(w.live)}/`, status: 200 },
  // A former slug (the title changed) redirects to the current address, for each form.
  { form: "former slug", address: (w) => page(w.renamed), status: 301, location: (w) => page(w.afterRename) },
  { form: "former slug .<ext>", address: (w) => `${page(w.renamed)}.png`, status: 301, location: (w) => `${page(w.afterRename)}.png` },
  { form: "former slug /raw", address: (w) => `${page(w.renamed)}/raw`, status: 301, location: (w) => `${page(w.afterRename)}/raw` },
  { form: "/s/<id> after a rename", address: (w) => id(w.renamed), status: 200 },
  // A former namespace (a device merged into an account) redirects too.
  { form: "former namespace", address: (w) => page(w.merged), status: 301, location: (w) => page(w.mergedNow) },
  { form: "former namespace .<ext>", address: (w) => `${page(w.merged)}.png`, status: 301, location: (w) => `${page(w.mergedNow)}.png` },
  { form: "former namespace profile", address: (w) => `/${ns(w.merged)}`, status: 301, location: (w) => `/${ns(w.mergedNow)}` },
  { form: "/s/<id> after a merge", address: (w) => id(w.merged), status: 200 },
  // Deleted by its owner: 410 everywhere.
  { form: "deleted /s/<id>", address: (w) => id(w.deleted), status: 410 },
  { form: "deleted /s/<id>.<ext>", address: (w) => `${id(w.deleted)}.png`, status: 410 },
  { form: "deleted /s/<id>/raw", address: (w) => `${id(w.deleted)}/raw`, status: 410 },
  { form: "deleted /@<namespace>/<slug>", address: (w) => page(w.deleted), status: 410 },
  { form: "deleted /@<namespace>/<slug>.<ext>", address: (w) => `${page(w.deleted)}.png`, status: 410 },
  // Expired after a year without views: 410 too.
  { form: "expired /s/<id>", address: (w) => id(w.expired), status: 410 },
  { form: "expired /s/<id>.<ext>", address: (w) => `${id(w.expired)}.png`, status: 410 },
  { form: "expired /@<namespace>/<slug>", address: (w) => page(w.expired), status: 410 },
  // Never existed.
  { form: "unknown /s/<id>", address: () => "/s/Ab3dEf7hJk", status: 404 },
  { form: "unknown /s/<id>.<ext>", address: () => "/s/Ab3dEf7hJk.png", status: 404 },
  { form: "malformed /s/<id>", address: () => "/s/not-an-id", status: 404 },
  { form: "unknown /@<namespace>/<slug>", address: (w) => `/${ns(w.live)}/no-such-slug`, status: 404 },
  // Not GET or HEAD.
  { form: "POST /s/<id>", method: "POST", address: (w) => id(w.live), status: 405 },
  // oEmbed for unfurls.
  { form: "oEmbed of /@<namespace>/<slug>", address: (w) => `/api/share/oembed?url=${enc(w.live.url)}`, status: 200, type: /^application\/json/ },
  { form: "oEmbed of /s/<id>", address: (w) => `/api/share/oembed?url=${enc(`${ORIGIN}${id(w.live)}`)}`, status: 200 },
  { form: "oEmbed of a deleted picture", address: (w) => `/api/share/oembed?url=${enc(w.deleted.url)}`, status: 404 },
  { form: "oEmbed of another site", address: () => `/api/share/oembed?url=${enc("https://example.com/s/Ab3dEf7hJk")}`, status: 404 },
  { form: "oEmbed without a url", address: () => "/api/share/oembed", status: 400 },
  // The owner's signed thumbnail (no key; not a view).
  { form: "thumb", address: (w) => path(w.live.thumb_url) + new URL(w.live.thumb_url).search, status: 200, type: /^image\/(png|webp)/ },
  { form: "thumb HEAD", method: "HEAD", address: (w) => path(w.live.thumb_url) + new URL(w.live.thumb_url).search, status: 200 },
  { form: "thumb with a wrong signature", address: (w) => `${path(w.live.thumb_url)}?e=${new URL(w.live.thumb_url).searchParams.get("e")}&s=${"A".repeat(32)}`, status: 404 },
  // Smaller copies (issue #287, package 2): the page's srcset and the link preview. Never views.
  { form: "/s/<id>.webp?w=640", address: (w) => `${id(w.live)}.webp?w=640`, status: 200, type: /^image\/webp/ },
  { form: "/s/<id>.webp?w=1280", address: (w) => `${id(w.live)}.webp?w=1280`, status: 200, type: /^image\/webp/ },
  { form: "/s/<id>.webp?w=1920", address: (w) => `${id(w.live)}.webp?w=1920`, status: 200, type: /^image\/webp/ },
  { form: "/s/<id>.jpg?w=1200", address: (w) => `${id(w.live)}.jpg?w=1200`, status: 200, type: /^image\/jpeg/ },
  { form: "/s/<id>.jpg?w=1200 HEAD", method: "HEAD", address: (w) => `${id(w.live)}.jpg?w=1200`, status: 200 },
  { form: "/s/<id>.webp?w=<another width> (as before: the raw file)", address: (w) => `${id(w.live)}.webp?w=500`, status: 302, location: (w) => `${id(w.live)}.png` },
  { form: "/s/<id>.<ext>?w= (the raw file keeps its bytes)", address: (w) => `${id(w.live)}.png?w=640`, status: 200, type: /^image\/png/ },
  { form: "/@<namespace>/<slug>.webp?w=640 (no smaller copy on the slug form)", address: (w) => `${page(w.live)}.webp?w=640`, status: 302, location: (w) => `${page(w.live)}.png` },
  { form: "deleted /s/<id>.webp?w=640", address: (w) => `${id(w.deleted)}.webp?w=640`, status: 410 },
  { form: "expired /s/<id>.jpg?w=1200", address: (w) => `${id(w.expired)}.jpg?w=1200`, status: 410 },
  { form: "unknown /s/<id>.jpg?w=1200", address: () => "/s/Ab3dEf7hJk.jpg?w=1200", status: 404 },
  { form: "thumb of a deleted picture", address: (w) => path(w.deleted.thumb_url) + new URL(w.deleted.thumb_url).search, status: 404 },
];

test("every public address form answers its status, forever", async () => {
  const w = await world();
  const failures = [];
  for (const row of TABLE) {
    const address = row.address(w);
    const res = await call(w.env, new Request(`${ORIGIN}${address}`, { method: row.method ?? "GET", redirect: "manual" }));
    const where = `${row.method ?? "GET"} ${address} (${row.form})`;
    if (res.status !== row.status) failures.push(`${where}: ${res.status}, expected ${row.status}`);
    if (row.location) {
      const location = res.headers.get("Location") ?? "";
      if (path(new URL(location, ORIGIN).href) !== row.location(w)) failures.push(`${where}: goes to ${location}, expected ${row.location(w)}`);
    }
    if (row.type && !row.type.test(res.headers.get("Content-Type") ?? "")) failures.push(`${where}: Content-Type ${res.headers.get("Content-Type")}`);
  }
  assert.deepEqual(failures, []);
});

test("the table covers every public form of docs/cloud-compatibility.md", () => {
  const forms = TABLE.map((r) => r.form).join("\n");
  for (const form of ["/s/<id>", "/s/<id>.<ext>", "/s/<id>/raw", "/@<namespace>/<slug>", "/@<namespace>/<slug>.<ext>", "/@<namespace>/<slug>/raw", "/@<namespace>", "former slug", "former namespace", "deleted", "expired", "oEmbed", "thumb", ".webp?w=", ".jpg?w=1200"]) {
    assert.ok(forms.includes(form), form);
  }
});
