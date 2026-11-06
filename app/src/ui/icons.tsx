// Original inline SVG icons drawn for this project (24x24, currentColor).
import type { ReactNode } from 'react';
import type { PenVariant, RedactVariant, ShapeVariant, ToolId } from '../annotate/toolState';
import type { ImageCommand } from '../edit/useImageEdits';

export function Svg({ children, size = 24, fill = 'none' }: { children: ReactNode; size?: number; fill?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export function ShapeIcon({ v }: { v: ShapeVariant }) {
  return (
    <Svg>
      {v === 'roundRect' && <rect x="4" y="6" width="16" height="12" rx="4" />}
      {v === 'rect' && <rect x="4" y="6" width="16" height="12" />}
      {v === 'ellipse' && <ellipse cx="12" cy="12" rx="8.5" ry="6" />}
      {v === 'highlightBox' && <><rect x="4" y="6" width="16" height="12" rx="1.5" fill="currentColor" fillOpacity=".35" stroke="none" /><rect x="4" y="6" width="16" height="12" rx="1.5" strokeDasharray="2 2.4" /></>}
    </Svg>
  );
}
export function PenIcon({ v }: { v: PenVariant }) {
  return v === 'pen' ? (
    <Svg><path d="M4 20l1-4.5L16.5 4a2 2 0 0 1 3 3L8 18.5z" /><path d="M14.5 6l3.5 3.5" /></Svg>
  ) : (
    <Svg><path d="M6 18l-1.5 2.5H10l-.5-2" /><path d="M8 17l-1.5-3.5 8-9.5 5 4.2-8.5 9z" fill="currentColor" fillOpacity=".3" /></Svg>
  );
}
export function RedactIcon({ v }: { v: RedactVariant }) {
  return v === 'pixelate' ? (
    <Svg><rect x="4" y="4" width="8" height="8" fill="currentColor" stroke="none" /><rect x="12" y="12" width="8" height="8" fill="currentColor" stroke="none" /><rect x="12" y="4" width="8" height="8" fill="currentColor" fillOpacity=".35" stroke="none" /><rect x="4" y="12" width="8" height="8" fill="currentColor" fillOpacity=".35" stroke="none" /></Svg>
  ) : (
    <Svg><rect x="4" y="7" width="16" height="10" rx="1.5" fill="currentColor" /></Svg>
  );
}
export function ToolIcon({ tool, shape, pen, redact }: { tool: ToolId; shape: ShapeVariant; pen: PenVariant; redact: RedactVariant }) {
  switch (tool) {
    case 'select': return <Svg><path d="M6 4l12 7.2-5.2 1.3 3 5.4-2.3 1.3-3-5.4L6.8 17z" fill="currentColor" fillOpacity=".25" /></Svg>;
    case 'arrow': return <Svg><path d="M4.2 20.6c-.5-.4-.5-1 0-1.5L14.4 8.9l-2.6-2.6c-.5-.5-.2-1.3.5-1.3h7.2c.5 0 .8.3.8.8v7.2c0 .7-.8 1-1.3.5l-2.6-2.6L6.2 21.1c-.5.5-1.1.4-1.5 0z" fill="currentColor" stroke="none" /></Svg>;
    case 'text': return <Svg><path d="M5 19.5L10.6 4.5h2.8L19 19.5" strokeWidth={3} /><path d="M7.8 14h8.4" strokeWidth={2.6} /></Svg>;
    case 'shape': return <ShapeIcon v={shape} />;
    case 'pen': return <PenIcon v={pen} />;
    case 'marker': return <Svg><circle cx="12" cy="12" r="8.5" /><path d="M10.4 10.2L12.4 9v6.2" /></Svg>;
    case 'redact': return <RedactIcon v={redact} />;
    case 'crop': return <Svg><path d="M7 3v14h14" /><path d="M3 7h14v14" /></Svg>;
  }
}

export const DocIcon = () => <Svg size={16}><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /></Svg>;
export const OpenIcon = () => <Svg size={18}><path d="M12 4v10" /><path d="M7.5 10L12 14.5 16.5 10" /><path d="M5 19h14" /></Svg>;
export const CopyIcon = () => <Svg size={18}><rect x="8" y="8" width="11" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1" /></Svg>;
export const ExportIcon = () => <Svg size={18}><path d="M12 15V4" /><path d="M7.5 8.5L12 4l4.5 4.5" /><path d="M5 13v6h14v-6" /></Svg>;
export const TrashIcon = () => <Svg size={18}><path d="M4.5 7h15" /><path d="M9.5 7V4.5h5V7" /><path d="M6.5 7l1 13h9l1-13" /></Svg>;
export const FilmIcon = () => <Svg size={16}><rect x="3" y="6" width="18" height="12" rx="1.5" /><path d="M8 6v12M16 6v12" /></Svg>;
export const HudIcon = () => <Svg size={16}><path d="M4 18V9M10 18V5M16 18v-7M21 18H3" /></Svg>;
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
    case 'upscale2': case 'upscale4': return <Svg size={18}><rect x="4" y="9" width="11" height="11" rx="1.5" /><path d="M12 12l8-8" /><path d="M14 4h6v6" /></Svg>;
    case 'replace': return <Svg size={18}><path d="M5 9h12" /><path d="M14 5.5L17.5 9 14 12.5" /><path d="M19 15H7" /><path d="M10 11.5L6.5 15 10 18.5" /></Svg>;
    case 'crop': return <Svg size={18}><path d="M7 3v14h14" /><path d="M3 7h14v14" /></Svg>;
    case 'extend': return <Svg size={18}><rect x="8" y="8" width="8" height="8" rx="1" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /></Svg>;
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
    // half-filled sun: tone and colour
    case 'adjust': return <Svg size={18}><circle cx="12" cy="12" r="4.5" /><path d="M12 7.5a4.5 4.5 0 0 1 0 9z" fill="currentColor" /><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" /></Svg>;
  }
}
