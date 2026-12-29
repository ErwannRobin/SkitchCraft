// SkitchCraft Cloud in the app: the sidecar sent with a published picture, the messages, and where the action lives.
import { describe, expect, it, vi } from 'vitest';
import {
  accountFromWire, buildSidecar, sidecarFromWire, SIDECAR_SCHEMA_VERSION, closeNotice, cloudErrorFix, cloudErrorMessage, cloudFixLabel, configFromWire, currentConfig, DEFAULT_CONFIG, expiryText, hasFullSyncConsent, isLive, isQuotaError, rememberFullSyncConsent,
  batchResultsFromWire, foldersFromWire, tagKey, tagsFromWire, withTag,
  codeDigits, codeResultFromWire, countdownText, pollSignIn, signInStartFromWire, signInStatusFromWire, type SignInStatus,
  cloudLinkFromWire, linkOpening, noticeFromWire,
  limitsText, loadCloudConfig, planFacts, planOffers, publicationFromWire, publicationsFromWire, thumbnailOf, resetCloudConfig, setShareModePref, SHARE_MODE_PREF, shareModePref, titleFromName, visibleNotices, waitText, type Publication,
} from './cloud';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); },
  removeItem: (k: string) => { stored.delete(k); }, clear: () => stored.clear(),
});
import type { Annotation } from './types';
import { buildSendTargets, parseSendId } from '../session/sendTargets';
import { sessionKeyAction } from './shortcuts';

const red = { r: 255, g: 0, b: 0, a: 255 };

