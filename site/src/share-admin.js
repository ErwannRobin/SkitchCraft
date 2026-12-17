// The Cloud tab of /admin (src/admin.js checks the password): activity and storage figures, every shared picture and its
// preview, the reports to review, the security log, and the actions on a publication or its owner. Every action is kept
// in the events table (the removal log).
import { json } from "./shared.js";
import { addresses, endPublication, limits, logEvent } from "./share.js";
import { setPlan } from "./share-plans.js";
import { isPublicId } from "./share-ids.js";
import { FORMATS } from "./share-image.js";
import { parseSharePath } from "./share-public.js";

const DAY = 24 * 3600_000;
const PAGE_SIZE = 50;
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
const iso = (t) => (t ? new Date(t).toISOString() : null);

const rows = async (env, sql, ...args) => (await env.SHARE_DB.prepare(sql).bind(...args).all()).results;
const one = async (env, sql, ...args) => (await env.SHARE_DB.prepare(sql).bind(...args).first()) ?? {};

/** A count per UTC day of `table.created_at`: [{ day: "YYYY-MM-DD", n }]. `table` is one of ours, never user input. */
const perDay = (env, table) =>
  rows(env, `SELECT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM ${table} GROUP BY day ORDER BY day`);

/**
 * GET /admin/api/share/stats. Views have no history (only counters on each publication), and refusals come from the
 * events table, so they cover the last `eventDays` only.
 */
export async function shareStats(env) {
  if (!env.SHARE_DB) return json({ configured: false });
  const t = now(env);
  const [statuses, stored, owners, publishers, reportStatuses, blocked, uploads, devices, reported, formats, versions, refusals, recent, expiry, guard] =
    await Promise.all([
      rows(env, "SELECT status, COUNT(*) AS n, SUM(page_views) AS page_views, SUM(raw_hits) AS raw_hits FROM publications GROUP BY status"),
      // Identical uploads share one file.
      one(env, "SELECT COALESCE(SUM(bytes), 0) AS n FROM (SELECT MAX(bytes) AS bytes FROM publications WHERE files_dropped = 0 GROUP BY content_hash)"),
      one(env, `SELECT COUNT(*) AS total, COALESCE(SUM(state = 'suspended'), 0) AS suspended, COALESCE(SUM(created_at > ?), 0) AS week,
        COALESCE(SUM(kind = 'account'), 0) AS accounts, COALESCE(SUM(plan = 'pro'), 0) AS pro FROM owners WHERE merged_into IS NULL`, t - 7 * DAY),
      one(env, "SELECT COUNT(DISTINCT owner_id) AS n FROM publications WHERE created_at > ?", t - 30 * DAY),
      rows(env, "SELECT status, COUNT(*) AS n FROM reports GROUP BY status"),
      one(env, "SELECT COUNT(*) AS n FROM blocked_hashes"),
      perDay(env, "publications"),
      perDay(env, "owners"),
      perDay(env, "reports"),
      rows(env, "SELECT rendition_format AS name, COUNT(*) AS n FROM publications GROUP BY name"),
      rows(env, "SELECT app_version AS name, COUNT(*) AS n FROM publications GROUP BY name"),
      rows(env, "SELECT detail AS name, COUNT(*) AS n FROM events WHERE kind = 'refused' GROUP BY name"),
      one(env, "SELECT COALESCE(SUM(bytes), 0) AS bytes, COUNT(*) AS attempts FROM events WHERE kind = 'attempt' AND created_at > ?", t - DAY),
      one(env, `SELECT COALESCE(SUM(status = 'active' AND expires_at < ?), 0) AS soon,
        COALESCE(SUM(status = 'expired' AND files_dropped = 0), 0) AS grace FROM publications`, t + 30 * DAY),
      one(env, "SELECT MAX(created_at) AS at FROM events WHERE kind = 'expiry_guard'"),
    ]);
  const byStatus = (list) => Object.fromEntries(list.map((r) => [r.status, r.n]));
  return json({
    configured: true,
    uploads_disabled: env.SHARE_DISABLED === "1",
    salt_missing: !env.SHARE_SALT,
    publications: byStatus(statuses),
    page_views: statuses.reduce((n, r) => n + Number(r.page_views ?? 0), 0),
    raw_hits: statuses.reduce((n, r) => n + Number(r.raw_hits ?? 0), 0),
    stored_bytes: stored.n,
    owners: { ...owners, publishers: publishers.n },
    reports: byStatus(reportStatuses),
    blocked: blocked.n,
    per_day: { uploads, devices, reports: reported },
    formats,
    versions,
    refusals,
    last_24h: recent,
    expiring_soon: expiry.soon,
    in_grace: expiry.grace,
    expiry_guard_at: iso(guard.at),
    limits: limits(env),
  });
}

