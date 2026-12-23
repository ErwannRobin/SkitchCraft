import { describe, expect, it } from 'vitest';
import { addToast, lifetime, LIFETIME, replaces, TOAST_MAX, type Toast } from './Toasts';
import { NOTIFY_TYPES } from './notifications';

const toast = (id: number): Toast => ({ id, type: 'edit', kind: 'info', text: `t${id}` });
describe('notifications', () => {
  it('never keep more than TOAST_MAX, dropping the oldest', () => {
    let list: Toast[] = [];
    for (let i = 1; i <= 9; i++) list = addToast(list, toast(i));
    expect(list).toHaveLength(TOAST_MAX);
    expect(list.map((t) => t.id)).toEqual([5, 6, 7, 8, 9]);
  });
  it('replace an identical toast instead of stacking a copy, under its new id', () => {
    const changed = (id: number, detail?: string): Toast => ({ id, type: 'file-change', kind: 'info', text: 'Changed on disk', detail });
    let list = [changed(1), toast(2)];
    list = addToast(list, changed(3));
    expect(list.map((t) => t.id)).toEqual([2, 3]);
    // another file changed: both matter, both stay
    expect(addToast(list, changed(4, 'other')).map((t) => t.id)).toEqual([2, 3, 4]);
  });
  it('replace the previous result of the same type, even when the size or the file differs (issue 328)', () => {
    const copied = (id: number, w: number): Toast => ({ id, type: 'clipboard', kind: 'info', text: `Copied ${w}×600 to the clipboard` });
    let list = addToast([toast(1)], copied(2, 800));
    list = addToast(list, copied(3, 640));
    expect(list.map((t) => t.id)).toEqual([1, 3]);
    list = addToast(list, { id: 4, type: 'clipboard', kind: 'info', text: 'Annotation copied' });
    expect(list.map((t) => t.id)).toEqual([1, 4]);
    // a result with a button is replaced too: the newer file is the one to show
    const saved = (id: number, path: string): Toast => ({ id, type: 'save', kind: 'info', text: 'Saved', detail: path, action: { label: 'Show in folder', run() {} } });
    list = addToast(addToast(list, saved(5, '/a.png')), saved(6, '/b.png'));
    expect(list.map((t) => t.id)).toEqual([1, 4, 6]);
  });
  it('only results replace each other by type: edits, changes on disk, app messages and errors stack', () => {
    expect(NOTIFY_TYPES.filter((i) => i.latestOnly).map((i) => i.id)).toEqual(['save', 'capture', 'clipboard', 'share', 'text']);
    const of = (type: Toast['type'], text: string): Toast => ({ id: 1, type, kind: type === 'error' ? 'error' : 'info', text });
    for (const type of ['edit', 'file-change', 'pdf', 'app', 'error'] as const) {
      expect(replaces(of(type, 'one'), of(type, 'two')), type).toBe(false);
      expect(replaces(of(type, 'one'), of(type, 'one')), type).toBe(true);
    }
    expect(replaces(of('save', 'one'), of('clipboard', 'one'))).toBe(false);
  });
});

describe('how long a notification stays', () => {
  const info = (text: string, detail?: string): Toast => ({ id: 1, type: 'clipboard', kind: 'info', text, detail });
  it('a short message without a button leaves sooner', () => {
    expect(lifetime(info('Copied 800×600 to the clipboard'))).toBe(LIFETIME.brief);
    expect(lifetime(info('Screenshot captured', 'Copied to the clipboard'))).toBe(LIFETIME.brief);
    expect(LIFETIME.brief).toBeLessThan(LIFETIME.info);
  });
  it('a longer message keeps the time to read it, up to what it had before', () => {
    const sixty = lifetime(info('x'.repeat(60)));
    expect(sixty).toBeGreaterThan(LIFETIME.brief);
    expect(sixty).toBeLessThan(LIFETIME.info);
    expect(lifetime(info('The window kept another size', 'The app did not accept 1280 × 720: the picture is 1280 × 698.'))).toBe(LIFETIME.info);
    expect(lifetime(info('x'.repeat(40), 'y'.repeat(4000)))).toBe(LIFETIME.info);
  });
  it('errors and notifications with a button keep their time, whatever their length', () => {
    const run = () => {};
    expect(lifetime({ id: 1, type: 'error', kind: 'error', text: 'No' })).toBe(9000);
    expect(lifetime({ ...info('Saved'), action: { label: 'Show in folder', run } })).toBe(8000);
    expect(lifetime({ ...info('Saved'), more: [{ label: 'Open', run }] })).toBe(8000);
    expect(lifetime({ id: 1, type: 'error', kind: 'error', text: 'No', action: { label: 'Retry', run } })).toBe(9000);
  });
});
