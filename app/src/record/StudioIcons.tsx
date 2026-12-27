// Small icons of the recording studio: the start screen toggles and the bar (24x24 grid, currentColor).
import { Svg } from '../ui/icons';

export const MicIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" /><path d="M12 18v3" /></Svg>;
/** The computer's sound: a speaker with waves. */
export const SpeakerIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6" /><path d="M18 6.5a7.5 7.5 0 0 1 0 11" /></Svg>;
/** The mouse pointer: an arrow. */
export const PointerIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M6 3.5v15l4-3.8 2.6 5.8 2.6-1.2-2.6-5.7 5.6-.3z" /></Svg>;
/** The pointer left out of the video: the arrow, struck through. */
export const PointerHiddenIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M6 3.5v15l4-3.8 2.6 5.8 2.6-1.2-2.6-5.7 5.6-.3z" opacity=".45" /><path d="M3.5 3.5l17 17" /></Svg>;
export const CameraIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><rect x="3" y="6.5" width="12.5" height="11" rx="2.2" /><path d="M15.5 11l5-3v8l-5-3" /></Svg>;
export const FullscreenIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></Svg>;
export const UndoIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M9 6L4.5 10.5 9 15" /><path d="M5 10.5h8.5a5.5 5.5 0 0 1 0 11H11" /></Svg>;
/** Drawings that fade out by themselves: a stroke that breaks up into dots. */
export const FadeIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M3.5 16.5c2-6 4.5-9 7-7s1.5 5 4 4" /><path d="M18 11.5h.01" opacity=".7" /><path d="M21 8.5h.01" opacity=".4" /></Svg>;
/** The small arrow next to Microphone and Camera that opens the menu of sources. */
export const ChevronDownIcon = ({ size = 12 }: { size?: number }) => <Svg size={size}><path d="M6 9.5l6 6 6-6" /></Svg>;
