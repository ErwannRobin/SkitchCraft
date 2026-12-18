// SkitchCraft Cloud, stage 2 (issue #243, docs/decisions.md D21): the Pro subscription, with Stripe. No Stripe library:
// the Worker calls the REST API with fetch.
//   POST /api/account/checkout { interval: "month" | "year" }  → { url } of a Stripe Checkout page (the app opens it)
//   POST /api/account/portal                                  → { url } of the Stripe customer portal
//   POST /api/stripe/webhook                                   Stripe's events, signed; they set the plan
// Configuration (Worker secrets and variables): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_MONTH,
// STRIPE_PRICE_YEAR; optional STRIPE_TAX=1 (Stripe Tax computes VAT at checkout) and PRO_PRICES (the prices the app
// shows, JSON). Without the first four, the app offers no purchase and the plan is set from the admin page only.
// Currencies: euro by default. When PRO_PRICES has a "usd" entry (and both Stripe prices have a USD currency option),
// buyers in a dollar country see and pay dollars; the currency comes from Cloudflare's country of the request, and a
// Stripe customer who already pays in one currency keeps it.
// The plan follows the subscription as Stripe describes it now (fetched again on each event: events can come late or
// out of order): active, trialing or past_due is Pro; anything else is Free.
import { json } from "./shared.js";
import { logEvent } from "./share.js";
import { setPlan } from "./share-plans.js";

const STRIPE = "https://api.stripe.com/v1";
const PRO_STATUSES = new Set(["active", "trialing", "past_due"]);
const TOLERANCE_SECONDS = 300;
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());

export const billingConfigured = (env) => Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.STRIPE_PRICE_MONTH && env.STRIPE_PRICE_YEAR);

/** Countries whose buyers pay in dollars when dollar prices are set (the United States, its territories, and
 * countries that use the dollar). */
const USD_COUNTRIES = new Set(["US", "PR", "GU", "VI", "AS", "MP", "UM", "EC", "SV", "PA", "TL", "FM", "MH", "PW", "BQ", "TC", "VG"]);
const CURRENCIES = ["eur", "usd"];
const DEFAULT_PRICES = { eur: { month: "€3.99", year: "€39" } };

/** The country Cloudflare gives for a request (two letters), or null. */
export const countryOf = (request) => {
  const country = request?.cf?.country ?? request?.headers?.get("CF-IPCountry");
  return typeof country === "string" && /^[A-Z]{2}$/.test(country) ? country : null;
};

/** The shown prices of each currency: PRO_PRICES is { eur: { month, year }, usd: { month, year } }, or the older
 * { month, year } (euros only). */
function priceTable(env) {
  if (!env.PRO_PRICES) return DEFAULT_PRICES;
  try {
    const value = typeof env.PRO_PRICES === "string" ? JSON.parse(env.PRO_PRICES) : env.PRO_PRICES;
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
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params ? stripeForm(params).toString() : undefined,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`stripe ${response.status} ${body?.error?.code ?? ""}`.trim());
  return body;
}

async function accountOf(env, ownerId) {
  return env.SHARE_DB.prepare("SELECT a.email, a.stripe_customer_id, o.plan FROM accounts a JOIN owners o ON o.id = a.owner_id WHERE a.owner_id = ?").bind(ownerId).first();
}

/** POST /api/account/checkout: a Checkout page for the Pro subscription of the signed-in account. */
export async function handleCheckout(request, env, owner, origin, country = countryOf(request)) {
  if (!billingConfigured(env)) return json({ error: "unavailable" }, 503);
  let body = {};
  try {
    body = JSON.parse((await request.text()) || "{}");
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const interval = body?.interval === "year" ? "year" : body?.interval === "month" ? "month" : null;
  if (!interval) return json({ error: "bad_request" }, 400);
  const account = await accountOf(env, owner.id);
  if (!account) return json({ error: "sign_in_required" }, 403);
  if (account.plan === "pro") return json({ error: "already_pro" }, 409);
  const tax = env.STRIPE_TAX === "1";
  // A customer who already pays in one currency keeps it (Stripe refuses a second currency for one customer).
  let currency = currencyFor(env, country);
  if (account.stripe_customer_id) {
    const customer = await stripe(env, "GET", `/customers/${encodeURIComponent(account.stripe_customer_id)}`);
    if (CURRENCIES.includes(customer?.currency) && priceTable(env)[customer.currency]) currency = customer.currency;
  }
  const session = await stripe(env, "POST", "/checkout/sessions", {
    mode: "subscription",
    currency,
    line_items: [{ price: interval === "year" ? env.STRIPE_PRICE_YEAR : env.STRIPE_PRICE_MONTH, quantity: 1 }],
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
  if (!billingConfigured(env)) return json({ error: "unavailable" }, 503);
  const account = await accountOf(env, owner.id);
  if (!account?.stripe_customer_id) return json({ error: "no_subscription" }, 404);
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
    console.error("stripe subscription without a known account");
    return;
  }
  // An account has one subscription here: a newer one (a second checkout) replaces the row; an old one ending does not
  // take Pro away from a newer active one.
  const current = await db.prepare("SELECT stripe_subscription_id, status FROM subscriptions WHERE owner_id = ?").bind(ownerId).first();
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
  await setPlan(env, ctx, origin, ownerId, PRO_STATUSES.has(sub.status) ? "pro" : "free", `stripe ${sub.status}`);
}

/** POST /api/stripe/webhook. */
export async function handleStripeWebhook(request, env, ctx) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  if (!billingConfigured(env) || !env.SHARE_DB) return json({ error: "unavailable" }, 503);
  const payload = await request.text();
  if (payload.length > 512 * 1024) return json({ error: "too_large" }, 413);
  if (!(await verifyStripeSignature(env.STRIPE_WEBHOOK_SECRET, request.headers.get("Stripe-Signature"), payload, Math.floor(now(env) / 1000)))) {
    return json({ error: "bad_signature" }, 400);
  }
  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const db = env.SHARE_DB;
  if (await db.prepare("SELECT 1 AS x FROM stripe_events WHERE id = ?").bind(String(event.id)).first()) return json({ ok: true, duplicate: true });
  const origin = new URL(request.url).origin;
  const object = event.data?.object ?? {};
  try {
    if (event.type === "checkout.session.completed" && object.mode === "subscription") {
      const ownerId = object.client_reference_id ?? object.metadata?.owner_id;
      const customer = typeof object.customer === "string" ? object.customer : object.customer?.id;
      if (ownerId && customer) {
        await db.prepare("UPDATE accounts SET stripe_customer_id = ? WHERE owner_id = ? AND stripe_customer_id IS NULL").bind(customer, ownerId).run();
      }
      if (object.subscription) await syncSubscription(env, ctx, origin, typeof object.subscription === "string" ? object.subscription : object.subscription.id);
    } else if (event.type?.startsWith("customer.subscription.")) {
      await syncSubscription(env, ctx, origin, object.id);
    }
  } catch (error) {
    // Stripe sends the event again later.
    console.error("stripe webhook failed", event.type, String(error?.message).slice(0, 120));
    return json({ error: "unavailable" }, 500);
  }
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO stripe_events (id, type, created_at) VALUES (?, ?, ?)").bind(String(event.id), String(event.type).slice(0, 80), now(env)),
    logEvent(env, "stripe", { detail: String(event.type).slice(0, 80) }),
  ]);
  return json({ ok: true });
}
