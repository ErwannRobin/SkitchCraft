import { describe, expect, it } from 'vitest';
import { keyAllowed, ownsArrowKeys, snapshotForExport } from './shortcuts';

describe('snapshotForExport', () => {
  it('captures doc, annotations and crop together and is immune to later changes', () => {
    const ann = { annotations: [{ kind: 'redaction' }] as never[], crop: { x: 0, y: 0, width: 5, height: 5 } };
    const snap = snapshotForExport({ docId: 1 }, ann)!;
    ann.annotations = []; ann.crop = null as never;
    expect(snap).toEqual({ docId: 1, annotations: [{ kind: 'redaction' }], crop: { x: 0, y: 0, width: 5, height: 5 } });
  });
  it('is null without a doc and defaults crop to null', () => {
    expect(snapshotForExport(null, { annotations: [] })).toBeNull();
    expect(snapshotForExport({ docId: 2 }, { annotations: [] })!.crop).toBeNull();
  });
});

describe('keyAllowed', () => {
  const g = { isEditing: false, busy: false, hasTextSelection: false };
  it('editing blocks only tool letters and navigation', () => {
    const e = { ...g, isEditing: true };
    expect(keyAllowed('toolOrNav', e)).toBe(false);
    expect(keyAllowed('export', e)).toBe(true);
    expect(keyAllowed('copy', e)).toBe(true);
    expect(keyAllowed('global', e)).toBe(true);
  });
  it('busy blocks export and copy; a text selection blocks copy', () => {
    expect(keyAllowed('export', { ...g, busy: true })).toBe(false);
    expect(keyAllowed('copy', { ...g, busy: true })).toBe(false);
    expect(keyAllowed('copy', { ...g, hasTextSelection: true })).toBe(false);
    expect(keyAllowed('copy', g)).toBe(true);
  });
});

describe('ownsArrowKeys', () => {
  it('detects popover triggers', () => {
    expect(ownsArrowKeys({ closest: () => ({}) })).toBe(true);
    expect(ownsArrowKeys({ closest: () => null })).toBe(false);
    expect(ownsArrowKeys(null)).toBe(false);
  });
});
