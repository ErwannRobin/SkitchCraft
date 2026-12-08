import { describe, expect, it } from 'vitest';
import {
  DAY_MS, MAX_ASKS, SNOOZE_MS, SURVEYS, asked, dueSurvey, initialState, menuSurvey, never, opened, readState, surveyUrl,
  type SurveyState,
} from './surveys';

const T0 = Date.UTC(2026, 11, 1);
const at = (days: number) => T0 + days * DAY_MS;
const fresh: SurveyState = { firstUse: T0 };

describe('beta surveys', () => {
  it('offers nothing on the first day, the first-day survey after a day, the week survey after a week', () => {
    expect(dueSurvey(fresh, at(0.9))).toBeNull();
    expect(dueSurvey(fresh, at(1))?.id).toBe('day1');
    expect(dueSurvey(fresh, at(6.9))?.id).toBe('day1');
    expect(dueSurvey(fresh, at(7))?.id).toBe('week1');
    expect(dueSurvey(fresh, at(29))?.id).toBe('week1');
    expect(dueSurvey(fresh, at(30))).toBeNull();
  });

  it('waits after an offer, then reminds once', () => {
    let s = asked(fresh, 'day1', at(1));
    expect(dueSurvey(s, at(1) + SNOOZE_MS - 1)).toBeNull();
    expect(dueSurvey(s, at(1) + SNOOZE_MS)?.id).toBe('day1');
    s = asked(s, 'day1', at(3));
    expect(MAX_ASKS).toBe(2);
    expect(dueSurvey(s, at(6))).toBeNull();
    // the week survey has its own count
    expect(dueSurvey(s, at(7))?.id).toBe('week1');
  });

  it('a pause far in the future (clock moved back) does not silence the surveys', () => {
    expect(dueSurvey({ ...fresh, quietUntil: at(100) }, at(2))?.id).toBe('day1');
  });

  it('never offers an opened survey again, nor anything after "Never show this again"', () => {
    const s = opened(fresh, 'day1');
    expect(dueSurvey(s, at(2))).toBeNull();
    expect(dueSurvey(s, at(8))?.id).toBe('week1');
    expect(opened(s, 'day1')).toBe(s);
    expect(dueSurvey(never(fresh), at(2))).toBeNull();
    expect(dueSurvey(never(fresh), at(8))).toBeNull();
  });

  it('someone who used an earlier version gets only the week survey, a week later', () => {
    const s = initialState(T0, true);
    expect(dueSurvey(s, at(2))).toBeNull();
    expect(dueSurvey(s, at(7))?.id).toBe('week1');
    expect(initialState(T0, false)).toEqual(fresh);
  });

  it('Help opens the survey that fits', () => {
    expect(menuSurvey(null, at(0)).id).toBe('day1');
    expect(menuSurvey(fresh, at(3)).id).toBe('day1');
    expect(menuSurvey(opened(fresh, 'day1'), at(3)).id).toBe('week1');
    expect(menuSurvey(fresh, at(8)).id).toBe('week1');
  });

  it('reads only a sound stored state', () => {
    expect(readState(null)).toBeNull();
    expect(readState('x')).toBeNull();
    expect(readState({ firstUse: 'yesterday' })).toBeNull();
    expect(readState(fresh)).toEqual(fresh);
  });

  it('tells the form where the answer comes from', () => {
    expect(surveyUrl(SURVEYS[0], '0.2.0')).toBe('https://tally.so/r/yXYrzW?source=app&version=0.2.0');
  });
});
