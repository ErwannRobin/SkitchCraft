// Cloudflare Worker: serves the static site (from ./public) and handles the API:
//   POST /api/waitlist   beta sign-ups (Workers KV)
//   POST /api/feedback   messages from the app (Workers KV, same namespace, `feedback:` keys)
//   GET  /download/*     beta builds and the updater manifest (R2); each download is counted (Workers KV, `download:` keys)
//   GET  /github         a redirect to the repository; each click is counted (Workers KV, `click:` keys, src/clicks.js)
//   GET  /changelog      the releases and the open ideas, written into the page (src/changelog.js)
//   GET  /admin/*        the waitlist, the feedback and the downloads, behind a password (src/admin.js)
//   GET /api/share/config  the service configuration: limits, plans, features, addresses, notices (src/cloud-config.js)
//   /api/share/*, /s/*, /@*  SkitchCraft Cloud: published pictures (src/share.js, src/share-public.js; D1 and R2)
//   /api/account/*, /account/*, /api/stripe/webhook  SkitchCraft Cloud accounts and the Pro plan (src/account.js,
//                            src/billing.js)
//   /library, /library/*, /api/account/web-link  the web library: every shared picture with its details and actions
//                            (src/library.js)
//   GET /api/health, GET /api/status  health and indicators of the cloud for the outside status page (src/health.js);
//                            every request of the cloud is measured on the way out (recordRequest)
// and makes the pages readable by AI agents (src/agents.js): Markdown on request, Link headers, the API catalog.
import { SCREENSHOT_PATH, isDisposableEmail, json, normalizeEmail, normalizePlatform, sanitizeTag, waitlistMeta } from "./shared.js";
import { handleFeedback, handleScreenshot } from "./feedback.js";
import { handleDownload } from "./downloads.js";
import { CLICK_LINKS, handleClick } from "./clicks.js";
import { handleChangelog } from "./changelog.js";
import { handleVideo, isVideo } from "./video.js";
import { handleAdmin, isAdmin } from "./admin.js";
import { API_CATALOG, handleApiCatalog, handlePage, isPage } from "./agents.js";
import { handleShareApi } from "./share.js";
import { handleSharePublic, isSharePath } from "./share-public.js";
import { runShareJobs } from "./share-jobs.js";
import { handleAccountApi, handleAccountPage } from "./account.js";
import { handleStripeWebhook } from "./billing.js";
import { handleLibrary, handleWebLinkApi } from "./library.js";
import { localizeError } from "./api-errors.js";
import { upgradeGate } from "./client.js";
import { pageLanguage } from "./share-public.js";
import { translator } from "./account.js";
import { handleConfig } from "./cloud-config.js";
import { countryOf } from "./billing.js";
import { handleHealth, handleStatus, observed, recordRequest, snapshotStatus } from "./health.js";

export { json, normalizeEmail, normalizePlatform, sanitizeTag };

const MAX_BODY_BYTES = 2048;

function isSameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  if (origin === null) return true;
  try {
    return new URL(origin).host === url.host;
  } catch {
    return false; // "null" and other unparsable origins
  }
}

