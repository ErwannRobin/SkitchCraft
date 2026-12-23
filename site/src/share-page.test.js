// SkitchCraft Cloud, issue #287 package 5: the share page (picture first, actions, "Made with SkitchCraft", the page
// without script), its alternative text, its error pages (404, 410, 429, 503), the report form and the owner bar's
// route (/library/api/pictures/<id>).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { DEVICE_KEY, OTHER_KEY, fakeImages, makePng, makeShareEnv, publishRequest } from "./share.fakes.js";
import { agoText, altText, sizeText, waitText } from "./share-public.js";
import { SCRIPT_TEXTS } from "../public/share-texts.js";

const ORIGIN = "https://skitchcraft.example";
const path = (url) => new URL(url).pathname;

async function call(env, request) {
  const jobs = [];
  const res = await worker.fetch(request, env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return res;
}
const get = (env, address, headers = {}) => call(env, new Request(`${ORIGIN}${address}`, { headers: { "Accept-Language": "en", ...headers }, redirect: "manual" }));
async function publish(env, { bytes = makePng(40, 30), title = "Login button misaligned", sidecar, key = DEVICE_KEY } = {}) {
  const res = await call(env, publishRequest(bytes, { key, meta: { title, ...(sidecar ? { sidecar } : {}) } }));
  assert.equal(res.status, 201);
  return res.json();
}
/** A browser signed in to the web library of `key`'s owner: its cookie. */
async function signIn(env, key = DEVICE_KEY) {
  const made = await call(env, new Request(`${ORIGIN}/api/account/web-link`, { method: "POST", headers: { Authorization: `Bearer ${key}`, "CF-Connecting-IP": "198.51.100.7" } }));
  assert.equal(made.status, 201);
  const { url } = await made.json();
  const opened = await call(env, new Request(url, { redirect: "manual" }));
  return /^(__Host-sc_library=[^;]*)/.exec(opened.headers.get("Set-Cookie"))[1];
}
const ownerApi = (env, id, { cookie, method = "GET", body, origin = ORIGIN } = {}) =>
  call(env, new Request(`${ORIGIN}/library/api/pictures/${id}`, {
    method,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(method !== "GET" && origin ? { Origin: origin } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }));

test("the page without script: the picture links to its file, the texts to select are there, nothing hides them", async () => {
  const env = makeShareEnv();
  const p = await publish(env);
  const res = await get(env, path(p.url));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=60", "cacheable: the owner bar is loaded by script");
  const html = await res.text();
  assert.ok(html.includes(`<a href="${p.raw_url}"><img class="sc-picture" src="${p.raw_url}"`), "the picture, one click from its file");
  assert.match(html, /<h1 class="sp-title" id="sp-title">Login button misaligned<\/h1>/);
  assert.match(html, /<span>Shared 1 minute ago<\/span>/, "when it was shared, through Intl");
  assert.ok(html.includes("<bdi dir=\"ltr\">40 × 30</bdi>"));
  // With script, the actions; without, the links and the texts to select.
  assert.match(html, /<div class="sp-acts" data-acts hidden>/);
  assert.match(html, /<div class="sp-fallback" data-fallback>/);
  assert.ok(html.includes(`<textarea readonly rows="2">[![Login button misaligned](${p.raw_url})](${p.url})</textarea>`));
  assert.ok(html.includes(`<textarea readonly rows="1">curl -fsSLO ${p.raw_url}</textarea>`));
  assert.ok(html.includes(`download="${path(p.url).split("/").pop()}.png"`));
  // "Made with SkitchCraft": the three systems as plain links (the script puts the visitor's first).
  for (const href of ["/download/macos?src=share", "/download/windows?src=share", "/linux?src=share"]) assert.ok(html.includes(`href="${href}"`), href);
  // The report is a footer link to a page of its own.
  assert.ok(html.includes(`<a href="/s/${p.id}/report">Report</a>`));
  assert.ok(!/<form/.test(html), "no form on the page itself");
  // The script's texts are in the page; no inline script runs (the CSP allows only 'self').
  const data = JSON.parse(/<script type="application\/json" id="sp-data">([^<]*)<\/script>/.exec(html)[1]);
  assert.deepEqual(Object.keys(data.strings).sort(), [...new Set(SCRIPT_TEXTS)].sort());
  assert.equal(data.id, p.id);
  assert.ok(!/<script(?![^>]*(?:src=|type="application\/json"))/.test(html));
  assert.match(res.headers.get("Content-Security-Policy"), /script-src 'self'/);
});

test("the page is written in the visitor's language, right to left in Arabic", async () => {
  const env = makeShareEnv();
  const p = await publish(env);
  const fr = await (await get(env, path(p.url), { "Accept-Language": "fr-FR,fr;q=0.9" })).text();
  assert.match(fr, /<html lang="fr">/);
  assert.ok(fr.includes("Copier le lien"));
  assert.ok(fr.includes('href="/fr/privacy"'));
  const data = JSON.parse(/id="sp-data">([^<]*)</.exec(fr)[1]);
  assert.notEqual(data.strings["Copied"], "Copied", "the script's texts are translated too");
  const ar = await (await get(env, path(p.url), { "Accept-Language": "ar" })).text();
  assert.match(ar, /<html lang="ar" dir="rtl">/);
});

test("the alternative text comes from the annotations the picture shows", async () => {
  const env = makeShareEnv();
  const sidecar = {
    schema_version: 1,
    annotations: [
      { kind: "text", x: 5, y: 5, text: "fix this  margin" },
      { kind: "arrow", x: 10, y: 10, width: 10, height: 2 },
      { kind: "arrow", x: 20, y: 10, width: 10, height: 2 },
      { kind: "redaction", x: 2, y: 2, width: 10, height: 4 },
      { kind: "text", x: 9000, y: 9000, text: "off the picture" },
    ],
  };
  const p = await publish(env, { sidecar });
  const html = await (await get(env, path(p.url))).text();
  const alt = "Picture with annotations: note “fix this margin”, arrow, and hidden area";
  assert.ok(html.includes(`alt="${alt}"`), html.match(/alt="[^"]*"/g).join("\n"));
  assert.ok(html.includes(`<meta property="og:image:alt" content="${alt}">`));
  assert.ok(!html.includes("off the picture"), "an annotation outside the picture is not described");

  // Without annotations, the title; without a title either, a plain description.
  const plain = await publish(env, { bytes: makePng(8, 8) });
  assert.ok((await (await get(env, path(plain.url))).text()).includes('alt="Login button misaligned"'));
  const t = (s, v = {}) => Object.entries(v).reduce((o, [k, x]) => o.split(`{${k}}`).join(x), s);
  assert.equal(altText(null, t, "en", "fallback"), "fallback");
  assert.equal(altText({ annotations: [{ kind: "future-thing" }, { kind: "pen" }, { kind: "emoji", text: "🙂" }] }, t, "en", null), "Picture with annotations: annotation, drawing, and emoji");
  const many = { annotations: Array.from({ length: 10 }, (_, i) => ({ kind: "text", text: `n${i}` })) };
  assert.equal((altText(many, t, "en", null).match(/note/g) ?? []).length, 6, "at most six notes");
});

test("figures go through Intl: sizes, waits and times", () => {
  assert.equal(sizeText(500, "en"), "500 byte");
  assert.equal(sizeText(1536 * 1024, "en"), "1.5 MB");
  assert.equal(waitText(30, "en"), "30 seconds");
  assert.equal(waitText(61, "en"), "2 minutes");
  assert.equal(waitText(5 * 3600, "de"), "5 Stunden");
  const DAY = 86400_000;
  assert.equal(agoText(0, 3 * DAY, "en"), "3 days ago");
  assert.equal(agoText(0, DAY + 5, "en"), "yesterday");
  assert.equal(agoText(0, 400 * DAY, "fr"), "l’année dernière");
});

test("the link preview is the 1200 px JPEG rendition when Cloudflare Images is bound", async () => {
  const env = makeShareEnv({ IMAGES: fakeImages() });
  const p = await publish(env, { bytes: makePng(2000, 1000) });
  const html = await (await get(env, path(p.url))).text();
  assert.ok(html.includes(`<meta property="og:image" content="${ORIGIN}/s/${p.id}.jpg?w=1200">`));
  assert.ok(html.includes(`<meta name="twitter:image" content="${ORIGIN}/s/${p.id}.jpg?w=1200">`));
  assert.ok(html.includes('<meta property="og:image:type" content="image/jpeg">'));
});

test("410: deleted, expired or removed, never with the title", async () => {
  const env = makeShareEnv();
  const deleted = await publish(env, { title: "Secret roadmap" });
  await call(env, new Request(`${ORIGIN}/api/share/exports/${deleted.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${DEVICE_KEY}` } }));
  let res = await get(env, path(deleted.url));
  assert.equal(res.status, 410);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=60");
  let html = await res.text();
  assert.ok(html.includes("This picture was deleted"));
  assert.ok(!html.includes("Secret roadmap"), "the title is gone with the picture");
  assert.ok(html.includes('id="made"'), "a smaller Made with SkitchCraft block");
  assert.ok(html.includes('<span class="sp-code">410</span>'));
  // The file address stays a short text answer.
  assert.match((await get(env, path(deleted.raw_url))).headers.get("Content-Type"), /^text\/plain/);

  const expired = await publish(env, { bytes: makePng(5, 5), title: "Old one" });
  env.SHARE_DB.sqlite.prepare("UPDATE publications SET status = 'expired' WHERE public_id = ?").run(expired.id);
  html = await (await get(env, `/s/${expired.id}`)).text();
  assert.ok(html.includes("This link expired"));
  assert.ok(html.includes("Nobody viewed it for 12 months, so the picture was deleted."));
  assert.ok(!html.includes("Old one"));

  const removed = await publish(env, { bytes: makePng(6, 6), title: "Bad one" });
  env.SHARE_DB.sqlite.prepare("UPDATE publications SET status = 'removed' WHERE public_id = ?").run(removed.id);
  res = await get(env, `/s/${removed.id}`, { "Accept-Language": "de" });
  html = await res.text();
  assert.equal(res.status, 410);
  assert.match(html, /<html lang="de">/);
  assert.ok(!html.includes("Bad one"));
  assert.ok(!html.includes("This picture was removed"), "in German");
  assert.ok(html.includes('href="/de/cloud#rules"'), "the rules, in the language");
});

test("404: a designed page with one next step", async () => {
  const env = makeShareEnv();
  for (const address of ["/s/AAAAAAAAAA", "/@u-aaaaaaaaaaaa/nothing", "/s/bad"]) {
    const res = await get(env, address);
    assert.equal(res.status, 404, address);
    const html = await res.text();
    assert.ok(html.includes("There is no picture at this address"), address);
    assert.ok(html.includes("Go to the home page"));
  }
  assert.match((await get(env, "/s/AAAAAAAAAA.png")).headers.get("Content-Type"), /^text\/plain/, "a file address stays text");
});

test("429: the page says how long to wait, is never cached, and counts down with script", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: { publicationDailyHits: 1 } });
  const p = await publish(env);
  assert.equal((await get(env, path(p.url))).status, 200);
  const res = await get(env, path(p.url));
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const wait = Number(res.headers.get("Retry-After"));
  assert.ok(wait > 0 && wait <= 86400);
  const html = await res.text();
  assert.match(html, /<title>Too many requests · SkitchCraft<\/title>/);
  assert.ok(html.includes(`data-wait="${wait}"`));
  assert.match(html, /Try again in \d+ (hours?|minutes?|seconds?)/);
  assert.ok(html.includes(`href="${path(p.url)}"`), "without script, the button is a plain link");
  assert.equal(JSON.parse(/id="sp-data">([^<]*)</.exec(html)[1]).wait, wait);
  // The file keeps its short text answer.
  assert.match((await get(env, path(p.raw_url))).headers.get("Content-Type"), /^text\/plain/);
});

