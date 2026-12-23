import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { accountFromWire, configFromWire, DEFAULT_CONFIG, type CloudConfig } from '../../lib/cloud';
import {
  amount, checkoutDone, currencyOf, leavingSteps, periodSaving, planCards, planFaq, planStatus, priceText, saving, stripProgress,
} from './planModel';
import { PlanSheetView, type PlanSheetState, type PlanSheetViewProps } from './PlanSheet';

const MB = 1024 ** 2, GB = 1024 ** 3;
const wireConfig = (over: Record<string, unknown> = {}) => ({
  api: 1,
  limits: { quota_grace_days: 14 },
  plans: [
    { id: 'free', label: 'Free', rank: 0, storage: 250 * MB, strip: true, retention_days: 365, prices: null, available: true },
    { id: 'pro', label: 'Pro', rank: 1, storage: 50 * GB, strip: false, retention_days: null, prices: { month: '€3.99', year: '€39' }, available: true },
    { id: 'studio', label: 'Studio', rank: 2, storage: 500 * GB, strip: false, retention_days: null, prices: { month: '€9.99', year: '€99' }, available: false },
  ],
  features: { purchases: true },
  ...over,
});
const config: CloudConfig = configFromWire(wireConfig());
const free = (over: Record<string, unknown> = {}) => accountFromWire({ signed_in: true, plan: 'free', plan_label: 'Free', plan_rank: 0, purchases: true, can_upgrade_to: ['pro'], storage: { used: 10 * MB, limit: 250 * MB, free_limit: 250 * MB }, ...over }, config);
const pro = (sub: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => accountFromWire({
  signed_in: true, plan: 'pro', plan_label: 'Pro', plan_rank: 1, purchases: true, watermark: false, retention_days: null, can_upgrade_to: [],
  storage: { used: 10 * MB, limit: 50 * GB, free_limit: 250 * MB },
  subscription: { status: 'active', interval: 'year', plan: 'pro', period_end: '2027-03-03T00:00:00Z', cancel_at_period_end: false, ...sub }, ...over,
}, config);

describe('prices', () => {
  it('reads the amount and currency the service shows', () => {
    expect(amount('€3.99')).toBe(3.99);
    expect(amount('3,99 €')).toBe(3.99);
    expect(amount('$39')).toBe(39);
    expect(amount('free')).toBeNull();
    expect(currencyOf('3,99 €')).toBe('EUR');
    expect(currencyOf('$39')).toBe('USD');
    expect(currencyOf('39 CHF')).toBeNull();
  });
  it('works out the saving of a year, or none when it cannot', () => {
    expect(saving({ month: '€3.99', year: '€39' })).toBeCloseTo(0.185, 3);
    expect(saving({ month: '€3.99', year: '$39' })).toBeNull();
    expect(saving({ month: '€3', year: '€36' })).toBeNull();
  });
  it('formats a price in the interface language, or shows it as sent', () => {
    expect(priceText('€3.99', 'en')).toBe('€3.99');
    expect(priceText('€39', 'fr').replace(/\s/g, ' ')).toBe('39 €');
    expect(priceText('39 CHF', 'en')).toBe('39 CHF');
  });
});

describe('plan cards', () => {
  it('lists the service plans in order, without one that is not sold, with the first to buy highlighted', () => {
    const cards = planCards(free(), config, 'year', 'en');
    expect(cards.map((c) => c.id)).toEqual(['free', 'pro']);
    expect(cards[0]).toMatchObject({ current: true, action: null, price: null, highlight: false });
    expect(cards[1]).toMatchObject({ current: false, action: 'buy', price: '€39 a year', highlight: true });
    expect(planCards(free(), config, 'month', 'en')[1].price).toBe('€3.99 a month');
    expect(cards[1].facts.join(' ')).toMatch(/50 GB/);
  });
  it('draws a higher plan the service adds, with no change to the app', () => {
    const c = configFromWire(wireConfig({ plans: [...wireConfig().plans.slice(0, 2), { id: 'team', label: 'Team', rank: 3, storage: GB, strip: false, prices: { month: '€20', year: '€200' }, available: true }] }));
    const a = free({ can_upgrade_to: ['pro', 'team'] });
    expect(planCards(a, c, 'year', 'en').map((x) => [x.id, x.action])).toEqual([['free', null], ['pro', 'buy'], ['team', 'buy']]);
  });
  it('asks to sign in first, and shows no price or button where purchases are off (Mac App Store)', () => {
    expect(planCards(free({ signed_in: false }), config, 'year', 'en')[1].action).toBe('signin');
    const store = planCards(free({ purchases: false }), config, 'year', 'en');
    expect(store.every((c) => c.price === null && c.action === null)).toBe(true);
    expect(periodSaving(free({ purchases: false }), config)).toBeNull();
  });
  it('keeps the account own plan with its chip, even when it is no longer sold', () => {
    const c = configFromWire(wireConfig({ plans: wireConfig().plans.map((p) => (p.id === 'pro' ? { ...p, available: false } : p)) }));
    const cards = planCards(pro(), c, 'year', 'en');
    expect(cards.map((x) => [x.id, x.current, x.action])).toEqual([['free', false, null], ['pro', true, null]]);
  });
  it('names no figure with the built-in defaults', () => {
    const a = accountFromWire({ signed_in: true, plan: 'free', purchases: true, prices: { month: '€3.99', year: '€39' } }, DEFAULT_CONFIG);
    const cards = planCards(a, DEFAULT_CONFIG, 'year', 'en');
    expect(cards.map((x) => [x.id, x.action, x.facts.length])).toEqual([['free', null, 0], [null, 'buy', 0]]);
  });
});

describe('a paid plan', () => {
  it('renews, ends after cancelling, or has a failed payment', () => {
    expect(planStatus(free())).toBeNull();
    expect(planStatus(pro())).toEqual({ kind: 'renews', date: '2027-03-03T00:00:00Z' });
    expect(planStatus(pro({ cancel_at_period_end: true }))).toEqual({ kind: 'ends', date: '2027-03-03T00:00:00Z' });
    expect(planStatus(pro({ status: 'past_due' }))).toEqual({ kind: 'past_due' });
  });
  it('gives one leaving timeline, with the grace only when more than the free storage is used', () => {
    expect(leavingSteps(pro(), config, 'en')).toBeNull();
    const short = leavingSteps(pro({ cancel_at_period_end: true }), config, 'en')!;
    expect(short.map((s) => s.when)).toEqual(['Pro until March 3, 2027', 'From March 3, 2027', 'Nothing is deleted.']);
    const over = leavingSteps(pro({ cancel_at_period_end: true }, { storage: { used: 300 * MB, limit: 50 * GB, free_limit: 250 * MB } }), config, 'en')!;
    expect(over[2]).toEqual({ when: 'Until March 17, 2027', what: 'You have 14 days to go under 250 MB.' });
    const noGrace = configFromWire({ ...wireConfig(), limits: {} });
    const vague = leavingSteps(pro({ cancel_at_period_end: true }, { storage: { used: 300 * MB, limit: 50 * GB, free_limit: 250 * MB } }), noGrace, 'en')!;
    expect(vague[2].what).not.toMatch(/\d+ days/);
  });
  it('knows when a checkout is over and how far the strip removal is', () => {
    expect(checkoutDone({ plan: 'free', rank: 0 }, { plan: 'free', planRank: 0 })).toBe(false);
    expect(checkoutDone({ plan: 'free', rank: 0 }, { plan: 'pro', planRank: 1 })).toBe(true);
    expect(checkoutDone({ plan: 'pro', rank: 1 }, { plan: 'studio', planRank: 2 })).toBe(true);
    expect(stripProgress(40, 10)).toBe(0.75);
    expect(stripProgress(0, 0)).toBe(1);
  });
  it('answers the FAQ with the service figures', () => {
    const faq = planFaq(free(), config, 'en');
    expect(faq[0].a).toBe('Nothing is deleted. The strip comes back on new pictures, and you have 14 days to go under 250 MB.');
    expect(faq.map((x) => x.q)).toContain('Can I pay monthly?');
    expect(planFaq(free({ purchases: false }), config, 'en').map((x) => x.q)).not.toContain('Who handles the payment?');
  });
});

const noop = () => {};
const view = (state: PlanSheetState, over: Partial<PlanSheetViewProps> = {}) => renderToStaticMarkup(createElement(PlanSheetView, {
  state, account: free(), config, period: 'year', online: true, problem: null,
  onPeriod: noop, onBuy: noop, onSignIn: noop, onManage: noop, onReopen: noop, onStopWaiting: noop, onLeaving: noop, onBack: noop, onRetry: noop, onClose: noop,
  ...over,
}));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('plan sheet', () => {
  it('shows the period switch as a radio group, yearly chosen with its saving', () => {
    const html = view({ kind: 'plans' });
    expect(html).toContain('role="radiogroup"');
    expect(html).toMatch(/role="radio" data-period="year" aria-checked="true" tabindex="0"/);
    expect(words(html)).toMatch(/Save 19%/);
    expect(words(html)).toContain('Your plan');
    expect(words(html)).toContain('Get Pro');
  });
  it('shows the plans and the state only in the Mac App Store build', () => {
    const html = view({ kind: 'plans' }, { account: pro({}, { purchases: false }) });
    expect(html).not.toContain('radiogroup');
    expect(words(html)).not.toMatch(/€|Get Pro|Manage subscription|Stripe|Cancel at any time/);
    expect(words(html)).toContain('Renews on');
  });
  it('shows a failed payment with the way to update the card', () => {
    expect(words(view({ kind: 'plans' }, { account: pro({ status: 'past_due' }) }))).toMatch(/Your last payment did not go through\. .*Update your card/);
  });
  it('waits for the payment, celebrates, and shows the leaving timeline', () => {
    expect(words(view({ kind: 'waiting', plan: 'pro', period: 'year' }))).toMatch(/Finish the payment in your browser.*Open the payment page again.*Cancel/);
    const party = view({ kind: 'celebrate', startPending: 40 }, { account: pro({}, { strip_pending: 10 }) });
    expect(words(party)).toMatch(/You are on Pro\. .*Removing the strip from 10 pictures…/);
    expect(party).toContain('aria-valuenow="75"');
    expect(words(view({ kind: 'leaving' }, { account: pro({ cancel_at_period_end: true }) }))).toMatch(/Your Pro plan ends.*Pro until March 3, 2027.*Nothing is deleted\..*Keep Pro/);
  });
  it('says when the plans cannot be loaded, with Try again off while offline', () => {
    const html = view({ kind: 'error', offline: true }, { account: null, online: false });
    expect(words(html)).toMatch(/The plans could not be loaded\. Check your connection, then try again\./);
    expect(html).toMatch(/aria-disabled="true"[^>]*><svg/);
  });
});
