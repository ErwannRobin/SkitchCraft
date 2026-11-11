// The media viewer: plays an animated image or a video, turned / mirrored with the transform, fitted to the stage.
// Video controls sit under the picture and never turn with it.
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { MediaInfo, MediaTransform } from '../lib/types';
import { mediaCss, turnedSize } from './transform';
import './media.css';

const fmt = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

export function MediaView({ media, tx, angle, onSize }: {
  media: MediaInfo; tx: MediaTransform;
  /** Displayed angle (it keeps counting past 360 so turns animate the short way). */
  angle: number;
  onSize(w: number, h: number): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  // natural size, for the file it was read from (a new file starts at 0 until its own size is known)
  const [natOf, setNatOf] = useState({ url: '', w: 0, h: 0 });
  const nat = natOf.url === media.url ? natOf : { w: 0, h: 0 };
  const setNat = (n: { w: number; h: number }) => setNatOf({ url: media.url, ...n });
  const [state, setState] = useState({ playing: true, time: 0, duration: 0, muted: true });
  const isVideo = media.kind === 'video' && !media.url.startsWith('data:image');

  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); setArea({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  useEffect(() => { if (nat.w) onSize(nat.w, nat.h); }, [nat.w, nat.h, onSize]);

  const [tw, th] = turnedSize(nat.w, nat.h, tx.rotate);
  const pad = 32, bar = isVideo ? 44 : 0;
  const scale = nat.w && area.w ? Math.min((area.w - pad) / tw, (area.h - pad - bar) / th, 1) : 0;
  const style = { width: nat.w * scale, height: nat.h * scale, transform: mediaCss(angle, tx.flip), visibility: scale ? 'visible' as const : 'hidden' as const };

  const v = video.current;
  return (
    <div className="media-view" ref={box}>
      <div className="media-stage" style={{ bottom: bar }}>
        {isVideo ? (
          <video key={media.url} ref={video} className="media-el" src={media.url} style={style} autoPlay loop muted={state.muted} playsInline
            onLoadedMetadata={(e) => { const el = e.currentTarget; setNat({ w: el.videoWidth, h: el.videoHeight }); setState((s) => ({ ...s, duration: el.duration })); }}
            onTimeUpdate={(e) => { const el = e.currentTarget; setState((s) => ({ ...s, time: el.currentTime })); }}
            onPlay={() => setState((s) => ({ ...s, playing: true }))} onPause={() => setState((s) => ({ ...s, playing: false }))} />
        ) : (
          <img key={media.url} className="media-el" src={media.url} alt={media.fileName} style={style} draggable={false}
            ref={(el) => { if (el?.complete && el.naturalWidth && natOf.url !== media.url) setNat({ w: el.naturalWidth, h: el.naturalHeight }); }}
            onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth || 480, h: e.currentTarget.naturalHeight || 270 })} />
        )}
      </div>
      {isVideo && (
        <div className="media-controls" role="toolbar" aria-label={t('Video')}>
          <button type="button" className="mc-btn" onClick={() => { if (!v) return; if (v.paused) void v.play(); else v.pause(); }}
            aria-label={t(state.playing ? 'Pause' : 'Play')} title={t(state.playing ? 'Pause' : 'Play')}>
            {state.playing ? <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
              : <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>}
          </button>
          <span className="mc-time">{fmt(state.time)}</span>
          <input className="mc-seek" type="range" min={0} max={state.duration || 0} step={0.01} value={state.time} aria-label={t('Seek')}
            onChange={(e) => { if (v) v.currentTime = Number(e.target.value); setState((s) => ({ ...s, time: Number(e.target.value) })); }} />
          <span className="mc-time">{fmt(state.duration)}</span>
          <button type="button" className="mc-btn" onClick={() => setState((s) => ({ ...s, muted: !s.muted }))}
            aria-label={t(state.muted ? 'Unmute' : 'Mute')} title={t(state.muted ? 'Unmute' : 'Mute')}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
              {state.muted ? <path d="M15.5 9.5l5 5M20.5 9.5l-5 5" /> : <path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />}
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
