// Shared contract between the annotation layer (app/src/annotate, app/src/viewer), the workspace chrome
// (app/src/App.tsx, app/src/ui) and the image-edit flows (app/src/edit). Spec: docs/ui/skitch-style.md (UI v2).
// Change it only together with every side.
import type { Annotation, Color, ImageSummary, Point, Rect, RegionShape, StampSymbol } from '../lib/types';
import { HIGHLIGHT_ALPHA } from './highlight';
import { MAGNIFIER_ZOOM } from './magnifier';
import type { ShapeSuggestion } from './smartDraw';
import type { SmartShape } from './recognize';
import { TOLERANCE, type Measurement } from './ruler';

/** `marker` is armed from the right panel ("Step marker"); it has no palette button. */
/** `stamp`: places the emoji or stamp armed from the right panel (`armStamp`) at each click. */
/** `measure`: measures distances and items (annotate/ruler.ts); it draws nothing unless a measurement is stamped. */
export type ToolId = 'select' | 'arrow' | 'text' | 'shape' | 'pen' | 'redact' | 'crop' | 'measure' | 'marker' | 'stamp';
export type ShapeVariant = 'roundRect' | 'rect' | 'ellipse' | 'triangle' | 'line';
/** `smart`: a free drawing that becomes a clean arrow, rectangle, ellipse or triangle when it is recognized (annotate/recognize.ts). */
export type PenVariant = 'pen' | 'highlighter' | 'smart';
/** Obscure tool: pixelate, blur or remove (blend of the surrounding colors), each as a rectangle or an ellipse. */
export type RedactVariant = 'pixelate' | 'round' | 'blur' | 'blurRound' | 'erase' | 'eraseRound';
export type RedactEffect = 'pixelate' | 'blur' | 'erase';
/** The variant with this effect and shape. */
export const redactVariant = (effect: RedactEffect, round: boolean): RedactVariant => (!round ? effect : effect === 'pixelate' ? 'round' : effect === 'blur' ? 'blurRound' : 'eraseRound');
/** What a variant draws. */
export const redactOf = (v: RedactVariant): { method: RedactEffect; shape: 'rect' | 'ellipse' } =>
  ({ method: v.startsWith('erase') ? 'erase' : v.startsWith('blur') ? 'blur' : 'pixelate', shape: v === 'round' || v.endsWith('Round') ? 'ellipse' : 'rect' });
export type SizeId = 's' | 'm' | 'l' | 'xl' | 'xxl';

export interface ToolStyle {
  color: Color;
  /** Halo ("border") color for new annotations; alpha 0 = none. */
  outline: Color;
  size: SizeId;
  /** Style (advanced mode; simple mode draws clean): arrows, lines, shapes, pen strokes, step markers and stamps look drawn by
   * hand (annotate/draft.ts); false = clean. */
  draft: boolean;
  shape: ShapeVariant;
  /** P0: rect / round rect / ellipse / triangle are filled with `color`. */
  shapeFill: boolean;
  /** Rect / round rect / ellipse / triangle are highlights: a translucent area without a line (never with `shapeFill`). */
  shapeHighlight: boolean;
  /** Rect / round rect / ellipse / triangle are spotlights: everything outside them is dimmed (never with `shapeFill`). */
  shapeSpotlight: boolean;
  /** Dim strength of the spotlights, 0..1 (the opacity of the black layer around them). */
  spotlightDim: number;
  /** Rect / round rect / ellipse are magnifiers: they show what is behind them enlarged (never with `shapeFill` or `shapeSpotlight`). */
  shapeMagnifier: boolean;
  /** Zoom of the next magnifier. */
  magnifierZoom: number;
  /** Look of the next magnifier: the light on the glass, the shadow it casts. */
  magnifierGlass: boolean;
  magnifierShadow: boolean;
  pen: PenVariant;
  redact: RedactVariant;
  /** Measure tool: how much a color channel (0–255) may change before the edge search stops. */
  measureTolerance: number;
  /** Measure tool: physical px per logical px; 0 = what the picture says (annotate/ruler.ts `pictureScale`). */
  measureScale: number;
}

/** Dim strength of a new spotlight, and the range the slider offers. */
export const SPOTLIGHT_DIM = { default: 0.55, min: 0.1, max: 0.9 } as const;

