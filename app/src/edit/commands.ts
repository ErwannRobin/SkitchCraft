import type { EditCapabilities } from '../lib/types';
import { DESELECT_REASON, LAYER_COMMANDS } from './layerEdits';

export type ImageCommand =
  | 'removeBackground' | 'transparentArea' | 'transparentColor' | 'upscale2' | 'upscale4' | 'replace' | 'crop' | 'extend' | 'backdrop' | 'languages' | 'straighten' | 'redEye'
  | 'rotateLeft' | 'rotateRight' | 'flipHorizontal' | 'flipVertical' | 'rotateAngle' | 'resize' | 'adjust';

export const IMAGE_COMMANDS: { id: ImageCommand; label: string; shortcut?: string; keywords: string[] }[] = [
  { id: 'removeBackground', label: 'Remove background', keywords: ['cutout', 'transparent', 'subject', 'matte'] },
  { id: 'transparentArea', label: 'Make an area transparent', keywords: ['transparent', 'alpha', 'colour', 'color', 'magic wand', 'flood fill', 'zone'] },
  { id: 'transparentColor', label: 'Make a color transparent', keywords: ['transparent', 'alpha', 'colour', 'color', 'chroma key', 'everywhere'] },
  { id: 'upscale2', label: 'Upscale 2×', keywords: ['enlarge', 'resize', 'bigger', 'double'] },
  { id: 'upscale4', label: 'Upscale 4×', keywords: ['enlarge', 'resize', 'bigger', 'quadruple'] },
  { id: 'replace', label: 'Replace image…', keywords: ['swap', 'open another', 'change image', 'base image'] },
  { id: 'crop', label: 'Crop', keywords: ['trim', 'cut', 'region'] },
  { id: 'extend', label: 'Extend canvas…', keywords: ['expand', 'margin', 'outpaint', 'square', 'padding', 'canvas'] },
  { id: 'backdrop', label: 'Backdrop…', keywords: ['background', 'padding', 'gradient', 'shadow', 'rounded corners', 'frame', 'beautify', 'presentation'] },
  { id: 'languages', label: 'Languages…', keywords: ['translate', 'translation', 'localize', 'locale', 'multilingual', 'store page', 'screenshots'] },
  { id: 'straighten', label: 'Straighten', keywords: ['perspective', 'deskew', 'document', 'scan', 'keystone'] },
  { id: 'redEye', label: 'Fix red eyes', keywords: ['red-eye', 'eyes', 'flash', 'pupil'] },
  { id: 'rotateLeft', label: 'Rotate image left', shortcut: '⌘L', keywords: ['turn', 'counterclockwise', '90'] },
  { id: 'rotateRight', label: 'Rotate image right', shortcut: '⌘R', keywords: ['turn', 'clockwise', '90'] },
  { id: 'flipHorizontal', label: 'Flip horizontal', keywords: ['mirror'] },
  { id: 'flipVertical', label: 'Flip vertical', keywords: ['mirror'] },
  { id: 'rotateAngle', label: 'Rotate by angle…', keywords: ['straighten', 'level', 'tilt', 'horizon'] },
  { id: 'resize', label: 'Resize…', keywords: ['scale', 'dimensions', 'width', 'height', 'shrink', 'enlarge', 'pixels'] },
  { id: 'adjust', label: 'Adjust colors…', keywords: ['brightness', 'contrast', 'saturation', 'exposure', 'temperature'] },
];

/** The commands about the document, whatever is selected or shown. */
const DOCUMENT_COMMANDS: ReadonlySet<ImageCommand> = new Set(['backdrop', 'languages']);
/** Why the picture cannot be edited while a language shows a picture of its own. */
export const LANGUAGE_PICTURE_REASON = 'Show the main language to edit the picture';

export interface EnableState {
  doc: { width: number; height: number } | null;
  busy: boolean;
  capabilities: EditCapabilities | null;
  /** Selected image layers: the commands that can apply to them do, the others wait for the selection to go. */
  layers?: number;
  /** The picture shown is the one of a language, not the main one. */
  languagePicture?: boolean;
}

/** Why a command cannot run right now, or null when it can. */
export function commandDisabledReason(cmd: ImageCommand, s: EnableState): string | null {
  if (s.busy) return 'Another edit is running';
  if (!s.doc) return 'Open an image first';
  // an edit changes the main picture; the picture of a language is replaced as a whole
  const layers = (s.layers ?? 0) > 0;
  // an edit changes the main picture; the picture of a language is replaced as a whole
  if (s.languagePicture && !layers && !DOCUMENT_COMMANDS.has(cmd) && cmd !== 'crop') return LANGUAGE_PICTURE_REASON;
  if (layers && !LAYER_COMMANDS.has(cmd) && !DOCUMENT_COMMANDS.has(cmd)) return DESELECT_REASON;
  if (cmd === 'removeBackground') {
    if (!s.capabilities) return 'Checking what this machine can do…';
    if (s.capabilities.removeBackground.length === 0) return 'Background removal is not available on this machine';
  }
  if (cmd === 'upscale2' || cmd === 'upscale4') {
    if (!s.capabilities) return 'Checking what this machine can do…';
    const f = cmd === 'upscale2' ? 2 : 4;
    if (!layers && s.doc.width * s.doc.height * f * f > s.capabilities.maxPixels) {
      return `The result would exceed the ${Math.round(s.capabilities.maxPixels / 1e6)} MP limit`;
    }
  }
  return null;
}
