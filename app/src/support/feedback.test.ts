import { describe, expect, it, vi } from 'vitest';
import { FEEDBACK_URL, feedbackPayload, keepEnd, platformOf, sendFeedback } from './feedback';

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
