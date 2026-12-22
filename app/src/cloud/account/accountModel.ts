// What the account panel and the sign-in sheet show (issue #287 §3.7, docs/ui/cloud.md §4.10, mock-ups
// docs/mockups/cloud/account-panel.html and sign-in.html), worked out with no React: the storage meter, what a sign-in
// moved into the account, and the last known account, kept on this device for when it is offline.

import { t } from '../../i18n';
import { planOffers, sizeText, type CloudAccount, type CloudConfig, type CloudDevice } from '../../lib/cloud';
import { dayText } from '../plans/planModel';

/** The storage meter: its fill (0–100), its words and its next step. Null `percent`: the service gave no limit. */
export interface StorageMeter {
  percent: number | null;
  tone: 'normal' | 'warn' | 'full';
  /** "Almost full", "Full", "Over the limit": said in words, never by the colour alone. */
  state: string | null;
  figures: string;
  hint: string | null;
  /** Offer to free up space (and the plans). */
  act: boolean;
}

export function storageMeter(a: CloudAccount, config: CloudConfig, now = Date.now()): StorageMeter {
  const { used, limit, over, graceUntil } = a.storage;
  if (limit <= 0) return { percent: null, tone: 'normal', state: null, figures: t('{used} used', { used: sizeText(used) }), hint: null, act: false };
  const ratio = used / limit;
  const percent = Math.min(100, Math.floor(ratio * 100));
  const figures = t('{used} of {limit} used', { used: sizeText(used), limit: sizeText(limit) });
  if (over || used > limit) {
    const size = sizeText(Math.max(0, used - limit));
    const until = graceUntil ? Date.parse(graceUntil) : NaN;
    const hint = graceUntil && until > now
      ? t('You can share until {date}. After that, free up {size} to share again. Nothing is deleted.', { date: dayText(graceUntil), size })
      : t('Free up {size} to share again. Nothing is deleted.', { size });
    return { percent, tone: 'full', state: t('Over the limit'), figures, hint, act: true };
  }
  if (ratio < 0.8) return { percent, tone: 'normal', state: null, figures, hint: null, act: false };
  const offer = planOffers(a, config)[0];
  const hint = offer ? t('Free up space, or move to {plan} for more.', { plan: offer.label }) : null;
  return ratio >= 1
    ? { percent, tone: 'full', state: t('Full'), figures, hint, act: true }
    : { percent, tone: 'warn', state: t('Almost full'), figures, hint, act: true };
}

/** An address worth sending a mail to: something, an @, a domain with a dot (the service has the last word). */
export const looksLikeEmail = (text: string) => /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(text.trim());

/**
 * What the sign-in moved, in one sentence: `before`, the pictures this device had shared without an account (null: not
 * known), and `after`, those of the account now. Null when nothing moved.
 */
export function mergeText(before: number | null, after: number | null): string | null {
  if (!before || after === null || after < before) return null;
  const already = after - before;
  if (already > 1 && before > 1) return t('{n} pictures from this device joined the {total} already in your account.', { n: before, total: already });
  return before > 1 ? t('{n} pictures from this device are now in your account.', { n: before }) : t('The picture shared from this device is now in your account.');
}

// ---- the last known account ("You are offline. This is what we knew last time.") ----

export const ACCOUNT_COPY_KEY = 'sc-account-copy';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const local = (): Store | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export interface AccountCopy { account: CloudAccount; devices: CloudDevice[] | null }

/** Kept for a signed-in account only; anything else forgets it. */
export function keepAccountCopy(copy: AccountCopy, store: Store | null = local()): void {
  try {
    if (copy.account.signedIn) store?.setItem(ACCOUNT_COPY_KEY, JSON.stringify({ v: 1, ...copy }));
    else store?.removeItem(ACCOUNT_COPY_KEY);
  } catch { /* full or blocked: no copy */ }
}
export function clearAccountCopy(store: Store | null = local()): void {
  try { store?.removeItem(ACCOUNT_COPY_KEY); } catch { /* blocked */ }
}
/** Read tolerantly: a damaged copy, or one of another version, is none. */
export function readAccountCopy(store: Store | null = local()): AccountCopy | null {
  try {
    const v = JSON.parse(store?.getItem(ACCOUNT_COPY_KEY) ?? 'null') as { v?: unknown; account?: CloudAccount; devices?: unknown } | null;
    const a = v?.account;
    if (v?.v !== 1 || !a || a.signedIn !== true || typeof a.email !== 'string' || typeof a.planLabel !== 'string' || typeof a.planRank !== 'number') return null;
    if (typeof a.storage?.used !== 'number' || typeof a.storage.limit !== 'number' || typeof a.storage.count !== 'number') return null;
    return { account: { ...a, notices: [] }, devices: Array.isArray(v.devices) ? (v.devices as CloudDevice[]).filter((d) => typeof d?.id === 'string' && typeof d.label === 'string') : null };
  } catch { return null; }
}
