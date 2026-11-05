// Original inline SVG icons drawn for this project (24x24, currentColor).
import type { ReactNode } from 'react';
import type { PenVariant, RedactVariant, ShapeVariant, StampVariant, ToolId } from '../annotate/toolState';

export function Svg({ children, size = 24, fill = 'none' }: { children: ReactNode; size?: number; fill?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

const STAR = 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8z';
const HEART = 'M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z';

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
export function StampIcon({ v }: { v: StampVariant }) {
  switch (v) {
    case 'check': return <Svg><circle cx="12" cy="12" r="8.5" /><path d="M8 12.3l2.8 2.8L16.3 9.5" /></Svg>;
    case 'cross': return <Svg><circle cx="12" cy="12" r="8.5" /><path d="M9 9l6 6M15 9l-6 6" /></Svg>;
    case 'heart': return <Svg><path d={HEART} /></Svg>;
    case 'star': return <Svg><path d={STAR} /></Svg>;
    case 'question': return <Svg><circle cx="12" cy="12" r="8.5" /><path d="M9.7 9.6a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1.1.9-1.1 1.7" /><circle cx="12" cy="16.4" r=".6" fill="currentColor" /></Svg>;
    case 'exclamation': return <Svg><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v5" /><circle cx="12" cy="16" r=".6" fill="currentColor" /></Svg>;
    case 'approved': return <Svg><rect x="2.5" y="7" width="19" height="10" rx="5" /><path d="M7 12l2 2 3.5-3.5" /><path d="M14.5 12h3" /></Svg>;
    case 'rejected': return <Svg><rect x="2.5" y="7" width="19" height="10" rx="5" /><path d="M7.5 10l4 4M11.5 10l-4 4" /><path d="M14.5 12h3" /></Svg>;
    case 'marker': return <Svg><circle cx="12" cy="12" r="8.5" /><path d="M10.4 10.2L12.4 9v6.2" /></Svg>;
  }
}

export function ToolIcon({ tool, shape, pen, stamp, redact }: { tool: ToolId; shape: ShapeVariant; pen: PenVariant; stamp: StampVariant; redact: RedactVariant }) {
  switch (tool) {
    case 'select': return <Svg><path d="M6 4l12 7.2-5.2 1.3 3 5.4-2.3 1.3-3-5.4L6.8 17z" fill="currentColor" fillOpacity=".25" /></Svg>;
    case 'arrow': return <Svg><path d="M5 19L18 6" /><path d="M10 6h8v8" /></Svg>;
    case 'text': return <Svg><path d="M5 19L11 5h2l6 14" /><path d="M7.5 14h9" /></Svg>;
    case 'shape': return <ShapeIcon v={shape} />;
    case 'pen': return <PenIcon v={pen} />;
    case 'stamp': return <StampIcon v={stamp} />;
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
