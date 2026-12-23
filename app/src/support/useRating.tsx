// Rating the app in a workspace window (support/rating.ts holds the rules): a moment after a successful export, copy
// or share it asks, when the rules allow — StoreKit's prompt in the Mac App Store build, else a small card that
// offers to star the repository on GitHub. Help ▸ Rate SkitchCraft… / Star on GitHub… does it at any time.
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import type { Distribution } from '../lib/types';
import { REPO_URL } from '../ui/AboutSheet';
import {
  RATING_PREF, asked, asksByItself, done, initialState, never, ratingKind, readState, shouldAsk, succeeded, surveyClash, type RatingState,
} from './rating';
import { SURVEY_PREF, readState as readSurveyState } from './surveys';

/** The ask comes this long after the export, copy or share: its own message is read, its sheet is closed. */
const CALM_DELAY_MS = 2500;

interface Deps {
  backend: Backend;
  /** A capture, an edit, a recording, a sheet, a dialog or a menu is on screen: no ask. */
  busy: () => boolean;
  /** A beta survey was offered in this window since it opened. */
  surveyOffered: () => boolean;
  /** The App Store could not be reached from the Help menu. */
  onError: (e: unknown) => void;
}

export function useRating({ backend, busy, surveyOffered, onError }: Deps) {
  const [card, setCard] = useState(false);
  const cardRef = useRef(card); cardRef.current = card;
  const deps = useRef({ busy, surveyOffered, onError }); deps.current = { busy, surveyOffered, onError };
  const live = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => { live.current = true; return () => { live.current = false; clearTimeout(timer.current); }; }, []);

  /** What this build is, asked once; null when it does not say (then nothing is asked by itself). */
  const kind = useRef<Promise<Distribution | null> | null>(null);
  const distribution = useCallback(() => (kind.current ??= backend.distribution().catch(() => null)), [backend]);
  /** What the Help entry says: a rating in the Mac App Store build, a star elsewhere (and until the build answered). */
  const [store, setStore] = useState(false);
  useEffect(() => { void distribution().then((d) => { if (live.current) setStore(ratingKind(d) === 'store'); }); }, [distribution]);

  const surveyState = useCallback(async () => readSurveyState(await backend.prefGet(SURVEY_PREF).catch(() => null)), [backend]);

  /** Reads the state (another window may have changed it), applies `change` and stores the result. */
  const update = useCallback(async (change: (s: RatingState) => RatingState): Promise<void> => {
    const stored = readState(await backend.prefGet<RatingState>(RATING_PREF).catch(() => null));
    const next = change(stored ?? initialState(Date.now(), (await surveyState())?.firstUse));
    if (next !== stored) await backend.prefSet(RATING_PREF, next).catch(() => {});
  }, [backend, surveyState]);

  // records the first use now, so the first days count from the first start (nothing is kept where nothing is asked)
  useEffect(() => {
    void distribution().then((d) => (asksByItself(d) ? update((s) => s) : undefined)).catch(() => {});
  }, [distribution, update]);

  /** The window is hidden (or covered by another app), or a sheet, a dialog or a menu is open in it. */
  const occupied = () => typeof document !== 'undefined'
    && (document.visibilityState === 'hidden' || document.querySelector('[aria-modal="true"], [role="menu"]') != null);

  /** Asks if the rules allow it at this moment; otherwise nothing happens until the next success. */
  const consider = useCallback(async () => {
    const calm = () => live.current && !cardRef.current && !deps.current.busy() && !occupied();
    if (!calm()) return;
    const [d, survey] = await Promise.all([distribution(), surveyState()]);
    let ask = false;
    await update((s) => {
      const now = Date.now();
      const clash = surveyClash(survey, now, deps.current.surveyOffered());
      if (!shouldAsk(s, now, { distribution: d, busy: !calm(), surveyClash: clash })) return s;
      ask = true;
      return asked(s, now);
    });
    if (!ask || !live.current) return;
    // Apple decides whether its prompt shows; the app is not told
    if (ratingKind(d) === 'store') void backend.requestStoreReview(false).catch(() => {});
    else setCard(true);
  }, [backend, distribution, surveyState, update]);

  /** An export, a copy or a share just worked: counted (on this computer only), and a calm moment to ask. */
  const success = useCallback(() => {
    void distribution().then(async (d) => {
      if (!asksByItself(d) || !live.current) return;
      await update(succeeded);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => { void consider().catch(() => {}); }, CALM_DELAY_MS);
    }).catch(() => {});
  }, [distribution, update, consider]);

  const star = useCallback(() => {
    setCard(false);
    void backend.openUrl(REPO_URL).catch(() => {});
    void update(done).catch(() => {});
  }, [backend, update]);

  /** Help ▸ Rate SkitchCraft… / Star on GitHub…: the review page or prompt of the App Store, else the GitHub page. */
  const rate = useCallback(async () => {
    setCard(false);
    if (ratingKind(await distribution()) !== 'store') { star(); return; }
    try {
      await backend.requestStoreReview(true);
      void update(done).catch(() => {});
    } catch (e) { deps.current.onError(e); }
  }, [backend, distribution, star, update]);

  const render = () => card && (
    <RateCard onStar={star} onLater={() => setCard(false)}
      onNever={() => { setCard(false); void update(never).catch(() => {}); }} />
  );
  return { render, rate, success, open: card, store };
}

function RateCard({ onStar, onLater, onNever }: { onStar(): void; onLater(): void; onNever(): void }) {
  return (
    <section className="survey-card" role="dialog" aria-modal="false" aria-labelledby="rate-title" aria-describedby="rate-text">
      <h2 id="rate-title">{t('Enjoying SkitchCraft?')}</h2>
      <p id="rate-text">{t('SkitchCraft is free and open source. A star on GitHub helps other people find it. The button opens the page in your browser.')}</p>
      <div className="survey-actions">
        <button type="button" className="link-btn survey-never" onClick={onNever}>{t('Don’t ask again')}</button>
        <button type="button" className="ctx-btn" onClick={onLater}>{t('Not now')}</button>
        <button type="button" className="ctx-btn primary" onClick={onStar}>{t('Star on GitHub')}</button>
      </div>
    </section>
  );
}
