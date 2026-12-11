import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { cssMatrix, throughView } from '../edit/corrections';
import { ProgressView } from '../edit/ProgressView';
import type { Backend } from '../lib/backend';
import type { EditProgress, ImageSummary } from '../lib/types';
import type { Size, View } from '../viewer/viewport';
import '../media/media.css';

/** The speeds offered by the transport bar: the preview plays at that speed, and the saved video is made that fast. */
export const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 5, 10] as const;

/** The part of a video kept when it is saved (seconds; null: all of it) and its speed: nothing changes in the file
 * shown until then. */
export interface VideoCut { range: { start: number; end: number } | null; speed: number }

/** Whether saving with `cut` changes the video. */
export const cutsVideo = (cut: VideoCut | undefined | null): cut is VideoCut => !!cut && (!!cut.range || cut.speed !== 1);

/** The length in seconds of the video saved with `range` (null: the whole `duration`) at `speed`. */
export const savedLength = (range: { start: number; end: number } | null, duration: number, speed: number) =>
  (range ? range.end - range.start : duration) / (speed || 1);

const fmt = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

/** The video itself, placed exactly where the canvas would draw the image (the annotations go above it). Paused on the first
 * frame; it plays once unless the transport's Loop is on. */
export function VideoUnderlay({ url, doc, view, vp, warp = null, onElement }: {
  url: string; doc: ImageSummary; view: View; vp: Size; warp?: number[] | null; onElement(el: HTMLVideoElement | null): void;
}) {
  const s = view.scale;
  const style = {
    left: vp.width / 2 - view.cx * s, top: vp.height / 2 - view.cy * s, width: doc.width * s, height: doc.height * s,
    transformOrigin: '0 0', transform: warp ? cssMatrix(throughView(warp, s, 0, 0)) : undefined,
  };
  return <video ref={onElement} className="anim-underlay video-underlay" src={`${url}#t=0.001`} preload="auto" playsInline aria-hidden="true" style={style} />;
}

/** The shortest piece a trim keeps, in seconds. */
export const MIN_KEEP = 0.2;

/** The kept range after dragging the `which` handle to `time` (seconds): inside the video, at least `MIN_KEEP` long. */
export function dragTrim(range: { start: number; end: number }, which: 'start' | 'end', time: number, duration: number): { start: number; end: number } {
  if (which === 'start') return { start: Math.max(0, Math.min(time, range.end - MIN_KEEP)), end: range.end };
  return { start: range.start, end: Math.min(duration, Math.max(time, range.start + MIN_KEEP)) };
}

/** The range to keep after a drag: null when it is (about) the whole video. */
export function keptRange(range: { start: number; end: number }, duration: number): { start: number; end: number } | null {
  return range.start > 0.01 || range.end < duration - 0.01 ? range : null;
}

/**
 * Play / pause, scrubber, time, speed (0.1× to 10×), loop (off at first) and mute of the video under the annotations. No keyboard shortcut of its own (Space pans the canvas).
 * A handle at each end of the scrubber marks where the saved video starts and ends (the video shows the frame there);
 * the video itself is not cut until it is saved. Playback stays between the marks. The time on the right is the
 * length of the saved video (marks and speed).
 */
