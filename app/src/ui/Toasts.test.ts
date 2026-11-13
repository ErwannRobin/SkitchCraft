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
});
