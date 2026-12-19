import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { DAILY_CRON } from "./worker.js";
import { PROBE_KEY, indicatorsOf, observe, observed, observedPart, requestKind, snapshotStatus, windowQueries } from "./health.js";
import { makePng, makeShareEnv, publishRequest } from "./share.fakes.js";

const BASE = "https://skitchcraft.example";
const call = (env, path, init = {}) => worker.fetch(new Request(`${BASE}${path}`, init), env, { waitUntil: () => {} });

function metrics() {
  const points = [];
  return { points, writeDataPoint: (p) => points.push(p) };
}

test("requests are measured by kind", () => {
  assert.equal(requestKind("POST", "/api/share/exports"), "publish");
  assert.equal(requestKind("GET", "/api/share/exports"), "api");
  assert.equal(requestKind("PATCH", "/api/share/exports/abc"), "api");
  assert.equal(requestKind("GET", "/api/account"), "api");
  assert.equal(requestKind("POST", "/api/account/sign-in"), "api");
  assert.equal(requestKind("GET", "/s/AbCdEfGhJk"), "share_page");
  assert.equal(requestKind("GET", "/s/AbCdEfGhJk.png"), "raw");
  assert.equal(requestKind("GET", "/s/AbCdEfGhJk/raw"), "raw");
  assert.equal(requestKind("GET", "/@u-abcdef/"), null);
  assert.equal(requestKind("GET", "/"), null);
  assert.equal(requestKind("GET", "/api/health"), null);
  assert.equal(requestKind("POST", "/api/stripe/webhook"), null);
});

test("GET /api/health: 200, live checks and unknown parts on a fresh service", async () => {
  const env = makeShareEnv();
  const res = await call(env, "/api/health");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const body = await res.json();
  assert.equal(body.schema, 1);
  assert.equal(body.status, "ok");
  assert.equal(body.time, "2026-12-01T12:00:00.000Z");
  assert.equal(body.checks.database.status, "ok");
  assert.equal(body.checks.storage.status, "ok");
  assert.equal(typeof body.checks.database.ms, "number");
  assert.deepEqual(Object.keys(body.observed), ["mail", "images", "payment", "daily_job", "canary"]);
  for (const part of Object.values(body.observed)) assert.deepEqual(part, { status: "unknown", at: null, ms: null });
  // The fixed object is written once and read afterwards.
  assert.ok(env.SHARE.objects.has(PROBE_KEY));
  assert.equal((await call(env, "/api/health")).status, 200);
});

test("HEAD /api/health answers the status code only", async () => {
  const res = await call(makeShareEnv(), "/api/health", { method: "HEAD" });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "");
  assert.equal((await call(makeShareEnv(), "/api/health", { method: "POST" })).status, 405);
});

test("a broken database or storage answers 503 down", async () => {
  const env = makeShareEnv();
  env.SHARE_DB.prepare = () => {
    throw new Error("D1 unavailable");
  };
  const res = await call(env, "/api/health");
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.status, "down");
  assert.equal(body.checks.database.status, "down");
  assert.equal(body.observed.mail.status, "unknown");

  const noStorage = makeShareEnv();
  noStorage.SHARE.get = async () => {
    throw new Error("R2 unavailable");
  };
  assert.equal((await call(noStorage, "/api/health")).status, 503);
});

test("a failed part makes the service degraded, still 200", async () => {
  const env = makeShareEnv();
  await observe(env, "mail", { ok: false, ms: 120, detail: "Error" });
  let body = await (await call(env, "/api/health")).json();
  assert.equal(body.status, "degraded");
  assert.deepEqual(body.observed.mail, { status: "failed", at: "2026-12-01T12:00:00.000Z", ms: 120 });

  env.advance(60_000);
  await observe(env, "mail", { ok: true, ms: 80 });
  const res = await call(env, "/api/health");
  assert.equal(res.status, 200);
  body = await res.json();
  assert.equal(body.status, "ok");
  assert.equal(body.observed.mail.status, "ok");
  // The last failure stays known (admin page).
  const mark = await env.SHARE_DB.prepare("SELECT failed_at, detail FROM service_marks WHERE part = 'mail'").first();
  assert.equal(mark.failed_at, Date.parse("2026-12-01T12:00:00Z"));
  assert.equal(mark.detail, "");
});