export function VideoTransport({ video, cut, onCut }: { video: HTMLVideoElement | null; cut: VideoCut; onCut?(cut: VideoCut): void }) {
  const [st, setSt] = useState({ playing: false, time: 0, duration: 0, muted: false, loop: false });
  const rate = cut.speed;
  useEffect(() => { if (video) { video.defaultPlaybackRate = rate; video.playbackRate = rate; } }, [video, rate]);
  /** The range while a handle is dragged; null: the marks of `cut`. */
  const [dragging, setDragging] = useState<{ start: number; end: number } | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<'start' | 'end' | null>(null);
  /** The range being dragged, read when the handle is let go (the state of the last render can be older). */
  const dragged = useRef<{ start: number; end: number } | null>(null);
  useEffect(() => {
    if (!video) return;
    const sync = () => setSt({ playing: !video.paused, time: video.currentTime, duration: Number.isFinite(video.duration) ? video.duration : 0, muted: video.muted, loop: video.loop });
    sync();
    const evs = ['loadedmetadata', 'durationchange', 'timeupdate', 'seeked', 'play', 'pause', 'ended', 'volumechange'];
    for (const e of evs) video.addEventListener(e, sync);
    return () => { for (const e of evs) video.removeEventListener(e, sync); };
  }, [video]);
  // another video: no drag goes on
  useEffect(() => { setDragging(null); drag.current = null; dragged.current = null; }, [video]);
  const marks = cut.range;
  // playback stays between the marks: at the end mark it stops there, or goes back to the start mark with Loop
  useEffect(() => {
    if (!video || !marks || !st.playing) return;
    let id = 0;
    const tick = () => {
      if (drag.current) { id = requestAnimationFrame(tick); return; }
      if (video.currentTime >= marks.end - 0.005 || video.ended) {
        if (video.loop) { video.currentTime = marks.start; if (video.paused) void video.play().catch(() => {}); } else { video.pause(); video.currentTime = marks.end; return; }
      } else if (video.currentTime < marks.start - 0.05) video.currentTime = marks.start;
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [video, marks, st.playing]);
  const toggle = () => {
    if (!video) return;
    if (!video.paused) { video.pause(); return; }
    // from the start mark when the playhead is outside the marks (or at the end one)
    if (marks && (video.currentTime < marks.start || video.currentTime >= marks.end - 0.05)) video.currentTime = marks.start;
    void video.play().catch(() => {});
  };
  // a focused control would take Space (pan) and the arrow keys: hand the focus back after each use
  const drop = (e: { currentTarget: HTMLElement }) => e.currentTarget.blur();
  const canTrim = !!onCut && st.duration >= 2 * MIN_KEEP;
  const range = dragging ?? marks ?? { start: 0, end: st.duration };
  const pct = (s: number) => `${st.duration ? (s / st.duration) * 100 : 0}%`;
  const handle = (which: 'start' | 'end') => {
    const tip = t(which === 'start' ? 'Drag to set where the saved video starts' : 'Drag to set where the saved video ends');
    return (
      <span className={`mc-trim ${which}`} style={{ left: pct(which === 'start' ? range.start : range.end) }} title={tip} aria-hidden="true"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = which; dragged.current = range; video?.pause();
        }}
        onPointerMove={(e) => {
          const r = track.current?.getBoundingClientRect();
          if (drag.current !== which || !r || !r.width) return;
          const next = dragTrim(dragged.current ?? range, which, ((e.clientX - r.left) / r.width) * st.duration, st.duration);
          dragged.current = next; setDragging(next);
          if (video) video.currentTime = which === 'start' ? next.start : next.end;
        }}
        onPointerUp={() => {
          if (drag.current !== which) return;
          drag.current = null;
          const kept = dragged.current; dragged.current = null; setDragging(null);
          if (kept) onCut?.({ ...cut, range: keptRange(kept, st.duration) });
        }}
        onPointerCancel={() => { drag.current = null; dragged.current = null; setDragging(null); }} />
    );
  };
  return (
    <div className="media-controls video-transport" role="toolbar" aria-label={t('Video')} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button type="button" className="mc-btn" onClick={(e) => { toggle(); drop(e); }} aria-label={t(st.playing ? 'Pause' : 'Play')} title={t(st.playing ? 'Pause' : 'Play')}>
        {st.playing ? <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
          : <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>}
      </button>
      <span className="mc-time">{fmt(st.time)}</span>
      <div className="mc-track" ref={track}>
        <input className="mc-seek" type="range" min={0} max={st.duration || 0} step={0.01} value={st.time} aria-label={t('Seek')}
          onChange={(e) => { if (video) video.currentTime = Number(e.target.value); setSt((s) => ({ ...s, time: Number(e.target.value) })); }} onPointerUp={drop} />
        {canTrim && <>
          <span className="mc-cut" style={{ left: 0, width: pct(range.start) }} />
          <span className="mc-cut" style={{ left: pct(range.end), right: 0 }} />
          {handle('start')}{handle('end')}
        </>}
      </div>
      <span className="mc-time" title={t('Length of the saved video')}>{fmt(savedLength(dragging ?? marks, st.duration, rate))}</span>
      <select className="mc-speed" value={rate} aria-label={t('Speed of the saved video')} title={t('Speed of the saved video')}
        onChange={(e) => { onCut?.({ ...cut, speed: Number(e.target.value) }); drop(e); }}>
        {SPEEDS.map((s) => <option key={s} value={s}>{`${s}×`}</option>)}
      </select>
      <button type="button" className={`mc-btn${st.loop ? ' on' : ''}`} aria-pressed={st.loop} aria-label={t('Loop')} title={t('Loop')}
        onClick={(e) => { if (video) { video.loop = !video.loop; setSt((s) => ({ ...s, loop: video.loop })); } drop(e); }}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M17 2.5l3 3-3 3" /><path d="M4 11.5v-1a5 5 0 0 1 5-5h11" /><path d="M7 21.5l-3-3 3-3" /><path d="M20 12.5v1a5 5 0 0 1-5 5H4" />
        </svg>
      </button>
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
