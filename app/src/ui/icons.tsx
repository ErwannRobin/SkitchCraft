// Original inline SVG icons drawn for this project (24x24, currentColor).
import type { ReactNode } from 'react';
import type { PenVariant, RedactVariant, ShapeVariant, ToolId } from '../annotate/toolState';
import type { ImageCommand } from '../edit/useImageEdits';
import { PEN_GLYPH, REDACT_GLYPH, SHAPE_GLYPH, toolGlyph, type Glyph } from './toolGlyphs';

export function Svg({ children, size = 24, fill = 'none' }: { children: ReactNode; size?: number; fill?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

/** A tool glyph (ui/toolGlyphs.ts) in currentColor. */
export function GlyphIcon({ g, size = 24 }: { g: Glyph; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="glyph">
      {g.map((p, i) => p.stroke
        ? <path key={i} d={p.d} fill="none" stroke="currentColor" strokeWidth={p.stroke} strokeLinecap="round" strokeLinejoin="round" strokeOpacity={p.opacity} />
        : <path key={i} d={p.d} fill="currentColor" fillOpacity={p.opacity} />)}
    </svg>
  );
}
export const ShapeIcon = ({ v }: { v: ShapeVariant }) => <GlyphIcon g={SHAPE_GLYPH[v]} />;
export const PenIcon = ({ v }: { v: PenVariant }) => <GlyphIcon g={PEN_GLYPH[v]} />;
export const RedactIcon = ({ v }: { v: RedactVariant }) => <GlyphIcon g={REDACT_GLYPH[v]} />;
export function ToolIcon({ tool, shape, pen, redact }: { tool: ToolId; shape: ShapeVariant; pen: PenVariant; redact: RedactVariant }) {
  return <GlyphIcon g={toolGlyph(tool, shape, pen, redact)} />;
}

export const DocIcon = () => <Svg size={16}><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /></Svg>;
export const OpenIcon = () => <Svg size={18}><path d="M12 4v10" /><path d="M7.5 10L12 14.5 16.5 10" /><path d="M5 19h14" /></Svg>;
export const CopyIcon = ({ size = 18 }: { size?: number } = {}) => <Svg size={size}><rect x="8" y="8" width="11" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1" /></Svg>;
/** A rubber stamp: its handle, its base and the line it leaves. */
export const StampIcon = ({ size = 18 }: { size?: number } = {}) => <Svg size={size}><path d="M10 13c0-2.2-1.6-3.4-1.6-5.6a3.6 3.6 0 0 1 7.2 0c0 2.2-1.6 3.4-1.6 5.6" /><path d="M6.5 13h11a1.5 1.5 0 0 1 1.5 1.5V17H5v-2.5A1.5 1.5 0 0 1 6.5 13z" /><path d="M5 20.5h14" /></Svg>;
export const ExportIcon = () => <Svg size={18}><path d="M12 15V4" /><path d="M7.5 8.5L12 4l4.5 4.5" /><path d="M5 13v6h14v-6" /></Svg>;
export const TrashIcon = ({ size = 18 }: { size?: number } = {}) => <Svg size={size}><path d="M4.5 7h15" /><path d="M9.5 7V4.5h5V7" /><path d="M6.5 7l1 13h9l1-13" /></Svg>;
/** The filmstrip toggle: the picture on top, a row of small thumbnails under it. */
export const FilmIcon = () => <Svg size={16}><rect x="3" y="3" width="18" height="11" rx="1.5" /><rect x="3" y="17" width="4.6" height="4" rx=".8" /><rect x="9.7" y="17" width="4.6" height="4" rx=".8" /><rect x="16.4" y="17" width="4.6" height="4" rx=".8" /></Svg>;
export const ChevronIcon = () => <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1 2.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;

export const SearchIcon = () => <Svg size={16}><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></Svg>;
export const StickerIcon = () => <Svg size={18}><circle cx="12" cy="12" r="8.5" /><path d="M8.5 14c1 1.5 2.1 2.2 3.5 2.2s2.5-.7 3.5-2.2" /><circle cx="9" cy="9.7" r=".7" fill="currentColor" /><circle cx="15" cy="9.7" r=".7" fill="currentColor" /></Svg>;
export const KeysIcon = () => <Svg size={16}><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8" /></Svg>;
export const MoreIcon = () => <Svg size={18}><circle cx="6" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="18" cy="12" r="1" fill="currentColor" /></Svg>;
export const CloseIcon = () => <Svg size={14}><path d="M6 6l12 12M18 6L6 18" /></Svg>;
export const SlashSwatch = () => <span className="swatch swatch-none" />;

export function ImageCommandIcon({ id }: { id: ImageCommand }) {
  switch (id) {
    case 'removeBackground': return <Svg size={18}><path d="M12 3.5l7 2.5v5.5c0 4.2-3 7.4-7 9-4-1.6-7-4.8-7-9V6z" strokeDasharray="2.4 2.4" /><circle cx="12" cy="10" r="2.2" /><path d="M8 16c.8-1.6 2.2-2.4 4-2.4s3.2.8 4 2.4" /></Svg>;
    // a blob clicked with a crosshair: the area around the click
    case 'transparentArea': return <Svg size={18}><path d="M6 8.5c0-3 3-4.5 6-4 3.5.5 6.5 2.5 6 6-.4 2.6 1.5 4.5-.5 6.8S12 20 9 19s-3.5-3-3-5.5S6 10.5 6 8.5z" strokeDasharray="2.4 2.4" /><path d="M12 9v6M9 12h6" /></Svg>;
    // frame whose lower-right half is a transparency checkerboard
    case 'transparentColor': return <Svg size={18}><rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="M20.5 3.5L3.5 20.5" /><rect x="16.25" y="12" width="4.25" height="4.25" fill="currentColor" fillOpacity=".45" stroke="none" /><rect x="12" y="16.25" width="4.25" height="4.25" fill="currentColor" fillOpacity=".45" stroke="none" /></Svg>;
    case 'upscale2': case 'upscale4': return <Svg size={18}><rect x="4" y="9" width="11" height="11" rx="1.5" /><path d="M12 12l8-8" /><path d="M14 4h6v6" /></Svg>;
    case 'replace': return <Svg size={18}><path d="M5 9h12" /><path d="M14 5.5L17.5 9 14 12.5" /><path d="M19 15H7" /><path d="M10 11.5L6.5 15 10 18.5" /></Svg>;
    case 'crop': return <Svg size={18}><path d="M7 3v14h14" /><path d="M3 7h14v14" /></Svg>;
    case 'extend': return <Svg size={18}><rect x="8" y="8" width="8" height="8" rx="1" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /></Svg>;
    // a picture with rounded corners set on a larger background
    case 'languages': return <Svg size={18}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" /></Svg>;
    case 'backdrop': return <Svg size={18}><rect x="3" y="4" width="18" height="16" rx="2.5" /><rect x="7" y="8" width="10" height="8" rx="1.8" fill="currentColor" fillOpacity=".35" /></Svg>;
    case 'straighten': return <Svg size={18}><path d="M4 8l15-3 1 11-15 3z" /><path d="M4 8l15-3" strokeWidth={2.6} /></Svg>;
    case 'redEye': return <Svg size={18}><path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" /><circle cx="12" cy="12" r="2.8" fill="currentColor" /></Svg>;
    case 'rotateLeft': return <Svg size={18}><path d="M5 9a7.5 7.5 0 1 1-.5 6" /><path d="M4.5 4.5V9H9" /></Svg>;
    case 'rotateRight': return <Svg size={18}><path d="M19 9a7.5 7.5 0 1 0 .5 6" /><path d="M19.5 4.5V9H15" /></Svg>;
    case 'flipHorizontal': return <Svg size={18}><path d="M12 3v18" strokeDasharray="2.4 2.4" /><path d="M9 7L4 17h5z" /><path d="M15 7l5 10h-5z" fill="currentColor" fillOpacity=".3" /></Svg>;
    case 'flipVertical': return <Svg size={18}><path d="M3 12h18" strokeDasharray="2.4 2.4" /><path d="M7 9l10-5v5z" transform="rotate(0)" /><path d="M7 15l10 5v-5z" fill="currentColor" fillOpacity=".3" /></Svg>;
    // tilted frame over a level horizon
    case 'rotateAngle': return <Svg size={18}><path d="M3 17h18" strokeDasharray="2.4 2.4" /><path d="M6.2 13.4l9.6-5.6 2.2 3.8-9.6 5.6z" /><path d="M16 4.5a6 6 0 0 1 3.5 4" /></Svg>;
    // small frame growing into a larger one
    case 'resize': return <Svg size={18}><rect x="3.5" y="11" width="9.5" height="9.5" rx="1.2" /><path d="M10 4h10v10" strokeDasharray="2.4 2.4" /><path d="M13 11l7-7" /><path d="M15.5 4H20v4.5" /></Svg>;
    // half-filled sun: tone and color
    case 'adjust': return <Svg size={18}><circle cx="12" cy="12" r="4.5" /><path d="M12 7.5a4.5 4.5 0 0 1 0 9z" fill="currentColor" /><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" /></Svg>;
  }
}

// Notification center (15px): bell = show, crossed bell = mute, crossed eye = hide, plus a clear-all broom and a clock.
export const BellIcon = ({ size = 15 }: { size?: number } = {}) => <Svg size={size}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></Svg>;
export const BellOffIcon = ({ size = 15 }: { size?: number } = {}) => <Svg size={size}><path d="M8.2 6.3A6 6 0 0 1 18 11v5l1.5 2H7" /><path d="M6 11v5l-1.5 2H5" /><path d="M10 20.5a2 2 0 0 0 4 0" /><path d="M4 4l16 16" /></Svg>;
export const EyeOffIcon = ({ size = 15 }: { size?: number } = {}) => <Svg size={size}><path d="M2.5 12S6 6 12 6c1.4 0 2.7.3 3.8.9M21.5 12S18 18 12 18c-1.4 0-2.7-.3-3.8-.9" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /><path d="M4 4l16 16" /></Svg>;
/** A paper plane: send to the SkitchCraft team. */
export const SendIcon = ({ size = 15 }: { size?: number } = {}) => <Svg size={size}><path d="M20.5 3.5 10 14" /><path d="M20.5 3.5 14 20.5l-4-6.5-6.5-4z" /></Svg>;
export const ClearAllIcon = ({ size = 15 }: { size?: number } = {}) => <Svg size={size}><path d="M4 7h16" /><path d="M4 12h10" /><path d="M4 17h6" /><path d="M16 15l5 5M21 15l-5 5" /></Svg>;

/** The Advanced switch's glyph. */
export function SparkleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M10 2.5l1.9 5.6 5.6 1.9-5.6 1.9L10 17.5l-1.9-5.6L2.5 10l5.6-1.9z" />
      <path d="M18 13l.95 2.55L21.5 16.5l-2.55.95L18 20l-.95-2.55L14.5 16.5l2.55-.95z" opacity=".75" />
    </svg>
  );
}