describe('sidecar', () => {
  const list: Annotation[] = [
    { kind: 'arrow', id: 'a', start: { x: 110, y: 60 }, end: { x: 150, y: 90 }, stroke: { color: red, width: 4 } },
    { kind: 'redaction', id: 'r', bounds: { x: 120, y: 70, width: 30, height: 10 }, method: 'solid' },
    { kind: 'text', id: 't', position: { x: 100, y: 50 }, content: 'fix this margin', color: red, size: 18, background: null },
    { kind: 'highlight', id: 'h', bounds: { x: 0, y: 0, width: 5, height: 5 }, color: red, link: { url: 'https://private.example' } },
    { kind: 'image', id: 'i', bounds: { x: 100, y: 50, width: 10, height: 10 }, src: 'data:image/png;base64,SECRET' },
  ];
  const s = buildSidecar(list, { x: 100, y: 50, width: 200, height: 100 }, 200, 100);

  it('is versioned, in the published picture\'s coordinates, in drawing order', () => {
    expect(s.schema_version).toBe(1);
    expect(s.image).toEqual({ width: 200, height: 100 });
    expect(s.annotations.map((a) => a.kind)).toEqual(['arrow', 'redaction', 'text', 'image']);
    const bent = (bends: object) => buildSidecar([{ kind: 'arrow', id: 'b', start: { x: 10, y: 10 }, end: { x: 90, y: 10 }, stroke: { color: red, width: 4 }, ...bends }], null, 200, 100).annotations[0].points;
    expect(bent({ via: { x: 30, y: 20 } })).toEqual([[10, 10], [30, 20], [90, 10]]);
    expect(bent({ via: { x: 30, y: 20 }, via2: { x: 60, y: 5 } })).toEqual([[10, 10], [30, 20], [60, 5], [90, 10]]);
    const tri: Annotation = { kind: 'triangle', id: 't', bounds: { x: 10, y: 10, width: 40, height: 40 }, apex: 0, rotation: 90, stroke: { color: red, width: 4 }, fill: null };
    expect(buildSidecar([tri], null, 200, 100).annotations[0]).toMatchObject({ kind: 'triangle', x: 10, width: 40, rotation: 90, points: [[50, 10], [10, 50], [10, 10]] });
    expect(buildSidecar([{ ...tri, highlight: true }], null, 200, 100).annotations).toEqual([{ kind: 'highlight', x: 10, y: 10, width: 40, height: 40, color: expect.stringMatching(/^#ff0000/), rotation: 90 }]);
    expect(s.annotations[0]).toMatchObject({ x: 10, y: 10, color: '#ff0000', stroke_width: 4, points: [[10, 10], [50, 40]] });
    expect(s.annotations[2]).toMatchObject({ x: 0, y: 0, text: 'fix this margin' });
  });

  it('keeps nothing of a redaction but its place, and no hidden note or pasted pixels', () => {
    expect(s.annotations[1]).toEqual({ kind: 'redaction', x: 20, y: 20, width: 30, height: 10, method: 'solid', shape: 'rect' });
    const text = JSON.stringify(s);
    expect(text).not.toContain('private.example');
    expect(text).not.toContain('SECRET');
  });

  it('leaves out what the crop removed, and cuts pen strokes at the edge', () => {
    const cropped = buildSidecar([
      { kind: 'text', id: 'x', position: { x: 900, y: 900 }, content: 'cropped secret', color: red, size: 18, background: null },
      { kind: 'pen', id: 'p', points: [{ x: 110, y: 60 }, { x: 900, y: 60 }], stroke: { color: red, width: 2 } },
    ] as Annotation[], { x: 100, y: 50, width: 200, height: 100 }, 200, 100);
    expect(JSON.stringify(cropped)).not.toContain('cropped secret');
    expect(cropped.annotations).toHaveLength(1);
    expect(cropped.annotations[0].points).toEqual([[10, 10]]);
  });
});

describe('reading a sidecar', () => {
  it('reads the current version and keeps an unknown kind as a generic annotation', () => {
    const s = sidecarFromWire({ schema_version: SIDECAR_SCHEMA_VERSION, image: { width: 10, height: 5 }, extra: true, annotations: [
      { kind: 'callout', x: 1, y: 2, width: 3, height: 4, text: 'new kind', color: '#00ff00', future: { a: 1 } },
      { kind: 'pen', points: [[1, 1], ['x', 2], [3, 3]], color: '#ff0000' },
      'junk', null,
    ] });
    expect(s?.annotations).toEqual([
      { kind: 'generic', original_kind: 'callout', x: 1, y: 2, width: 3, height: 4, text: 'new kind', color: '#00ff00' },
      { kind: 'pen', color: '#ff0000', points: [[1, 1], [3, 3]] },
    ]);
    expect(s?.image).toEqual({ width: 10, height: 5 });
  });

  it('upgrades an older version step by step; a file without a number is version 1', () => {
    const upgrades = { 1: (d: Record<string, unknown>) => ({ ...d, annotations: [{ kind: 'text', text: 'from v1' }] }) };
    const s = sidecarFromWire({ schema_version: 1, image: { width: 1, height: 1 }, annotations: [] }, 2, upgrades);
    expect(s?.schema_version).toBe(2);
    expect(s?.annotations[0].text).toBe('from v1');
    expect(sidecarFromWire({ annotations: [] })?.schema_version).toBe(1);
    expect(sidecarFromWire({ schema_version: 1, annotations: [] }, 2, {})).toBeNull();
  });

  it('never throws on what it cannot read, and reads a newer file as far as it can', () => {
    for (const junk of [null, 42, 'x', [], { schema_version: 0 }, { schema_version: '1' }, { schema_version: 1.5 }]) expect(sidecarFromWire(junk)).toBeNull();
    expect(sidecarFromWire({ schema_version: 9, annotations: [{ kind: 'hologram' }] })?.annotations).toEqual([{ kind: 'generic', original_kind: 'hologram' }]);
  });
});

describe('messages', () => {
  it('say plainly why a publish failed', () => {
    expect(cloudErrorMessage({ code: 'offline', message: 'no_connection' })).toMatch(/offline/);
    expect(cloudErrorMessage({ code: 'rejected', message: 'too_large' })).toMatch(/too large/);
    expect(cloudErrorMessage({ code: 'too_large', message: 'too_many_pixels' })).toMatch(/too large/);
    expect(cloudErrorMessage({ code: 'rejected', message: 'rate_limited' })).toMatch(/Try again later/);
    expect(cloudErrorMessage({ code: 'redaction_failed', message: 'x' })).toMatch(/nothing was uploaded/);
    expect(cloudErrorMessage({ code: 'unavailable', message: 'http_503' })).toBe('Sharing failed. Try again later.');
    expect(cloudErrorMessage(null)).toBe('Sharing failed. Try again later.');
  });
  it('show the service\'s sentence for a code this version does not know, else a text with no figure', () => {
    const unknown = { code: 'unavailable', message: 'region_blocked', serviceMessage: 'Sharing is not offered in your region.' };
    expect(cloudErrorMessage(unknown)).toBe('Sharing is not offered in your region.');
    expect(cloudErrorMessage({ code: 'rejected', message: 'brand_new_code', serviceMessage: 'A new reason.', extra: { deep: [1] } })).toBe('A new reason.');
    // no sentence: the text of its kind, refused (4xx) or failed (5xx), with no figure
    const bare = cloudErrorMessage({ code: 'rejected', message: 'brand_new_code' });
    expect(bare).toBe('SkitchCraft Cloud could not do this.');
    expect(bare).not.toMatch(/\d/);
    expect(cloudErrorMessage({ code: 'unavailable', message: 'http_502' })).toBe('Sharing failed. Try again later.');
    // a blank or odd sentence is not shown
    expect(cloudErrorMessage({ code: 'rejected', message: 'x', serviceMessage: '  ' })).toBe('SkitchCraft Cloud could not do this.');
    expect(cloudErrorMessage({ code: 'unavailable', message: 'x', serviceMessage: 42 })).toBe('Sharing failed. Try again later.');
    // known codes keep the app's own text
    expect(cloudErrorMessage({ code: 'rejected', message: 'invalid_email', serviceMessage: 'Bad.' })).toMatch(/e-mail address/);
    expect(cloudErrorFix({ code: 'rejected', message: 'brand_new_code' })).toBeNull();
    expect(cloudErrorFix('nonsense')).toBeNull();
    expect(cloudErrorFix(undefined)).toBeNull();
  });
  it('ask to update the app on 426 upgrade_required', () => {
    const e = { code: 'rejected', message: 'upgrade_required', serviceMessage: 'Update.', action: { label: 'Update SkitchCraft', url: 'https://apps.apple.com/app/x' } };
    expect(cloudErrorMessage(e)).toBe('Update SkitchCraft to keep sharing.');
    const fix = cloudErrorFix(e);
    expect(fix).toEqual({ kind: 'upgrade', url: 'https://apps.apple.com/app/x' });
    expect(cloudFixLabel(fix!)).toBe('Update SkitchCraft');
    // no address, or not https: the app picks (its updater or the site)
    expect(cloudErrorFix({ code: 'rejected', message: 'upgrade_required' })).toEqual({ kind: 'upgrade', url: null });
    expect(cloudErrorFix({ code: 'rejected', message: 'upgrade_required', action: { url: 'javascript:x' } })).toEqual({ kind: 'upgrade', url: null });
  });
  it('offer to reconnect a device whose key was revoked', () => {
    const e = { code: 'rejected', message: 'key_revoked', serviceMessage: 'Sign in again.' };
    expect(cloudErrorMessage(e)).toMatch(/Reconnect it/);
    const fix = cloudErrorFix(e)!;
    expect(fix).toEqual({ kind: 'reconnect' });
    expect(cloudFixLabel(fix)).toBe('Reconnect this device');
  });
  it('say when to try again after a rate limit', () => {
    expect(cloudErrorMessage({ code: 'rejected', message: 'rate_limited', retryAfter: 3600 })).toBe('Too many requests for now. Try again in 1 hour.');
    expect(cloudErrorMessage({ code: 'rejected', message: 'busy', retryAfter: 86400 })).toBe('Too many requests for now. Try again in 1 day.');
    expect(cloudErrorMessage({ code: 'rejected', message: 'rate_limited', retryAfter: 90 })).toBe('Too many requests for now. Try again in 2 minutes.');
    expect(cloudErrorMessage({ code: 'rejected', message: 'rate_limited', retryAfter: 'soon' })).toMatch(/Try again later/);
    expect(waitText(5, 'en')).toBe('1 minute');
    expect(waitText(7200, 'fr')).toMatch(/^2\s+heures$/);
  });
  it('offer an address the service gives with a refusal', () => {
    const fix = cloudErrorFix({ code: 'rejected', message: 'new_limit', action: { label: 'See plans', url: 'https://skitchcraft.com/pricing' } });
    expect(fix).toEqual({ kind: 'open', label: 'See plans', url: 'https://skitchcraft.com/pricing' });
    expect(cloudErrorFix({ code: 'rejected', message: 'new_limit', action: { url: 'http://skitchcraft.com/' } })).toBeNull();
  });
  it('the title is the file name without its extension', () => {
    expect(titleFromName('Checkout redesign.png')).toBe('Checkout redesign');
  });
});

describe('where Share link lives', () => {
  it('is the first "Send to" tile when the app can publish', () => {
    const tiles = buildSendTargets({ canCopy: true, services: [], clouds: [], link: true });
    expect(tiles[0]).toMatchObject({ id: 'link', group: 'copy' });
    expect(parseSendId('link')).toEqual({ kind: 'link' });
    expect(buildSendTargets({ canCopy: true, services: [], clouds: [] }).some((x) => x.id === 'link')).toBe(false);
    expect(buildSendTargets({ canCopy: true, services: [], clouds: [], link: 'no' })[0].reason).toBe('no');
  });
  it('has the ⇧⌘U shortcut', () => {
    const key = (k: string, shift: boolean) => ({ key: k, code: '', metaKey: true, ctrlKey: false, shiftKey: shift, altKey: false });
    expect(sessionKeyAction(key('u', true), false)).toBe('shareLink');
    expect(sessionKeyAction(key('u', false), false)).toBeNull();
  });
});

describe('account (stage 2)', () => {
  it('reads the service\'s account, and gives a fresh Free one for a device that never used it', () => {
    const fresh = accountFromWire(null);
    expect(fresh).toMatchObject({ signedIn: false, plan: 'free', purchases: false, subscription: null });
    expect(fresh.storage.limit).toBe(0); // unknown: no figure of this build is shown
    const pro = accountFromWire({
      signed_in: true, email: 'ada@example.com', plan: 'pro', watermark: false, purchases: true, devices: 2,
      storage: { used: 10, count: 1, limit: 50, free_limit: 5, grace_until: null, over: false },
      subscription: { status: 'active', interval: 'year', period_end: '2027-01-01T00:00:00.000Z', cancel_at_period_end: true },
      prices: { month: '€3.99', year: '€39' },
    });
    expect(pro).toMatchObject({ signedIn: true, email: 'ada@example.com', plan: 'pro', watermark: false, purchases: true, devices: 2 });
    expect(pro.subscription).toEqual({ status: 'active', interval: 'year', plan: null, periodEnd: '2027-01-01T00:00:00.000Z', cancelAtPeriodEnd: true });
    expect(pro.planLabel).toBe('Pro');
    expect(pro.planRank).toBe(1);
  });

  it('shows live pictures only in the library', () => {
    const item = (id: string, status = 'active'): Publication => ({
      id, title: id, status, url: `https://skitchcraft.com/@u-x/${id}`, rawUrl: '', permanentUrl: '', permanentRawUrl: '',
      format: 'webp', width: 1, height: 1, bytes: 1, createdAt: '2026-01-01', lastViewedAt: null, expiresAt: null, views: 0,
    });
    expect([item('a'), item('c', 'expired'), item('d', 'deleted')].filter(isLive).map((x) => x.id)).toEqual(['a']);
  });

  it('keeps the default share mode of Settings (picture only until changed)', () => {
    stored.clear();
    expect(shareModePref()).toBe('picture');
    setShareModePref('full');
    expect(shareModePref()).toBe('full');
    stored.set(SHARE_MODE_PREF, '"everything"');
    expect(shareModePref()).toBe('picture');
    expect(hasFullSyncConsent()).toBe(false);
    rememberFullSyncConsent();
    expect(hasFullSyncConsent()).toBe(true);
  });

  it('says plainly why an editable copy failed', () => {
    expect(cloudErrorMessage({ code: 'too_large', message: 'document_too_large' })).toMatch(/editable copy is too large/);
    expect(cloudErrorMessage({ code: 'rejected', message: 'bad_document' })).toMatch(/editable copy could not be uploaded/);
  });

  it('says plainly why an account action failed', () => {
    const quota = { code: 'rejected', message: 'quota_exceeded' };
    expect(isQuotaError(quota)).toBe(true);
    expect(isQuotaError({ code: 'rejected', message: 'rate_limited' })).toBe(false);
    for (const reason of ['quota_exceeded', 'invalid_email', 'already_signed_in', 'sign_in_required', 'already_pro']) {
      expect(cloudErrorMessage({ code: 'rejected', message: reason })).not.toBe(cloudErrorMessage({}));
    }
    expect(cloudErrorMessage({ code: 'unavailable', message: 'mail_failed' })).toMatch(/e-mail/);
  });
});

const WIRE_CONFIG = {
  api: 1, min_app_version: null,
  limits: { max_bytes: 30 * 1024 ** 2, max_pixels: 120_000_000, max_document_bytes: 90 * 1024 ** 2, title_length: 120, uploads_per_hour: 30, uploads_per_day: 200, batch_max: 500 },
  plans: [
    { id: 'pro', label: 'Pro', rank: 1, storage: 50 * 1024 ** 3, strip: false, retention_days: null, features: [], prices: { month: '€3.99', year: '€39' }, available: true },
    { id: 'free', label: 'Free', rank: 0, storage: 250 * 1024 ** 2, strip: true, retention_days: 365, features: [], prices: null, available: true },
    { id: 'studio', label: 'Studio', rank: 2, storage: 500 * 1024 ** 3, strip: false, retention_days: null, features: [], prices: { month: '€9.99', year: '€99' }, available: false },
  ],
  features: { publish: true, documents: true, purchases: true, upload_sessions: false, video: false, teleport: true },
  urls: { cloud: 'https://skitchcraft.com/cloud', status: null, terms: 'javascript:alert(1)' },
  notices: [{ id: 'n1', level: 'warning', text: 'Maintenance tonight.' }, { id: 'n2', level: 'shout', text: 'New.' }, { id: 'n3' }],
  surprise: { deep: [1] },
};

describe('account: any plan, by its capabilities (5.3 I)', () => {
  it('shows an unknown plan with the service\'s label, never as Free', () => {
    const a = accountFromWire({ plan: 'team', plan_label: 'Team', plan_rank: 3, can_upgrade_to: [], watermark: false, retention_days: null, strip_pending: 4, extra: { x: 1 } });
    expect(a).toMatchObject({ plan: 'team', planLabel: 'Team', planRank: 3, canUpgradeTo: [], watermark: false, retentionDays: null, stripPending: 4 });
    expect(accountFromWire({ plan: 'platinum' })).toMatchObject({ plan: 'platinum', planLabel: 'Platinum', planRank: 1, canUpgradeTo: null });
    expect(accountFromWire({ plan: 42 }).plan).toBe('free');
  });
  it('reads notices with an unknown level as information, and drops unusable ones', () => {
    const a = accountFromWire({ notices: [{ id: 'a', level: 'critical', text: 'Hi', action: { label: 'Go', url: 'https://x.example' } }, { id: 'b', level: 'error', text: '' }, 'junk'] });
    expect(a.notices).toEqual([{ id: 'a', level: 'info', text: 'Hi', action: { label: 'Go', url: 'https://x.example' } }]);
  });
  it('offers only the plans on sale, above the account\'s, and none where purchases are off', () => {
    const config = configFromWire(WIRE_CONFIG);
    const free = accountFromWire({ plan: 'free', plan_rank: 0, can_upgrade_to: ['pro'], purchases: true }, config);
    expect(planOffers(free, config).map((o) => o.id)).toEqual(['pro']);
    expect(planOffers({ ...free, purchases: false }, config)).toEqual([]);
    const pro = accountFromWire({ plan: 'pro', plan_rank: 1, can_upgrade_to: [], purchases: true }, config);
    expect(planOffers(pro, config)).toEqual([]);
    const studioOn = configFromWire({ ...WIRE_CONFIG, plans: WIRE_CONFIG.plans.map((p) => ({ ...p, available: true })) });
    expect(planOffers({ ...free, canUpgradeTo: ['pro', 'studio'] }, studioOn).map((o) => o.id)).toEqual(['pro', 'studio']);
    // An older service without a configuration: Pro at the account's prices, checkout naming no plan.
    const legacy = planOffers(accountFromWire({ plan: 'free', purchases: true, prices: { month: '€4', year: '€40' } }, DEFAULT_CONFIG), DEFAULT_CONFIG);
    expect(legacy).toMatchObject([{ id: null, prices: { month: '€4', year: '€40' } }]);
  });
});

describe('configuration (5.3 B)', () => {
  it('reads the service\'s answer tolerantly, in rank order', () => {
    const c = configFromWire(WIRE_CONFIG);
    expect(c.source).toBe('service');
    expect(c.plans.map((p) => p.id)).toEqual(['free', 'pro', 'studio']);
    expect(c.plans[2]).toMatchObject({ available: false, prices: { month: '€9.99', year: '€99' } });
    expect(c.limits.maxBytes).toBe(30 * 1024 ** 2);
    expect(c.limits.foldersMax).toBe(DEFAULT_CONFIG.limits.foldersMax);
    expect(c.features).toEqual({ publish: true, documents: true, purchases: true, uploadSessions: false, video: false, languages: false });
    expect(c.urls.terms).toBeNull();
    expect(c.urls.download).toBe(DEFAULT_CONFIG.urls.download);
    expect(c.notices.map((n) => [n.id, n.level])).toEqual([['n1', 'warning'], ['n2', 'info']]);
    expect(configFromWire(null)).toBe(DEFAULT_CONFIG);
    expect(configFromWire([] as unknown as Record<string, unknown>)).toBe(DEFAULT_CONFIG);
  });
  it('falls back to the copy kept, then to the defaults, and never fails', async () => {
    stored.clear(); resetCloudConfig();
    expect(currentConfig()).toBe(DEFAULT_CONFIG);
    expect((await loadCloudConfig(() => Promise.reject(new Error('offline')), 0)).source).toBe('defaults');
    expect((await loadCloudConfig(undefined, 0)).source).toBe('defaults');
    const fresh = await loadCloudConfig(() => Promise.resolve(WIRE_CONFIG), 0);
    expect(fresh.source).toBe('service');
    resetCloudConfig(); // as after a restart
    const kept = await loadCloudConfig(() => Promise.reject(new Error('offline')), 1);
    expect(kept.source).toBe('cache');
    expect(kept.limits.maxBytes).toBe(30 * 1024 ** 2);
    resetCloudConfig();
    expect((await loadCloudConfig(() => Promise.resolve(null), 2)).source).toBe('cache');
    stored.clear(); resetCloudConfig();
  });
  it('asks the service again only after a while', async () => {
    stored.clear(); resetCloudConfig();
    const fetch = vi.fn(() => Promise.resolve(WIRE_CONFIG));
    await loadCloudConfig(fetch, 0);
    await loadCloudConfig(fetch, 60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    await loadCloudConfig(fetch, 10 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    stored.clear(); resetCloudConfig();
  });
  it('closes a notice for good', () => {
    stored.clear();
    const c = configFromWire(WIRE_CONFIG);
    const a = accountFromWire({ notices: [{ id: 'n1', level: 'warning', text: 'Maintenance tonight.' }, { id: 'acc', text: 'Yours.' }] }, c);
    expect(visibleNotices(c, a).map((n) => n.id)).toEqual(['n1', 'n2', 'acc']);
    closeNotice('n2');
    expect(visibleNotices(c, a).map((n) => n.id)).toEqual(['n1', 'acc']);
    stored.clear();
  });
});

describe('figures come from the service (C3)', () => {
  const digits = /\d/;
  it('texts have no figure when only the built-in defaults are known', () => {
    stored.clear(); resetCloudConfig();
    expect(cloudErrorMessage({ code: 'too_large', message: 'too_large' })).toBe('This picture is too large to share.');
    expect(cloudErrorMessage({ code: 'too_large', message: 'document_too_large' })).not.toMatch(digits);
    expect(limitsText(DEFAULT_CONFIG)).not.toMatch(digits);
    expect(expiryText(DEFAULT_CONFIG)).toBe('');
    for (const reason of ['quota_exceeded', 'too_many_pixels', 'unsupported_format']) {
      expect(cloudErrorMessage({ code: 'rejected', message: reason })).not.toMatch(digits);
    }
  });
  it('texts show the service\'s figures once it gave them', async () => {
    stored.clear(); resetCloudConfig();
    await loadCloudConfig(() => Promise.resolve(WIRE_CONFIG), 0);
    expect(cloudErrorMessage({ code: 'too_large', message: 'too_large' })).toBe('This picture is too large to share (30 MB and 120 megapixels at most).');
    expect(cloudErrorMessage({ code: 'too_large', message: 'document_too_large' })).toMatch(/90 MB at most/);
    const c = configFromWire(WIRE_CONFIG);
    expect(limitsText(c)).toBe('Limits: 30 MB and 120 megapixels per picture; no animations or videos. At most 30 uploads per hour and 200 per day.');
    expect(expiryText(c)).toBe('A link nobody views for 1 year expires.');
    expect(planFacts(c.plans[1])).toEqual(['50 GB of storage.', 'No strip under your pictures.', 'Pictures kept for as long as you subscribe.']);
    expect(planFacts({ storage: null, strip: false, retentionDays: null }).join(' ')).not.toMatch(digits);
    stored.clear(); resetCloudConfig();
  });
});

describe('publications from the service layer (5.3 F)', () => {
  it('reads the new fields and gives every missing one a default', () => {
    const p = publicationFromWire({ id: 'abc' })!;
    expect(p).toMatchObject({ id: 'abc', kind: 'image', title: '', url: '', rawUrl: '', width: 0, views: 0, thumbUrl: null, version: 1, documentVersion: null, folderId: null, tags: [] });
    const q = publicationFromWire({
      id: 'x', kind: 'image', title: 'T', rawUrl: 'https://s.example/a.png', thumbUrl: 'https://s.example/api/share/thumb/x?e=1&s=2',
      pageViews: 2, rawHits: 3, views: 5, documentVersion: 1, folderId: 'f', tags: ['a', 1, null, 'b'], width: 'wide', future: { x: 1 },
    })!;
    expect(q).toMatchObject({ pageViews: 2, rawHits: 3, views: 5, documentVersion: 1, folderId: 'f', tags: ['a', 'b'], width: 0 });
    expect(publicationFromWire({ title: 'no id' })).toBeNull();
    expect(publicationFromWire(null)).toBeNull();
  });

  it('leaves out an entry it cannot read, never the whole list', () => {
    expect(publicationsFromWire([{ id: 'a' }, 'odd', { title: 'no id' }, { id: 'b' }]).map((p) => p.id)).toEqual(['a', 'b']);
    expect(publicationsFromWire({ exports: [] })).toEqual([]);
  });

  it('shows the thumbnail, never the file (and nothing for an unknown kind)', () => {
    const base = publicationFromWire({ id: 'a', rawUrl: 'https://s.example/a.png' })!;
    expect(thumbnailOf(base)).toBeNull();
    expect(thumbnailOf({ ...base, thumbUrl: 'https://s.example/api/share/thumb/a?e=1&s=2' })).toBe('https://s.example/api/share/thumb/a?e=1&s=2');
    expect(thumbnailOf({ ...base, kind: 'video', thumbUrl: 'https://s.example/t' })).toBeNull();
    expect(thumbnailOf({ ...base, rawUrl: '', thumbUrl: 'https://s.example/t2' })).toBe('https://s.example/t2');
  });
});

describe('folders and tags from the service layer (5.3 R)', () => {
  it('reads folders and tags tolerantly, leaving out an entry it cannot read', () => {
    expect(foldersFromWire([
      { id: 'f_1', name: 'Work', parentId: null, count: 3, updatedAt: '2026-12-19T00:00:00.000Z', later: true },
      { id: 'f_2', name: 4, parentId: 'f_1', count: 'many' }, { name: 'no id' }, 'odd',
    ])).toEqual([
      { id: 'f_1', name: 'Work', parentId: null, count: 3, updatedAt: '2026-12-19T00:00:00.000Z' },
      { id: 'f_2', name: '', parentId: 'f_1', count: 0, updatedAt: null },
    ]);
    expect(foldersFromWire({ folders: [] })).toEqual([]);
    expect(tagsFromWire([{ name: 'Café', color: '#d42a62', count: 2 }, { name: 'x', color: 'red' }, { color: '#000000' }])).toEqual([
      { name: 'Café', color: '#d42a62', count: 2 }, { name: 'x', color: null, count: 0 },
    ]);
  });

  it('reads batch results', () => {
    expect(batchResultsFromWire([{ id: 'a', ok: true }, { id: 'b', ok: false, error: 'not_found' }, { id: 'c' }, { ok: true }])).toEqual([
      { id: 'a', ok: true, error: null }, { id: 'b', ok: false, error: 'not_found' }, { id: 'c', ok: false, error: 'unavailable' },
    ]);
  });

  it('compares tag names as the service does: NFC, trimmed, without case', () => {
    expect(tagKey(' Cafe\u0301 ')).toBe(tagKey('CAFÉ'));
    expect(withTag(['Café'], 'cafe\u0301')).toEqual(['Café']);
    expect(withTag(['Café'], '  To   do ')).toEqual(['Café', 'To do']);
    expect(withTag(['Café'], '   ')).toEqual(['Café']);
  });

  it('reads the folder name limit from the configuration, with a default', () => {
    expect(configFromWire({ limits: { folder_name_length: 80 } }).limits.folderNameLength).toBe(80);
    expect(configFromWire({}).limits.folderNameLength).toBe(120);
  });
});

describe('signing in (5.3 J)', () => {
  it('reads the start of a sign-in, with the paces the service asks and sane bounds', () => {
    expect(signInStartFromWire({ request: 'R', expires_at: '2026-12-01T12:10:00Z', poll_after: 5, resend_after: 30, later: 1 })).toEqual({
      request: 'R', expiresAt: Date.parse('2026-12-01T12:10:00Z'), pollAfterMs: 5000, resendAfterMs: 30_000,
    });
    // An older answer (with the comparison code, no pace) still works; the code is not kept.
    const old = signInStartFromWire({ request: 'R', code: 'ABCD', expires_at: 'soon' });
    expect(old).toEqual({ request: 'R', expiresAt: null, pollAfterMs: 3000, resendAfterMs: 30_000 });
    expect(signInStartFromWire({ request: 'R', poll_after: 0.01 }).pollAfterMs).toBe(1000);
    expect(signInStartFromWire({ request: 'R', poll_after: 9999 }).pollAfterMs).toBe(60_000);
    expect(() => signInStartFromWire({ code: 'x' })).toThrow();
  });

  it('reads the status; one it does not know is unknown', () => {
    expect(signInStatusFromWire({ status: 'pending', poll_after: 2 })).toEqual({ status: 'pending', pollAfterMs: 2000 });
    expect(signInStatusFromWire({ status: 'done', account: {} }).status).toBe('done');
    expect(signInStatusFromWire({ status: 'approved_elsewhere' }).status).toBe('unknown');
    expect(signInStatusFromWire(null)).toEqual({ status: 'unknown', pollAfterMs: 3000 });
  });

  it('reads the answer to a typed code', () => {
    expect(codeResultFromWire({ status: 'done', account: {} })).toEqual({ state: 'done' });
    expect(codeResultFromWire({ status: 'wrong_code', attempts_left: 3 })).toEqual({ state: 'wrong', attemptsLeft: 3 });
    expect(codeResultFromWire({ status: 'wrong_code', attempts_left: null })).toEqual({ state: 'wrong', attemptsLeft: null });
    expect(codeResultFromWire({ status: 'wrong_code', attempts_left: 0 })).toEqual({ state: 'expired' });
    expect(codeResultFromWire({ status: 'expired' })).toEqual({ state: 'expired' });
    expect(codeResultFromWire({ status: 'something_new' })).toEqual({ state: 'unknown' });
  });

  it('keeps the digits of a typed or pasted code, and counts down as m:ss', () => {
    expect(codeDigits(' 042 917 ')).toBe('042917');
    expect(codeDigits('Code: 042-917.')).toBe('042917');
    expect(codeDigits('1234567')).toBe('123456');
    expect(codeDigits('٠٤٢٩١٧')).toBe('042917');
    expect(codeDigits('０４２ ９１７')).toBe('042917');
    expect(codeDigits('۰۴۲۹۱۷')).toBe('042917');
    expect(countdownText(600_000)).toBe('10:00');
    expect(countdownText(61_500)).toBe('1:02');
    expect(countdownText(-5)).toBe('0:00');
  });

  it('polls at the pace the service asks and stops on an unknown status (no endless wait)', async () => {
    vi.useFakeTimers();
    try {
      const answers = [{ status: 'pending', poll_after: 5 }, { status: 'pending', poll_after: 5 }, { status: 'something_new', poll_after: 1 }];
      const read = vi.fn(async () => signInStatusFromWire(answers.shift() ?? { status: 'pending' }));
      const ended = vi.fn();
      pollSignIn(read, 3000, ended);
      await vi.advanceTimersByTimeAsync(2999);
      expect(read).toHaveBeenCalledTimes(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(read).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(4999);
      expect(read).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(read).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(5000);
      expect(ended).toHaveBeenCalledWith('unknown');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(read).toHaveBeenCalledTimes(3);
      expect(ended).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('stops when told, and retries a failed poll', async () => {
    vi.useFakeTimers();
    try {
      let fail = true;
      const read = vi.fn(async () => { if (fail) { fail = false; throw new Error('offline'); } return { status: 'done' as SignInStatus, pollAfterMs: 3000 }; });
      const ended = vi.fn();
      pollSignIn(read, 1000, ended);
      await vi.advanceTimersByTimeAsync(2000);
      expect(ended).toHaveBeenCalledWith('done');
      const read2 = vi.fn(async () => ({ status: 'pending' as SignInStatus, pollAfterMs: 1000 }));
      const stop = pollSignIn(read2, 1000, ended);
      await vi.advanceTimersByTimeAsync(1000);
      stop();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(read2).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
});

describe('skitchcraft:// links (5.3 P)', () => {
  it('reads the three actions as Rust sends them, and nothing else', () => {
    expect(cloudLinkFromWire({ action: 'open', id: 'Ab3dEf7hJk' })).toEqual({ action: 'open', id: 'Ab3dEf7hJk' });
    expect(cloudLinkFromWire({ action: 'library', folder: null })).toEqual({ action: 'library', folder: null });
    expect(cloudLinkFromWire({ action: 'library', folder: 'f_Ab3dEf7hJkmnpq', later: 1 })).toEqual({ action: 'library', folder: 'f_Ab3dEf7hJkmnpq' });
    expect(cloudLinkFromWire({ action: 'account', extra: true })).toEqual({ action: 'account' });
    // a folder it cannot use is dropped, the library still opens
    expect(cloudLinkFromWire({ action: 'library', folder: '../x' })).toEqual({ action: 'library', folder: null });
    for (const odd of [
      null, 'open', [], { action: 'settings' }, { action: 'open' }, { action: 'open', id: 'Ab3dEf7hJ0' }, { action: 'open', id: 'short' },
      { action: 'open', id: 'https://evil.example/' }, { action: 'OPEN', id: 'Ab3dEf7hJk' },
    ]) expect(cloudLinkFromWire(odd)).toBeNull();
  });
  it('opens the editable copy only of an image of this account that has one', () => {
    const base = publicationFromWire({ id: 'Ab3dEf7hJk', kind: 'image', editable: true })!;
    expect(linkOpening('Ab3dEf7hJk', [base])).toEqual({ kind: 'open', publication: base });
    expect(linkOpening('Zx3dEf7hJk', [base])).toEqual({ kind: 'sheet', reason: 'missing' });
    expect(linkOpening('Ab3dEf7hJk', [{ ...base, editable: false }])).toEqual({ kind: 'sheet', reason: 'no_copy' });
    // a kind this version does not know is never opened
    expect(linkOpening('Ab3dEf7hJk', [{ ...base, kind: 'video' }])).toEqual({ kind: 'sheet', reason: 'no_copy' });
  });
});

describe('future answers (C1, C6)', () => {
  it('a publication with odd, null or unknown values keeps its defaults', () => {
    const p = publicationFromWire({
      id: 'Ab3dEf7hJk', kind: null, status: 'archived', format: 'avif', width: null, height: '3', views: undefined, pageViews: 2, rawHits: 1,
      editable: 'yes', tags: ['a', 3, null], folderId: '', thumbUrl: 7, version: 'two', documentVersion: '2', openUrl: 'skitchcraft://cloud/open?id=Ab3dEf7hJk',
    })!;
    expect(p.kind).toBe('image');
    expect([p.width, p.height, p.views, p.version]).toEqual([0, 0, 3, 1]);
    expect(p.editable).toBe(false);
    expect(p.tags).toEqual(['a']);
    expect([p.folderId, p.thumbUrl, p.documentVersion]).toEqual([null, null, null]);
    // an unknown status is not live: left out of the library
    expect(isLive(p)).toBe(false);
  });
  it('an account of a later shape: unknown plan, subscription status and fields', () => {
    const a = accountFromWire({
      plan: 'team', plan_rank: 3, signed_in: true, subscription: { status: 'on_hold', interval: 'quarter', plan: 'team', later: {} },
      storage: { used: 'lots', limit: null }, watermark: null, notices: [{ id: 'n', level: 'critical', text: 'Hi' }], brand_new: [1, 2],
    });
    expect(a.planLabel).toBe('Team');
    expect(a.planRank).toBe(3);
    expect(a.subscription).toEqual({ status: 'on_hold', interval: 'quarter', plan: 'team', periodEnd: null, cancelAtPeriodEnd: false });
    expect(a.storage.used).toBe(0);
    expect(a.watermark).toBe(true);
    expect(a.notices.map((n) => n.level)).toEqual(['info']);
    expect(noticeFromWire({ id: 'x', level: 7, text: 'T', action: { url: 'http://insecure.example' } })).toEqual({ id: 'x', level: 'info', text: 'T', action: null });
  });
  it('a configuration without a part (an older service) keeps the defaults for it', () => {
    const c = configFromWire({ api: 2, limits: { max_bytes: 'big' }, features: { teleport: true }, urls: { cloud: 'http://x' }, plans: 'none', later: {} });
    expect(c.limits.maxBytes).toBe(DEFAULT_CONFIG.limits.maxBytes);
    expect(c.features).toEqual(DEFAULT_CONFIG.features);
    expect(c.urls.cloud).toBe(DEFAULT_CONFIG.urls.cloud);
    expect(c.plans).toEqual([]);
    expect(c.api).toBe(2);
  });
  it('folders and tags of a later shape are read, and odd entries left out', () => {
    expect(foldersFromWire([{ id: 'f_1', name: 'A', parentId: null, count: 2, updatedAt: null, color: 'red' }, { name: 'no id' }, 3]).map((f) => f.id)).toEqual(['f_1']);
    expect(tagsFromWire([{ name: 'work', color: 'not-a-color', count: 'x', icon: 'star' }, {}])).toEqual([{ name: 'work', color: null, count: 0 }]);
  });
});

// Answers of a later service, shared with the Rust tests (site/test/contract/future/, issue #287 5.4): the service and
// both readers of the app read the same samples.
const future = import.meta.glob('../../../site/test/contract/future/*.json', { eager: true, import: 'default' }) as Record<string, { answer: unknown }>;
const futureAnswer = (name: string) => {
  const sample = future[`../../../site/test/contract/future/${name}.json`];
  if (!sample) throw new Error(`no future sample ${name}`);
  return sample.answer;
};

describe('future answers from the shared samples (5.4)', () => {
  it('finds the samples', () => {
    expect(Object.keys(future).length).toBeGreaterThanOrEqual(10);
  });
  it('an account of a later plan keeps its label and rank, and defaults what is left out', () => {
    const a = accountFromWire(futureAnswer('account') as Parameters<typeof accountFromWire>[0], DEFAULT_CONFIG);
    expect(a.plan).toBe('team');
    expect(a.planLabel).toBe('Team');
    expect(a.planRank).toBe(3);
    expect(a.canUpgradeTo).toEqual(['enterprise']);
    expect(a.storage.limit).toBe(1099511627776);
    expect(a.watermark).toBe(false);
    expect(a.retentionDays).toBeNull();
    expect(a.subscription).toEqual({ status: 'on_hold', interval: 'quarter', plan: 'team', periodEnd: '2027-09-01T00:00:00.000Z', cancelAtPeriodEnd: false });
    // left out by the later service: defaults
    expect([a.stripPending, a.devices]).toEqual([0, 0]);
    expect(a.prices).toEqual({ month: '', year: '' });
    // an unknown level reads as information; a notice without an id is dropped
    expect(a.notices).toEqual([{ id: 'maintenance', level: 'info', text: 'Maintenance on Sunday.', action: { label: 'Details', url: 'https://status.skitchcraft.com' } }]);
  });
  it('a configuration of a later service: an unknown plan is drawn by its rank, missing limits keep their defaults', () => {
    const c = configFromWire(futureAnswer('config') as Parameters<typeof configFromWire>[0]);
    expect(c.api).toBe(2);
    expect(c.limits.maxBytes).toBe(52428800);
    expect(c.limits.titleLength).toBe(DEFAULT_CONFIG.limits.titleLength);
    expect(c.limits.folderNameLength).toBe(DEFAULT_CONFIG.limits.folderNameLength);
    expect(c.plans.map((p) => [p.id, p.rank, p.available])).toEqual([['free', 0, true], ['pro', 1, true], ['team', 3, true]]);
    expect(c.features).toEqual({ publish: true, documents: true, purchases: true, uploadSessions: true, video: true, languages: false });
    expect(c.urls.cloud).toBe('https://skitchcraft.com/cloud');
    expect(c.notices.map((n) => n.level)).toEqual(['info']);
  });
  it('a sign-in of a later service: new fields ignored, a missing pace defaulted, an unknown status stops the wait', () => {
    const start = signInStartFromWire(futureAnswer('sign-in-start'));
    expect(start.request).toBe('ABCDEFGHJKMNPQRSTUVWXYZ2');
    expect(start.pollAfterMs).toBe(2000);
    expect(start.resendAfterMs).toBe(30_000);
    expect(signInStatusFromWire(futureAnswer('sign-in-status'))).toEqual({ status: 'unknown', pollAfterMs: 5000 });
  });
});

describe('upload progress (5.3 N)', () => {
  it('reads the events of the Rust side tolerantly', async () => {
    const { uploadProgressFromWire, uploadPercent, newUploadId, isCancelled } = await import('./cloud');
    expect(uploadProgressFromWire({ upload: 'u-1', part: 'copy', sent: 50, total: 200, later: true })).toEqual({ upload: 'u-1', part: 'copy', sent: 50, total: 200 });
    expect(uploadProgressFromWire({ upload: 'u-1', part: 'picture', sent: 300, total: 200 })?.sent).toBe(200);
    for (const odd of [null, 'x', { upload: 'u', part: 'video', sent: 1, total: 2 }, { upload: 'u', part: 'copy', sent: -1, total: 2 }, { part: 'copy', sent: 1, total: 2 }]) {
      expect(uploadProgressFromWire(odd)).toBeNull();
    }
    expect(uploadPercent({ upload: 'u', part: 'copy', sent: 1, total: 3 })).toBe(33);
    expect(uploadPercent({ upload: 'u', part: 'copy', sent: 0, total: 0 })).toBe(100);
    expect(newUploadId()).toMatch(/^[A-Za-z0-9-]{1,64}$/);
    expect(newUploadId()).not.toBe(newUploadId());
    expect(isCancelled({ code: 'cancelled', message: 'cancelled' })).toBe(true);
    expect(isCancelled({ code: 'offline' })).toBe(false);
    expect(isCancelled(null)).toBe(false);
  });
});
