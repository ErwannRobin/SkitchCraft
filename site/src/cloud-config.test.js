// The service configuration (issue #287, 5.3 B): public, cacheable, every figure the apps show.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { makeShareEnv } from "./share.fakes.js";
import { DEFAULT_LIMITS } from "./share.js";
import { planOf, upgradesFrom } from "./cloud-config.js";

const ORIGIN = "https://skitchcraft.example";
const STRIPE_ENV = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", STRIPE_PRICE_MONTH: "price_m", STRIPE_PRICE_YEAR: "price_y" };
const config = (env, headers = {}, method = "GET") => worker.fetch(new Request(`${ORIGIN}/api/share/config`, { method, headers }), env, { waitUntil() {} });

test("GET /api/share/config: public, cacheable, the shape the apps read", async () => {
  const res = await config(makeShareEnv());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=300");
  assert.match(res.headers.get("Vary"), /Accept-Language/);
  const body = await res.json();
  assert.equal(body.api, 1);
  assert.equal(body.min_app_version, null);
  assert.equal(body.limits.max_bytes, DEFAULT_LIMITS.maxBytes);
  assert.equal(body.limits.max_pixels, DEFAULT_LIMITS.maxPixels);
  assert.equal(body.limits.max_document_bytes, DEFAULT_LIMITS.maxDocumentBytes);
  assert.equal(body.limits.title_length, DEFAULT_LIMITS.maxTitle);
  assert.equal(body.limits.batch_max, 500);
  assert.equal(body.limits.folder_depth, 5);
  for (const k of ["folders_max", "tags_per_picture", "tag_name_length", "uploads_per_hour", "uploads_per_day"]) assert.equal(typeof body.limits[k], "number", k);
  assert.deepEqual(body.plans.map((p) => [p.id, p.rank]), [["free", 0], ["pro", 1], ["studio", 2]]);
  for (const p of body.plans) {
    for (const k of ["id", "label", "rank", "storage", "strip", "retention_days", "features", "prices", "available"]) assert.ok(k in p, `${p.id}.${k}`);
    assert.ok(Array.isArray(p.features));
  }
  const [free, pro, studio] = body.plans;
  assert.deepEqual([free.strip, free.retention_days, free.prices, free.storage], [true, 365, null, 250 * 1024 ** 2]);
  assert.deepEqual([pro.strip, pro.retention_days, pro.prices, pro.storage], [false, null, { month: "€3.99", year: "€39" }, 50 * 1024 ** 3]);
  assert.deepEqual([studio.storage, studio.prices], [500 * 1024 ** 3, { month: "€9.99", year: "€99" }]);
  assert.deepEqual([free.available, pro.available, studio.available], [true, false, false], "nothing on sale without Stripe");
  assert.deepEqual(body.features, { publish: true, documents: true, languages: true, purchases: false, upload_sessions: false, video: false });
  assert.deepEqual(Object.keys(body.urls).sort(), ["cloud", "download", "help", "pricing", "privacy", "status", "terms"]);
  assert.equal(body.urls.cloud, `${ORIGIN}/cloud`);
  assert.equal(body.urls.status, null);
  assert.deepEqual(body.notices, []);
  // No key needed; HEAD answers the headers only.
  const head = await config(makeShareEnv(), {}, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await config(makeShareEnv(), {}, "POST")).status, 405);
});

test("config: Studio is offered only once its Stripe prices exist; the variables reach it", async () => {
  const pro = await (await config(makeShareEnv(STRIPE_ENV))).json();
  assert.deepEqual(pro.plans.map((p) => p.available), [true, true, false]);
  assert.equal(pro.features.purchases, true);
  const env = makeShareEnv({ ...STRIPE_ENV, STRIPE_PRICE_STUDIO_MONTH: "price_sm", STRIPE_PRICE_STUDIO_YEAR: "price_sy",
    STUDIO_PRICES: JSON.stringify({ eur: { month: "€10", year: "€100" } }), MIN_APP_VERSION: "0.3.0", SHARE_DISABLED: "1",
    STATUS_URL: "https://status.example", SHARE_LIMITS: JSON.stringify({ maxBytes: 10 }) });
  const body = await (await config(env)).json();
  assert.deepEqual(body.plans.map((p) => p.available), [true, true, true]);
  assert.deepEqual(body.plans[2].prices, { month: "€10", year: "€100" });
  assert.equal(body.min_app_version, "0.3.0");
  assert.equal(body.features.publish, false);
  assert.equal(body.urls.status, "https://status.example");
  assert.equal(body.limits.max_bytes, 10);
});

test("config is never gated: an app older than MIN_APP_VERSION reads it", async () => {
  const res = await config(makeShareEnv({ MIN_APP_VERSION: "9.0.0" }), { "User-Agent": "SkitchCraft/0.3.0 (macos; aarch64; direct)" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).min_app_version, "9.0.0");
});

test("plan helpers: an unknown plan keeps its id as label; upgrades are the higher plans on sale", () => {
  const catalog = [{ id: "free", rank: 0, available: true, prices: null }, { id: "pro", rank: 1, available: true, prices: {} }, { id: "studio", rank: 2, available: false, prices: {} }];
  assert.equal(planOf(catalog, "team").label, "team");
  assert.deepEqual(upgradesFrom(catalog, "free"), ["pro"]);
  assert.deepEqual(upgradesFrom(catalog, "pro"), []);
});
