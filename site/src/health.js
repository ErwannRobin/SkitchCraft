// Health and indicators of SkitchCraft Cloud (issue #287, 5.3 S; docs/cloud-compatibility.md, "Health and status
// routes"). The owner's status page, kept outside, reads two public routes. Both are a small contract of their own:
// a `schema` number, changed by additions only.
//
//   GET|HEAD /api/health   never cached, cheap, limited in rate (HEALTH_LIMIT). 200 when the service works, 503 when it
//                          does not: a monitor needs only the status code. Body:
//                            { schema, status: ok | degraded | down, time, checks, observed }
//                          `checks`: live, on every call: the database (a trivial query) and the storage (one small fixed
//                          object), each { status, ms }. `observed`: what the service last saw of the parts that are not
//                          called on each request (mail, images, payment, daily_job, canary), each
//                          { status: ok | failed | stale | unknown, at, ms }. No outside service is called to answer.
//   GET /api/status        cached for a minute. The indicators over the last hour, 24 hours and 30 days, from the
//                          snapshot that a job writes every five minutes (snapshotStatus). Only rates and times are
//                          public; with `Authorization: Bearer <STATUS_TOKEN>` the answer adds the request counts and the
//                          volumes (pictures, accounts, payments), and is not cached.
//
// Measuring: every request of the cloud (publish, share page, raw file, the rest of the API) writes one data point to
// Workers Analytics Engine (binding METRICS: its kind, its outcome and its time), and so do the sign-in mails and the
// canary. The snapshot job reads them back with the Analytics Engine SQL API (CF_ACCOUNT_ID, CF_ANALYTICS_TOKEN).
// Without the binding or the token nothing is measured and /api/status answers `measured: false`.
import { json } from "./shared.js";
import { parseSharePath } from "./share-public.js";

export const HEALTH_SCHEMA = 1;
export const STATUS_SCHEMA = 1;
export const DATASET = "skitchcraft_requests";

/** The parts whose last observation /api/health reports, and how old an observation may be before it is `stale`. */
export const PARTS = {
  mail: null,
  images: null,
  payment: null,
  daily_job: 26 * 3600_000, // daily, with an hour or two of slack
  canary: 2 * 3600_000, // hourly
};

/** A live check slower than this is `degraded`. */
export const SLOW_MS = 1500;

// The fixed object the storage check reads. Written once when missing.
export const PROBE_KEY = "health/probe";

const WINDOWS = { "1h": "'1' HOUR", "24h": "'24' HOUR", "30d": "'30' DAY" };
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
const iso = (t) => (t ? new Date(t).toISOString() : null);

// ---- measuring ----

/**
 * The kind of a request for the indicators, or null when it is not measured: `publish` (POST /api/share/exports),
 * `share_page` (a picture's page), `raw` (its file), `api` (the rest of /api/share/* and /api/account*).
 */
export function requestKind(method, pathname) {
  if (pathname === "/api/share/exports") return method === "POST" ? "publish" : "api";
  if (pathname.startsWith("/api/share/") || pathname === "/api/account" || pathname.startsWith("/api/account/")) return "api";
  if (method !== "GET" && method !== "HEAD") return null;
  const path = parseSharePath(pathname);
  if (!path || path.kind === "profile" || path.report) return null;
  return path.raw || path.ext ? "raw" : "share_page";
}

/** `ok` (2xx, 3xx), `refused` (4xx: the client's mistake or a limit, not a failure of the service) or `error` (5xx). */
export const outcomeOf = (status) => (status >= 500 ? "error" : status >= 400 ? "refused" : "ok");

/** Writes one data point. Never throws: measuring must not break what it measures. */
export function record(env, kind, outcome, ms, status = 0) {
  if (!env.METRICS) return;
  try {
    env.METRICS.writeDataPoint({ indexes: [kind], blobs: [kind, outcome], doubles: [Math.max(0, Math.round(ms)), status] });
  } catch (error) {
    console.error("metrics write failed", error?.name);
  }
}

/** Records a finished request of the cloud (src/worker.js). `ms` is the time to the answer's headers. */
export function recordRequest(env, request, status, ms) {
  const kind = requestKind(request.method, new URL(request.url).pathname);
  if (kind) record(env, kind, outcomeOf(status), ms, status);
}

