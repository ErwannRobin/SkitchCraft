import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadTimedChoice, saveTimedChoice } from './timedCapture';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); }, clear: () => store.clear(),
});

describe('timed capture', () => {
  beforeEach(() => localStorage.clear());

  it('remembers the last choice, kept to the modes offered', () => {
    expect(loadTimedChoice(['region', 'window', 'screen'])).toEqual({ mode: 'region', delay: 5 });
    saveTimedChoice({ mode: 'window', delay: 10 });
    expect(loadTimedChoice(['region', 'window', 'screen'])).toEqual({ mode: 'window', delay: 10 });
    expect(loadTimedChoice(['region', 'screen'])).toEqual({ mode: 'region', delay: 10 });
  });

  it('ignores a stored delay that is not offered', () => {
    localStorage.setItem('sc.timedCapture', JSON.stringify({ mode: 'screen', delay: 7 }));
    expect(loadTimedChoice(['screen'])).toEqual({ mode: 'screen', delay: 5 });
  });
});
