// The running screen recording as the bar (`rec-bar`) and the main window's status show it: phase, time recorded
// without the pauses, and the actions. A click shows its effect at once (`pending`) until the backend confirms.
import { useCallback, useEffect, useState } from 'react';
import type { Backend } from '../lib/backend';
import type { RecordPhase, RecordState } from '../lib/types';

/** Milliseconds recorded at `now`, from a state received at `at`: the clock runs only while recording. */
export function recordedAt(s: RecordState, at: number, now: number): number {
  return s.recordedMs + (s.phase === 'recording' ? Math.max(0, now - at) : 0);
}

/** The phase to show: a pending click wins until the backend sends a newer state; stopping is final. */
export function shownPhase(state: RecordPhase, pending: RecordPhase | null): RecordPhase {
  if (state === 'stopping') return state;
  return pending ?? state;
}

export interface Recording {
  phase: RecordPhase;
  /** Seconds recorded (pauses excluded). */
  seconds: number;
  canPause: boolean;
  /** How much of the video has the camera and the drawings on it (percent; null: not being done), while it is saved. */
  drawn: number | null;
  stop(): void;
  discard(): void;
  togglePause(): void;
}

export function useRecording(backend: Backend): Recording {
  const [got, setGot] = useState<{ s: RecordState; at: number }>(() => ({ s: { phase: 'paused', recordedMs: 0, canPause: true }, at: Date.now() }));
  const [pending, setPending] = useState<RecordPhase | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let live = true;
    const take = (s: RecordState) => { if (!live) return; setGot({ s, at: Date.now() }); setPending(null); };
    void backend.recordStatus().then((s) => { if (s) take(s); }).catch(() => {});
    const off = backend.onRecordState(take);
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => { live = false; clearInterval(id); void off.then((f) => f()); };
  }, [backend]);
  const phase = shownPhase(got.s.phase, pending);
  const stop = useCallback(() => {
    setPending('stopping');
    setGot((g) => ({ s: { ...g.s, recordedMs: recordedAt(g.s, g.at, Date.now()), phase: 'stopping' }, at: Date.now() }));
    void backend.stopRecording().catch(() => {});
  }, [backend]);
  const discard = useCallback(() => { setPending('stopping'); void backend.cancelRecording().catch(() => {}); }, [backend]);
  const togglePause = useCallback(() => {
    const pause = phase === 'recording' || phase === 'resuming';
    setPending(pause ? 'pausing' : 'resuming');
    void backend.pauseRecording(pause).catch(() => setPending(null));
  }, [backend, phase]);
  return { phase, seconds: recordedAt(got.s, got.at, now) / 1000, canPause: got.s.canPause, drawn: got.s.drawn ?? null, stop, discard, togglePause };
}