/** What the shape tool's fill choice offers: only the outline, filled, a translucent area without a line, the outline with everything around it dimmed, or the
 * outline with what is behind it enlarged. */
export type ShapeFill = 'outline' | 'filled' | 'highlight' | 'spotlight' | 'magnifier';
/** Fill choices offered in advanced mode only; in simple mode one shows only while it is on, to turn it off. */
const ADVANCED_FILLS: ShapeFill[] = ['spotlight', 'magnifier'];
/** The fill choice as the shape `v` takes it: a triangle is no magnifier, only an outline then. */
export const fillFor = (v: ShapeVariant | null, f: ShapeFill): ShapeFill => (v === 'triangle' && f === 'magnifier' ? 'outline' : f);
/** Whether the shape `v` takes the fill choice `f`; one it does not take is shown grayed out. */
export const takesFill = (v: ShapeVariant | null, f: ShapeFill): boolean => v !== 'line' && fillFor(v, f) === f;
export const shapeFills = (advanced: boolean, on: ShapeFill | null): ShapeFill[] =>
  (['outline', 'filled', 'highlight', 'spotlight', 'magnifier'] as const).filter((f) => advanced || f === on || !ADVANCED_FILLS.includes(f));
type FillStyle = Pick<ToolStyle, 'shapeFill' | 'shapeHighlight' | 'shapeSpotlight' | 'shapeMagnifier'>;
export const shapeFillOf = (s: FillStyle): ShapeFill => (s.shapeMagnifier ? 'magnifier' : s.shapeSpotlight ? 'spotlight' : s.shapeHighlight ? 'highlight' : s.shapeFill ? 'filled' : 'outline');
export const shapeFillPatch = (f: ShapeFill): FillStyle => ({ shapeFill: f === 'filled', shapeHighlight: f === 'highlight', shapeSpotlight: f === 'spotlight', shapeMagnifier: f === 'magnifier' });
/** Whether the shape tool draws highlights (a line is none). */
export const drawsHighlight = (s: Pick<ToolStyle, 'shape' | 'shapeHighlight'>): boolean => s.shapeHighlight && s.shape !== 'line';
/** The variant of the picked tool that its size control follows (ui/sizeGlyphs.tsx `sizeContext`). */
export const sizeVariant = (tool: ToolId, s: ToolStyle): string => (tool === 'pen' ? s.pen : drawsHighlight(s) ? 'highlight' : s.shape);

/** Crop tool aspect ratio (P0: "free crop and common aspect ratios"). `portrait` swaps width and height. */
export type CropRatioId = 'free' | 'original' | '1:1' | '4:3' | '3:2' | '16:9';
export interface CropRatio { id: CropRatioId; portrait: boolean }
export const CROP_RATIOS: { id: CropRatioId; label: string }[] = [
  { id: 'free', label: 'Free' }, { id: 'original', label: 'Original' }, { id: '1:1', label: 'Square' },
  { id: '4:3', label: '4:3' }, { id: '3:2', label: '3:2' }, { id: '16:9', label: '16:9' },
];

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

/** No ink: only the border of the element is drawn, the picture shows through the rest. */
export const TRANSPARENT: Color = { r: 255, g: 255, b: 255, a: 0 };
/** What the strip's color well offers: the palette, then transparent. */
export const COLOR_CHOICES: { name: string; color: Color }[] = [...PALETTE, { name: 'Transparent', color: TRANSPARENT }];

export const OUTLINE_WHITE: Color = { r: 255, g: 255, b: 255, a: 255 };
export const OUTLINE_NONE: Color = { r: 255, g: 255, b: 255, a: 0 };
/** Border choices: white (default), black, none, then the palette colors. */
export const OUTLINE_CHOICES: { name: string; color: Color }[] = [
  { name: 'White', color: OUTLINE_WHITE },
  { name: 'Black', color: { r: 0, g: 0, b: 0, a: 255 } },
  { name: 'None', color: OUTLINE_NONE },
  ...PALETTE.filter((p) => p.name !== 'White' && p.name !== 'Black'),
];

/** The border a new element gets: with a transparent color the border is all there is to see, so it is never "none". */
export const borderFor = (color: Color, outline: Color): Color => (color.a === 0 && outline.a === 0 ? OUTLINE_WHITE : outline);
/** The color of a highlight (translucent): it has no border, so a transparent color gives the classic yellow. */
export const highlightInk = (c: Color): Color => ({ ...(c.a === 0 ? PALETTE.find((p) => p.name === 'Yellow')!.color : c), a: HIGHLIGHT_ALPHA });