/**
 * Keeps what the service observed of a part (one of PARTS): `{ ok, ms?, detail? }`. `detail` is a short reason for the
 * admin page, never personal data. Mails and canary runs are also measured, for their rates. Never throws.
 */
export async function observe(env, part, { ok, ms = null, detail = "" }) {
  if (part === "mail" || part === "canary") record(env, part, ok ? "ok" : "error", ms ?? 0);
  if (!env.SHARE_DB) return;
  const t = now(env);
  try {
    await env.SHARE_DB.prepare(
      `INSERT INTO service_marks (part, at, ok, ms, detail, failed_at) VALUES (?1, ?2, ?3, ?4, ?5, CASE WHEN ?3 = 1 THEN NULL ELSE ?2 END)
       ON CONFLICT (part) DO UPDATE SET at = ?2, ok = ?3, ms = ?4, detail = ?5, failed_at = CASE WHEN ?3 = 1 THEN failed_at ELSE ?2 END`,
    ).bind(part, t, ok ? 1 : 0, ms === null ? null : Math.round(ms), String(detail).slice(0, 120)).run();
  } catch (error) {
    console.error("health mark failed", part, error?.name);
  }
}

/** Runs `work` and observes `part` with its result and duration; returns (or throws) what `work` does. */
export async function observed(env, part, work, detailOf = (error) => error?.name ?? "error") {
  const started = Date.now();
  try {
    const result = await work();
    await observe(env, part, { ok: true, ms: Date.now() - started });
    return result;
  } catch (error) {
    await observe(env, part, { ok: false, ms: Date.now() - started, detail: detailOf(error) });
    throw error;
  }
}

// ---- /api/health ----

async function timed(work) {
  const started = Date.now();
  try {
    await work();
    const ms = Date.now() - started;
    return { status: ms > SLOW_MS ? "degraded" : "ok", ms };
  } catch (error) {
    console.error("health check failed", error?.name, String(error?.message).slice(0, 80));
    return { status: "down", ms: Date.now() - started };
  }
}

async function checkDatabase(env) {
  if (!env.SHARE_DB) return { status: "down", ms: 0 };
  return timed(async () => {
    if ((await env.SHARE_DB.prepare("SELECT 1 AS one").first("one")) !== 1) throw new Error("unexpected answer");
  });
}

async function checkStorage(env) {
  if (!env.SHARE) return { status: "down", ms: 0 };
  return timed(async () => {
    const probe = await env.SHARE.get(PROBE_KEY);
    if (probe) await probe.arrayBuffer();
    else await env.SHARE.put(PROBE_KEY, "ok", { httpMetadata: { contentType: "text/plain" } });
  });
}

/** The marks of service_marks, by part: { at, ok, ms, detail, failed_at }. Empty when the table cannot be read. */
export async function readMarks(env) {
  if (!env.SHARE_DB) return {};
  try {
    const { results } = await env.SHARE_DB.prepare("SELECT part, at, ok, ms, detail, failed_at FROM service_marks").all();
    return Object.fromEntries(results.map((r) => [r.part, r]));
  } catch {
    return {};
  }
}

/** One observed part as /api/health shows it. */
export function observedPart(mark, maxAge, t) {
  if (!mark) return { status: "unknown", at: null, ms: null };
  const status = !mark.ok ? "failed" : maxAge && t - mark.at > maxAge ? "stale" : "ok";
  return { status, at: iso(mark.at), ms: mark.ms ?? null };
}

/** The health answer: { schema, status, time, checks, observed }. */
export async function health(env) {
  const t = now(env);
  const [database, storage] = await Promise.all([checkDatabase(env), checkStorage(env)]);
  const marks = database.status === "down" ? {} : await readMarks(env);
  const observed = Object.fromEntries(Object.entries(PARTS).map(([part, maxAge]) => [part, observedPart(marks[part], maxAge, t)]));
  const checks = { database, storage };
  const live = Object.values(checks).map((c) => c.status);
  const status = live.includes("down")
    ? "down"
    : live.includes("degraded") || Object.values(observed).some((p) => p.status === "failed" || p.status === "stale")
      ? "degraded"
      : "ok";
  return { schema: HEALTH_SCHEMA, status, time: iso(t), checks, observed };
}