test("a daily job not run for more than 26 hours is stale", async () => {
  const env = makeShareEnv();
  await observed(env, "daily_job", async () => ({ expired: 0 }));
  assert.equal((await (await call(env, "/api/health")).json()).observed.daily_job.status, "ok");
  env.advance(27 * 3600_000);
  const body = await (await call(env, "/api/health")).json();
  assert.equal(body.observed.daily_job.status, "stale");
  assert.equal(body.status, "degraded");
  // Parts that run when people use them (mail, payment) never go stale.
  assert.equal(observedPart({ at: 0, ok: 1, ms: null }, null, 10 ** 12).status, "ok");
});

test("observed passes the result or the error through", async () => {
  const env = makeShareEnv();
  await assert.rejects(observed(env, "images", async () => {
    throw new Error("watermark_size");
  }, (e) => e.message), /watermark_size/);
  const mark = await env.SHARE_DB.prepare("SELECT ok, detail FROM service_marks WHERE part = 'images'").first();
  assert.deepEqual({ ...mark }, { ok: 0, detail: "watermark_size" });
});

test("health and status are limited in rate", async () => {
  const env = makeShareEnv({ HEALTH_LIMIT: { limit: async () => ({ success: false }) } });
  const res = await call(env, "/api/health");
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Retry-After"), "60");
  assert.equal((await call(env, "/api/status")).status, 429);
});

test("indicators: rates and times from the measured rows", () => {
  const { indicators, counts } = indicatorsOf(
    [
      { kind: "publish", outcome: "ok", n: 95 },
      { kind: "publish", outcome: "refused", n: 40 },
      { kind: "publish", outcome: "error", n: 5 },
      { kind: "share_page", outcome: "ok", n: 999 },
      { kind: "share_page", outcome: "error", n: 1 },
      { kind: "mail", outcome: "ok", n: 3 },
      { kind: "mail", outcome: "error", n: 1 },
      { kind: "future_kind", outcome: "odd", n: 7 },
    ],
    [
      { kind: "publish", p50: 812.4, p95: 2400 },
      { kind: "share_page", p50: 30, p95: 95.6 },
    ],
  );
  assert.deepEqual(indicators.publish, { success_rate: 0.95, p50_ms: 812, p95_ms: 2400 });
  assert.deepEqual(indicators.share_page, { p95_ms: 96, error_rate: 0.001 });
  assert.deepEqual(indicators.raw, { p95_ms: null, error_rate: null });
  assert.deepEqual(indicators.sign_in_mail, { success_rate: 0.75 });
  assert.deepEqual(indicators.availability, { rate: null });
  assert.deepEqual(counts.publish, { ok: 95, refused: 40, error: 5 });
});

test("the queries read only constants", () => {
  const q = windowQueries("'24' HOUR");
  assert.match(q.counts, /FROM skitchcraft_requests WHERE timestamp > NOW\(\) - INTERVAL '24' HOUR GROUP BY kind, outcome FORMAT JSON$/);
  assert.match(q.times, /quantileExactWeighted\(0\.95\)\(double1, _sample_interval\)/);
  assert.match(q.times, /blob2 != 'error'/);
});

test("GET /api/status before any snapshot: not measured, cached a minute", async () => {
  const res = await call(makeShareEnv(), "/api/status");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=60");
  assert.deepEqual(await res.json(), { schema: 1, time: null, measured: false, windows: {} });
});