const ITEM_FIELDS = `p.id, p.public_id, p.slug, p.title, p.status, p.rendition_format, p.rendition_width, p.rendition_height,
  p.rendition_bytes, p.created_at, p.last_viewed_at, p.expires_at, p.ended_at, p.end_reason, p.files_dropped,
  p.page_views, p.raw_hits, p.traffic_day, p.hits_today, p.bytes_today, p.app_version, p.content_hash, o.namespace,
  o.state AS owner_state, o.kind AS owner_kind, o.plan AS owner_plan, p.recipe, (SELECT COUNT(*) FROM reports r WHERE r.publication_id = p.id AND r.status = 'open') AS open_reports`;

function item(origin, t, row) {
  const { id, ...r } = row; // the internal id stays inside
  const today = r.traffic_day === new Date(t).toISOString().slice(0, 10);
  return {
    ...r,
    ...addresses(origin, r),
    created_at: iso(r.created_at),
    last_viewed_at: iso(r.last_viewed_at),
    expires_at: iso(r.expires_at),
    ended_at: iso(r.ended_at),
    views: r.page_views + r.raw_hits,
    hits_today: today ? r.hits_today : 0,
    bytes_today: today ? r.bytes_today : 0,
  };
}

const SORTS = {
  newest: "p.created_at DESC",
  views: "p.page_views + p.raw_hits DESC, p.created_at DESC",
  today: "CASE WHEN p.traffic_day = ? THEN p.hits_today ELSE 0 END DESC, p.created_at DESC",
  size: "p.rendition_bytes DESC, p.created_at DESC",
  viewed: "p.last_viewed_at DESC, p.created_at DESC",
};
const STATUSES = new Set(["active", "expired", "deleted", "removed"]);

/** The WHERE condition of a search: a pasted share address, else text of the title, slug, public id or namespace. */
function search(q) {
  let pathname = null;
  try {
    pathname = new URL(q).pathname;
  } catch {
    if (q.startsWith("/")) pathname = q;
  }
  const path = pathname && parseSharePath(pathname);
  if (path?.kind === "id") return ["p.public_id = ?", [path.id]];
  if (path?.kind === "slug") return ["o.namespace = ? AND p.slug = ?", [path.namespace, path.slug]];
  if (path?.kind === "profile") return ["o.namespace = ?", [path.namespace]];
  // instr, not LIKE: D1 limits a LIKE pattern to 50 bytes.
  return ["instr(lower(p.title || ' ' || p.slug || ' ' || p.public_id || ' ' || o.namespace), lower(?)) > 0", [q]];
}

/**
 * GET /admin/api/share/publications?q=&status=&owner=<namespace>&reported=1&sort=&offset=
 * → { publications, total, page_size }
 */
export async function sharePublications(request, env) {
  if (!env.SHARE_DB) return json({ publications: [], total: 0, page_size: PAGE_SIZE });
  const url = new URL(request.url);
  const param = (name) => (url.searchParams.get(name) ?? "").trim();
  const where = [];
  const args = [];
  const add = (sql, ...values) => {
    where.push(sql);
    args.push(...values);
  };
  if (STATUSES.has(param("status"))) add("p.status = ?", param("status"));
  if (param("owner")) add("o.namespace = ?", param("owner"));
  if (param("reported") === "1") add("EXISTS (SELECT 1 FROM reports r WHERE r.publication_id = p.id AND r.status = 'open')");
  if (param("q")) {
    const [sql, values] = search(param("q").slice(0, 200));
    add(sql, ...values);
  }
  const from = `FROM publications p JOIN owners o ON o.id = p.owner_id${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`;
  const sort = Object.hasOwn(SORTS, param("sort")) ? param("sort") : "newest";
  const t = now(env);
  const sortArgs = sort === "today" ? [new Date(t).toISOString().slice(0, 10)] : [];
  const offset = Math.max(0, Math.trunc(Number(param("offset")) || 0));
  const [{ n: total }, list] = await Promise.all([
    one(env, `SELECT COUNT(*) AS n ${from}`, ...args),
    rows(env, `SELECT ${ITEM_FIELDS} ${from} ORDER BY ${SORTS[sort]} LIMIT ${PAGE_SIZE} OFFSET ?`, ...args, ...sortArgs, offset),
  ]);
  return json({ publications: list.map((r) => item(url.origin, t, r)), total, page_size: PAGE_SIZE });
}