/** True when the caller went past HEALTH_LIMIT (a Workers rate limiting binding); no binding: no limit. */
async function overLimit(request, env) {
  if (!env.HEALTH_LIMIT) return false;
  try {
    const { success } = await env.HEALTH_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
    return !success;
  } catch {
    return false;
  }
}

export async function handleHealth(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
  if (await overLimit(request, env)) return json({ error: "rate_limited" }, 429, { "Retry-After": "60" });
  const body = await health(env);
  const response = json(body, body.status === "down" ? 503 : 200);
  return request.method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
}

// ---- /api/status ----

const rate = (part, whole) => (whole > 0 ? Math.round((part / whole) * 10000) / 10000 : null);
const msOf = (v) => (Number.isFinite(Number(v)) && v !== null ? Math.round(Number(v)) : null);

/**
 * The indicators of one window from the Analytics Engine rows: `counts` [{ kind, outcome, n }] and `times`
 * [{ kind, p50, p95 }] (times of the requests that did not fail). Answers { indicators, counts }.
 */
export function indicatorsOf(counts, times) {
  const n = {};
  for (const row of counts) {
    n[row.kind] ??= { ok: 0, refused: 0, error: 0 };
    if (row.outcome in n[row.kind]) n[row.kind][row.outcome] += Number(row.n) || 0;
  }
  const of = (kind) => n[kind] ?? { ok: 0, refused: 0, error: 0 };
  const all = (kind) => of(kind).ok + of(kind).refused + of(kind).error;
  const time = (kind) => times.find((r) => r.kind === kind) ?? {};
  const served = (kind) => ({ p95_ms: msOf(time(kind).p95), error_rate: rate(of(kind).error, all(kind)) });
  const p = of("publish");
  return {
    indicators: {
      // A refused upload (too large, over a limit) is the client's, not a failure: success is ok against ok + error.
      publish: { success_rate: rate(p.ok, p.ok + p.error), p50_ms: msOf(time("publish").p50), p95_ms: msOf(time("publish").p95) },
      share_page: served("share_page"),
      raw: served("raw"),
      api: served("api"),
      sign_in_mail: { success_rate: rate(of("mail").ok, of("mail").ok + of("mail").error) },
      availability: { rate: rate(of("canary").ok, of("canary").ok + of("canary").error) },
    },
    counts: Object.fromEntries(Object.entries(n).map(([kind, c]) => [kind, { ...c }])),
  };
}

