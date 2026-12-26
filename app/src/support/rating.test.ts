import { describe, expect, it } from 'vitest';
import {
  MAX_ASKS, MIN_AGE_MS, MIN_SUCCESSES, PAUSE_MS, asked, asksByItself, done, due, initialState, never, ratingKind, readState,
  shouldAsk, succeeded, surveyClash, type Moment, type RatingState,
} from './rating';
import { DAY_MS, SNOOZE_MS, asked as surveyAsked, never as surveyNever, opened, type SurveyState } from './surveys';

const T0 = Date.UTC(2026, 11, 1);
const at = (days: number) => T0 + days * DAY_MS;
const fresh: RatingState = { firstUse: T0, successes: 0 };
/** Enough use to be asked. */
const used: RatingState = { firstUse: T0, successes: MIN_SUCCESSES };
const calm: Moment = { distribution: 'direct', busy: false, surveyClash: false };
const times = (n: number, s: RatingState) => Array.from({ length: n }).reduce<RatingState>((x) => succeeded(x), s);

describe('rating the app', () => {
  it('uses the thresholds the documentation gives', () => {
    expect(MIN_SUCCESSES).toBe(5);
    expect(MIN_AGE_MS).toBe(3 * DAY_MS);
    expect(MAX_ASKS).toBe(3);
    expect(PAUSE_MS).toBe(60 * DAY_MS);
  });

  it('never asks at first launch, nor before enough successful exports', () => {
    expect(due(fresh, at(0))).toBe(false);
    expect(due(fresh, at(100))).toBe(false);
    expect(due(times(MIN_SUCCESSES - 1, fresh), at(100))).toBe(false);
    expect(due(times(MIN_SUCCESSES, fresh), at(100))).toBe(true);
  });

  it('never asks in the first days, however much the app is used', () => {
    expect(due(used, at(0))).toBe(false);
    expect(due(used, T0 + MIN_AGE_MS - 1)).toBe(false);
    expect(due(used, T0 + MIN_AGE_MS)).toBe(true);
  });

  it('needs both the use and the days', () => {
    expect(due({ ...used, successes: MIN_SUCCESSES - 1 }, at(3))).toBe(false);
    expect(due(used, at(2.9))).toBe(false);
    expect(due(used, at(3))).toBe(true);
  });

  it('counts successes up to the threshold and no further', () => {
    expect(succeeded(fresh)).toEqual({ firstUse: T0, successes: 1 });
    const full = times(MIN_SUCCESSES, fresh);
    expect(full.successes).toBe(MIN_SUCCESSES);
    // nothing more is stored than the rule needs
    expect(succeeded(full)).toBe(full);
    expect(times(50, fresh).successes).toBe(MIN_SUCCESSES);
  });

  it('pauses for a long time after an ask', () => {
    const s = asked(used, at(3));
    expect(s).toMatchObject({ asks: 1, lastAsk: at(3) });
    expect(due(s, at(3) + 1)).toBe(false);
    expect(due(s, at(33))).toBe(false);
    expect(due(s, at(3) + PAUSE_MS - 1)).toBe(false);
    expect(due(s, at(3) + PAUSE_MS)).toBe(true);
  });

  it('asks at most three times in all', () => {
    let s = used;
    let now = at(3);
    for (let i = 0; i < MAX_ASKS; i++) {
      expect(due(s, now)).toBe(true);
      s = asked(s, now);
      now += PAUSE_MS;
    }
    expect(s.asks).toBe(MAX_ASKS);
    expect(due(s, now)).toBe(false);
    expect(due(s, now + 10 * PAUSE_MS)).toBe(false);
  });

  it('a last ask in the future (clock moved back) does not silence the asks, the count still does', () => {
    expect(due({ ...used, asks: 1, lastAsk: at(400) }, at(10))).toBe(true);
    expect(due({ ...used, asks: MAX_ASKS, lastAsk: at(400) }, at(10))).toBe(false);
  });

  it('a first use in the future (clock moved back) waits', () => {
    expect(due({ ...used, firstUse: at(10) }, at(5))).toBe(false);
  });

  it('never asks again after "Don’t ask again"', () => {
    const s = never(used);
    expect(due(s, at(3))).toBe(false);
    expect(due(s, at(1000))).toBe(false);
    expect(never(s)).toBe(s);
  });

  it('never asks again once the star or review page was opened', () => {
    const s = done(asked(used, at(3)));
    expect(due(s, at(3) + PAUSE_MS)).toBe(false);
    expect(done(s)).toBe(s);
    // from the Help menu, before any ask
    expect(due(done(used), at(100))).toBe(false);
  });

  it('asks only at a calm moment', () => {
    expect(shouldAsk(used, at(3), calm)).toBe(true);
    expect(shouldAsk(used, at(3), { ...calm, busy: true })).toBe(false);
    expect(shouldAsk(fresh, at(3), calm)).toBe(false);
  });

  it('asks for a store rating in the Mac App Store build, for a GitHub star elsewhere', () => {
    expect(ratingKind('appstore')).toBe('store');
    for (const d of ['direct', 'flatpak', 'appimage', 'web', null] as const) expect(ratingKind(d)).toBe('github');
    for (const d of ['appstore', 'direct', 'flatpak', 'appimage'] as const) {
      expect(asksByItself(d)).toBe(true);
      expect(shouldAsk(used, at(3), { ...calm, distribution: d })).toBe(true);
    }
  });

  it('the online demo, or a build that does not say what it is, never asks by itself', () => {
    expect(asksByItself('web')).toBe(false);
    expect(asksByItself(null)).toBe(false);
    expect(shouldAsk(used, at(3), { ...calm, distribution: 'web' })).toBe(false);
    expect(shouldAsk(used, at(3), { ...calm, distribution: null })).toBe(false);
  });

  describe('beta surveys come first', () => {
    /** Surveys all answered or declined: nothing is due. */
    const quiet: SurveyState = { firstUse: T0, never: true };

    it('no clash without surveys', () => {
      expect(surveyClash(null, at(3), false)).toBe(false);
      expect(surveyClash(quiet, at(3), false)).toBe(false);
      expect(surveyClash(surveyNever(opened({ firstUse: T0 }, 'day1')), at(3), false)).toBe(false);
    });

    it('not in the session of a survey offer', () => {
      expect(surveyClash(null, at(3), true)).toBe(true);
      expect(surveyClash(quiet, at(3), true)).toBe(true);
      expect(shouldAsk(used, at(3), { ...calm, surveyClash: surveyClash(quiet, at(3), true) })).toBe(false);
    });

    it('not while a survey is due: the survey is offered first', () => {
      const s: SurveyState = { firstUse: T0 };
      expect(surveyClash(s, at(3), false)).toBe(true); // first-day survey
      expect(surveyClash(s, at(8), false)).toBe(true); // week survey
      expect(surveyClash(s, at(31), false)).toBe(false); // too old for both
      expect(shouldAsk(used, at(3), { ...calm, surveyClash: surveyClash(s, at(3), false) })).toBe(false);
      expect(shouldAsk(used, at(31), { ...calm, surveyClash: surveyClash(s, at(31), false) })).toBe(true);
    });

    it('not in the days after a survey offer, whatever the window that made it', () => {
      const s = surveyNever(surveyAsked({ firstUse: T0 }, 'day1', at(3)));
      expect(surveyClash(s, at(3) + 1, false)).toBe(true);
      expect(surveyClash(s, at(3) + SNOOZE_MS - 1, false)).toBe(true);
      expect(surveyClash(s, at(3) + SNOOZE_MS, false)).toBe(false);
    });

    it('a survey pause far in the future (clock moved back) does not block the rating', () => {
      expect(surveyClash({ ...quiet, quietUntil: at(100) }, at(3), false)).toBe(false);
    });
  });

  it('starts from the first use the surveys recorded, when it is earlier', () => {
    expect(initialState(at(5))).toEqual({ firstUse: at(5), successes: 0 });
    expect(initialState(at(5), null)).toEqual({ firstUse: at(5), successes: 0 });
    expect(initialState(at(5), at(1))).toEqual({ firstUse: at(1), successes: 0 });
    expect(initialState(at(5), at(9))).toEqual({ firstUse: at(5), successes: 0 });
    expect(initialState(at(5), Number.NaN)).toEqual({ firstUse: at(5), successes: 0 });
  });

  it('reads only a sound stored state', () => {
    expect(readState(null)).toBeNull();
    expect(readState('x')).toBeNull();
    expect(readState({ firstUse: 'yesterday', successes: 1 })).toBeNull();
    expect(readState({ firstUse: T0 })).toBeNull();
    expect(readState({ firstUse: T0, successes: -1 })).toBeNull();
    expect(readState(used)).toEqual(used);
  });
});
