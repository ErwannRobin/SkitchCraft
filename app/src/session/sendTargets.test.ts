import { describe, expect, it } from 'vitest';
import { SOCIAL, buildSendTargets, parseSendId } from './sendTargets';

const svc = (title: string) => ({ title, icon: null });
const cloud = (id: string, name: string, path: string) => ({ id, name, path, icon: null });

describe('send targets', () => {
  it('lists copy, system, social then cloud in order', () => {
    const t = buildSendTargets({ canCopy: true, services: [svc('AirDrop'), svc('Mail')], clouds: [cloud('dropbox', 'Dropbox', '/Users/me/Dropbox')] });
    expect(t.map((x) => x.group)).toEqual(['copy', 'system', 'system', ...SOCIAL.map(() => 'social'), 'cloud']);
    expect(t[0].reason).toBeUndefined();
  });
  it('round-trips ids, including cloud paths with colons and spaces', () => {
    const path = 'C:\\Users\\me\\My Drive: work\\x';
    const t = buildSendTargets({ canCopy: true, services: [svc('Mail: inbox')], clouds: [cloud('gdrive', 'Google Drive', path)] });
    for (const x of t) {
      const p = parseSendId(x.id);
      expect(p).not.toBeNull();
      if (x.group === 'cloud') expect(p).toEqual({ kind: 'cloud', path });
      if (x.group === 'system') expect(p).toEqual({ kind: 'system', title: 'Mail: inbox' });
      if (x.group === 'social') expect(p).toMatchObject({ kind: 'social', site: { id: x.id.slice(7) } });
    }
    expect(parseSendId('copy')).toEqual({ kind: 'copy' });
    expect(parseSendId('social:nope')).toBeNull();
    expect(parseSendId('cloud:')).toBeNull();
    expect(parseSendId('whatever')).toBeNull();
  });
  it('drops a social site that a system service already offers (case-insensitive)', () => {
    const t = buildSendTargets({ canCopy: true, services: [svc('WhatsApp'), svc('x')], clouds: [] });
    expect(t.some((x) => x.id === 'social:whatsapp')).toBe(false);
    expect(t.some((x) => x.id === 'social:x')).toBe(false);
    expect(t.some((x) => x.id === 'system:WhatsApp')).toBe(true);
    expect(t.some((x) => x.id === 'social:facebook')).toBe(true);
  });
  it('de-duplicates services by title and clouds by path', () => {
    const t = buildSendTargets({ canCopy: true, services: [svc('Mail'), svc('mail')], clouds: [cloud('box', 'Box', '/b'), cloud('box', 'Box', '/b')] });
    expect(t.filter((x) => x.group === 'system')).toHaveLength(1);
    expect(t.filter((x) => x.group === 'cloud')).toHaveLength(1);
  });
  it('only uses https URLs for social sites, each with a monogram and tint', () => {
    for (const s of SOCIAL) {
      expect(new URL(s.url).protocol).toBe('https:');
      expect(s.monogram.length).toBeGreaterThan(0);
      expect(s.tint).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(new Set(SOCIAL.map((s) => s.id)).size).toBe(SOCIAL.length);
  });
  it('disables copy with the reason it was given', () => {
    const t = buildSendTargets({ canCopy: 'Animations cannot be copied', services: [], clouds: [] });
    expect(t[0]).toMatchObject({ id: 'copy', reason: 'Animations cannot be copied' });
    expect(buildSendTargets({ canCopy: false, services: [], clouds: [] })[0].reason).toBeTruthy();
  });
  it('gives social tiles an explanatory tooltip and cloud tiles their path', () => {
    const t = buildSendTargets({ canCopy: true, services: [], clouds: [cloud('icloud', 'iCloud Drive', '/p/iCloud')] });
    expect(t.find((x) => x.id === 'social:x')?.hint).toContain('X');
    expect(t.find((x) => x.group === 'cloud')?.hint).toBe('/p/iCloud');
  });
  it('gives every social tile a brand mark except LinkedIn (kept as a monogram)', () => {
    const social = buildSendTargets({ canCopy: true, services: [], clouds: [] }).filter((x) => x.group === 'social');
    for (const x of social) {
      if (x.id === 'social:linkedin') expect(x.mark).toBeUndefined();
      else expect(x.mark).toMatch(/^M/);
    }
  });
});
