import { describe, expect, it } from 'vitest';
import { accountFromWire, DEFAULT_CONFIG, devicesFromWire } from '../../lib/cloud';
import { ACCOUNT_COPY_KEY, clearAccountCopy, keepAccountCopy, looksLikeEmail, mergeText, readAccountCopy, storageMeter } from './accountModel';

const MB = 1024 * 1024;
const account = (storage: object, more: object = {}) => accountFromWire({
  signed_in: true, email: 'ana@example.com', plan: 'free', plan_label: 'Free', plan_rank: 0, purchases: true, prices: { month: '€3.99', year: '€39' },
  storage: { used: 0, count: 3, limit: 25 * MB, ...storage }, ...more,
}, DEFAULT_CONFIG);
const meter = (storage: object, more?: object) => storageMeter(account(storage, more), DEFAULT_CONFIG, Date.parse('2026-12-21T00:00:00Z'));

describe('storage meter', () => {
  it('says its state in words from 80 %', () => {
    expect(meter({ used: 12 * MB })).toMatchObject({ percent: 48, tone: 'normal', state: null, hint: null, act: false });
    expect(meter({ used: 20 * MB })).toMatchObject({ percent: 80, tone: 'warn', state: 'Almost full', hint: 'Free up space, or move to Pro for more.', act: true });
    expect(meter({ used: 25 * MB })).toMatchObject({ percent: 100, tone: 'full', state: 'Full', act: true });
  });
  it('never names a plan where nothing is sold (Mac App Store)', () => {
    expect(meter({ used: 24 * MB }, { purchases: false }).hint).toBeNull();
  });
  it('over the limit: what to free, and until when sharing works', () => {
    const m = meter({ used: 40 * MB, over: true, grace_until: '2027-01-10T00:00:00Z' });
    expect(m).toMatchObject({ percent: 100, tone: 'full', state: 'Over the limit' });
    expect(m.hint).toContain('15 MB');
    expect(m.hint).toContain('You can share until');
    expect(meter({ used: 40 * MB, over: true, grace_until: '2026-12-01T00:00:00Z' }).hint).toBe('Free up 15 MB to share again. Nothing is deleted.');
  });
  it('without a limit, only what is used', () => {
    expect(meter({ used: 5 * MB, limit: 0 })).toMatchObject({ percent: null, state: null, figures: '5 MB used' });
  });
});

describe('sign-in', () => {
  it('checks the shape of an address', () => {
    for (const ok of ['ana@example.com', ' ana+x@mail.example.co ']) expect(looksLikeEmail(ok)).toBe(true);
    for (const no of ['', 'ana', 'ana@', 'ana@example', '@example.com', 'a b@example.com', 'ana@example..com', 'ana@example.']) expect(looksLikeEmail(no)).toBe(false);
  });
  it('says what moved into the account, or nothing', () => {
    expect(mergeText(3, 3)).toBe('3 pictures from this device are now in your account.');
    expect(mergeText(3, 15)).toBe('3 pictures from this device joined the 12 already in your account.');
    expect(mergeText(1, 1)).toBe('The picture shared from this device is now in your account.');
    for (const [b, a] of [[0, 12], [null, 12], [3, null], [3, 2]] as const) expect(mergeText(b, a)).toBeNull();
  });
});

describe('devices', () => {
  it('puts this device first and reads tolerantly', () => {
    expect(devicesFromWire({ devices: [{ id: 'a', label: 'Windows', last_used_at: '2026-12-01T00:00:00Z' }, { id: 'b', label: 'macOS', current: true, later: 1 }, { label: 'no id' }, null] }))
      .toEqual([{ id: 'b', label: 'macOS', lastUsedAt: null, current: true }, { id: 'a', label: 'Windows', lastUsedAt: '2026-12-01T00:00:00Z', current: false }]);
    expect(devicesFromWire(null)).toBeNull();
    expect(devicesFromWire({ devices: 'x' })).toBeNull();
  });
});

describe('the last known account', () => {
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
  it('is kept while signed in, and forgotten after', () => {
    const s = store(), a = account({ used: MB });
    keepAccountCopy({ account: a, devices: null }, s);
    expect(readAccountCopy(s)?.account.email).toBe('ana@example.com');
    keepAccountCopy({ account: accountFromWire(null, DEFAULT_CONFIG), devices: null }, s);
    expect(readAccountCopy(s)).toBeNull();
    keepAccountCopy({ account: a, devices: null }, s);
    clearAccountCopy(s);
    expect(readAccountCopy(s)).toBeNull();
  });
  it('ignores a damaged copy', () => {
    for (const bad of ['{', '1', '{"v":2}', '{"v":1,"account":{"signedIn":true,"email":"a"}}']) { const s = store(); s.setItem(ACCOUNT_COPY_KEY, bad); expect(readAccountCopy(s)).toBeNull(); }
  });
});