/** The old S is gone: each step is the next bigger one (S was M, M was L, L was XL), with two new big steps. */
export const SIZE_FACTORS: Record<SizeId, number> = { s: 1, m: 1.6, l: 2.4, xl: 3.4, xxl: 4.8 };

/** The size steps, smallest first. */
export const SIZE_STEPS = Object.keys(SIZE_FACTORS) as SizeId[];
/** The size `delta` steps away from `size` (positive = bigger), kept within S..XXL. */
export const stepSizeId = (size: SizeId, delta: number): SizeId =>
  SIZE_STEPS[Math.max(0, Math.min(SIZE_STEPS.length - 1, SIZE_STEPS.indexOf(size) + Math.trunc(delta)))];

/** Size an emoji gets when dragged from the side panel onto the picture (the tool default stays L). */
export const DROP_EMOJI_SIZE: SizeId = 'm';
/** Side (document px) of a placed emoji for a document whose base stroke width is `base`. */
export const emojiBoxSize = (base: number, size: SizeId): number => 14 * base * SIZE_FACTORS[size];

export const DEFAULT_STYLE: ToolStyle = {
  color: PALETTE[0].color,
  outline: OUTLINE_WHITE,
  size: 'l',
  draft: false,
  shape: 'roundRect',
  shapeFill: false,
  shapeHighlight: false,
  shapeSpotlight: false,
  spotlightDim: SPOTLIGHT_DIM.default,
  shapeMagnifier: false,
  magnifierZoom: MAGNIFIER_ZOOM.default,
  magnifierGlass: true,
  magnifierShadow: true,
  pen: 'pen',
  redact: 'pixelate',
  measureTolerance: TOLERANCE.default,
  measureScale: 0,
};

/** Single-key tool shortcuts (no modifier). `marker` = N. */
export const TOOL_KEYS: Record<ToolId, string> = {
  select: 'v', arrow: 'a', text: 't', shape: 'r', pen: 'p', redact: 'b', crop: 'c', measure: 'm', marker: 'n', stamp: '',
};
/** Tools shown in the left palette, in order (simple mode leaves out `ADVANCED_TOOLS`). */
export const PALETTE_TOOLS: ToolId[] = ['select', 'arrow', 'text', 'shape', 'pen', 'redact', 'crop', 'measure'];
/** Tools offered in advanced mode only: no button, command or key in simple mode. */
export const ADVANCED_TOOLS: ToolId[] = ['measure'];
/** The palette tools of the current mode. */
export const paletteTools = (advanced: boolean): ToolId[] => (advanced ? PALETTE_TOOLS : PALETTE_TOOLS.filter((t) => !ADVANCED_TOOLS.includes(t)));
/** Tools whose palette button opens a variant popover (crop: aspect ratio list). */
export const TOOLS_WITH_VARIANTS: ToolId[] = ['shape', 'pen', 'redact', 'crop'];

/** Something the right panel places on the canvas. */
export type PlaceItem =
  | { type: 'emoji'; glyph: string }
  | { type: 'stamp'; stamp: StampId;
      /** Advanced mode: another built-in symbol than the stamp's own. */
      symbol?: StampSymbol;
      /** Advanced mode: a bundled icon (lib/stampIcons.ts) instead of the symbol. */
      icon?: string };

/** Ready-made stamps (the right panel): symbol, color and starting text; the text can be edited once placed. */
export type StampId = 'approved' | 'rejected' | 'warning' | 'info' | 'notice' | 'love' | 'confidential' | 'onhold';
export const STAMPS: Record<StampId, { label: string; symbol: StampSymbol; color: Color }> = {
  approved: { label: 'Approved', symbol: 'check', color: { r: 52, g: 199, b: 89, a: 255 } },
  rejected: { label: 'Rejected', symbol: 'cross', color: { r: 232, g: 48, b: 48, a: 255 } },
  warning: { label: 'Warning', symbol: 'exclamation', color: { r: 255, g: 149, b: 0, a: 255 } },
  info: { label: 'Info', symbol: 'info', color: { r: 10, g: 132, b: 255, a: 255 } },
  notice: { label: 'Notice', symbol: 'flag', color: { r: 175, g: 82, b: 222, a: 255 } },
  love: { label: 'Love', symbol: 'heart', color: { r: 240, g: 50, b: 110, a: 255 } },
  confidential: { label: 'Confidential', symbol: 'lock', color: { r: 28, g: 28, b: 30, a: 255 } },
  onhold: { label: 'On hold', symbol: 'pause', color: { r: 142, g: 142, b: 147, a: 255 } },
};