export async function handleWaitlist(request, env) {
  const url = new URL(request.url);
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  if (!isSameOrigin(request, url)) return json({ error: "forbidden" }, 403);

  const declared = Number(request.headers.get("Content-Length") ?? 0);
  if (declared > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request" }, 400);

  // Honeypot: look like a success, store nothing.
  if (typeof body.website === "string" && body.website !== "") return json({ ok: true });

  const email = normalizeEmail(body.email);
  if (!email) return json({ error: "invalid_email" }, 400);
  // The beta link goes to this address: a throwaway inbox would be gone by then.
  if (isDisposableEmail(email)) return json({ error: "disposable_email" }, 400);

  const key = `email:${email}`;
  try {
    // Never overwrite and never tell the caller whether the address was already known.
    if ((await env.WAITLIST.get(key)) === null) {
      const record = {
        email,
        platform: normalizePlatform(body.platform),
        source: sanitizeTag(body.source),
        locale: sanitizeTag(body.locale),
        country: request.cf?.country ?? null,
        createdAt: new Date().toISOString(),
      };
      await env.WAITLIST.put(key, JSON.stringify(record), { metadata: waitlistMeta(record) });
    }
  } catch (error) {
    console.error("waitlist storage failed", error?.name); // no address in logs
    return json({ error: "unavailable" }, 500);
  }
  return json({ ok: true });
}

/**
 * The cloud API (/api/share/*, /api/account*): an app older than MIN_APP_VERSION gets 426 (src/client.js), and every
 * error answer carries its sentences in the request's language when the site has them (src/api-errors.js).
 */
async function cloudApi(request, env, handle) {
  const response = upgradeGate(request, env) ?? (await handle());
  if (response.status < 400) return response;
  return localizeError(response, await translator(pageLanguage(request)));
}

// The daily job's schedule (wrangler.jsonc, triggers); the other one, every five minutes, writes the status snapshot.
export const DAILY_CRON = "17 3 * * *";

async function route(request, env, ctx) {
  const { pathname } = new URL(request.url);
  if (pathname === "/api/waitlist") return handleWaitlist(request, env);
  if (pathname === "/api/feedback") return handleFeedback(request, env);
  if (pathname.startsWith(SCREENSHOT_PATH)) return handleScreenshot(request, env);
  if (pathname.startsWith("/download/")) return handleDownload(request, env, ctx);
  if (Object.hasOwn(CLICK_LINKS, pathname)) return handleClick(request, env, ctx);
  if (/^(\/[a-z]{2})?\/changelog$/.test(pathname)) return handleChangelog(request, env, ctx);
  if (isAdmin(pathname)) return handleAdmin(request, env);
  // The configuration is never gated: it is what tells an old app to update (min_app_version).
  if (pathname === "/api/share/config") {
    const lang = pageLanguage(request);
    return handleConfig(request, env, { lang, t: await translator(lang), country: countryOf(request) });
  }
  if (pathname.startsWith("/api/share/")) return cloudApi(request, env, () => handleShareApi(request, env, ctx));
  if (pathname === "/api/account/web-link") return cloudApi(request, env, () => handleWebLinkApi(request, env));
  if (pathname === "/api/account" || pathname.startsWith("/api/account/")) return cloudApi(request, env, () => handleAccountApi(request, env, ctx));
  if (pathname === "/api/stripe/webhook") return handleStripeWebhook(request, env, ctx);
  if (pathname === "/api/health") return handleHealth(request, env);
  if (pathname === "/api/status") return handleStatus(request, env);
  if (pathname.startsWith("/api/")) return json({ error: "not_found" }, 404);
  if (pathname === API_CATALOG) return handleApiCatalog(request);
  if (pathname === "/library" || pathname.startsWith("/library/")) return handleLibrary(request, env, ctx);
  if (isVideo(pathname)) return handleVideo(request, env);
  if (isPage(pathname)) return handlePage(request, env);
  if (isSharePath(pathname)) return handleSharePublic(request, env, ctx);
  if (pathname.startsWith("/account/")) return handleAccountPage(request, env);
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env, ctx) {
    const started = Date.now();
    try {
      const response = await route(request, env, ctx);
      recordRequest(env, request, response.status, Date.now() - started);
      return response;
    } catch (error) {
      recordRequest(env, request, 500, Date.now() - started);
      throw error;
    }
  },
  // Daily (DAILY_CRON): retention of shared pictures (src/share-jobs.js), observed for /api/health. Every five minutes:
  // the snapshot of /api/status (src/health.js).
  async scheduled(event, env, ctx) {
    if (event.cron === DAILY_CRON || event.cron === undefined) {
      const job = observed(env, "daily_job", () => runShareJobs(env, event.scheduledTime));
      ctx.waitUntil(job.then((r) => console.log("share jobs", JSON.stringify(r)), (e) => console.error("share jobs failed", e?.name, String(e?.message).slice(0, 120))));
    } else {
      ctx.waitUntil(snapshotStatus(env).then((r) => console.log("status snapshot", JSON.stringify(r)), (e) => console.error("status snapshot failed", String(e?.message).slice(0, 120))));
    }
  },
};
