// The daily job of SkitchCraft Cloud (Cron Trigger in wrangler.jsonc): retention and clean-up.
//   1. Active publications not viewed for 12 months (expires_at passed) become `expired`: their addresses answer 410.
//      If a run would expire an abnormal share of the active publications at once (broken view counting, a wrong
//      clock), it expires nothing, logs it and waits for a person (docs/cloud-implementation-progress.md, decision 7).
//   2. The files of expired publications are deleted after a grace period (graceDays), so a mistake can be undone; the
//      files of deleted publications and accounts whose clean-up was interrupted are deleted too.
//   3. Security events older than eventDays are deleted (hashed addresses are not kept longer).
//   4. Stage 2: a paid plan's (Pro, Studio) pictures never expire; renditions are brought to what each owner's plan asks for (the
//      strip that a plan change or a failed render left to do), and sign-in requests older than a day are deleted.
//   5. Issue #287 §3.9: the expiry and grace reminders are mailed, the storage reminders re-armed (src/messages.js).
import { dropFiles, limits, logEvent, purgeCache } from "./share.js";
import { reconcileRenditions } from "./share-plans.js";
import { emptyTrash } from "./account.js";
import { runMailJobs } from "./messages.js";

// Publications that can expire: those of owners who are not Pro.
// A version in another language ends with its main one.
const EXPIRABLE = "status = 'active' AND base_id IS NULL AND expires_at < ? AND owner_id NOT IN (SELECT id FROM owners WHERE plan != 'free')";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const BATCH = 500;
// At most this share of the active publications may expire in one run (and never more than MAX_EXPIRE_PER_RUN).
const MAX_EXPIRE_SHARE = 0.1;
const MIN_EXPIRE_GUARD = 50;

export async function runShareJobs(env, at = Date.now(), origin = env.SITE_ORIGIN ?? "https://skitchcraft.com") {
  if (!env.SHARE_DB || !env.SHARE) return { skipped: true };
  const L = limits(env);
  const db = env.SHARE_DB;
  const report = { expired: 0, dropped: 0, events: 0, guard: false, renditions: null, sign_ins: 0, web_links: 0, web_sessions: 0 };

  const active = Number((await db.prepare("SELECT COUNT(*) AS n FROM publications WHERE status = 'active'").first())?.n ?? 0);
  const due = Number((await db.prepare(`SELECT COUNT(*) AS n FROM publications WHERE ${EXPIRABLE}`).bind(at).first())?.n ?? 0);
  if (due > Math.max(MIN_EXPIRE_GUARD, active * MAX_EXPIRE_SHARE)) {
    report.guard = true;
    console.error("share expiry stopped: too many publications due", due, active);
    await logEvent(env, "expiry_guard", { detail: `${due}/${active}` }).run();
  } else if (due > 0) {
    const { results } = await db.prepare(`SELECT id, rendition_key, rendition_version FROM publications WHERE ${EXPIRABLE} LIMIT ?`).bind(at, BATCH).all();
    for (const row of results) {
      await db.prepare("UPDATE publications SET status = 'expired', ended_at = ?, end_reason = 'no_views' WHERE (id = ? OR base_id = ?) AND status = 'active'").bind(at, row.id, row.id).run();
      await purgeCache(row);
      report.expired++;
    }
  }

  // Expired past the grace period, and deleted or removed ones whose files an interruption left (they go at once).
  const { results: old } = await db.prepare(
    "SELECT id, master_key, rendition_key, sidecar_key, document_key FROM publications WHERE files_dropped = 0 AND ((status = 'expired' AND ended_at < ?) OR (status IN ('deleted', 'removed') AND ended_at < ?)) LIMIT ?",
  ).bind(at - L.graceDays * DAY, at - HOUR, BATCH).all();
  for (const row of old) {
    await dropFiles(env, row);
    await db.prepare("UPDATE publications SET files_dropped = 1 WHERE id = ?").bind(row.id).run();
    report.dropped++;
  }

  report.trash = await emptyTrash(env);

  const purged = await db.prepare("DELETE FROM events WHERE created_at < ?").bind(at - L.eventDays * DAY).run();
  report.events = purged?.meta?.changes ?? 0;

  const signIns = await db.prepare("DELETE FROM sign_ins WHERE created_at < ?").bind(at - DAY).run();
  report.sign_ins = signIns?.meta?.changes ?? 0;
  // The library's sign-in links (they hold the e-mail address typed) only matter for an hour; its sessions, until they
  // end.
  const webLinks = await db.prepare("DELETE FROM web_links WHERE created_at < ?").bind(at - DAY).run();
  report.web_links = webLinks?.meta?.changes ?? 0;
  const webSessions = await db.prepare("DELETE FROM web_sessions WHERE expires_at < ? OR revoked_at IS NOT NULL").bind(at).run();
  report.web_sessions = webSessions?.meta?.changes ?? 0;
  report.renditions = await reconcileRenditions(env, origin, { limit: 200 });
  report.mails = await runMailJobs(env, at, origin);
  return report;
}
