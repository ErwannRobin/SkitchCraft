// What shows over the recorded area but not in the video (window `rec-ui`: content-protected, clicks go through it): the
// selection's frame and handles of the drawings (the drawing overlay sends them, it draws none itself), the camera bubble's
// selection with its anchors (round or oval), and a frame around the area while drawing is on, so the two modes (drawing, using the apps)
// are told apart at a glance. Linux has no content protection: there the video shows it too.
import { useEffect, useRef, useState } from 'react';
import { MarqueeOverlay, SelectionOverlay, SnapGuidesOverlay } from '../annotate/SelectionOverlay';
import type { Backend } from '../lib/backend';
import { BUBBLE_SLACK, EV, listenStudio, sendTo, type Box, type StudioCameraBox, type StudioChrome, type StudioDraw } from './studio';
import './record.css';

const HELLO_EVERY_MS = 300, HELLO_MAX_MS = 10_000;
const EMPTY: StudioChrome = { sel: [], guides: [], marquee: null, marqueeShape: 'rect' };
const ANCHOR = 9;

export function LiveChrome({ backend }: { backend: Backend }) {
  const [chrome, setChrome] = useState<StudioChrome>(EMPTY);
  const [drawing, setDrawing] = useState(false);
  const [camera, setCamera] = useState<Box | null>(null);
  /** This window's place: the recorded area (global logical points), to place the camera's selection. */
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const gotDraw = useRef(false);

  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    let live = true;
    const offs: (() => void)[] = [];
    void backend.studioInfo().then((i) => { if (live && i) setOrigin({ x: i.area.x, y: i.area.y }); }).catch(() => {});
    void (async () => {
      const list = await Promise.all([
        listenStudio<StudioChrome>(EV.chrome, (c) => setChrome(c ?? EMPTY)),
        listenStudio<StudioDraw>(EV.draw, (p) => { gotDraw.current = true; setDrawing(p.on); }),
        listenStudio<StudioCameraBox>(EV.cameraBox, (p) => setCamera(p.box)),
      ]);
      if (!live) { list.forEach((f) => f()); return; }
      offs.push(...list);
      // the bar answers a hello with the drawing mode (and asks the camera where its selection is)
      const started = Date.now();
      const hello = () => {
        if (!live || gotDraw.current || Date.now() - started > HELLO_MAX_MS) { window.clearInterval(timer); return; }
        void sendTo('rec-bar', EV.hello, { label: 'rec-ui' });
      };
      const timer = window.setInterval(hello, HELLO_EVERY_MS);
      hello();
      offs.push(() => window.clearInterval(timer));
    })();
    // the recorded window moved: this one went along
    const offArea = backend.onStudioArea((a) => setOrigin({ x: a.x, y: a.y }));
    return () => { live = false; offs.forEach((f) => f()); void offArea.then((f) => f()); };
  }, [backend]);

  // the camera's selection: an outline around the bubble (round or oval) and an anchor at each corner of its box (dragging
  // one moves that corner only)
  let cam = null;
  if (camera && origin) {
    const x = camera.x - origin.x + BUBBLE_SLACK, y = camera.y - origin.y + BUBBLE_SLACK;
    const w = camera.w - 2 * BUBBLE_SLACK, h = camera.h - 2 * BUBBLE_SLACK;
    if (w > 0 && h > 0) {
      const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
      cam = (
        <g>
          <rect x={x} y={y} width={w} height={h} fill="none" stroke="#0a84ff" strokeWidth={1} strokeDasharray="4 3" />
          <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2 + 6} ry={h / 2 + 6} fill="none" stroke="#0a84ff" strokeWidth={2} />
          {corners.map(([cx, cy]) => (
            <rect key={`${cx},${cy}`} x={cx - ANCHOR / 2} y={cy - ANCHOR / 2} width={ANCHOR} height={ANCHOR} rx={2} fill="#fff" stroke="#0a84ff" strokeWidth={1.5} />
          ))}
        </g>
      );
    }
  }

  return (
    <div className="live-chrome" data-drawing={drawing}>
      <svg width={size.width} height={size.height} aria-hidden="true">
        <SelectionOverlay sel={chrome.sel} s={1} />
        <SnapGuidesOverlay guides={chrome.guides} s={1} />
        {chrome.marquee && <MarqueeOverlay rect={chrome.marquee} s={1} shape={chrome.marqueeShape} />}
        {cam}
      </svg>
    </div>
  );
}
