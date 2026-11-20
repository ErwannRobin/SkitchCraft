import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { cssMatrix, throughView } from '../edit/corrections';
import { ProgressView } from '../edit/ProgressView';
import type { Backend } from '../lib/backend';
import type { EditProgress, ImageSummary } from '../lib/types';
import type { Size, View } from '../viewer/viewport';
import '../media/media.css';

const fmt = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

/** The video itself, placed exactly where the canvas would draw the image (the annotations go above it). Paused on the first frame. */
export function VideoUnderlay({ url, doc, view, vp, warp = null, onElement }: {
  url: string; doc: ImageSummary; view: View; vp: Size; warp?: number[] | null; onElement(el: HTMLVideoElement | null): void;
}) {
  const s = view.scale;
  const style = {
    left: vp.width / 2 - view.cx * s, top: vp.height / 2 - view.cy * s, width: doc.width * s, height: doc.height * s,
    transformOrigin: '0 0', transform: warp ? cssMatrix(throughView(warp, s, 0, 0)) : undefined,
  };
  return <video ref={onElement} className="anim-underlay video-underlay" src={`${url}#t=0.001`} preload="auto" loop playsInline aria-hidden="true" style={style} />;
}

/** Play / pause, scrubber, time and mute of the video under the annotations. No keyboard shortcut of its own (Space pans the canvas). */
export function VideoTransport({ video }: { video: HTMLVideoElement | null }) {
  const [st, setSt] = useState({ playing: false, time: 0, duration: 0, muted: false });
  useEffect(() => {
    if (!video) return;
    const sync = () => setSt({ playing: !video.paused, time: video.currentTime, duration: Number.isFinite(video.duration) ? video.duration : 0, muted: video.muted });
    sync();
    const evs = ['loadedmetadata', 'durationchange', 'timeupdate', 'seeked', 'play', 'pause', 'volumechange'];
    for (const e of evs) video.addEventListener(e, sync);
    return () => { for (const e of evs) video.removeEventListener(e, sync); };
  }, [video]);
  const toggle = () => { if (!video) return; if (video.paused) void video.play().catch(() => {}); else video.pause(); };
  // a focused control would take Space (pan) and the arrow keys: hand the focus back after each use
  const drop = (e: { currentTarget: HTMLElement }) => e.currentTarget.blur();
  return (
    <div className="media-controls video-transport" role="toolbar" aria-label={t('Video')} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button type="button" className="mc-btn" onClick={(e) => { toggle(); drop(e); }} aria-label={t(st.playing ? 'Pause' : 'Play')} title={t(st.playing ? 'Pause' : 'Play')}>
        {st.playing ? <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
          : <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>}
      </button>
      <span className="mc-time">{fmt(st.time)}</span>
      <input className="mc-seek" type="range" min={0} max={st.duration || 0} step={0.01} value={st.time} aria-label={t('Seek')}
        onChange={(e) => { if (video) video.currentTime = Number(e.target.value); setSt((s) => ({ ...s, time: Number(e.target.value) })); }} onPointerUp={drop} />
      <span className="mc-time">{fmt(st.duration)}</span>
      <button type="button" className="mc-btn" onClick={(e) => { if (video) video.muted = !video.muted; drop(e); }} aria-label={t(st.muted ? 'Unmute' : 'Mute')} title={t(st.muted ? 'Unmute' : 'Mute')}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
          {st.muted ? <path d="M15.5 9.5l5 5M20.5 9.5l-5 5" /> : <path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />}
        </svg>
      </button>
    </div>
  );
}

/** A long video job (save, drag-out, re-encode): shows the progress view with Cancel (button or Esc) while `run` works. */
export function useVideoJob(backend: Backend): { view: ReactNode; run<T>(label: string, work: () => Promise<T>): Promise<T> } {
  const [job, setJob] = useState<{ label: string; progress: EditProgress | null } | null>(null);
  const cancel = useCallback(() => { void backend.cancelEdit().catch(() => {}); }, [backend]);
  const active = job !== null;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, cancel]);
  const ids = useRef(0);
  const run = useCallback(async <T,>(label: string, work: () => Promise<T>): Promise<T> => {
    const id = ++ids.current;
    setJob({ label, progress: null });
    const off = await backend.onEditProgress((p) => setJob((j) => (j ? { ...j, progress: { ...p, stage: label } } : j))).catch(() => () => {});
    try { return await work(); } finally { off(); if (ids.current === id) setJob(null); }
  }, [backend]);
  return { view: job ? <ProgressView label={job.label} progress={job.progress} onCancel={cancel} /> : null, run };
}