test("503: the page offers Try again when the database does not answer", async () => {
  const env = makeShareEnv();
  const p = await publish(env);
  const down = { ...env, SHARE_DB: { prepare() { throw new Error("D1 down"); } } };
  const res = await get(down, path(p.url));
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const html = await res.text();
  assert.ok(html.includes("SkitchCraft Cloud is unavailable for a moment"));
  assert.ok(html.includes(`href="${path(p.url)}"`));
  assert.equal((await get(down, path(p.raw_url))).status, 503);
});

test("the report form works without script, and is limited per address", async () => {
  const env = makeShareEnv({ SHARE_LIMITS: { reportsIpHour: 1 } });
  const p = await publish(env);
  const form = await get(env, `/s/${p.id}/report`);
  assert.equal(form.status, 200);
  const html = await form.text();
  assert.ok(html.includes(`<form class="sp-report" method="post" action="/s/${p.id}/report">`));
  for (const reason of ["privacy", "illegal", "copyright", "other"]) assert.ok(html.includes(`value="${reason}"`), reason);
  assert.ok(!html.replace('<script src="/share-header.js"></script>', "").includes("<script"), "no script needed beyond the header's");
  const post = (body) => call(env, new Request(`${ORIGIN}/s/${p.id}/report`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "198.51.100.9", "Accept-Language": "en" }, body,
  }));
  const sent = await post("reason=privacy&message=my+address&email=");
  assert.equal(sent.status, 200);
  assert.ok((await sent.text()).includes("Thank you, we got your report"));
  const stored = env.SHARE_DB.sqlite.prepare("SELECT reason, message FROM reports").all();
  assert.deepEqual(stored.map((r) => [r.reason, r.message]), [["privacy", "my address"]]);
  const again = await post("reason=other");
  assert.equal(again.status, 429);
  assert.ok((await again.text()).includes("You sent many reports in a short time. Try again later."));
  // Another method is refused; a gone picture's report page is a 410.
  assert.equal((await call(env, new Request(`${ORIGIN}/s/${p.id}/report`, { method: "PUT" }))).status, 405);
  await call(env, new Request(`${ORIGIN}/api/share/exports/${p.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${DEVICE_KEY}` } }));
  assert.equal((await get(env, `/s/${p.id}/report`)).status, 410);
});

