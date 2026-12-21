import { describe, expect, it } from 'vitest';
import { addToast, TOAST_MAX, type Toast } from './Toasts';

const toast = (id: number): Toast => ({ id, type: 'save', kind: 'info', text: `t${id}` });
describe('notifications', () => {
  it('never keep more than TOAST_MAX, dropping the oldest', () => {
    let list: Toast[] = [];
    for (let i = 1; i <= 9; i++) list = addToast(list, toast(i));
    expect(list).toHaveLength(TOAST_MAX);
    expect(list.map((t) => t.id)).toEqual([5, 6, 7, 8, 9]);
  });
  it('replace an identical toast instead of stacking a copy, under its new id', () => {
    const copied = (id: number, detail?: string): Toast => ({ id, type: 'clipboard', kind: 'info', text: 'Copied', detail });
    let list = [copied(1), toast(2)];
    list = addToast(list, copied(3));
    expect(list.map((t) => t.id)).toEqual([2, 3]);
    expect(addToast(list, copied(4, 'other')).map((t) => t.id)).toEqual([2, 3, 4]);
  });
});
