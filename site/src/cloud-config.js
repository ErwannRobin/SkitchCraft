// The service configuration (issue #287, 5.3 B; docs/cloud-compatibility.md): every fact the apps show or obey comes
// from here, so that a released app needs no update when a limit, a price or a plan changes (C3).
//   GET /api/share/config   public, no key, cacheable (5 minutes). Body:
//     api              1 (the contract's number; changes only by additions)
//     min_app_version  the oldest app that may use the service (MIN_APP_VERSION), or null
//     limits           what an upload may be (bytes, pixels, the editable copy, the title) and the sizes of the library
//     plans            an ordered list (by rank): { id, label, rank, storage, strip, retention_days, features, prices,
//                      available }. `prices` is { month, year }, display strings in the buyer's currency (as the
//                      account's `prices`), or null for a free plan. `available` false: listed, never offered for sale.
//                      An app draws as many plans as are listed, in this order, and needs no plan's name.
//     features         what the service offers now (a switch that turns a feature off for every app at once)
//     urls             addresses of the site the app links to (C2: the app never builds them); null when there is none
//     notices          [{ id, level: info | warning | error, text, action?: { label, url } }]: NOTICES (below)
// Labels and texts follow Accept-Language where the site has a translation, else English.
// Notices (NOTICES, a Worker variable): a JSON list of { id, level, text, action?, plans? }. `text` (and the action's
// `label`) is a string or a map { en, fr, … } by language. `plans` (optional) limits a notice to accounts on those
// plans; the configuration shows only the notices without `plans`. A level the apps do not know shows as `info`.
import { json } from "./shared.js";
import { apiError } from "./api-errors.js";
import { limits } from "./share.js";
import { planStorage, watermarkEnabled } from "./share-plans.js";
import { billingConfigured, planOnSale, planPrices } from "./billing.js";

export const API_VERSION = 1;
export const NOTICE_LEVELS = new Set(["info", "warning", "error"]);

// Library sizes that later missions build (5.3 G, H, R). Guesses until those missions fix them (decisions log).
// TODO(#287 1.4): confirm when folders and tags are built.
const LIBRARY_LIMITS = {
  folders_max: 1000, // guess
  folder_depth: 5,
  tags_per_picture: 20, // guess
  tag_name_length: 40, // guess
};

/**
 * The plans, in order. Free, Pro and Studio today; a new plan is one more entry, and an app shows it with no update.
 * Studio is listed but not offered (`available` false) until its Stripe prices are set (decision 6).
 */
export function planCatalog(env, country = null) {
  const L = limits(env);
  const all = ["links", "web_library", "full_sync"];
  return [
    { id: "free", label: "Free", rank: 0, strip: watermarkEnabled(env), retention_days: L.retentionDays, features: all, available: true },
    { id: "pro", label: "Pro", rank: 1, strip: false, retention_days: null, features: [...all, "no_strip", "no_expiry"] },
    { id: "studio", label: "Studio", rank: 2, strip: false, retention_days: null, features: [...all, "no_strip", "no_expiry"] },
  ].map((p) => ({
    ...p,
    storage: planStorage(L, p.id),
    prices: planPrices(env, p.id, country),
    available: p.available ?? planOnSale(env, p.id),
  }));
}

/** The plan of an id, or an entry for a plan this Worker does not list (its id as label, rank 0). */
export function planOf(catalog, id) {
  return catalog.find((p) => p.id === id) ?? { id, label: String(id ?? ""), rank: 0, strip: false, retention_days: null, features: [], prices: null, available: false };
}

/** The ids of the plans above `id` that can be bought now. */
export function upgradesFrom(catalog, id) {
  const rank = planOf(catalog, id).rank;
  return catalog.filter((p) => p.rank > rank && p.available && p.prices).map((p) => p.id);
}

const textIn = (value, lang) => {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") return value[lang] ?? value.en ?? Object.values(value).find((v) => typeof v === "string") ?? "";
  return "";
};

/** One notice in the language `lang`, or null when it is not usable (no id or no text). */
export function cleanNotice(n, lang) {
  if (!n || typeof n !== "object" || typeof n.id !== "string" || !n.id.trim()) return null;
  const text = textIn(n.text, lang).slice(0, 500);
  if (!text.trim()) return null;
  const out = { id: n.id.slice(0, 64), level: typeof n.level === "string" && n.level ? n.level.slice(0, 16) : "info", text };
  const url = typeof n.action?.url === "string" && /^https:\/\//.test(n.action.url) ? n.action.url.slice(0, 2048) : null;
  if (url) out.action = { label: textIn(n.action.label, lang).slice(0, 80), url };
  return out;
}

/** The notices of NOTICES for `plan` (null: those for everybody only). */
export function notices(env, lang, plan = null) {
  let list = [];
  try {
    list = typeof env.NOTICES === "string" ? JSON.parse(env.NOTICES) : env.NOTICES ?? [];
  } catch {
    list = [];
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((n) => !Array.isArray(n?.plans) || (plan !== null && n.plans.includes(plan)))
    .map((n) => cleanNotice(n, lang))
    .filter(Boolean)
    .slice(0, 10);
}

/** Addresses of the site. `/pricing` and the terms do not exist yet: the pricing goes to /cloud, the terms are null. */
export function siteUrls(env, origin) {
  const status = typeof env.STATUS_URL === "string" && /^https:\/\//.test(env.STATUS_URL) ? env.STATUS_URL : null;
  return {
    cloud: `${origin}/cloud`,
    pricing: `${origin}/cloud`, // TODO(#287 package 9): `${origin}/pricing` once the page exists
    terms: null, // TODO(#287 package 9): the terms page
    privacy: `${origin}/privacy`,
    help: `${origin}/feedback`,
    status,
    download: `${origin}/#download`,
  };
}

/** The configuration body. `t` translates the English labels (src/account.js, translator). */
export function serviceConfig(env, { origin, lang = "en", t = (s) => s, country = null }) {
  const L = limits(env);
  const min = typeof env.MIN_APP_VERSION === "string" && env.MIN_APP_VERSION.trim() ? env.MIN_APP_VERSION.trim() : null;
  return {
    api: API_VERSION,
    min_app_version: min,
    limits: {
      max_bytes: L.maxBytes,
      max_pixels: L.maxPixels,
      max_document_bytes: L.maxDocumentBytes,
      title_length: L.maxTitle,
      uploads_per_hour: L.deviceHour,
      uploads_per_day: L.deviceDay,
      page_max: L.listMax, // GET /exports?limit= at most (5.3 G)
      batch_max: L.batchMax, // POST /exports/batch ids at most (decision 9)
      ...LIBRARY_LIMITS,
    },
    plans: planCatalog(env, country).map((p) => ({ ...p, label: t(p.label) })),
    features: {
      publish: env.SHARE_DISABLED !== "1",
      documents: true,
      purchases: billingConfigured(env),
      upload_sessions: false,
      video: false,
    },
    urls: siteUrls(env, origin),
    notices: notices(env, lang),
  };
}

export const CONFIG_CACHE = "public, max-age=300";

/** GET /api/share/config. */
export async function handleConfig(request, env, { lang, t, country }) {
  if (request.method !== "GET" && request.method !== "HEAD") return apiError("method_not_allowed", 405, { Allow: "GET, HEAD" });
  const body = serviceConfig(env, { origin: new URL(request.url).origin, lang, t, country });
  const response = json(body, 200, { "Cache-Control": CONFIG_CACHE, Vary: "Accept-Language" });
  return request.method === "HEAD" ? new Response(null, { status: 200, headers: response.headers }) : response;
}