/** Maps a document point of the image before an edit to the image after it. */
export type PointMap = (p: Point) => Point;
/** Extras of one image edit step: image layers added in the same undo step (the pointer tool selects them) and whether a
 * pixel selection survives (edits of a region keep the picture's size). */
export interface ImageEditExtra { add?: Annotation[]; keepPixelSelection?: boolean }

export type ArrangeWhere = 'front' | 'back' | 'forward' | 'backward';

/**
 * What the annotation hook exposes to the chrome and the edit flows, in addition to the members ImageCanvas uses.
 * Implemented by useAnnotator (app/src/annotate); consumed by App.tsx, app/src/ui and app/src/edit.
 */
export interface AnnotatorApi {
  tool: ToolId;
  setTool(tool: ToolId): void;
  style: ToolStyle;
  /** With a selection, color / outline / size / draft also restyle it (one undo step). While a text is typed, the size goes to it alone. */
  setStyle(patch: Partial<ToolStyle>): void;
  /** Shift + wheel: moves the size `delta` steps (positive = bigger); with a selection, each selected element steps from its
   * own size, live. Steps within 600 ms merge into one undo step. */
  stepSize(delta: number): void;
  annotations: Annotation[];
  /** Changes the links of a PDF page: `fn` gets the list and returns it with link notes added, changed or removed, as one undoable step (the selection stays). */
  changeLinks(fn: (list: Annotation[]) => Annotation[]): void;
  canUndo: boolean;
  canRedo: boolean;
  undo(): void;
  redo(): void;
  /** Number the next placed step marker gets (after the last step, or the start chosen for a picture with none). */
  nextStep: number;
  /** Moves every step so that the next one gets `v` (with no step yet: the first placed gets `v`). One undo step. */
  setNextStep(v: number): void;
  /** Sets the number of step marker `id`; the others make room, and raising the last step moves them all. One undo step. */
  setStepNumber(id: string, v: number): void;
  /** Background of new texts (null: none). */
  textBackground: Color | null;
  /** Sets the background of new texts, of the text being typed and of the selected texts (one undo step). */
  setTextBackground(c: Color | null): void;
  /** Removes every annotation as one undoable step. */
  clear(): void;

  // ---- control mode (select tool)
  /** Selected annotation ids, in z-order (bottom first). */
  selectedIds: string[];
  /** Replaces the selection (unknown ids are ignored). Does not change the tool. */
  select(ids: string[]): void;
  /** Selects every annotation and switches to the select tool. */
  selectAll(): void;
  deleteSelected(): void;
  /** Copies the selection, offset by 2·w₀ document px, and selects the copies. One undo step. */
  duplicateSelected(): void;
  arrange(where: ArrangeWhere): void;
  /** Moves the selection by (dx, dy) document px. Consecutive nudges within 600 ms merge into one undo step. */
  nudge(dx: number, dy: number): void;
  /** Rotates the selection by `deg` (clockwise) around the selection center. One undo step. */
  rotateSelected(deg: number): void;
  /** Scales the selection by k around the selection center (sizes, not stroke widths). One undo step. */
  scaleSelected(k: number): void;
  /** Sets `rotation` of the selected elements back to 0. One undo step. */
  resetRotation(): void;
  /** Opens the inline editor on the selected text (when exactly one text is selected). */
  editSelectedText(): void;
  /** Removes the bend (`via`) of every selected arrow. One undo step. */
  straightenSelected(): void;
  /** Places an emoji or stamp centered at `at` (document px), selects it and switches to the select tool. One undo step. */
  place(item: PlaceItem, at: Point, size?: SizeId): void;
  /** The emoji or stamp the stamp tool places, or null. */
  stampItem: PlaceItem | null;
  /** Arms the stamp tool with `item`: each click on the image places it (Esc stops), like the step numbers. */
  armStamp(item: PlaceItem): void;
  /** Side in document px that an emoji placed with `size` (default: the tool size) would have; null without a document. */
  emojiPlacedSize(size?: SizeId): number | null;