/** GET /admin/api/share/publication?id=<public id>: one publication, its reports and its owner. */
export async function sharePublication(request, env) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  if (!env.SHARE_DB || !isPublicId(id)) return json({ error: "bad_request" }, 400);
  const row = await env.SHARE_DB.prepare(`SELECT ${ITEM_FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.public_id = ?`).bind(id).first();
  if (!row) return json({ error: "not_found" }, 404);
  const [reports, owner, blocked] = await Promise.all([
    rows(env, "SELECT id, reason, message, email, status, created_at FROM reports WHERE publication_id = ? ORDER BY created_at DESC LIMIT 100", row.id),
    one(env, `SELECT o.created_at, COUNT(p.id) AS publications, COALESCE(SUM(p.status = 'active'), 0) AS active,
      COALESCE(SUM(p.status = 'removed'), 0) AS removed
      FROM owners o LEFT JOIN publications p ON p.owner_id = o.id WHERE o.namespace = ?`, row.namespace),
    one(env, "SELECT 1 AS x FROM blocked_hashes WHERE content_hash = ?", row.content_hash),
  ]);
  return json({
    publication: item(url.origin, now(env), row),
    reports: reports.map((r) => ({ ...r, created_at: iso(r.created_at) })),
    owner: { ...owner, created_at: iso(owner.created_at) },
    blocked: Boolean(blocked.x),
  });
}

/**
 * GET /admin/api/share/file?id=<public id>: the picture, for the preview. Unlike the public addresses it counts no view
 * (so it never moves the expiry nor uses the daily ceiling) and also shows what answers 410 while its file is still
 * stored (a suspended owner, an expired picture in its grace period).
 */
