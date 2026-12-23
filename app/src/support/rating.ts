// Rating the app (docs/beta.md, "Rating the app"): once in a while, someone who really uses the app is asked to rate it. The Mac App
// Store build asks through StoreKit's own prompt; the other desktop builds show a small card that offers to star the
// repository on GitHub. Help ▸ Rate SkitchCraft… / Star on GitHub… does it at any time.
// Pure rules here; useRating.tsx asks. Everything stays on this computer: the count lives in a preference of the
// session store and is never sent.
import type { Distribution } from '../lib/types';
import { DAY_MS, SNOOZE_MS as SURVEY_SNOOZE_MS, dueSurvey, type SurveyState } from './surveys';

/** Preference (session store) holding `RatingState`. */
export const RATING_PREF = 'rating';
/** Asked only after this many successful exports, copies or shares… */
export const MIN_SUCCESSES = 5;
/** …and this long after the first use. */
export const MIN_AGE_MS = 3 * DAY_MS;
/** Asked at most this many times in all. */
export const MAX_ASKS = 3;
/** After an ask, nothing is asked for this long. */
export const PAUSE_MS = 60 * DAY_MS;

export interface RatingState {
  /** When this installation was first used (ms). */
  firstUse: number;
  /** Successful exports, copies and shares so far; it stops at `MIN_SUCCESSES` (nothing more is needed). */
  successes: number;
  /** How many times the app asked by itself. */
  asks?: number;
  /** When it last asked (ms). */
  lastAsk?: number;
  /** "Don't ask again". */
  never?: boolean;
  /** The star or review page was opened (from the card or from the Help menu): not asked again. */
  done?: boolean;
}

/** What a build asks for. */
export type RatingKind = 'store' | 'github';

/** The Mac App Store build asks for a rating there; every other build for a star on GitHub. */
export function ratingKind(distribution: Distribution | null): RatingKind {
  return distribution === 'appstore' ? 'store' : 'github';
}

/** Whether this build asks by itself. The online demo never does (its Help entry still opens GitHub), nor a build
 * that could not say what it is. */
export function asksByItself(distribution: Distribution | null): boolean {
  return distribution != null && distribution !== 'web';
}

/** The state of a first use at `now`. `knownFirstUse`: the first use the beta surveys recorded, when it is earlier
 * (someone who used a version without this feature does not start from zero days). */
export function initialState(now: number, knownFirstUse?: number | null): RatingState {
  const earlier = typeof knownFirstUse === 'number' && Number.isFinite(knownFirstUse) && knownFirstUse < now;
  return { firstUse: earlier ? knownFirstUse : now, successes: 0 };
}

/** A stored state, or null when it is missing or damaged. */
export function readState(value: unknown): RatingState | null {
  if (!value || typeof value !== 'object') return null;
  const s = value as RatingState;
  const ok = typeof s.firstUse === 'number' && Number.isFinite(s.firstUse)
    && typeof s.successes === 'number' && Number.isFinite(s.successes) && s.successes >= 0;
  return ok ? s : null;
}

/** The state after one more successful export, copy or share. */
export function succeeded(s: RatingState): RatingState {
  return s.successes >= MIN_SUCCESSES ? s : { ...s, successes: s.successes + 1 };
}

/** Whether the use so far and the earlier asks allow an ask at `now`. */
export function due(s: RatingState, now: number): boolean {
  if (s.never || s.done) return false;
  if (s.successes < MIN_SUCCESSES || now - s.firstUse < MIN_AGE_MS) return false;
  if ((s.asks ?? 0) >= MAX_ASKS) return false;
  if (s.lastAsk == null) return true;
  // a last ask in the future (the clock was moved back) does not silence the asks: the count still limits them
  const since = now - s.lastAsk;
  return since < 0 || since >= PAUSE_MS;
}

/** Whether a beta survey stands in the way at `now`: one was offered in this session (`offeredThisSession`) or in
 * the last days, or one is due and will be offered first. `survey`: the stored state of the surveys, if any. */
export function surveyClash(survey: SurveyState | null, now: number, offeredThisSession: boolean): boolean {
  if (offeredThisSession) return true;
  if (!survey) return false;
  if (dueSurvey(survey, now)) return true;
  return survey.quietUntil != null && now < survey.quietUntil && survey.quietUntil - now <= SURVEY_SNOOZE_MS;
}

/** What the moment looks like when an ask is considered. */
export interface Moment {
  distribution: Distribution | null;
  /** A capture, an edit, a recording, a sheet, a dialog or a menu is on screen, or the window is hidden. */
  busy: boolean;
  /** See `surveyClash`. */
  surveyClash: boolean;
}

/** Whether to ask now. Called a moment after a successful export, copy or share. */
export function shouldAsk(s: RatingState, now: number, m: Moment): boolean {
  return asksByItself(m.distribution) && !m.busy && !m.surveyClash && due(s, now);
}

/** The state once the app asked: counted, and nothing is asked for a long while. */
export function asked(s: RatingState, now: number): RatingState {
  return { ...s, asks: (s.asks ?? 0) + 1, lastAsk: now };
}

/** The state once the star or review page was opened. */
export function done(s: RatingState): RatingState {
  return s.done ? s : { ...s, done: true };
}

/** The state after "Don't ask again". */
export function never(s: RatingState): RatingState {
  return s.never ? s : { ...s, never: true };
}