  // ---- crop (session crop, used by export and copy)
  /** Applied crop in document px, or null. Passed to exportFlattened / copyFlattened. */
  crop: Rect | null;
  /** Crop being edited (crop tool), or null. */
  cropDraft: Rect | null;
  /** Sets the crop draft's size in document px. */
  setCropSize(width: number, height: number): void;
  /** Replaces the crop draft (document px). */
  setCropRect(r: Rect): void;
  /** Applies `r` as the crop, one undo step. */
  setCrop(r: Rect): void;
  applyCrop(): void;
  cancelCrop(): void;
  /** Replaces each selected element by fn(element), one undo step (label of a stamp, shape of an obscured area...). */
  updateSelected(fn: (a: Annotation) => Annotation): void;
  /** Replaces each annotation of `ids` (selected or not) by fn(element), one undo step; ids no longer there are skipped. */
  updateAnnotations(ids: readonly string[], fn: (a: Annotation) => Annotation): void;
  /** Color / border / size / fill of the first selected element (while a text is typed, `size` is its size); null without either. */
  selectionStyle: Partial<ToolStyle> | null;
  clearCrop(): void;
  /** Removes the applied crop (one undo step); an open crop box then covers the whole picture. */
  restoreCrop(): void;
  /** Aspect ratio the crop tool keeps while drawing and resizing; changing it refits an open crop draft. */
  cropRatio: CropRatio;
  setCropRatio(r: CropRatio): void;

  // ---- image edits (undoable together with annotations)
  /** Image of the current history step; null = the navigation document's own image. */
  image: ImageSummary | null;
  /**
   * One undo step: show `next` instead of the current image and map every annotation and the crop with `map`
   * (null = keep them unchanged). Annotations that end up entirely outside `next` are kept.
   */
  applyImageEdit(next: ImageSummary, map: PointMap | null, extra?: ImageEditExtra): void;
  /** The annotations are hidden (a view setting: export, copy and save keep them); presses cannot hit them. */
  annotationsHidden: boolean;
  setAnnotationsHidden(on: boolean): void;
  /** Pixel selection of the picture (document px, whole px; pointer tool), or null. */
  pixelSelection: Rect | null;
  /** Shape of the pixel selection: its rectangle, or the ellipse inscribed in it. */
  pixelShape: RegionShape;
  setPixelSelection(r: Rect | null, shape?: RegionShape): void;
  clearPixelSelection(): void;
  /** docIds of every image referenced by the undo history (current, past and future steps). */
  referencedDocIds(): number[];
  /**
   * Undoes the image edit that produced `docId`, only while it is still the latest step (the current step shows `docId`
   * and the step before it shows a different image). Returns false (and does nothing) otherwise.
   */
  undoImageEdit(docId: number): boolean;

  // ---- smart draw (annotate/smartDraw.ts)
  /** After an undo that brought a smart drawing back: the shapes it can become. Any other action clears it. */
  shapeSuggestion: ShapeSuggestion | null;
  /** Replaces the drawing of `shapeSuggestion` by one of its shapes. One undo step. */
  pickShape(shape: SmartShape): void;
  /** Clears `shapeSuggestion`; the free drawing stays. */
  dismissShapes(): void;

  // ---- measure tool (an overlay: never saved or exported, see annotate/ruler.ts)
  /** The measurement shown (being dragged, or kept after the pointer is released), or null. */
  ruler: Measurement | null;
  /** Physical px per logical px in use for the measured values (the tool's choice, or the picture's own). */
  rulerScale: number;
  /** Physical px per logical px the picture's file tells (1 when it tells nothing): what the automatic scale uses. */
  pictureScale: number;
  /** Arrow keys: moves the end point of a distance (`start`: its start point) or the point an item is searched from,
   * by (dx, dy) document px; with nothing measured yet, starts a distance at the center of the picture. */
  nudgeRuler(dx: number, dy: number, start?: boolean): void;
  /** Copies the measured size as text ("W × H", or the length alone); false when nothing is measured. */
  copyRuler(): boolean;
  /** Adds the measurement to the picture as dimension arrows (arrows and texts, one undo step); false when nothing is measured. */
  stampRuler(): boolean;

  /** True while an inline text editor, crop draft or transform drag is active (chrome must not steal keys). */
  isEditing: boolean;
}
