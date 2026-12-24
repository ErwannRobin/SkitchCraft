// The backdrop on screen, under the picture: the background over the whole frame and the shadow of the picture's
// rounded box. The picture itself (the WebGL canvas) and the annotations are cut to the same rounded box by their own
// `clip-path` (viewer/viewport.ts `clipInset`). Same numbers as the export: backdrop.ts `backdropGeometry`.
import type { Backdrop } from '../lib/types';
import type { Size, View } from '../viewer/viewport';
import { fillCss, shadowCss, type BackdropLayout } from './backdrop';
import './backdrop.css';

export function BackdropUnderlay({ layout, backdrop, view, vp }: { layout: BackdropLayout; backdrop: Backdrop; view: View; vp: Size }) {
  const s = view.scale, { frame, picture, geometry: g } = layout;
  return (
    <div className="backdrop-frame" aria-hidden="true" style={{
      left: (frame.x - view.cx) * s + vp.width / 2, top: (frame.y - view.cy) * s + vp.height / 2, width: frame.width * s, height: frame.height * s,
      background: fillCss(backdrop.fill),
    }}>
      <div className="backdrop-shadow" style={{
        left: g.pad * s, top: g.pad * s, width: picture.width * s, height: picture.height * s,
        borderRadius: Math.min(g.radius, picture.width / 2, picture.height / 2) * s, boxShadow: shadowCss(g, s),
      }} />
    </div>
  );
}
