// What the plan sheet shows (issue #287 §3.8, docs/ui/cloud.md §4.9, mock-up docs/mockups/cloud/plan-sheet.html), worked
// out with no React: the cards in the service's order, their prices for the chosen period, the saving of a year, the
// state of a paid plan (renews, ends, payment failed), the leaving timeline, and when a checkout is over. Every figure
// comes from the service (C3): without one, the text names none.

import { t, currentLang } from '../../i18n';
import { daysText, planFacts, sizeText, type CloudAccount, type CloudConfig, type CloudPlan } from '../../lib/cloud';
import { loadJson, saveJson } from '../../ui/storage';
import { MOMENT_PERIOD_MS } from '../resultPopoverModel';

export type Period = 'month' | 'year';

/** The number in a price as the service shows it ("€3.99", "3,99 €", "$39"), or null (as the site's plans.js). */
export function amount(display: string | null | undefined): number | null {
  const m = typeof display === 'string' ? display.match(/\d+(?:[.,]\d{1,2})?/) : null;
  return m ? Number(m[0].replace(',', '.')) : null;
}

/** The currency of a price as the service shows it (euros or dollars), or null. */
export function currencyOf(display: string | null | undefined): 'EUR' | 'USD' | null {
  if (typeof display !== 'string') return null;
  if (display.includes('€') || /\bEUR\b/i.test(display)) return 'EUR';
  if (display.includes('$') || /\bUSD\b/i.test(display)) return 'USD';
  return null;
}

/** What a year costs less than twelve months, as a fraction (0.19), or null when the prices cannot be read. */
export function saving(prices: { month: string; year: string } | null | undefined): number | null {
  const month = amount(prices?.month), year = amount(prices?.year);
  if (!prices || !month || !year || currencyOf(prices.month) !== currencyOf(prices.year)) return null;
  const s = 1 - year / (month * 12);
  return s > 0.005 ? s : null;
}

