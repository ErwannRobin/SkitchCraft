// The daily job of SkitchCraft Cloud (Cron Trigger in wrangler.jsonc): retention and clean-up.
//   1. Active publications not viewed for 12 months (expires_at passed) become `expired`: their addresses answer 410.
//      If a run would expire an abnormal share of the active publications at once (broken view counting, a wrong
//      clock), it expires nothing, logs it and waits for a person (docs/cloud-implementation-progress.md, decision 7).
//   2. The files of expired publications are deleted after a grace period (graceDays), so a mistake can be undone.
//   3. Security events older than eventDays are deleted (hashed addresses are not kept longer).
import { dropFiles, limits, logEvent, purgeCache } from "./share.js";

const DAY = 24 * 3600_000;
const BATCH = 500;
// At most this share of the active publications may expire in one run (and never more than MAX_EXPIRE_PER_RUN).
const MAX_EXPIRE_SHARE = 0.1;
const MIN_EXPIRE_GUARD = 50;

export async function runShareJobs(env, at = Date.now()) {
  if (!env.SHARE_DB || !env.SHARE) return { skipped: true };
  const L = limits(env);
  const db = env.SHARE_DB;
  const report = { expired: 0, dropped: 0, events: 0, guard: false };

  const active = Number((await db.prepare("SELECT COUNT(*) AS n FROM publications WHERE status = 'active'").first())?.n ?? 0);
  const due = Number((await db.prepare("SELECT COUNT(*) AS n FROM publications WHERE status = 'active' AND expires_at < ?").bind(at).first())?.n ?? 0);
  if (due > Math.max(MIN_EXPIRE_GUARD, active * MAX_EXPIRE_SHARE)) {
    report.guard = true;
    console.error("share expiry stopped: too many publications due", due, active);
    await logEvent(env, "expiry_guard", { detail: `${due}/${active}` }).run();
  } else if (due > 0) {
    const { results } = await db.prepare("SELECT id, rendition_key, rendition_version FROM publications WHERE status = 'active' AND expires_at < ? LIMIT ?").bind(at, BATCH).all();
    for (const row of results) {
      await db.prepare("UPDATE publications SET status = 'expired', ended_at = ?, end_reason = 'no_views' WHERE id = ? AND status = 'active'").bind(at, row.id).run();
      await purgeCache(row);
      report.expired++;
    }
  }

  const { results: old } = await db.prepare(
    "SELECT id, master_key, rendition_key, sidecar_key FROM publications WHERE status = 'expired' AND files_dropped = 0 AND ended_at < ? LIMIT ?",
  ).bind(at - L.graceDays * DAY, BATCH).all();
  for (const row of old) {
    await dropFiles(env, row);
    await db.prepare("UPDATE publications SET files_dropped = 1 WHERE id = ?").bind(row.id).run();
    report.dropped++;
  }

  const purged = await db.prepare("DELETE FROM events WHERE created_at < ?").bind(at - L.eventDays * DAY).run();
  report.events = purged?.meta?.changes ?? 0;
  return report;
}
