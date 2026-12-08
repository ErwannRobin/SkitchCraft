// Beta surveys (docs/beta-surveys.md): two Tally forms the app offers by itself, a day and a week after the first use,
// and that Help ▸ Take the Beta Survey… opens at any time. Pure rules here; useSurveys.tsx shows the offer.

export type SurveyId = 'day1' | 'week1';

export const DAY_MS = 24 * 60 * 60 * 1000;

export interface Survey {
  id: SurveyId;
  url: string;
  /** Offered this long after the first use… */
  after: number;
  /** …and no longer from this age on (its questions would no longer fit). */
  until: number;
}

export const SURVEYS: readonly Survey[] = [
  // first impressions and Skitch: stale once the week survey is due
  { id: 'day1', url: 'https://tally.so/r/yXYrzW', after: DAY_MS, until: 7 * DAY_MS },
  { id: 'week1', url: 'https://tally.so/r/5XxoVb', after: 7 * DAY_MS, until: 30 * DAY_MS },
];

/** Preference (session store) holding `SurveyState`. */
export const SURVEY_PREF = 'surveys';
/** A survey is offered at most this many times: once, then one reminder. */
export const MAX_ASKS = 2;
/** After an offer (answered "Not now" or left alone), nothing is offered for this long. */
export const SNOOZE_MS = 2 * DAY_MS;

export interface SurveyState {
  /** When this installation was first used (ms). */
  firstUse: number;
  /** "Never show this again": no survey is offered any more (Help ▸ Take the Beta Survey… still opens them). */
  never?: boolean;
  /** Surveys opened, from an offer or from the Help menu: not offered again. */
  done?: SurveyId[];
  /** How many times each survey was offered. */
  asked?: Partial<Record<SurveyId, number>>;
  /** No offer before this time (ms). */
  quietUntil?: number;
}

/** The state of a first use at `now`. Someone who used an earlier version (`usedBefore`) is past the first day: the
 * first-day survey is skipped and the week survey comes a week from now. */
export function initialState(now: number, usedBefore: boolean): SurveyState {
  return usedBefore ? { firstUse: now, done: ['day1'] } : { firstUse: now };
}

/** A stored state, or null when it is missing or damaged. */
export function readState(value: unknown): SurveyState | null {
  if (!value || typeof value !== 'object') return null;
  const s = value as SurveyState;
  return typeof s.firstUse === 'number' && Number.isFinite(s.firstUse) ? s : null;
}

/** The survey to offer at `now`, or null. */
export function dueSurvey(s: SurveyState, now: number): Survey | null {
  if (s.never) return null;
  if (s.quietUntil != null && now < s.quietUntil && s.quietUntil - now <= SNOOZE_MS) return null;
  const age = now - s.firstUse;
  return SURVEYS.find((v) => age >= v.after && age < v.until && !s.done?.includes(v.id) && (s.asked?.[v.id] ?? 0) < MAX_ASKS) ?? null;
}

/** The state once `id` is offered: counted, and nothing else is offered for a while. */
export function asked(s: SurveyState, id: SurveyId, now: number): SurveyState {
  return { ...s, asked: { ...s.asked, [id]: (s.asked?.[id] ?? 0) + 1 }, quietUntil: now + SNOOZE_MS };
}

/** The state once `id` is opened. */
export function opened(s: SurveyState, id: SurveyId): SurveyState {
  return s.done?.includes(id) ? s : { ...s, done: [...(s.done ?? []), id] };
}

/** The state after "Never show this again". */
export function never(s: SurveyState): SurveyState {
  return { ...s, never: true };
}

/** The survey Help ▸ Take the Beta Survey… opens: the week survey from the first week on, or once the first-day
 * survey is done; else the first-day survey. */
export function menuSurvey(s: SurveyState | null, now: number): Survey {
  const [day1, week1] = SURVEYS;
  if (!s) return day1;
  return now - s.firstUse >= week1.after || s.done?.includes('day1') ? week1 : day1;
}

/** The form's address, telling it where the answer comes from (Tally hidden fields `source` and `version`). */
export function surveyUrl(survey: Survey, version: string): string {
  const u = new URL(survey.url);
  u.searchParams.set('source', 'app');
  u.searchParams.set('version', version);
  return u.toString();
}
