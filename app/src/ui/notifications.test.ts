import { describe, expect, it } from 'vitest';
import { knownTypes, notifyType, record, setPolicy } from './notifications';

describe('notifications', () => {
  it('a type ignores names and numbers', () => {
    expect(notifyType('Closed “a.png”')).toBe(notifyType('Closed “b.jpg”'));
    expect(notifyType('Copied 120×80 to the clipboard')).toBe('Copied #×# to the clipboard');
  });
  it('follows the policy of its type', () => {
    expect(record('info', 'Saved')).toBe('show');
    setPolicy('Saved', 'mute');
    expect(record('info', 'Saved')).toBe('mute');
    setPolicy('Saved', 'hide');
    expect(record('info', 'Saved')).toBe('hide');
    expect(knownTypes().some((k) => k.type === 'Saved')).toBe(true);
    setPolicy('Saved', 'show');
  });
});
