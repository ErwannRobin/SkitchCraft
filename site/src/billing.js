// SkitchCraft Cloud, stage 2 (issue #243, docs/decisions.md D21): the Pro subscription, with Stripe. No Stripe library:
// the Worker calls the REST API with fetch.
//   POST /api/account/checkout { interval: "month" | "year", plan?: "pro" | "studio" }  → { url } of a Stripe Checkout
//                                                              page (the app opens it). No `plan` means Pro, forever (S3).
//   POST /api/account/portal                                  → { url } of the Stripe customer portal
//   POST /api/stripe/webhook                                   Stripe's events, signed; they set the plan
// Configuration (Worker secrets and variables): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_MONTH,
// STRIPE_PRICE_YEAR; optional STRIPE_TAX=1 (Stripe Tax computes VAT at checkout) and PRO_PRICES (the prices the app
// shows, JSON). Without the first four, the app offers no purchase and the plan is set from the admin page only.
// Currencies: euro by default. When PRO_PRICES has a "usd" entry (and both Stripe prices have a USD currency option),
// buyers in a dollar country see and pay dollars; the currency comes from Cloudflare's country of the request, and a
// Stripe customer who already pays in one currency keeps it.
// The plan follows the subscription as Stripe describes it now (fetched again on each event: events can come late or
// out of order): active, trialing or past_due is the subscription's plan (Pro, or Studio for a Studio price); anything
// else is Free.
// Studio (issue #287, decision 6) is sold only when STRIPE_PRICE_STUDIO_MONTH and STRIPE_PRICE_STUDIO_YEAR are set too;
// STUDIO_PRICES is what the app shows for it (same shape as PRO_PRICES).
import { json } from "./shared.js";
import { apiError } from "./api-errors.js";
import { logEvent } from "./share.js";
import { isPaid, setPlan } from "./share-plans.js";
import { observe } from "./health.js";
import { subscriptionMails } from "./messages.js";

const STRIPE = "https://api.stripe.com/v1";
/**
 * The Stripe API version of every request (issue #287, 5.3 M), sent as the `Stripe-Version` header so that an account
 * upgrade in the Stripe dashboard never changes the shapes this file reads. The webhook endpoint is pinned to the same
 * version when it is made (site/README.md, step 6). Change both together, after reading Stripe's changelog.
 */
export const STRIPE_API_VERSION = "2026-12-16.endive";
const stripeHeaders = (env, extra = {}) => ({ Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Stripe-Version": STRIPE_API_VERSION, ...extra });
const PRO_STATUSES = new Set(["active", "trialing", "past_due"]);
const TOLERANCE_SECONDS = 300;
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());

export const billingConfigured = (env) => Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.STRIPE_PRICE_MONTH && env.STRIPE_PRICE_YEAR);

/** Countries whose buyers pay in dollars when dollar prices are set (the United States, its territories, and
 * countries that use the dollar). */
const USD_COUNTRIES = new Set(["US", "PR", "GU", "VI", "AS", "MP", "UM", "EC", "SV", "PA", "TL", "FM", "MH", "PW", "BQ", "TC", "VG"]);
const CURRENCIES = ["eur", "usd"];
const DEFAULT_PRO_PRICES = { eur: { month: "€3.99", year: "€39" } };
const DEFAULT_STUDIO_PRICES = { eur: { month: "€9.99", year: "€99" } };

/** Whether Studio can be bought: billing works and both Studio prices are set. */
export const studioConfigured = (env) => billingConfigured(env) && Boolean(env.STRIPE_PRICE_STUDIO_MONTH && env.STRIPE_PRICE_STUDIO_YEAR);

/** Whether a plan can be bought now (Free never is). */
export function planOnSale(env, plan) {
  if (plan === "pro") return billingConfigured(env);
  if (plan === "studio") return studioConfigured(env);
  return false;
}

/** The Stripe price of a plan and interval. */
const priceId = (env, plan, interval) =>
  plan === "studio" ? (interval === "year" ? env.STRIPE_PRICE_STUDIO_YEAR : env.STRIPE_PRICE_STUDIO_MONTH) : interval === "year" ? env.STRIPE_PRICE_YEAR : env.STRIPE_PRICE_MONTH;