/** One query to the Analytics Engine SQL API: its rows. */
async function query(env, sql, fetcher) {
  const response = await fetcher(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}` },
    body: sql,
  });
  if (!response.ok) throw new Error(`analytics engine answered ${response.status}`);
  return (await response.json()).data ?? [];
}

/** The SQL of a window (`span` from WINDOWS). Constants only: nothing here comes from a request. */
export function windowQueries(span) {
  const since = `timestamp > NOW() - INTERVAL ${span}`;
  return {
    counts: `SELECT blob1 AS kind, blob2 AS outcome, SUM(_sample_interval) AS n FROM ${DATASET} WHERE ${since} GROUP BY kind, outcome FORMAT JSON`,
    times: `SELECT blob1 AS kind, quantileExactWeighted(0.5)(double1, _sample_interval) AS p50, quantileExactWeighted(0.95)(double1, _sample_interval) AS p95 FROM ${DATASET} WHERE ${since} AND blob2 != 'error' GROUP BY kind FORMAT JSON`,
  };
}

export const measuring = (env) => Boolean(env.CF_ACCOUNT_ID && env.CF_ANALYTICS_TOKEN);

/**
 * The job of every five minutes (src/worker.js, scheduled): reads the indicators of each window and stores them for
 * /api/status. Answers what it stored, or { skipped } when measuring is not set up.
 */
export async function snapshotStatus(env, fetcher = fetch) {
  if (!env.SHARE_DB || !measuring(env)) return { skipped: true };
  const windows = {};
  const counts = {};
  for (const [name, span] of Object.entries(WINDOWS)) {
    const q = windowQueries(span);
    const [c, times] = await Promise.all([query(env, q.counts, fetcher), query(env, q.times, fetcher)]);
    const w = indicatorsOf(c, times);
    windows[name] = w.indicators;
    counts[name] = w.counts;
  }
  const t = now(env);
  const body = JSON.stringify({ windows, counts });
  await env.SHARE_DB.prepare("INSERT INTO status_snapshot (id, at, body) VALUES (1, ?1, ?2) ON CONFLICT (id) DO UPDATE SET at = ?1, body = ?2").bind(t, body).run();
  return { at: iso(t), windows: Object.keys(windows).length };
}

/** Pictures, accounts and payments: only for STATUS_TOKEN and the admin page. */
export async function volumes(env) {
  const db = env.SHARE_DB;
  const t = now(env);
  const DAY = 24 * 3600_000;
  const one = async (sql, ...args) => (await db.prepare(sql).bind(...args).first()) ?? {};
  const [pictures, owners, payments] = await Promise.all([
    one("SELECT COALESCE(SUM(status = 'active'), 0) AS active, COALESCE(SUM(created_at > ?), 0) AS day, COALESCE(SUM(created_at > ?), 0) AS month FROM publications", t - DAY, t - 30 * DAY),
    one("SELECT COALESCE(SUM(kind = 'account'), 0) AS accounts, COALESCE(SUM(plan != 'free'), 0) AS paying FROM owners WHERE merged_into IS NULL AND deleted_at IS NULL"),
    one("SELECT COUNT(*) AS month FROM stripe_events WHERE created_at > ?", t - 30 * DAY),
  ]);
  return {
    pictures: { active: Number(pictures.active ?? 0), published_24h: Number(pictures.day ?? 0), published_30d: Number(pictures.month ?? 0) },
    accounts: { total: Number(owners.accounts ?? 0), paying: Number(owners.paying ?? 0) },
    payments: { webhook_events_30d: Number(payments.month ?? 0) },
  };
}

/** Compares a presented token with STATUS_TOKEN in a time that does not depend on where they differ. */
async function tokenMatches(env, request) {
  const expected = env.STATUS_TOKEN;
  const header = request.headers.get("Authorization") ?? "";
  if (!expected || !header.startsWith("Bearer ")) return false;
  const digest = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const [a, b] = await Promise.all([digest(header.slice(7)), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** The status answer: { schema, time, measured, windows } (+ counts and volumes with the token). */
export async function status(env, { privileged = false } = {}) {
  let row = null;
  try {
    row = env.SHARE_DB ? await env.SHARE_DB.prepare("SELECT at, body FROM status_snapshot WHERE id = 1").first() : null;
  } catch (error) {
    console.error("status snapshot unreadable", error?.name);
  }
  let snapshot = null;
  try {
    snapshot = row ? JSON.parse(row.body) : null;
  } catch {
    snapshot = null;
  }
  const answer = { schema: STATUS_SCHEMA, time: iso(row?.at ?? null), measured: Boolean(snapshot), windows: snapshot?.windows ?? {} };
  if (privileged) {
    answer.counts = snapshot?.counts ?? {};
    answer.volumes = env.SHARE_DB ? await volumes(env) : null;
  }
  return answer;
}

export async function handleStatus(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
  if (await overLimit(request, env)) return json({ error: "rate_limited" }, 429, { "Retry-After": "60" });
  const privileged = await tokenMatches(env, request);
  if (!privileged && request.headers.has("Authorization")) return json({ error: "unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
  const body = await status(env, { privileged });
  const response = json(body, 200, privileged ? { Vary: "Authorization" } : { "Cache-Control": "public, max-age=60", Vary: "Authorization" });
  return request.method === "HEAD" ? new Response(null, { status: 200, headers: response.headers }) : response;
}

/**
 * GET /admin/api/share/health (src/admin.js checks the password): the health answer, each part's last detail and last
 * failure, the indicators with their counts and the volumes, and whether measuring is set up.
 */
export async function adminHealth(env) {
  const [h, marks, s] = await Promise.all([health(env), readMarks(env), status(env, { privileged: true })]);
  const details = Object.fromEntries(Object.entries(marks).map(([part, m]) => [part, { detail: m.detail ?? "", failed_at: iso(m.failed_at) }]));
  return json({ health: h, details, status: s, metrics: Boolean(env.METRICS), measuring: measuring(env) });
}
