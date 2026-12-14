// The Shared links section of /admin (src/admin.js checks the password): reports to review, and the actions on a
// publication or its owner. Every action is kept in the events table (the removal log).
import { json } from "./shared.js";
import { addresses, endPublication, logEvent } from "./share.js";
import { isPublicId } from "./share-ids.js";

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

const ACTIONS = new Set(["remove", "suspend_owner", "reactivate_owner", "block_hash", "dismiss_report"]);

/**
 * POST /admin/api/share/action { id: public id, action, reason?, report? }:
 *   remove           the publication answers 410 and its files are deleted
 *   suspend_owner    the owner cannot publish, and all their publications answer 410
 *   reactivate_owner undoes a suspension
 *   block_hash       the same file cannot be uploaded again, and every publication of it is removed
 *   dismiss_report   closes a report with no action
 */
export async function shareAction(body, env, ctx) {
  if (!env.SHARE_DB) return json({ error: "unavailable" }, 503);
  const { id, action } = body;
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 200) : "";
  if (!isPublicId(id) || !ACTIONS.has(action)) return json({ error: "bad_request" }, 400);
  const db = env.SHARE_DB;
  const row = await db.prepare("SELECT id, owner_id, status, content_hash, master_key, rendition_key, rendition_version, sidecar_key FROM publications WHERE public_id = ?").bind(id).first();
  if (!row) return json({ error: "not_found" }, 404);
  const t = Date.now();
  if (action === "remove" || action === "block_hash") {
    if (row.status === "active" || row.status === "expired") await endPublication(env, ctx, row, "removed", reason || "admin");
    if (action === "block_hash") {
      await db.prepare("INSERT OR IGNORE INTO blocked_hashes (content_hash, reason, created_at) VALUES (?, ?, ?)").bind(row.content_hash, reason || "admin", t).run();
      // Every other copy of the same file (other devices, other titles) goes too; the last one ended drops the file.
      const { results } = await db.prepare(
        "SELECT id, owner_id, status, content_hash, master_key, rendition_key, rendition_version, sidecar_key FROM publications WHERE content_hash = ? AND status IN ('active', 'expired') LIMIT 1000",
      ).bind(row.content_hash).all();
      for (const other of results) await endPublication(env, ctx, other, "removed", reason || "admin");
    }
  } else if (action === "suspend_owner" || action === "reactivate_owner") {
    await db.prepare("UPDATE owners SET state = ? WHERE id = ?").bind(action === "suspend_owner" ? "suspended" : "active", row.owner_id).run();
  }
  const reportStatus = action === "dismiss_report" ? "dismissed" : "actioned";
  if (Number.isInteger(body.report)) await db.prepare("UPDATE reports SET status = ? WHERE id = ? AND publication_id = ?").bind(reportStatus, body.report, row.id).run();
  else if (action !== "reactivate_owner") await db.prepare("UPDATE reports SET status = ? WHERE publication_id = ? AND status = 'open'").bind(reportStatus, row.id).run();
  await logEvent(env, `admin_${action}`, { ownerId: row.owner_id, detail: `${id} ${reason}` }).run();
  return json({ ok: true });
}
