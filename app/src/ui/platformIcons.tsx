// Icons for capture, settings and windows (original, 24x24, currentColor).
import { Svg } from './icons';

export function CaptureIcon() {
  return <Svg><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" /><circle cx="12" cy="12" r="3.2" /></Svg>;
}
export function SettingsIcon() {
  return <Svg><circle cx="12" cy="12" r="3" /><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18" /></Svg>;
}
export function NewWindowIcon() {
  return <Svg><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 9h16M12 12v4M10 14h4" /></Svg>;
}
export function NewDocIcon() {
  return <Svg><path d="M7 3.5h6.5L18 8v11.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z" /><path d="M13.5 3.5V8H18M12 11.5v5M9.5 14h5" /></Svg>;
}
export function PasteIcon() {
  return <Svg><rect x="5" y="5" width="14" height="16" rx="2" /><path d="M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" /><path d="M9 12h6M9 16h4" /></Svg>;
}
export function WindowCaptureIcon() {
  return <Svg><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M3.5 9h17" /><circle cx="6.5" cy="7" r=".4" fill="currentColor" /></Svg>;
}
/** Timed capture: a stopwatch. */
export function TimedCaptureIcon() {
  return <Svg><circle cx="12" cy="13.5" r="7" /><path d="M12 13.5V10M10 3h4M18.5 6.5l1.5-1.5" /></Svg>;
}

/** A tall page with a scroll arrow: scrolling capture. */
export function ScrollCaptureIcon() {
  return <Svg><rect x="5" y="3" width="10" height="18" rx="1.5" /><path d="M8 7.5h4M8 11h4M8 14.5h2.5M19 7v10M17 15l2 2 2-2" /></Svg>;
}
export function ScreenCaptureIcon() {
  return <Svg><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M8 20h8M12 16.5V20" /></Svg>;
}