/** A price of the service in the interface language: formatted with Intl when it can be read, else as it came. */
export function priceText(display: string, lang = currentLang()): string {
  const value = amount(display), currency = currencyOf(display);
  if (value === null || !currency) return display;
  try {
    return new Intl.NumberFormat(lang, { style: 'currency', currency, minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(value);
  } catch { return display; }
}

/** "Save 19 %" in the interface language. */
export const savingText = (s: number, lang = currentLang()) =>
  t('Save {pct}', { pct: new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(s) });

export interface PlanCard {
  /** The service's id; null for the Pro of a service without a configuration (the checkout then names no plan). */
  id: string | null;
  label: string;
  /** "€39 a year"; null for a free plan, and where purchases are off (no price in the Mac App Store build). */
  price: string | null;
  facts: string[];
  /** The account's plan: a "Your plan" chip instead of a button. */
  current: boolean;
  /** buy: checkout; signin: the account must sign in first; null: no button. */
  action: 'buy' | 'signin' | null;
  /** The card stands out: the first plan to buy. */
  highlight: boolean;
}

type ShownPlan = Pick<CloudPlan, 'label' | 'rank' | 'storage' | 'strip' | 'retentionDays'> & { id: string | null; prices: { month: string; year: string } | null; available: boolean };

/**
 * The plans of the sheet, in the service's order: the free ones, those on sale, and the account's own (even when it
 * is no longer sold). A plan listed but not sold (Studio until its prices exist: decision 6) is not shown. A service
 * without a configuration: Free and Pro at the account's prices, with no figure (C3).
 */
function shownPlans(account: CloudAccount, config: CloudConfig): ShownPlan[] {
  if (config.source !== 'defaults' && config.plans.length) {
    return config.plans.filter((p) => !p.prices || p.available || p.id === account.plan);
  }
  const free: ShownPlan = { id: 'free', label: account.planRank === 0 ? account.planLabel : t('Free plan'), rank: 0, storage: null, strip: true, retentionDays: null, prices: null, available: true };
  const pro: ShownPlan = { id: account.planRank > 0 ? account.plan : null, label: account.planRank > 0 ? account.planLabel : 'Pro', rank: Math.max(1, account.planRank), storage: null, strip: false, retentionDays: null,
    prices: account.prices.month && account.prices.year ? account.prices : null, available: true };
  return pro.prices || account.planRank > 0 ? [free, pro] : [free];
}

/** The cards for `period`. `lang` formats the prices. */
export function planCards(account: CloudAccount, config: CloudConfig, period: Period, lang = currentLang()): PlanCard[] {
  const known = config.source !== 'defaults';
  let first = true;
  return shownPlans(account, config).map((p) => {
    const current = p.id === account.plan || (p.id === null && account.planRank > 0);
    const buyable = account.purchases && !current && !!p.prices && p.available && p.rank > account.planRank
      && (account.canUpgradeTo === null || p.id === null || account.canUpgradeTo.includes(p.id));
    const price = account.purchases && p.prices
      ? (period === 'year' ? t('{price} a year', { price: priceText(p.prices.year, lang) }) : t('{price} a month', { price: priceText(p.prices.month, lang) }))
      : null;
    const highlight = buyable && first;
    if (highlight) first = false;
    return {
      id: p.id, label: p.label, price, current, highlight,
      facts: known ? planFacts(p) : [],
      action: buyable ? (account.signedIn ? 'buy' : 'signin') : null,
    };
  });
}

/** The saving shown on "Yearly": that of the first plan to buy, or null. */
export function periodSaving(account: CloudAccount, config: CloudConfig): number | null {
  if (!account.purchases) return null;
  const offer = shownPlans(account, config).find((p) => p.prices && p.available && p.rank > account.planRank);
  return offer ? saving(offer.prices) : null;
}

/** A date of the service ("3 March 2027"), or the text as it came when it cannot be read. */
export function dayText(iso: string, lang = currentLang()): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  try { return new Intl.DateTimeFormat(lang, { dateStyle: 'long' }).format(new Date(ms)); } catch { return new Date(ms).toDateString(); }
}

/** The state of a paid plan, under the title: renews, ends (after cancelling) or a failed payment. Null on Free. */
export type PlanStatus = { kind: 'renews'; date: string } | { kind: 'ends'; date: string } | { kind: 'past_due' } | null;
export function planStatus(a: CloudAccount): PlanStatus {
  if (a.planRank === 0 || !a.subscription) return null;
  const s = a.subscription;
  if (s.status === 'past_due' || s.status === 'unpaid') return { kind: 'past_due' };
  if (!s.periodEnd) return null;
  return s.cancelAtPeriodEnd ? { kind: 'ends', date: s.periodEnd } : { kind: 'renews', date: s.periodEnd };
}

/** One step of the leaving timeline: a bold `when` and what happens. */
export interface LeavingStep { when: string; what: string | null }

/**
 * After cancelling, one timeline, as the mail says it (site/src/mails.js): the plan until the end of the period, then
 * the strip on new pictures (when the free plan has it), then the time to go under the free storage (only when more is
 * used), and nothing deleted. Null when the plan does not end.
 */
export function leavingSteps(a: CloudAccount, config: CloudConfig, lang = currentLang()): LeavingStep[] | null {
  const status = planStatus(a);
  if (status?.kind !== 'ends') return null;
  const end = Date.parse(status.date);
  const free = config.source !== 'defaults' ? config.plans.find((p) => p.rank === 0) : undefined;
  const freeLimit = a.storage.freeLimit || free?.storage || 0;
  const steps: LeavingStep[] = [{ when: t('{plan} until {date}', { plan: a.planLabel, date: dayText(status.date, lang) }), what: t('Everything stays as it is until then.') }];
  if (free?.strip ?? true) steps.push({ when: t('From {date}', { date: dayText(status.date, lang) }), what: t('The strip comes back on new pictures.') });
  if (freeLimit > 0 && a.storage.used > freeLimit) {
    const days = config.limits.quotaGraceDays;
    steps.push(days && !Number.isNaN(end)
      ? { when: t('Until {date}', { date: dayText(new Date(end + days * 86_400_000).toISOString(), lang) }), what: t('You have {days} days to go under {limit}.', { days: new Intl.NumberFormat(lang).format(days), limit: sizeText(freeLimit, lang) }) }
      : { when: t('Then'), what: t('Delete pictures to go under {limit} to share new ones.', { limit: sizeText(freeLimit, lang) }) });
  }
  steps.push({ when: t('Nothing is deleted.'), what: null });
  return steps;
}

/** The FAQ under the cards, with the service's figures; a question whose answer needs a figure that is not known is left out. */
export function planFaq(account: CloudAccount, config: CloudConfig, lang = currentLang()): { q: string; a: string }[] {
  const out: { q: string; a: string }[] = [];
  const free = config.source !== 'defaults' ? config.plans.find((p) => p.rank === 0) : undefined;
  const days = config.limits.quotaGraceDays;
  if (free?.storage && days) out.push({ q: t('What happens to my pictures if I leave Pro?'), a: t('Nothing is deleted. The strip comes back on new pictures, and you have {days} days to go under {limit}.', { days: new Intl.NumberFormat(lang).format(days), limit: sizeText(free.storage, lang) }) });
  else out.push({ q: t('What happens to my pictures if I leave Pro?'), a: t('Nothing is deleted. The strip comes back on new pictures.') });
  const offer = shownPlans(account, config).find((p) => p.prices && p.available && p.rank > 0);
  if (account.purchases && offer?.prices) out.push({ q: t('Can I pay monthly?'), a: t('Yes: {month} a month, or {year} a year.', { month: priceText(offer.prices.month, lang), year: priceText(offer.prices.year, lang) }) });
  out.push({ q: t('Is there a trial?'), a: t('Free is the trial. It does everything, with the strip and less storage.') });
  if (account.purchases) out.push({ q: t('Who handles the payment?'), a: t('Stripe. We never see your card number.') });
  if (free?.retentionDays) out.push({ q: t('How long are my links kept on Free?'), a: t('A picture not viewed for {time} is deleted.', { time: daysText(free.retentionDays, lang) }) });
  return out;
}

/** A checkout is over when the account moved to a higher plan, or to another plan, than when it started. */
export const checkoutDone = (start: { plan: string; rank: number }, now: Pick<CloudAccount, 'plan' | 'planRank'>) =>
  now.planRank > start.rank || (now.plan !== start.plan && now.planRank > 0);

/** How far the strip removal is (0 to 1), from the count when the celebration started. */
export const stripProgress = (start: number, left: number) => (start <= 0 ? 1 : Math.min(1, Math.max(0, 1 - left / start)));

/** How often the account is asked while waiting for the payment, and for how long at most. */
export const CHECKOUT_POLL_MS = 3000;
export const CHECKOUT_POLL_MAX_MS = 30 * 60_000;

// ---- the storage moment (§3.8 moment 2, at 80 %) ----

/** When the storage chip was last closed or followed (ms since the epoch): it stays away for a period. */
export const STORAGE_MOMENT = 'sc-cloud-moment-storage';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const rememberStorageMoment = (now = Date.now()) => saveJson(STORAGE_MOMENT, now);

/**
 * The quiet chip of the library at 80 % of the storage: the share as a whole percentage, or null. Only after a first
 * share (pictures stored), where a larger plan can be bought from the app (never in the Mac App Store build), and not
 * within a period of the last time it was closed or followed.
 */
export function storageMoment(a: Pick<CloudAccount, 'storage' | 'purchases' | 'planRank' | 'canUpgradeTo'> | null, now = Date.now()): number | null {
  if (!a || !a.purchases || a.storage.limit <= 0 || a.storage.count === 0) return null;
  if (a.planRank > 0 && !a.canUpgradeTo?.length) return null;
  const ratio = a.storage.used / a.storage.limit;
  if (ratio < 0.8) return null;
  if (now - loadJson(STORAGE_MOMENT, 0, isNumber) < MOMENT_PERIOD_MS) return null;
  return Math.min(100, Math.floor(ratio * 100));
}
