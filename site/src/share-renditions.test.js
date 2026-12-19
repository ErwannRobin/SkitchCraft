// SkitchCraft Cloud, issue #287 package 2: the smaller copies of a picture (thumbnail, the share page's srcset, the
// link preview), and the views they must never count.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { DEVICE_KEY, fakeImages, makePng, makeShareEnv, publishRequest } from "./share.fakes.js";
import { inspectImage } from "./share-image.js";
import { PAGE_WIDTHS, VARIANTS, renderVariant, stripHeight, variantSize } from "./share-plans.js";
import { isPreviewBot, variantOf } from "./share-public.js";

const ORIGIN = "https://skitchcraft.example";
const path = (url) => new URL(url).pathname;

async function call(env, request) {
  const jobs = [];
  const res = await worker.fetch(request, env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return res;
}
const get = (env, address, headers = {}) => call(env, new Request(`${ORIGIN}${address}`, { headers, redirect: "manual" }));
async function publish(env, bytes, title = "Wide capture") {
  const res = await call(env, publishRequest(bytes, { meta: { title } }));
  assert.equal(res.status, 201);
  return res.json();
}
async function owned(env, id) {
  const res = await call(env, new Request(`${ORIGIN}/api/share/exports`, { headers: { Authorization: `Bearer ${DEVICE_KEY}` } }));
  return (await res.json()).exports.find((p) => p.id === id);
}
const dims = async (res) => {
  const out = inspectImage(new Uint8Array(await res.arrayBuffer()));
  return [out.format, out.width, out.height, out.bytes.length];
};

test("the recipes: sizes scale down to fit and never up", () => {
  assert.deepEqual(variantSize(2000, 1000, VARIANTS.thumb), { width: 320, height: 160 });
  assert.deepEqual(variantSize(200, 100, VARIANTS.thumb), { width: 200, height: 100 }, "never up");
  assert.deepEqual(variantSize(1000, 20000, VARIANTS.preview), { width: 120, height: 2400 }, "a very tall capture stays small");
  assert.deepEqual(variantSize(3000, 1500, VARIANTS.preview), { width: 1200, height: 600 });
  assert.deepEqual(variantSize(3000, 1500, VARIANTS.w640), { width: 640, height: 320 });
  assert.equal(VARIANTS.preview.format, "jpeg", "previews are JPEG: every unfurl reads it");
  assert.deepEqual(PAGE_WIDTHS, [640, 1280, 1920]);
});

test("the recipes ask Cloudflare Images for the right parameters", async () => {
  const images = fakeImages();
  const env = { IMAGES: images };
  const out = await renderVariant(env, { format: "png", width: 2000, height: 1000, bytes: makePng(2000, 1000) }, VARIANTS.preview);
  assert.deepEqual([out.format, out.width, out.height], ["jpeg", 1200, 600]);
  const call0 = images.calls.at(-1);
  assert.equal(call0.format, "image/jpeg");
  assert.deepEqual(call0.ops, [["transform", { width: 1200, height: 600, fit: "scale-down", background: "#FFFFFF" }]], "transparent parts become white");
  await renderVariant(env, { format: "png", width: 2000, height: 1000, bytes: makePng(2000, 1000) }, VARIANTS.thumb);
  assert.deepEqual(images.calls.at(-1), { ops: [["transform", { width: 320, height: 160, fit: "scale-down" }]], format: "image/webp" });
  await assert.rejects(renderVariant({}, { format: "png", width: 4, height: 3, bytes: makePng() }, VARIANTS.thumb), /no_images_binding/);
});

test("rendition addresses: only /s/<id>.webp?w=640|1280|1920 and /s/<id>.jpg?w=1200", () => {
  assert.equal(variantOf("webp", "640"), "w640");
  assert.equal(variantOf("webp", "1920"), "w1920");
  assert.equal(variantOf("jpg", "1200"), "preview");
  for (const [ext, w] of [["webp", "500"], ["webp", null], ["png", "640"], ["jpeg", "1200"], ["jpg", "640"], ["webp", "640.0"]]) assert.equal(variantOf(ext, w), null, `${ext} ${w}`);
});

test("the share page offers smaller copies, and phones never load the full file by default", async () => {
  const env = makeShareEnv({ IMAGES: fakeImages() });
  const p = await publish(env, makePng(2000, 1000));
  const height = 1000 + stripHeight(2000); // a Free picture: the strip is part of the picture
  assert.deepEqual([p.width, p.height], [2000, height]);
  const html = await (await get(env, path(p.url))).text();
  const base = `${ORIGIN}/s/${p.id}`;
  const img = /<img class="sc-picture"[^>]*>/.exec(html)[0];
  assert.ok(img.includes(`src="${base}.webp?w=1280"`), "the default src is at most 1280 px wide");
  assert.ok(!img.includes(`src="${p.raw_url}"`));
  assert.ok(img.includes(`srcset="${base}.webp?w=640 640w, ${base}.webp?w=1280 1280w, ${base}.webp?w=1920 1920w, ${p.raw_url} 2000w"`), img);
  assert.ok(img.includes('sizes="(max-width: 1132px) calc(100vw - 32px), 1100px"'));
  assert.ok(html.includes(`<a href="${p.raw_url}"><img class="sc-picture"`), "the full file is one click away");
  // The link preview: a JPEG of 1200 px, with its true size.
  const preview = variantSize(2000, height, VARIANTS.preview);
  assert.ok(html.includes(`<meta property="og:image" content="${base}.jpg?w=1200">`));
  assert.ok(html.includes('<meta property="og:image:type" content="image/jpeg">'));
  assert.ok(html.includes(`<meta property="og:image:width" content="1200">`));
  assert.ok(html.includes(`<meta property="og:image:height" content="${preview.height}">`));
  assert.ok(html.includes(`<meta name="twitter:image" content="${base}.jpg?w=1200">`));
  // Embeds still point at the exact file.
  assert.ok(html.includes(`[![Wide capture](${p.raw_url})](${p.url})`));

  // Each address answers what the page announced.
  for (const w of PAGE_WIDTHS) {
    const res = await get(env, `/s/${p.id}.webp?w=${w}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "image/webp");
    assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
    const [format, width, h] = await dims(res);
    assert.deepEqual([format, width, h], ["webp", w, Math.round((height * w) / 2000)]);
  }
  const res = await get(env, `/s/${p.id}.jpg?w=1200`);
  assert.equal(res.headers.get("Content-Type"), "image/jpeg");
  const [format, width, h, bytes] = await dims(res);
  assert.deepEqual([format, width, h], ["jpeg", preview.width, preview.height]);
  assert.ok(bytes < 1024 * 1024);
  // HEAD and a revalidation.
  const head = await call(env, new Request(`${ORIGIN}/s/${p.id}.jpg?w=1200`, { method: "HEAD" }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await get(env, `/s/${p.id}.jpg?w=1200`, { "If-None-Match": res.headers.get("ETag") })).status, 304);
  // The raw file is still the exact bytes, and the slug form does not take `w` (no new form there).
  assert.equal((await get(env, `${path(p.raw_url)}?w=640`)).headers.get("Content-Type"), "image/png");
  assert.equal((await get(env, `${path(p.url)}.webp?w=640`)).status, 302);
});

test("a small picture has no srcset; without Cloudflare Images the page is as before", async () => {
  const env = makeShareEnv({ IMAGES: fakeImages() });
  const small = await publish(env, makePng(400, 300), "Small one");
  let html = await (await get(env, path(small.url))).text();
  assert.ok(html.includes(`<img class="sc-picture" src="${small.raw_url}" alt=`), "no smaller copy to offer");
  assert.ok(html.includes(`content="${ORIGIN}/s/${small.id}.jpg?w=1200"`), "the preview is still a JPEG");

  const plain = makeShareEnv();
  const p = await publish(plain, makePng(2000, 1000));
  html = await (await get(plain, path(p.url))).text();
  assert.ok(html.includes(`<img class="sc-picture" src="${p.raw_url}" alt=`));
  assert.ok(!html.includes("srcset"));
  assert.ok(html.includes(`<meta property="og:image" content="${p.raw_url}">`));
  // A rendition address still answers (the rendition itself), and the thumbnail is the rendition.
  const res = await get(plain, `/s/${p.id}.webp?w=640`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/png");
  const thumb = await get(plain, path(p.thumb_url) + new URL(p.thumb_url).search);
  assert.equal(thumb.headers.get("Content-Type"), "image/png");
});

test("when Cloudflare Images fails, the rendition is served for a short time", async () => {
  const images = fakeImages();
  const env = makeShareEnv({ IMAGES: images });
  const p = await publish(env, makePng(2000, 1000));
  images.fail = true;
  const res = await get(env, `/s/${p.id}.webp?w=640`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/png");
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=60");
  assert.deepEqual((await dims(res)).slice(0, 2), ["png", 2000]);
});

test("the owner's thumbnail is small", async () => {
  const env = makeShareEnv({ IMAGES: fakeImages() });
  const p = await publish(env, makePng(2000, 1000));
  const res = await get(env, path(p.thumb_url) + new URL(p.thumb_url).search);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/webp");
  assert.equal(res.headers.get("Cache-Control"), "private, max-age=86400");
  const [format, width] = await dims(res);
  assert.deepEqual([format, width], ["webp", 320]);
});

test("smaller copies, thumbnails and link-preview robots are never views and never move the expiry", async () => {
  const env = makeShareEnv({ IMAGES: fakeImages() });
  const p = await publish(env, makePng(2000, 1000));
  const before = await owned(env, p.id);
  env.advance(30 * 24 * 3600_000);
  for (const w of PAGE_WIDTHS) await get(env, `/s/${p.id}.webp?w=${w}`);
  await get(env, `/s/${p.id}.jpg?w=1200`);
  await get(env, path(p.thumb_url) + new URL(p.thumb_url).search);
  const bots = [
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Twitterbot/1.0",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "WhatsApp/2.23.20.0",
    "TelegramBot (like TwitterBot)",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    "Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5 skype-url-preview@microsoft.com",
  ];
  for (const ua of bots) {
    assert.ok(isPreviewBot(new Request(ORIGIN, { headers: { "User-Agent": ua } })), ua);
    await get(env, path(p.url), { "User-Agent": ua });
    await get(env, path(p.raw_url), { "User-Agent": ua });
    await get(env, `/s/${p.id}.jpg?w=1200`, { "User-Agent": ua });
  }
  let now = await owned(env, p.id);
  assert.deepEqual([now.page_views, now.raw_hits, now.expires_at, now.last_viewed_at], [0, 0, before.expires_at, before.last_viewed_at]);
  // People are counted, as before: the page and the raw file.
  const browser = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  assert.ok(!isPreviewBot(new Request(ORIGIN, { headers: { "User-Agent": browser } })));
  assert.ok(!isPreviewBot(new Request(ORIGIN, { headers: { "User-Agent": "Mozilla/5.0 (compatible; github-camo)" } })), "GitHub's proxy fetches for readers");
  await get(env, path(p.url), { "User-Agent": browser });
  await get(env, path(p.raw_url), { "User-Agent": browser });
  now = await owned(env, p.id);
  assert.deepEqual([now.page_views, now.raw_hits], [1, 1]);
  assert.ok(now.expires_at > before.expires_at, "a person's view moves the expiry");
});

test("a deleted picture answers 410 at its rendition addresses too", async () => {
  const env = makeShareEnv({ IMAGES: fakeImages() });
  const p = await publish(env, makePng(2000, 1000));
  assert.equal((await get(env, `/s/${p.id}.webp?w=640`)).status, 200);
  const del = await call(env, new Request(`${ORIGIN}/api/share/exports/${p.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${DEVICE_KEY}` } }));
  assert.equal(del.status, 204);
  assert.equal((await get(env, `/s/${p.id}.webp?w=640`)).status, 410);
  assert.equal((await get(env, `/s/${p.id}.jpg?w=1200`)).status, 410);
});
