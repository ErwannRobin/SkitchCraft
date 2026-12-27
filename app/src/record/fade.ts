// The live drawing's "Fade out" option: how long each drawing has been on screen, and which ones fade or are gone.
// Pure (the caller gives the time), so the rules are tested without a window.
import type { Annotation } from '../lib/types';

/** How long a drawing stays before it fades, and how long the fade lasts. */
export const FADE_HOLD_MS = 3000;
export const FADE_OUT_MS = 500;
const TOTAL = FADE_HOLD_MS + FADE_OUT_MS;

export interface FadeInput {
  /** The switch. */
  on: boolean;
  /** False while the recording is paused: the time stands still. */
  running: boolean;
  items: readonly Annotation[];
  selected: readonly string[];
  /** The text being edited. */
  editing: string | null;
}
/** `fading`: ids to show fading out; `gone`: ids whose fade is over; `next`: ms until something changes (null: nothing to wait for). */
export interface FadeStep { fading: string[]; gone: string[]; next: number | null }

export class FadeClock {
  private at = 0;
  private last: FadeInput | null = null;
  /** Time on screen (ms) of the drawings that will fade. */
  private ages = new Map<string, number>();
  /** Drawings made while the switch was off: they stay. */
  private stay = new Set<string>();

  /**
   * To call at each change of `input`, and once `next` ms have passed. The time since the last call counts under the
   * input given then. A selected drawing waits (one that was fading shows in full again); a text being edited starts over
   * once it is confirmed; so does a drawing that Undo or Redo brings back. Redactions never fade.
   */
  step(now: number, input: FadeInput): FadeStep {
    const last = this.last, dt = last?.on && last.running ? Math.max(0, now - this.at) : 0;
    if (last && dt) for (const [id, age] of this.ages) if (id !== last.editing && !last.selected.includes(id)) this.ages.set(id, age + dt);
    this.at = now; this.last = input;
    if (!input.on) {
      this.ages.clear();
      for (const a of input.items) this.stay.add(a.id);
      return { fading: [], gone: [], next: null };
    }
    const here = new Set(input.items.map((a) => a.id));
    for (const id of this.ages.keys()) if (!here.has(id)) this.ages.delete(id);
    const out: FadeStep = { fading: [], gone: [], next: null };
    for (const { id, kind } of input.items) {
      if (kind === 'redaction' || this.stay.has(id)) continue;
      let age = this.ages.get(id) ?? 0;
      const selected = input.selected.includes(id);
      if (id === input.editing) age = 0; else if (selected) age = Math.min(age, FADE_HOLD_MS);
      this.ages.set(id, age);
      if (id === input.editing || selected) continue;
      if (age >= TOTAL) { out.gone.push(id); continue; }
      if (age >= FADE_HOLD_MS) out.fading.push(id);
      if (input.running) out.next = Math.min(out.next ?? Infinity, (age < FADE_HOLD_MS ? FADE_HOLD_MS : TOTAL) - age);
    }
    return out;
  }
}