test("the owner bar's route: only the owner's signed-in browser learns anything", async () => {
  const env = makeShareEnv();
  const p = await publish(env);
  const other = await publish(env, { key: OTHER_KEY, title: "Not mine" });
  // A visitor, and another owner's browser: the same plain answer.
  let res = await ownerApi(env, p.id);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await res.json(), { owner: false });
  const cookie = await signIn(env);
  assert.deepEqual(await (await ownerApi(env, other.id, { cookie })).json(), { owner: false });
  assert.deepEqual(await (await ownerApi(env, "AAAAAAAAAA", { cookie })).json(), { owner: false });
  assert.deepEqual(await (await ownerApi(env, "bad", { cookie })).json(), { owner: false });

  // The owner: views, expiry, the app's link.
  await get(env, path(p.url));
  res = await ownerApi(env, p.id, { cookie });
  const mine = await res.json();
  assert.equal(mine.owner, true);
  assert.equal(mine.page_views, 1);
  assert.equal(mine.raw_hits, 0);
  assert.ok(mine.expires_at);
  assert.equal(mine.open_url, `skitchcraft://cloud/open?id=${p.id}`);
  assert.equal(mine.document_url, null);
  // The owner's own page view is not counted.
  await get(env, path(p.url), { Cookie: cookie });
  assert.equal((await (await ownerApi(env, p.id, { cookie })).json()).page_views, 1);

  // Changes only from a page of this site.
  assert.equal((await ownerApi(env, p.id, { cookie, method: "POST", body: { title: "x" }, origin: "https://evil.example" })).status, 403);
  assert.equal((await ownerApi(env, p.id, { cookie, method: "DELETE", origin: null })).status, 403);
  assert.equal((await ownerApi(env, p.id, { cookie, method: "PUT", body: { title: "x" } })).status, 405);
  assert.equal((await ownerApi(env, p.id, { cookie, method: "POST", body: { name: "x" } })).status, 400);
  // Another owner cannot rename or delete.
  const otherCookie = await signIn(env, OTHER_KEY);
  assert.deepEqual(await (await ownerApi(env, p.id, { cookie: otherCookie, method: "DELETE" })).json(), { owner: false });
  assert.equal((await get(env, path(p.url))).status, 200);

  // Rename: the slug follows, the former address redirects.
  const renamed = await (await ownerApi(env, p.id, { cookie, method: "POST", body: { title: "Fixed login" } })).json();
  assert.equal(renamed.title, "Fixed login");
  assert.notEqual(renamed.url, p.url);
  assert.equal((await get(env, path(p.url))).status, 301);
  // Delete: the page answers 410.
  const gone = await ownerApi(env, p.id, { cookie, method: "DELETE" });
  assert.deepEqual(await gone.json(), { owner: true, deleted: true });
  assert.equal((await get(env, `/s/${p.id}`)).status, 410);
  assert.deepEqual(await (await ownerApi(env, p.id, { cookie })).json(), { owner: false });
});

test("the header: the Cloud brand, the home page's sections, and ?lang= over Accept-Language", async () => {
  const env = makeShareEnv();
  const p = await publish(env);
  const res = await get(env, `${path(p.url)}?lang=fr`);
  const page = await res.text();
  assert.match(page, /<html lang="fr"/);
  assert.match(page, /SkitchCraft <span class="sp-cloud">Cloud<\/span>/);
  assert.match(page, /href="\/fr\/compare"/);
  assert.match(page, /<script src="\/share-header\.js"><\/script>/);
});