/** The plan a Stripe price sells: Studio for a Studio price, else Pro. */
export const planOfPrice = (env, price) => (price && (price === env.STRIPE_PRICE_STUDIO_MONTH || price === env.STRIPE_PRICE_STUDIO_YEAR) ? "studio" : "pro");

/** The country Cloudflare gives for a request (two letters), or null. */
export const countryOf = (request) => {
  const country = request?.cf?.country ?? request?.headers?.get("CF-IPCountry");
  return typeof country === "string" && /^[A-Z]{2}$/.test(country) ? country : null;
};

/** The shown prices of each currency: PRO_PRICES is { eur: { month, year }, usd: { month, year } }, or the older
 * { month, year } (euros only). `plan` "studio" reads STUDIO_PRICES instead. */
function priceTable(env, plan = "pro") {
  const raw = plan === "studio" ? env.STUDIO_PRICES : env.PRO_PRICES;
  const DEFAULT_PRICES = plan === "studio" ? DEFAULT_STUDIO_PRICES : DEFAULT_PRO_PRICES;
  if (!raw) return DEFAULT_PRICES;
  try {
    const value = typeof raw === "string" ? JSON.parse(raw) : raw;
    const flat = typeof value?.month === "string" || typeof value?.year === "string";
    const table = {};
    for (const currency of CURRENCIES) {
      const entry = flat ? (currency === "eur" ? value : null) : value?.[currency];
      if (!entry || typeof entry !== "object") continue;
      const fallback = DEFAULT_PRICES[currency];
      const month = entry.month ?? fallback?.month;
      const year = entry.year ?? fallback?.year;
      if (month == null || year == null) continue;
      table[currency] = { month: String(month).slice(0, 20), year: String(year).slice(0, 20) };
    }
    return table.eur ? table : { ...DEFAULT_PRICES, ...table };
  } catch {
    return DEFAULT_PRICES;
  }
}

/** The currency a buyer from this country pays in: dollars only when dollar prices are set. */
export function currencyFor(env, country) {
  return USD_COUNTRIES.has(country) && priceTable(env).usd ? "usd" : "eur";
}

/** The prices the app shows on its buttons, in the buyer's currency (Stripe Checkout shows the real amount). */
export function proPrices(env, country = null) {
  return priceTable(env)[currencyFor(env, country)];
}

/** The shown prices of any plan, in the buyer's currency (that of Pro); null for Free. */
export function planPrices(env, plan, country = null) {
  if (plan === "pro") return proPrices(env, country);
  if (plan !== "studio") return null;
  const table = priceTable(env, "studio");
  return table[currencyFor(env, country)] ?? table.eur;
}

/** A form-encoded body for Stripe, nested keys written as Stripe expects (`a[b][0][c]`). */
export function stripeForm(params, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") stripeForm(v, name, out);
    else out.append(name, String(v));
  }
  return out;
}