export async function shareFile(request, env, headers) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!env.SHARE_DB || !env.SHARE || !isPublicId(id)) return json({ error: "bad_request" }, 400);
  const row = await env.SHARE_DB.prepare("SELECT slug, rendition_key, rendition_format, files_dropped FROM publications WHERE public_id = ?").bind(id).first();
  const object = row && !row.files_dropped ? await env.SHARE.get(row.rendition_key) : null;
  if (!object) return json({ error: "not_found" }, 404);
  const format = FORMATS[row.rendition_format];
  return new Response(request.method === "HEAD" ? null : await object.arrayBuffer(), {
    headers: {
      ...headers,
      "Content-Type": format.mime,
      "Content-Disposition": `inline; filename="${row.slug}.${format.ext}"`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

/** GET /admin/api/share/log: the latest events (kept `eventDays` days; upload attempts left out) and the blocked files. */
export async function shareLog(env) {
  if (!env.SHARE_DB) return json({ events: [], blocked: [] });
  const [events, blocked] = await Promise.all([
    rows(env, `SELECT e.kind, e.detail, e.bytes, e.created_at, substr(e.ip_hash, 1, 8) AS address, o.namespace
      FROM events e LEFT JOIN owners o ON o.id = e.owner_id WHERE e.kind != 'attempt' ORDER BY e.created_at DESC, e.id DESC LIMIT 300`),
    rows(env, "SELECT content_hash, reason, created_at FROM blocked_hashes ORDER BY created_at DESC LIMIT 500"),
  ]);
  const dated = (list) => list.map((r) => ({ ...r, created_at: iso(r.created_at) }));
  return json({ events: dated(events), blocked: dated(blocked) });
}

/** GET /admin/api/share/reports: open reports first, newest first. */
export async function shareReports(request, env) {
  if (!env.SHARE_DB) return json({ reports: [] });
  const origin = new URL(request.url).origin;
  const { results } = await env.SHARE_DB.prepare(
    `SELECT r.id, r.reason, r.message, r.email, r.status AS report_status, r.created_at, p.public_id, p.slug, p.title,
       p.status, p.rendition_format, p.content_hash, o.namespace, o.state AS owner_state,
       (SELECT COUNT(*) FROM reports r2 WHERE r2.publication_id = r.publication_id) AS reports
     FROM reports r JOIN publications p ON p.id = r.publication_id JOIN owners o ON o.id = p.owner_id
     ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT 500`,
  ).all();
  return json({
    reports: results.map((r) => ({ ...r, created_at: new Date(r.created_at).toISOString(), ...addresses(origin, r) })),
  });
}

const ACTIONS = new Set(["remove", "suspend_owner", "reactivate_owner", "block_hash", "dismiss_report", "set_pro", "set_free"]);

/**
 * POST /admin/api/share/action { id: public id, action, reason?, report? }:
 *   remove           the publication answers 410 and its files are deleted
 *   suspend_owner    the owner cannot publish, and all their publications answer 410
 *   reactivate_owner undoes a suspension
 *   block_hash       the same file cannot be uploaded again, and every publication of it is removed
 *   dismiss_report   closes a report with no action
 *   set_pro, set_free the owner's plan, by hand (a gift, a refund); a Stripe subscription event sets it again
 * and { action: "unblock_hash", hash }: the file may be uploaded again (what was removed stays removed).
 */
export async function shareAction(body, env, ctx) {
  if (!env.SHARE_DB) return json({ error: "unavailable" }, 503);
  const { id, action } = body;
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 200) : "";
  if (action === "unblock_hash") {
    if (typeof body.hash !== "string" || !/^[0-9a-f]{64}$/.test(body.hash)) return json({ error: "bad_request" }, 400);
    const { meta } = await env.SHARE_DB.prepare("DELETE FROM blocked_hashes WHERE content_hash = ?").bind(body.hash).run();
    if (!meta.changes) return json({ error: "not_found" }, 404);
    await logEvent(env, "admin_unblock_hash", { detail: body.hash }).run();
    return json({ ok: true });
  }
  if (!isPublicId(id) || !ACTIONS.has(action)) return json({ error: "bad_request" }, 400);
  const db = env.SHARE_DB;
  const row = await db.prepare("SELECT id, owner_id, status, content_hash, master_key, rendition_key, rendition_version, sidecar_key, document_key FROM publications WHERE public_id = ?").bind(id).first();
  if (!row) return json({ error: "not_found" }, 404);
  const t = Date.now();
  if (action === "remove" || action === "block_hash") {
    if (row.status === "active" || row.status === "expired") await endPublication(env, ctx, row, "removed", reason || "admin");
    if (action === "block_hash") {
      await db.prepare("INSERT OR IGNORE INTO blocked_hashes (content_hash, reason, created_at) VALUES (?, ?, ?)").bind(row.content_hash, reason || "admin", t).run();
      // Every other copy of the same file (other devices, other titles) goes too; the last one ended drops the file.
      const { results } = await db.prepare(
        "SELECT id, owner_id, status, content_hash, master_key, rendition_key, rendition_version, sidecar_key, document_key FROM publications WHERE content_hash = ? AND status IN ('active', 'expired') LIMIT 1000",
      ).bind(row.content_hash).all();
      for (const other of results) await endPublication(env, ctx, other, "removed", reason || "admin");
    }
  } else if (action === "suspend_owner" || action === "reactivate_owner") {
    await db.prepare("UPDATE owners SET state = ? WHERE id = ?").bind(action === "suspend_owner" ? "suspended" : "active", row.owner_id).run();
  } else if (action === "set_pro" || action === "set_free") {
    await setPlan(env, ctx, env.SITE_ORIGIN ?? "https://skitchcraft.com", row.owner_id, action === "set_pro" ? "pro" : "free", "admin");
  }
  const reportStatus = action === "dismiss_report" ? "dismissed" : "actioned";
  if (Number.isInteger(body.report)) await db.prepare("UPDATE reports SET status = ? WHERE id = ? AND publication_id = ?").bind(reportStatus, body.report, row.id).run();
  else if (!["reactivate_owner", "set_pro", "set_free"].includes(action)) await db.prepare("UPDATE reports SET status = ? WHERE publication_id = ? AND status = 'open'").bind(reportStatus, row.id).run();
  await logEvent(env, `admin_${action}`, { ownerId: row.owner_id, detail: `${id} ${reason}` }).run();
  return json({ ok: true });
}
