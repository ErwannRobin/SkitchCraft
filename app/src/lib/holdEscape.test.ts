import { describe, expect, it } from 'vitest';
import { holdEscape } from './holdEscape';

/** A window-like target: capture listeners, then bubble listeners (each list cloned when its phase starts, as in the DOM). */
function fakeWindow() {
  const cap: EventListener[] = [], bub: EventListener[] = [];
  const t = {
    addEventListener(_: string, f: EventListener, capture?: boolean) { (capture ? cap : bub).push(f); },
    removeEventListener(_: string, f: EventListener, capture?: boolean) { const l = capture ? cap : bub; const i = l.indexOf(f); if (i >= 0) l.splice(i, 1); },
    dispatch(e: Event, inner?: (e: Event) => void) {
      let stopped = false;
      const sp = e.stopPropagation.bind(e);
      for (const f of [...cap]) f(e);
      // the stopPropagation seen by listeners below the window is whatever is on the event now
      const wrapped = e.stopPropagation; e.stopPropagation = () => { stopped = true; wrapped.call(e); };
      inner?.(e);
      e.stopPropagation = sp;
      if (!stopped) for (const f of [...bub]) f(e);
      return { cap, bub };
    },
  };
  return t;
}
const key = (k: string) => Object.assign(new Event('keydown', { cancelable: true }), { key: k });

describe('holdEscape', () => {
  it('marks Escape handled only after the inner listeners ran', () => {
    const w = fakeWindow(); holdEscape(w as unknown as EventTarget);
    const e = key('Escape'); let seen: boolean | null = null;
    w.dispatch(e, (x) => { seen = x.defaultPrevented; });
    expect(seen).toBe(false);
    expect(e.defaultPrevented).toBe(true);
  });
  it('a listener that stops Escape also marks it handled', () => {
    const w = fakeWindow(); holdEscape(w as unknown as EventTarget);
    const e = key('Escape');
    w.dispatch(e, (x) => x.stopPropagation());
    expect(e.defaultPrevented).toBe(true);
  });
  it('leaves other keys alone, and stops when released', () => {
    const w = fakeWindow(); const off = holdEscape(w as unknown as EventTarget);
    const a = key('a'); w.dispatch(a); expect(a.defaultPrevented).toBe(false);
    off();
    const e = key('Escape'); const { cap, bub } = w.dispatch(e);
    expect(e.defaultPrevented).toBe(false);
    expect(cap.length + bub.length).toBe(0);
  });
});