async function stripe(env, method, path, params) {
  const response = await (env.STRIPE_FETCH ?? fetch)(`${STRIPE}${path}`, {
    method,
    headers: stripeHeaders(env, { "Content-Type": "application/x-www-form-urlencoded" }),
    body: params ? stripeForm(params).toString() : undefined,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`stripe ${response.status} ${body?.error?.code ?? ""}`.trim());
  return body;
}

/**
 * Cancels a subscription at once, with no refund (issue #287, 5.3 K: the account is being deleted). A subscription
 * Stripe no longer knows counts as cancelled; any other failure throws, so that the caller deletes nothing.
 */
export async function cancelSubscriptionNow(env, subscriptionId) {
  if (!env.STRIPE_SECRET_KEY) throw new Error("stripe not configured");
  const response = await (env.STRIPE_FETCH ?? fetch)(`${STRIPE}/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    method: "DELETE",
    headers: stripeHeaders(env),
  });
  if (response.ok || response.status === 404) return;
  throw new Error(`stripe ${response.status}`);
}

async function accountOf(env, ownerId) {
  return env.SHARE_DB.prepare("SELECT a.email, a.stripe_customer_id, o.plan FROM accounts a JOIN owners o ON o.id = a.owner_id WHERE a.owner_id = ?").bind(ownerId).first();
}

/** POST /api/account/checkout: a Checkout page for the Pro subscription of the signed-in account. */
export async function handleCheckout(request, env, owner, origin, country = countryOf(request)) {
  if (!billingConfigured(env)) return apiError("unavailable", 503);
  let body = {};
  try {
    body = JSON.parse((await request.text()) || "{}");
  } catch {
    return apiError("bad_request", 400);
  }
  const interval = body?.interval === "year" ? "year" : body?.interval === "month" ? "month" : null;
  if (!interval) return apiError("bad_request", 400);
  // No `plan`: Pro, as the first apps mean it (S3). A plan that is unknown or not on sale is refused.
  const plan = body?.plan === undefined || body?.plan === null ? "pro" : body.plan;
  if (typeof plan !== "string" || !planOnSale(env, plan)) return apiError("plan_unavailable", 409);
  const account = await accountOf(env, owner.id);
  if (!account) return apiError("sign_in_required", 403);
  // An account on a paid plan changes plan in the customer portal (a second checkout would bill twice).
  if (isPaid(account.plan)) return apiError("already_pro", 409);
  const tax = env.STRIPE_TAX === "1";
  // A customer who already pays in one currency keeps it (Stripe refuses a second currency for one customer).
  let currency = currencyFor(env, country);
  if (!priceTable(env, plan)[currency]) currency = "eur";
  if (account.stripe_customer_id) {
    const customer = await stripe(env, "GET", `/customers/${encodeURIComponent(account.stripe_customer_id)}`);
    if (CURRENCIES.includes(customer?.currency) && priceTable(env, plan)[customer.currency]) currency = customer.currency;
  }
  const session = await stripe(env, "POST", "/checkout/sessions", {
    mode: "subscription",
    currency,
    line_items: [{ price: priceId(env, plan, interval), quantity: 1 }],
    client_reference_id: owner.id,
    metadata: { owner_id: owner.id },
    subscription_data: { metadata: { owner_id: owner.id } },
    ...(account.stripe_customer_id ? { customer: account.stripe_customer_id, ...(tax ? { customer_update: { address: "auto" } } : {}) } : { customer_email: account.email }),
    ...(tax ? { automatic_tax: { enabled: true } } : {}),
    allow_promotion_codes: true,
    success_url: `${origin}/account/done`,
    cancel_url: `${origin}/account/cancelled`,
  });
  return json({ url: session.url });
}

/** POST /api/account/portal: the customer portal (change, cancel, invoices) of an account that has paid once. */
export async function handlePortal(env, owner, origin) {
  if (!billingConfigured(env)) return apiError("unavailable", 503);
  const account = await accountOf(env, owner.id);
  if (!account?.stripe_customer_id) return apiError("no_subscription", 404);
  const session = await stripe(env, "POST", "/billing_portal/sessions", { customer: account.stripe_customer_id, return_url: `${origin}/account/done` });
  return json({ url: session.url });
}

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Checks a `Stripe-Signature` header (t=…,v1=…) against the raw body; true when one v1 signature matches. */
export async function verifyStripeSignature(secret, header, payload, nowSeconds) {
  const fields = String(header ?? "").split(",").map((p) => p.trim().split("="));
  const t = Number(fields.find(([k]) => k === "t")?.[1]);
  const signatures = fields.filter(([k, v]) => k === "v1" && v).map(([, v]) => v);
  if (!Number.isFinite(t) || !signatures.length || Math.abs(nowSeconds - t) > TOLERANCE_SECONDS) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`)));
  // Constant-time comparison of equal-length hex strings.
  return signatures.some((s) => s.length === expected.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ expected.charCodeAt(i)), 0) === 0);
}

const periodEnd = (sub) => {
  const seconds = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  return seconds ? seconds * 1000 : null;
};

