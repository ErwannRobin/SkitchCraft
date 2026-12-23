// Beta surveys in a workspace window: offers the survey that is due (support/surveys.ts) in a small card that does
// not block the window, and opens a survey from Help ▸ Take the Beta Survey….
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import {
  SURVEY_PREF, asked, dueSurvey, initialState, menuSurvey, never, opened, readState, surveyUrl,
  type Survey, type SurveyState,
} from './surveys';

/** The first offer waits until the window has been open this long: not at start, not in the first capture. */
const FIRST_OFFER_DELAY_MS = 3 * 60 * 1000;
/** Then a survey that came due while the app stays open is offered at the next check. */
const OFFER_CHECK_MS = 30 * 60 * 1000;
/** While a dialog is open or the window hidden, the offer waits this long. */
const BUSY_RETRY_MS = 60 * 1000;
/** localStorage: the last offer, so that windows opened together do not all show it. */
const CLAIM_KEY = 'sc.survey.claim';
const CLAIM_MS = 10 * 60 * 1000;
/** Written 20 s after each start by the update check of earlier versions (support/useSupport.tsx). */
const EARLIER_RUN_KEY = 'sc.update.lastCheck';

function usedBefore(): boolean {
  try { return localStorage.getItem(EARLIER_RUN_KEY) != null; } catch { return false; }
}

/** True when this window may offer: no other window did in the last minutes. Marks the offer. */
function claimOffer(now: number): boolean {
  try {
    const last = Number(localStorage.getItem(CLAIM_KEY));
    if (Number.isFinite(last) && now - last >= 0 && now - last < CLAIM_MS) return false;
    localStorage.setItem(CLAIM_KEY, String(now));
  } catch { /* storage off: this window offers */ }
  return true;
}

/** The earlier run is read once per process, before this run's own update check writes its mark. */
const earlierRun = usedBefore();

export function useSurveys({ backend, version, busy }: { backend: Backend; version: string; busy: () => boolean }) {
  const [offer, setOffer] = useState<Survey | null>(null);
  const busyRef = useRef(busy); busyRef.current = busy;
  /** A survey was offered in this window since it opened: the rating waits for another session (support/rating.ts). */
  const offered = useRef(false);

  /** Reads the state (another window may have changed it), applies `change` and stores the result. */
  const update = useCallback(async (change: (s: SurveyState) => SurveyState): Promise<SurveyState> => {
    const now = Date.now();
    const stored = readState(await backend.prefGet<SurveyState>(SURVEY_PREF).catch(() => null));
    const next = change(stored ?? initialState(now, earlierRun));
    if (next !== stored) await backend.prefSet(SURVEY_PREF, next).catch(() => {});
    return next;
  }, [backend]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (ms: number) => { timer = setTimeout(check, ms); };
    async function check() {
      if (!live) return;
      // a dialog is open, or the window is hidden (or covered by another app): later
      if (busyRef.current() || document.visibilityState === 'hidden') { schedule(BUSY_RETRY_MS); return; }
      let due = null as Survey | null;
      try {
        await update((s) => {
          const now = Date.now();
          const found = dueSurvey(s, now);
          if (!found || !claimOffer(now)) return s;
          due = found;
          return asked(s, found.id, now);
        });
      } catch { /* the preference store is unavailable: no offer */ }
      if (!live) return;
      if (due) { offered.current = true; setOffer(due); }
      schedule(OFFER_CHECK_MS);
    }
    // records the first use now, so the first day counts from the first start
    void update((s) => s).catch(() => {});
    schedule(FIRST_OFFER_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [update]);

  const open = useCallback((survey: Survey) => {
    setOffer(null);
    void backend.openUrl(surveyUrl(survey, version)).catch(() => {});
    void update((s) => opened(s, survey.id)).catch(() => {});
  }, [backend, version, update]);

  /** Help ▸ Take the Beta Survey…: the survey that fits this point of use. */
  const openFromMenu = useCallback(async () => {
    const stored = readState(await backend.prefGet<SurveyState>(SURVEY_PREF).catch(() => null));
    open(menuSurvey(stored, Date.now()));
  }, [backend, open]);

  const render = () => offer && (
    <SurveyOffer survey={offer} onOpen={() => open(offer)} onLater={() => setOffer(null)}
      onNever={() => { setOffer(null); void update(never).catch(() => {}); }} />
  );
  return { render, openSurvey: openFromMenu, offered: useCallback(() => offered.current, []) };
}

function SurveyOffer({ survey, onOpen, onLater, onNever }: { survey: Survey; onOpen(): void; onLater(): void; onNever(): void }) {
  const title = survey.id === 'day1' ? t('How is your first day with SkitchCraft going?') : t('One week with SkitchCraft: how is it going?');
  return (
    <section className="survey-card" role="dialog" aria-modal="false" aria-labelledby="survey-title">
      <h2 id="survey-title">{title}</h2>
      <p>{t('A three-minute survey. Your answers decide what we build next.')}</p>
      <div className="survey-actions">
        <button type="button" className="link-btn survey-never" onClick={onNever}>{t('Never show this again')}</button>
        <button type="button" className="ctx-btn" onClick={onLater}>{t('Not now')}</button>
        <button type="button" className="ctx-btn primary" onClick={onOpen}>{t('Open the survey')}</button>
      </div>
    </section>
  );
}
