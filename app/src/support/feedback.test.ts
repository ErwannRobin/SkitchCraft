import { describe, expect, it, vi } from 'vitest';
import { FEEDBACK_URL, appendOnce, dropLogLines, errorReportMessage, encodeFeedbackLink, feedbackPageUrl, feedbackPayload, keepEnd, platformOf, withBuild, sendFeedback, type FeedbackLinkData } from './feedback';

const env = { version: '0.1.0', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', locale: 'fr' };

describe('feedback', () => {
  it('names the system', () => {
    expect(platformOf(env.userAgent)).toBe('macos');
    expect(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
    expect(platformOf('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux');
    expect(platformOf('')).toBe('unknown');
  });

  it('sends only what the sheet shows', () => {
    const p = feedbackPayload({ kind: 'bug', message: '  slow  ', email: ' ', diagnostics: null, screenshot: null }, env);
    expect(p).toEqual({ kind: 'bug', message: 'slow', email: undefined, diagnostics: undefined, screenshot: undefined, version: '0.1.0', platform: 'macos', locale: 'fr' });
  });

  it('adds the build date and commit after the version line', () => {
    expect(withBuild('SkitchCraft 0.1.0\nSystem: macOS', '2026-11-27T14:05:00.000Z', '671fa01'))
      .toBe('SkitchCraft 0.1.0\nBuild: 2026-11-27T14:05:00.000Z · commit 671fa01\nSystem: macOS');
    expect(withBuild('SkitchCraft 0.1.0', '', '')).toBe('SkitchCraft 0.1.0\nBuild: unknown · commit unknown');
  });

  it('keeps the end of long diagnostics (the newest log lines)', () => {
    expect(keepEnd('abcdef', 3)).toBe('def');
    expect(keepEnd('ab', 3)).toBe('ab');
    const p = feedbackPayload({ kind: 'crash', message: 'x', email: '', diagnostics: 'a'.repeat(40_000) + 'END', screenshot: null }, env);
    expect(p.diagnostics!.endsWith('END')).toBe(true);
    expect(p.diagnostics!.length).toBe(30_000);
  });

  it('maps the server answers', async () => {
    const reply = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
    const payload = feedbackPayload({ kind: 'idea', message: 'x', email: '', diagnostics: null, screenshot: 'AAAA' }, env);
    expect(payload.screenshot).toBe('AAAA');
    const ok = reply(200);
    expect(await sendFeedback(payload, ok)).toBe('sent');
    expect(ok).toHaveBeenCalledWith(FEEDBACK_URL, expect.objectContaining({ method: 'POST' }));
    expect(await sendFeedback(payload, reply(400, { error: 'invalid_email' }))).toBe('invalid_email');
    expect(await sendFeedback(payload, reply(429))).toBe('rate_limited');
    expect(await sendFeedback(payload, reply(500))).toBe('failed');
    expect(await sendFeedback(payload, vi.fn(async () => { throw new TypeError('offline'); }))).toBe('failed');
  });
});

/** What the site's page (site/public/feedback-link.js) does with the fragment. */
async function decode(url: string): Promise<FeedbackLinkData> {
  const [, packed] = url.split('#feedback=');
  const b64 = packed.slice(1).replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const raw = packed[0] === 'z'
    ? new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
    : bytes;
  return JSON.parse(new TextDecoder().decode(raw));
}

describe('feedback page link', () => {
  const log = Array.from({ length: 80 }, (_, i) => `2026-11-28T10:00:${String(i).padStart(2, '0')} INFO step ${i} ${Math.random().toString(36)}`);
  const data: FeedbackLinkData = {
    kind: 'bug', message: 'L’outil flèche est lent 🐢', email: 'ada@example.com', attach: true,
    diagnostics: ['SkitchCraft 0.1.0', 'System: Mac OS 15.1 (aarch64)', '', '--- last log lines ---', ...log].join('\n'),
    shot: true, version: '0.1.0', platform: 'macos', locale: 'fr',
  };

  it('carries the draft and the diagnostics in the fragment, in the app\'s language', async () => {
    const url = await feedbackPageUrl(data, 100_000);
    expect(url.startsWith('https://skitchcraft.com/fr/feedback#feedback=z')).toBe(true);
    expect(await decode(url)).toEqual(data);
    expect((await feedbackPageUrl({ ...data, locale: 'pt-PT' }, 100_000)).startsWith('https://skitchcraft.com/pt/feedback#')).toBe(true);
    expect((await feedbackPageUrl({ ...data, locale: 'en' }, 100_000)).startsWith('https://skitchcraft.com/feedback#')).toBe(true);
    expect((await feedbackPageUrl({ ...data, locale: 'xx' }, 100_000)).startsWith('https://skitchcraft.com/feedback#')).toBe(true);
  });

  it('is plain base64url JSON where the webview cannot compress', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    try {
      const hash = await encodeFeedbackLink(data);
      expect(hash).toMatch(/^#feedback=j[A-Za-z0-9_-]+$/);
      expect(await decode(`x${hash}`)).toEqual(data);
    } finally { vi.unstubAllGlobals(); }
  });

  it('leaves the oldest log lines out of a long address, then the rest', async () => {
    const url = await feedbackPageUrl(data, 1200);
    expect(url.length).toBeLessThanOrEqual(1200);
    const got = await decode(url);
    expect(got.message).toBe(data.message);
    expect(got.diagnostics.startsWith('SkitchCraft 0.1.0\nSystem: Mac OS 15.1 (aarch64)\n\n--- last log lines ---\n[')).toBe(true);
    expect(got.diagnostics.endsWith(log[79])).toBe(true);
    const long = Array.from({ length: 300 }, () => Math.random().toString(36).slice(2)).join(' ');
    const tiny = await feedbackPageUrl({ ...data, message: long }, 600);
    expect(tiny.length).toBeLessThanOrEqual(600);
    const cut = await decode(tiny);
    expect(cut.diagnostics).toBe('');
    expect(cut.message.length).toBeGreaterThan(0);
    expect(long.startsWith(cut.message)).toBe(true);
  });

  it('drops log lines, never the system lines', () => {
    expect(dropLogLines('a\n--- last log lines ---\n1\n2\n3', 2)).toBe('a\n--- last log lines ---\n[2 older log lines left out]\n3');
    expect(dropLogLines('a\nb', 2)).toBe('a\nb');
    expect(dropLogLines('a\n--- last log lines ---\n1', 0)).toBe('a\n--- last log lines ---\n1');
  });
});

describe('error reports', () => {
  const fr: Record<string, string> = { 'This error was shown:': 'Cette erreur s’est affichée :', 'Save failed': 'Échec de l’enregistrement' };
  const tr = (s: string) => fr[s] ?? s;
  const en = (s: string) => s;

  it('quote the error, with its English text when translated, and leave a line to write on', () => {
    expect(errorReportMessage('Save failed', 'disk full', en)).toBe('This error was shown:\nSave failed\ndisk full\n\n');
    expect(errorReportMessage('Save failed', undefined, tr)).toBe('Cette erreur s’est affichée :\nÉchec de l’enregistrement\n(Save failed)\n\n');
    expect(errorReportMessage('Save failed', 'disk full', tr)).toBe('Cette erreur s’est affichée :\nÉchec de l’enregistrement\ndisk full\n(Save failed — disk full)\n\n');
  });

  it('are added once to a report in progress', () => {
    const block = errorReportMessage('Save failed', undefined, en);
    expect(appendOnce('', block)).toBe(block);
    expect(appendOnce('It froze.\n', block)).toBe(`It froze.\n\n${block}`);
    const twice = appendOnce('It froze.', block);
    expect(appendOnce(twice, block)).toBe(twice);
  });
});
