// Shared contract between the annotation layer (app/src/annotate, app/src/viewer/ImageCanvas.tsx)
// and the workspace chrome (app/src/App.tsx, app/src/ui). Spec: docs/ui/skitch-style.md.
// Change it only together with both sides.
import type { Annotation, Color, Rect, StampSymbol } from '../lib/types';

export type ToolId = 'select' | 'arrow' | 'text' | 'shape' | 'pen' | 'stamp' | 'redact' | 'crop';
export type ShapeVariant = 'roundRect' | 'rect' | 'ellipse' | 'highlightBox';
export type PenVariant = 'pen' | 'highlighter';
export type StampVariant = StampSymbol | 'approved' | 'rejected' | 'marker';
export type RedactVariant = 'pixelate' | 'solid';
export type SizeId = 's' | 'm' | 'l' | 'xl';

export interface ToolStyle {
  color: Color;
  size: SizeId;
  shape: ShapeVariant;
  pen: PenVariant;
  stamp: StampVariant;
  redact: RedactVariant;
}

export const PALETTE: { name: string; color: Color }[] = [
  { name: 'Pink', color: { r: 240, g: 50, b: 110, a: 255 } },
  { name: 'Red', color: { r: 232, g: 48, b: 48, a: 255 } },
  { name: 'Orange', color: { r: 255, g: 149, b: 0, a: 255 } },
  { name: 'Yellow', color: { r: 255, g: 204, b: 0, a: 255 } },
  { name: 'Green', color: { r: 52, g: 199, b: 89, a: 255 } },
  { name: 'Blue', color: { r: 10, g: 132, b: 255, a: 255 } },
  { name: 'Purple', color: { r: 175, g: 82, b: 222, a: 255 } },
  { name: 'Black', color: { r: 28, g: 28, b: 30, a: 255 } },
  { name: 'White', color: { r: 255, g: 255, b: 255, a: 255 } },
];

export const SIZE_FACTORS: Record<SizeId, number> = { s: 0.6, m: 1, l: 1.6, xl: 2.4 };

export const DEFAULT_STYLE: ToolStyle = {
  color: PALETTE[0].color,
  size: 'm',
  shape: 'roundRect',
  pen: 'pen',
  stamp: 'check',
  redact: 'pixelate',
};

export const TOOL_KEYS: Record<ToolId, string> = {
  select: 'v', arrow: 'a', text: 't', shape: 'r', pen: 'p', stamp: 's', redact: 'b', crop: 'c',
};

/** Tools whose palette button opens a variant popover. */
export const TOOLS_WITH_VARIANTS: ToolId[] = ['shape', 'pen', 'stamp', 'redact'];

/**
 * What the annotation hook exposes to the chrome, in addition to the members ImageCanvas uses.
 * Implemented by useAnnotator (app/src/annotate); consumed by App.tsx and app/src/ui.
 */
export interface AnnotatorApi {
  tool: ToolId;
  setTool(tool: ToolId): void;
  style: ToolStyle;
  setStyle(patch: Partial<ToolStyle>): void;
  annotations: Annotation[];
  canUndo: boolean;
  canRedo: boolean;
  undo(): void;
  redo(): void;
  /** Removes every annotation as one undoable step. */
  clear(): void;
  selectedId: string | null;
  deleteSelected(): void;
  /** Applied crop in document px, or null. Passed to exportFlattened / copyFlattened. */
  crop: Rect | null;
  clearCrop(): void;
  /** True while an inline text editor or crop draft is active (chrome must not steal keys). */
  isEditing: boolean;
}