/** Stores a subscription as Stripe describes it now, and sets the owner's plan from its status. */
async function syncSubscription(env, ctx, origin, subscriptionId) {
  const sub = await stripe(env, "GET", `/subscriptions/${encodeURIComponent(subscriptionId)}`);
  const db = env.SHARE_DB;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
  let ownerId = sub.metadata?.owner_id;
  if (!ownerId || !(await db.prepare("SELECT 1 AS x FROM accounts WHERE owner_id = ?").bind(ownerId).first())) {
    ownerId = (await db.prepare("SELECT owner_id FROM accounts WHERE stripe_customer_id = ?").bind(customer).first())?.owner_id;
  }
  if (!ownerId) {
    // Paid from a checkout page left open while the account was deleted: nobody is left to use or cancel it. It ends
    // now; the event tells the owner of the service to refund the payment (docs/release-checklist.md).
    const gone = await db.prepare("SELECT 1 AS x FROM owners WHERE id = ? AND deleted_at IS NOT NULL").bind(sub.metadata?.owner_id ?? "").first();
    if (gone && sub.status !== "canceled" && sub.status !== "incomplete_expired") {
      await cancelSubscriptionNow(env, sub.id);
      await logEvent(env, "refund_due", { ownerId: sub.metadata.owner_id, detail: String(sub.id) }).run();
    }
    console.error("stripe subscription without a known account");
    return;
  }
  // An account has one subscription here: a newer one (a second checkout) replaces the row; an old one ending does not
  // take Pro away from a newer active one.
  const current = await db.prepare("SELECT stripe_subscription_id, status, cancel_at_period_end FROM subscriptions WHERE owner_id = ?").bind(ownerId).first();
  if (current && current.stripe_subscription_id !== sub.id && PRO_STATUSES.has(current.status) && !PRO_STATUSES.has(sub.status)) return;
  const item = sub.items?.data?.[0];
  await db.batch([
    db.prepare("UPDATE accounts SET stripe_customer_id = ? WHERE owner_id = ? AND (stripe_customer_id IS NULL OR stripe_customer_id = ?)").bind(customer, ownerId, customer),
    db.prepare(`INSERT INTO subscriptions (owner_id, stripe_subscription_id, stripe_customer_id, status, price_id, interval, current_period_end, cancel_at_period_end, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_id) DO UPDATE SET stripe_subscription_id = excluded.stripe_subscription_id,
      stripe_customer_id = excluded.stripe_customer_id, status = excluded.status, price_id = excluded.price_id, interval = excluded.interval,
      current_period_end = excluded.current_period_end, cancel_at_period_end = excluded.cancel_at_period_end, updated_at = excluded.updated_at`)
      .bind(ownerId, sub.id, customer, String(sub.status), item?.price?.id ?? "", item?.price?.recurring?.interval ?? "", periodEnd(sub), sub.cancel_at_period_end ? 1 : 0, now(env)),
  ]);
  const paid = PRO_STATUSES.has(sub.status);
  const planChanged = await setPlan(env, ctx, origin, ownerId, paid ? planOfPrice(env, item?.price?.id) : "free", `stripe ${sub.status}`);
  // The mails of the change (issue #287 §3.9): welcome to Pro, payment failed, cancelled, grace started. A failed mail
  // never fails the event (Stripe would send it again for nothing: the mail is not repeated).
  const before = current && current.stripe_subscription_id === sub.id ? current : null;
  await subscriptionMails(env, origin, ownerId, {
    before, planChanged, paid,
    sub: {
      id: String(sub.id), status: String(sub.status), cancel_at_period_end: Boolean(sub.cancel_at_period_end), period_end: periodEnd(sub),
      price: priceText(env, item, await accountLanguage(env, ownerId)),
      retry: sub.status === "past_due" && (!before || before.status !== "past_due") ? await nextAttempt(env, sub) : null,
    },
  }).catch((e) => console.error("subscription mails failed", e?.name));
}

async function accountLanguage(env, ownerId) {
  return (await env.SHARE_DB.prepare("SELECT locale FROM accounts WHERE owner_id = ?").bind(ownerId).first())?.locale ?? "en";
}