test("the snapshot job stores the indicators; volumes need the token", async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    const data = /GROUP BY kind, outcome/.test(init.body)
      ? [{ kind: "publish", outcome: "ok", n: 9 }, { kind: "publish", outcome: "error", n: 1 }]
      : [{ kind: "publish", p50: 500, p95: 1500 }];
    return Response.json({ data });
  };
  const env = makeShareEnv({ CF_ACCOUNT_ID: "acc123", CF_ANALYTICS_TOKEN: "tok", STATUS_TOKEN: "s3cret-status" });
  assert.deepEqual(await snapshotStatus(makeShareEnv(), fetcher), { skipped: true });
  const done = await snapshotStatus(env, fetcher);
  assert.equal(done.windows, 3);
  assert.equal(calls.length, 6);
  assert.equal(calls[0].url, "https://api.cloudflare.com/client/v4/accounts/acc123/analytics_engine/sql");
  assert.equal(calls[0].init.headers.Authorization, "Bearer tok");

  const pub = await (await call(env, "/api/status")).json();
  assert.equal(pub.measured, true);
  assert.equal(pub.time, "2026-12-01T12:00:00.000Z");
  assert.deepEqual(Object.keys(pub.windows), ["1h", "24h", "30d"]);
  assert.deepEqual(pub.windows["1h"].publish, { success_rate: 0.9, p50_ms: 500, p95_ms: 1500 });
  assert.equal(pub.counts, undefined);
  assert.equal(pub.volumes, undefined);

  const res = await call(env, "/api/status", { headers: { Authorization: "Bearer s3cret-status" } });
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const priv = await res.json();
  assert.deepEqual(priv.counts["24h"].publish, { ok: 9, refused: 0, error: 1 });
  assert.deepEqual(priv.volumes, { pictures: { active: 0, published_24h: 0, published_30d: 0 }, accounts: { total: 0, paying: 0 }, payments: { webhook_events_30d: 0 } });

  assert.equal((await call(env, "/api/status", { headers: { Authorization: "Bearer wrong" } })).status, 401);
});

test("the Worker measures the cloud's requests on the way out", async () => {
  const env = makeShareEnv({ METRICS: metrics() });
  await call(env, "/s/AbCdEfGhJk");
  await call(env, "/api/share/exports", { method: "POST" });
  await call(env, "/api/health");
  const [page, upload] = env.METRICS.points;
  assert.equal(env.METRICS.points.length, 2);
  assert.deepEqual(page.blobs, ["share_page", "refused"]);
  assert.deepEqual(page.indexes, ["share_page"]);
  assert.equal(page.doubles[1], 404);
  assert.equal(upload.blobs[0], "publish");
  // A broken measure never breaks the answer.
  const broken = makeShareEnv({ METRICS: { writeDataPoint: () => { throw new Error("full"); } } });
  assert.equal((await call(broken, "/api/health")).status, 200);
});

test("mails and canary runs are measured for their rates", async () => {
  const env = makeShareEnv({ METRICS: metrics() });
  await observe(env, "mail", { ok: true, ms: 40 });
  await observe(env, "canary", { ok: false, ms: 900 });
  await observe(env, "payment", { ok: true });
  assert.deepEqual(env.METRICS.points.map((p) => p.blobs), [["mail", "ok"], ["canary", "error"]]);
});

test("the cron runs the daily job or the snapshot", async () => {
  const env = makeShareEnv({ SITE_ORIGIN: BASE });
  const waits = [];
  await worker.scheduled({ cron: DAILY_CRON, scheduledTime: env.NOW() }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  const mark = await env.SHARE_DB.prepare("SELECT ok FROM service_marks WHERE part = 'daily_job'").first();
  assert.equal(mark.ok, 1);

  waits.length = 0;
  await worker.scheduled({ cron: "*/5 * * * *", scheduledTime: env.NOW() }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(await env.SHARE_DB.prepare("SELECT COUNT(*) AS n FROM service_marks WHERE part = 'daily_job'").first("n"), 1);
  assert.equal(await env.SHARE_DB.prepare("SELECT COUNT(*) AS n FROM status_snapshot").first("n"), 0); // not measured here
});

test("the admin page gets the details, the counts and the volumes", async () => {
  const env = makeShareEnv({ ADMIN_PASSWORD: "pw" });
  await observe(env, "images", { ok: false, detail: "watermark_size" });
  const res = await call(env, "/admin/api/share/health", { headers: { Authorization: `Basic ${btoa("admin:pw")}` } });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.health.observed.images.status, "failed");
  assert.deepEqual(body.details.images, { detail: "watermark_size", failed_at: "2026-12-01T12:00:00.000Z" });
  assert.equal(body.status.volumes.accounts.total, 0);
  assert.equal(body.metrics, false);
  assert.equal(body.measuring, false);
  assert.equal((await call(env, "/admin/api/share/health")).status, 401);
});

test("a publication is measured as publish", async () => {
  const env = makeShareEnv({ METRICS: metrics() });
  const res = await worker.fetch(publishRequest(makePng()), env, { waitUntil: () => {} });
  assert.equal(res.status, 201);
  assert.deepEqual(env.METRICS.points.at(-1).blobs, ["publish", "ok"]);
});
