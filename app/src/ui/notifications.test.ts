import { afterEach, describe, expect, it } from 'vitest';
import {
  NOTIFY_TYPES, clearEntries, clearType, migratePolicies, notificationsNow, policiesFor, policyOf, record, relativeTime, resetPolicies, sectionsOf, setPolicy,
  type NotifyEntry,
} from './notifications';

afterEach(() => { resetPolicies(); clearEntries(); });

describe('notification catalogue', () => {
  it('is a fixed, ordered list with unique ids, labels and descriptions', () => {
    const ids = NOTIFY_TYPES.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['save', 'capture', 'clipboard', 'edit', 'file-change', 'pdf', 'share', 'text', 'app', 'error']);
    for (const i of NOTIFY_TYPES) { expect(i.label.trim()).not.toBe(''); expect(i.description.trim()).not.toBe(''); }
  });
  it('every type shows by default; only errors cannot be hidden', () => {
    for (const i of NOTIFY_TYPES) expect(policyOf(i.id)).toBe('show');
    expect(NOTIFY_TYPES.filter((i) => !i.canHide).map((i) => i.id)).toEqual(['error']);
    expect(policiesFor('error')).toEqual(['show', 'mute']);
    expect(policiesFor('save')).toEqual(['show', 'mute', 'hide']);
  });
});

describe('notification policies', () => {
  it('follow the policy of their type', () => {
    expect(record('save', 'Saved')).toBe('show');
    setPolicy('save', 'mute');
    expect(record('save', 'Saved')).toBe('mute');
    expect(record('clipboard', 'Copied')).toBe('show');
    setPolicy('save', 'hide');
    expect(record('save', 'Saved')).toBe('hide');
    resetPolicies();
    expect(policyOf('save')).toBe('show');
  });
  it('an error can be muted but never hidden', () => {
    setPolicy('error', 'hide');
    expect(policyOf('error')).toBe('mute');
    expect(record('error', 'Failed')).toBe('mute');
  });
  it('drops stored policies of unknown types or values, and the defaults', () => {
    expect(migratePolicies({ 'Saved': 'mute', 'Copied #×# to the clipboard': 'hide', save: 'hide', share: 'mute', pdf: 'bogus', text: 'show', error: 'hide' }))
      .toEqual({ save: 'hide', share: 'mute' });
    expect(migratePolicies(null)).toEqual({});
    expect(migratePolicies('x')).toEqual({});
  });
});

describe('notification centre sections', () => {
  const e = (id: number, type: NotifyEntry['type'], at: number): NotifyEntry => ({ id, type, kind: type === 'error' ? 'error' : 'info', text: `n${id}`, at });
  it('has one section per type with entries, in catalogue order, newest first', () => {
    const list = [e(1, 'error', 10), e(2, 'save', 20), e(3, 'save', 30), e(4, 'edit', 5)];
    const s = sectionsOf(list);
    expect(s.map((x) => x.info.id)).toEqual(['save', 'edit', 'error']);
    expect(s[0].entries.map((x) => x.id)).toEqual([3, 2]);
  });
  it('keeps records per type, counts muted ones as unread, and clears one type at a time', () => {
    record('save', 'Saved'); record('capture', 'Screenshot captured'); record('save', 'Saved');
    expect(notificationsNow().entries.map((x) => x.type)).toEqual(['save', 'capture', 'save']);
    setPolicy('capture', 'mute');
    record('capture', 'Screenshot captured');
    expect(notificationsNow().unread).toBe(1);
    clearType('save');
    expect(notificationsNow().entries.map((x) => x.type)).toEqual(['capture', 'capture']);
  });
  it('collapses consecutive identical entries, counting a muted one once until read', () => {
    setPolicy('clipboard', 'mute');
    record('clipboard', 'Copied'); record('clipboard', 'Copied');
    expect(notificationsNow().entries).toHaveLength(1);
    expect(notificationsNow().unread).toBe(1);
    record('clipboard', 'Copied', 'other');
    expect(notificationsNow().entries).toHaveLength(2);
  });
  it('draws only the error type as an error, and drops hidden types', () => {
    record('error', 'Boom'); record('edit', 'Done');
    expect(notificationsNow().entries.map((x) => x.kind)).toEqual(['error', 'info']);
    setPolicy('edit', 'hide');
    record('edit', 'Done');
    expect(notificationsNow().entries).toHaveLength(2);
  });
});

describe('relative time', () => {
  const now = 1_700_000_000_000;
  it('reads naturally in English', () => {
    expect(relativeTime(now - 5_000, now, 'en')).toBe('now');
    expect(relativeTime(now - 5 * 60_000, now, 'en')).toMatch(/5 min/);
    expect(relativeTime(now - 3 * 3_600_000, now, 'en')).toMatch(/3 hr/);
    expect(relativeTime(now - 86_400_000, now, 'en')).toBe('yesterday');
  });
});