/** The price of a subscription item in the account's language ("€39.00"), or the shown price of its interval. */
function priceText(env, item, lang) {
  const amount = item?.price?.unit_amount;
  const currency = item?.price?.currency;
  if (Number.isSafeInteger(amount) && typeof currency === "string" && /^[a-z]{3}$/i.test(currency)) {
    try {
      return new Intl.NumberFormat(lang, { style: "currency", currency: currency.toUpperCase() }).format(amount / 100);
    } catch {
      // an unknown currency: the shown price below
    }
  }
  const prices = proPrices(env);
  return item?.price?.recurring?.interval === "month" ? prices.month : prices.year;
}

/** When Stripe tries a failed renewal again (ms), from the subscription's latest invoice; null when unknown. */
async function nextAttempt(env, sub) {
  const invoice = typeof sub.latest_invoice === "string" ? sub.latest_invoice : sub.latest_invoice?.id;
  if (!invoice) return null;
  try {
    const body = await stripe(env, "GET", `/invoices/${encodeURIComponent(invoice)}`);
    return Number.isSafeInteger(body?.next_payment_attempt) ? body.next_payment_attempt * 1000 : null;
  } catch {
    return null;
  }
}

/** POST /api/stripe/webhook. */
export async function handleStripeWebhook(request, env, ctx) {
  if (request.method !== "POST") return apiError("method_not_allowed", 405, { Allow: "POST" });
  if (!billingConfigured(env) || !env.SHARE_DB) return apiError("unavailable", 503);
  const payload = await request.text();
  if (payload.length > 512 * 1024) return apiError("too_large", 413);
  if (!(await verifyStripeSignature(env.STRIPE_WEBHOOK_SECRET, request.headers.get("Stripe-Signature"), payload, Math.floor(now(env) / 1000)))) {
    return apiError("bad_signature", 400);
  }
  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return apiError("bad_request", 400);
  }
  if (!event || typeof event !== "object" || Array.isArray(event)) return apiError("bad_request", 400);
  const db = env.SHARE_DB;
  if (await db.prepare("SELECT 1 AS x FROM stripe_events WHERE id = ?").bind(String(event.id)).first()) return json({ ok: true, duplicate: true });
  const origin = new URL(request.url).origin;
  // Tolerant reading (5.3 M): the event's shape is the webhook endpoint's API version, which may differ from
  // STRIPE_API_VERSION if the endpoint was made without it. Only ids are read from it (a string, or an expanded object);
  // the subscription itself is fetched again with the pinned version. An unknown type is acknowledged and ignored.
  const type = typeof event.type === "string" ? event.type : "";
  const object = event.data?.object && typeof event.data.object === "object" ? event.data.object : {};
  const idOf = (v) => (typeof v === "string" ? v : typeof v?.id === "string" ? v.id : null);
  if (event.api_version && event.api_version !== STRIPE_API_VERSION) console.warn("stripe webhook version differs", String(event.api_version).slice(0, 40));
  try {
    if (type === "checkout.session.completed" && object.mode === "subscription") {
      const ownerId = object.client_reference_id ?? object.metadata?.owner_id;
      const customer = idOf(object.customer);
      if (ownerId && customer) {
        await db.prepare("UPDATE accounts SET stripe_customer_id = ? WHERE owner_id = ? AND stripe_customer_id IS NULL").bind(customer, ownerId).run();
      }
      if (idOf(object.subscription)) await syncSubscription(env, ctx, origin, idOf(object.subscription));
    } else if (type.startsWith("customer.subscription.") && idOf(object)) {
      await syncSubscription(env, ctx, origin, idOf(object));
    }
  } catch (error) {
    // Stripe sends the event again later.
    console.error("stripe webhook failed", type, String(error?.message).slice(0, 120));
    await observe(env, "payment", { ok: false, detail: type.slice(0, 80) });
    return apiError("unavailable", 500);
  }
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO stripe_events (id, type, created_at) VALUES (?, ?, ?)").bind(String(event.id), String(event.type).slice(0, 80), now(env)),
    logEvent(env, "stripe", { detail: String(event.type).slice(0, 80) }),
  ]);
  // Only a signed event counts as a received webhook (/api/health, payment).
  await observe(env, "payment", { ok: true, detail: String(event.type).slice(0, 80) });
  return json({ ok: true });
}
