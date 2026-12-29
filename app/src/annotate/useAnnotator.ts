import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Annotation, Backdrop, Color, ImageSummary, PdfLine, Point, Rect, RegionShape } from '../lib/types';
import type { PdfLineHit } from '../viewer/pdfLine';
import type { ToolPointerCtx } from '../viewer/ImageCanvas';
import { fitsPicture, languagesOf } from '../languages/languages';
import { isLinkNote } from '../viewer/pdfLinks';
import { arrangeList } from './arrange';
import { arrowBends, bendCount, type BendCount } from './arrowPath';
import { bakeLines } from './bakeLine';
import { cropCursor, cropPressAt, drawWithRatio, nearestSnapRatio, ratioValue, refitToRatio, resizeWithRatio, snapCrop } from './cropRatio';
import { resizeRect, rotatePoint } from './geometry';
import {
  ARROW_WIDTH, defaultStrokeWidth, demoAnnotations, roundedCornerRadius, isRotatable, hitTest, hitTopmost, newId, normRect,
  straightenArrow, translateAnnotation, type HandleId,
} from './geometry';
import {
  EMPTY_HISTORY, historyCommit, historyDocIds, historyForget, historyPush, historyRedo, historySetBackdrop, historyShowLanguage, historySetCrop, historyUndo, historyUndoImageEdit, isRedoOf, type History,
} from './history';
import { measureText } from './measure';
import { nextStepNumber, normalizeSteps, setNextStep as shiftToNextStep, setStepNumber as renumberStep, MIN_STEP, MAX_STEP } from './steps';
import { fitEndInDoc, marqueeToPixels, pointInSelection, sameRect } from './pixelSelection';
import { clipRectToDoc, keepRedactionsInside } from './keepInside';
import { isMacPlatform } from '../lib/shortcuts';
import { t } from '../i18n';
import { markerCursor, toolCursor, toolGlyph } from '../ui/toolGlyphs';
import { isAdvanced, subscribeAdvanced } from '../ui/advancedMode';
import { sizeContext, sizeSubject } from '../ui/sizeGlyphs';
import { movingBox, pointTargets, snapMove, snapPoint, snapResize, snapScale, snapTargets, SNAP_TOLERANCE_PX, type SnapGuide, type SnapTarget } from './snap';
import { sameColor } from '../ui/color';
import { clampZoom, isMagnifier, setMagnifierZoom, withLook } from './magnifier';
import { pushSmartDrawing, suggestionAt, type ShapeSuggestion, type SmartScores } from './smartDraw';
import { boundsOf, smartAnnotation, type SmartShape } from './recognize';
import { dimForNew, joinDimLayer, setSpotlightDim } from './spotlight';
import { draftAnnotation, newDraftSeed } from './draft';
import { convertBoxShape, highlightAnnotation, magnifyAnnotation, resizeAnnotation, restyleAnnotation, spotlightAnnotation, stepAnnotationSize, styleOfAnnotation, toolStyleFromAnnotation } from './restyle';
import { canvasExtent } from './extent';
import {
  constrainAxis, formatLength, gridPoint, nudgeMeasurement, primaryValues, scaleInUse, searchBounds, sizeText, stampMeasurement, type Measurement,
} from './ruler';
import { probeItem } from './rulerPixels';
import type { Fetch } from './PixelatePreview';
import {
  applyHandleDrag, hitSelectionHandle, marqueeIds, scaleAnchor, scaleFactor, selectionCenter, selectionFrame, selectionHandles, snapBoxRatio, snapLineAngle, topCornerAt, type HandleDrag, type HandleKind,
} from './selection';
import { ADVANCED_TOOLS, DEFAULT_STYLE, SIZE_FACTORS, STAMPS, emojiBoxSize, borderFor, highlightInk, sizeVariant, stepSizeId, type AnnotatorApi, type ImageEditExtra, type ArrangeWhere, type CropRatio, type PlaceItem, type PointMap, type SizeId, type ToolId, type ToolStyle } from './toolState';
import { isAffineOn, mapAnnotation, mapRectBounds, rotateAnnotation, scaleAnnotation, withRotation } from './transform';

export type Tool = ToolId;
/** Same text background (none equals none). */
const sameBg = (a: Color | null | undefined, b: Color | null | undefined) => (!a && !b) || sameColor(a, b);
export const TOOLS: { id: ToolId; label: string; key: string }[] = [
  { id: 'select', label: 'Select', key: 'V' }, { id: 'arrow', label: 'Arrow', key: 'A' }, { id: 'text', label: 'Text', key: 'T' },
  { id: 'shape', label: 'Shape', key: 'R' }, { id: 'pen', label: 'Pen', key: 'P' }, { id: 'redact', label: 'Redact', key: 'B' },
  { id: 'crop', label: 'Crop', key: 'C' }, { id: 'measure', label: 'Measure', key: 'M' }, { id: 'marker', label: 'Step marker', key: 'N' },
];

export { historyDocIds, historyUndoImageEdit, historyPush, historyCommit, historySetCrop, historyUndo, historyRedo, EMPTY_HISTORY };
export type { History };
export { recolorAnnotation, resizeAnnotation, restyleAnnotation } from './restyle';

export interface TextEditorState {
  key: number; id: string | null; at: Point; content: string; size: number; color: Color; outline: Color; rotation: number;
  /** Background of the text (null or absent: none). */
  background?: Color | null;
  /** Editing a line of the PDF page's own text in place: the original is covered with its paper, the page's font is used. */
  line?: PdfLine;
  /** Where the caret goes (characters from the start); default the end. */
  caret?: number;
  /** The characters selected as the editor opens (start, end), instead of a bare caret. */
  select?: [number, number];
}

/**
 * What the Measure tool last did, for the readout and assistive technology: something was measured (the values are
 * read from the measurement), nothing was found at `at`, the size `text` was copied, the measurement was stamped.
 * `key` changes with every event.
 */
export interface RulerNote { key: number; kind: 'measured' | 'none' | 'copied' | 'stamped'; text?: string; at?: Point }

const canResizeEditor = (ed: TextEditorState) => !ed.line || ed.id !== null;
/** The text being typed as an annotation, for the size functions of restyle.ts. */
const editorText = (ed: TextEditorState): Annotation =>
  ({ kind: 'text', id: ed.id ?? '', position: ed.at, content: ed.content, color: ed.color, size: ed.size, background: null });

/** One state of the history: the annotations, the crop and the edited image (null: the file's own picture). */
export interface HistoryState { list: Annotation[]; crop: Rect | null; image: ImageSummary | null; backdrop?: Backdrop | null }
/** Asked before a change that would drop `dropped` later steps: go on, put things back, or fork (the new state goes
 * elsewhere and this history is left as it was). */
export type FutureGuard = (q: { dropped: number; proceed(): void; cancel(): void; fork(): HistoryState }) => void;

/** Text found in the picture (PDF text or recognized text), handled in control mode (no tool): presses on it select
 * or edit text instead of drawing a selection marquee. */
export interface TextLayerHooks {
  /** True when `p` (document px) is on text (or on a link). */
  hit(p: Point): boolean;
  /** The pointer over `p` when it is not the text one (a hand over a link), else null. */
  cursor?(p: Point): string | null;
  down(p: Point): void;
  move(p: Point): void;
  /** `click`: the pointer did not travel (a click, not a drag). */
  up(p: Point, click: boolean): void;
  cancel(): void;
  /** A press in control mode that did not land on text (the text selection should go). */
  miss(): void;
}

type Selected = Annotation[];
type Drag =
  | { t: 'draw'; start: Point }
  | { t: 'text'; at: Point; id: string | null }
  | { t: 'marker'; at: Point }
  | { t: 'stamp'; at: Point }
  | { t: 'move'; start: Point; base: Annotation[]; ids: string[]; dup: boolean; copies: Annotation[] | null; moved: boolean; snap?: SnapBasis }
  | { t: 'handle'; kind: HandleKind; d: HandleDrag; ids: string[]; base: Annotation[]; moved: boolean; snap?: SnapBasis }
  | { t: 'marquee'; start: Point; additive: boolean; baseSel: string[]; /** ⌥ held at the start: always a pixel selection */ pixel: boolean }
  /** A press inside the pixel selection: a drag past the slop lifts those pixels into an image layer and moves it. */
  | { t: 'lift'; start: Point; rect: Rect; shape: RegionShape; last: Point; lifting: boolean; released: boolean }
  | { t: 'cropNew'; start: Point; prev: Rect | null }
  | { t: 'cropMove'; last: Point }
  | { t: 'cropResize'; handle: HandleId; base: Rect }
  | { t: 'textSel'; start: Point; moved: boolean }
  /** Measure tool: a drag measures a distance from `start`, a press released in place searches the item under it. */
  /** `from`: the start of the distance, `start` snapped to the elements (`targets`). */
  | { t: 'measure'; start: Point; from: Point; targets: SnapTarget[]; moved: boolean };
/** New elements are drawn in the Draft style: its button is there in advanced mode only, so simple mode draws clean ones. */
const drawsDraft = (s: ToolStyle) => s.draft && isAdvanced();

/** What a drag snaps to (advanced mode), worked out once when it starts moving: the elements that stay and the center
 * lines of the picture, and the box around the moving elements. */
interface SnapBasis { targets: SnapTarget[]; box: Rect | null }
interface Gesture { base: Annotation[]; ids: ReadonlySet<string>; center: Point; moved: boolean }

const NUDGE_MERGE_MS = 600;
/** Arrow keys on a measurement: the values are announced once the keys rest this long. */
const RULER_ANNOUNCE_MS = 500;
const IS_MAC = isMacPlatform();
const MOVE_SLOP_PX = 3;
/** A smart drawing smaller than this on screen is a dot or a tick, not a shape. */
const SMART_MIN_PX = 10;
const isField = (t: EventTarget | null) =>
  t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Drawing tools whose press on an existing element moves it instead of drawing (text edits, crop and step markers keep their own clicks). */
const GRAB_TOOLS = new Set<ToolId>(['arrow', 'shape', 'pen', 'redact', 'marker', 'stamp']);
/** Reach of the crop box's handles, in screen px (presses and the hover pointer use the same). */
const CROP_HANDLE_PX = 8;

export function useAnnotator(navDoc: ImageSummary | null) {
  const [h, setH] = useState<History>(EMPTY_HISTORY);
  const [tool, setToolState] = useState<ToolId>('arrow');
  const [style, setStyleState] = useState<ToolStyle>(DEFAULT_STYLE);
  const [stampItem, setStampItem] = useState<PlaceItem | null>(null);
  const [textBackground, setTextBg] = useState<Color | null>(null);
  const textBgR = useRef(textBackground); textBgR.current = textBackground;
  /** Number of the first marker placed on a picture that has none (set from the "Next" field; back to 1 on another picture). */
  const [stepStart, setStepStartState] = useState(MIN_STEP);
  const stepStartR = useRef(stepStart); stepStartR.current = stepStart;
  /** The highest number of a step that `forget` took out (0: none): the next steps go on after it. */
  const [stepFaded, setStepFadedState] = useState(0);
  const stepFadedR = useRef(0);
  const setStepFaded = (n: number) => { stepFadedR.current = n; setStepFadedState(n); };
  const stampR = useRef(stampItem); stampR.current = stampItem;
  const [cropRatio, setCropRatioState] = useState<CropRatio>({ id: 'free', portrait: false });
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [cropDraft, setCropDraft] = useState<Rect | null>(null);
  /** Text of the picture, set by the app (null: none). */
  const textLayerR = useRef<TextLayerHooks | null>(null);
  const [editor, setEditor] = useState<TextEditorState | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  /** Shape of the marquee being dragged: an ellipse while ⌘ (Ctrl) is held (an elliptical pixel selection). */
  const [marqueeShape, setMarqueeShape] = useState<RegionShape>('rect');
  const [transforming, setTransforming] = useState(false);
  /** Guide lines of the edges and centers a drag snapped to (advanced mode); empty when nothing lined up. */
  const [snapGuides, setSnapGuidesState] = useState<SnapGuide[]>([]);
  const setSnapGuides = (g: SnapGuide[]) => setSnapGuidesState((cur) => (cur.length === 0 && g.length === 0 ? cur : g));
  /** Pixel selection of the picture (document px, whole px), or null (docs/layers-selection.md §5). */
  const [pixelSelection, setPixelState] = useState<Rect | null>(null);
  const pixelR = useRef<Rect | null>(null);
  /** Shape of the pixel selection: its rectangle, or the ellipse inscribed in it. */
  const [pixelShape, setPixelShapeState] = useState<RegionShape>('rect');
  const pixelShapeR = useRef<RegionShape>('rect');
  /** Pointer tool (advanced mode): the annotations are hidden to work on the picture alone. A view setting only: export,
   * copy and save still include them. Picking a drawing tool or adding an annotation shows them again. */
  const [annotationsHidden, setHiddenState] = useState(false);
  const hiddenR = useRef(false);
  /** What presses can hit: nothing while the annotations are hidden. */
  const hitList = (): Annotation[] => (hiddenR.current ? [] : hR.current.list);
  /** False where the picture has no pixels to select (PDF pages, animations, grids). */
  const pixelAllowedR = useRef(true);
  /** Lifts a region into an image layer (set by the app); resolves true once the layer is inserted and selected. */
  const pixelLiftR = useRef<((r: Rect, shape: RegionShape) => Promise<boolean>) | null>(null);
  /** Measure tool: the measurement shown (document px), or null. An overlay of the tool, not part of the document. */
  const [ruler, setRulerState] = useState<Measurement | null>(null);
  const rulerR = useRef<Measurement | null>(null);
  const setRuler = (m: Measurement | null) => { rulerR.current = m; setRulerState(m); };
  /** Measure tool: the item under the pointer while ⌥ is held (a preview; a click keeps it). */
  const [rulerHover, setRulerHoverState] = useState<Measurement | null>(null);
  const rulerHoverR = useRef<Measurement | null>(null);
  const setRulerHover = (m: Measurement | null) => {
    const cur = rulerHoverR.current;
    // the same item again (the pointer moved inside it): nothing to draw anew
    if (m?.kind === 'item' && cur?.kind === 'item' && sameRect(m.rect, cur.rect)) return;
    if (!m && !cur) return;
    rulerHoverR.current = m; setRulerHoverState(m);
  };
  /** Measure tool: a distance is being dragged (the readout must not take the pointer). */
  const [rulerBusy, setRulerBusy] = useState(false);
  const [rulerNote, setRulerNote] = useState<RulerNote | null>(null);
  const rulerNoteKey = useRef(0);
  const noteRuler = (kind: RulerNote['kind'], extra?: Pick<RulerNote, 'text' | 'at'>) => setRulerNote({ key: ++rulerNoteKey.current, kind, ...extra });
  const rulerNoteTimer = useRef<number | undefined>(undefined);
  /** Physical px per logical px the picture's file tells (set by the app; 1 when it tells nothing). */
  const [pictureScale, setPictureScaleState] = useState(1);
  const pictureScaleR = useRef(1);
  /** Reads the picture's tiles (set by the app): what the Measure tool searches edges in. */
  const tileFetchR = useRef<Fetch | null>(null);
  /** The newest edge search: an older one that finishes later is dropped. */
  const probeSeq = useRef(0);
  /** Smart draw: the shapes offered after an undo brought the free drawing back, or null. */
  const [shapeSuggestion, setSuggestionState] = useState<ShapeSuggestion | null>(null);
  const suggestionR = useRef<ShapeSuggestion | null>(null);
  const setSuggestion = (v: ShapeSuggestion | null) => { if (v !== suggestionR.current) { suggestionR.current = v; setSuggestionState(v); } };
  const smartScores = useRef<SmartScores>(new WeakMap());
  /** Where the pointer last moved during a drag, so a modifier pressed or released mid-drag updates it at once. */
  const lastMoveR = useRef<{ p: Point; ctx: ToolPointerCtx } | null>(null);

  /** The picture the document is made of: the file, or the result of its image edits. */
  const mainDoc = h.image ?? navDoc;
  /** The base picture of the language shown, open in the engine (App opens it), and the data it was opened from. */
  const [languageDoc, setLanguageDoc] = useState<{ src: string; doc: ImageSummary } | null>(null);
  const languages = useMemo(() => languagesOf(h.list), [h.list]);
  const languagePicture = languages?.shown ? languages.pictures?.[languages.shown] ?? null : null;
  const displayDoc = languagePicture && mainDoc && languageDoc?.src === languagePicture.src && fitsPicture(languagePicture, mainDoc) ? languageDoc.doc : mainDoc;
  const hR = useRef(h); hR.current = h;
  const toolR = useRef(tool); toolR.current = tool;
  const styleR = useRef(style); styleR.current = style;
  const docR = useRef(displayDoc); docR.current = displayDoc;
  const selR = useRef(selectedIds); selR.current = selectedIds;
  const cropDraftR = useRef(cropDraft); cropDraftR.current = cropDraft;
  const editorR = useRef(editor); editorR.current = editor;
  const cropRatioR = useRef(cropRatio); cropRatioR.current = cropRatio;
  const drag = useRef<Drag | null>(null);
  const gesture = useRef<Gesture | null>(null);
  /** The path of the pointer since the press (pen and arrow). */
  const pen = useRef<Point[]>([]);
  /** Bends of the arrow in the preview: it keeps its shape until the path is clearly another one. */
  const bendsR = useRef<BendCount>(0);
  const pending = useRef<TextEditorState | null>(null);
  const editorKey = useRef(0);
  const viewScale = useRef(1);
  const nudgeAt = useRef<{ t: number; list: Annotation[] } | null>(null);
  const sizeStepAt = useRef<{ t: number; list: Annotation[] } | null>(null);
  const sliderAt = useRef<{ t: number; list: Annotation[] } | null>(null);

  /** Applies a history change at once (refs stay current within one event) and schedules the render. */
  /** Asked before a change that would drop the steps after this one (the user went back in the history). */
  const guardR = useRef<FutureGuard | null>(null);
  /** Set while moving through the history (undo, redo, jumps): those never drop steps. */
  const steppingR = useRef(false);
  /** Set when the current step was reached from the action history (a jump): only then does a change ask first.
   *  Undo / redo (⌘Z, ⇧⌘Z) clear it, so editing after an undo silently drops the undone steps, as everywhere else. */
  const jumpedR = useRef(false);
  /** `undone`: what a refused change goes back to, when it is not the step before the new one (a change of two steps). */
  const commit = useCallback((fn: (s: History) => History, undone?: History) => {
    const cur = hR.current;
    const n = fn(cur);
    if (n === cur) return;
    setSuggestion(null);
    const redo = isRedoOf(cur, n);
    if (guardR.current && jumpedR.current && !steppingR.current && cur.future.length > 0 && n.future.length === 0 && !redo) {
      const before: History = undone ?? { ...cur, list: n.past[n.past.length - 1] ?? cur.list, crop: n.pastCrop[n.pastCrop.length - 1] ?? null, image: n.pastImage[n.pastImage.length - 1] ?? null, backdrop: n.pastBackdrop[n.pastBackdrop.length - 1] ?? null };
      guardR.current({
        dropped: cur.future.length,
        proceed: () => { hR.current = n; setH(n); },
        cancel: () => { hR.current = before; setH(before); },
        fork: () => { hR.current = before; setH(before); return { list: n.list, crop: n.crop, image: n.image, backdrop: n.backdrop }; },
      });
      return;
    }
    hR.current = n; setH(n);
  }, []);
  // step numbers stay consecutive after every change (annotate/steps.ts); undo and redo restore lists that already are
  const push = useCallback((fn: (l: Annotation[]) => Annotation[]) => commit((s) => historyPush(s, normalizeSteps(s.list, fn(s.list), stepFadedR.current))), [commit]);
  /** Live change during a drag; `base`: the list before the drag, for a drag that adds copies (their step numbers follow the others). */
  const setLive = useCallback((list: Annotation[], base?: Annotation[]) => commit((s) => ({ ...s, list: base ? normalizeSteps(base, list, stepFadedR.current) : list })), [commit]);

  const setPixelSelection = useCallback((r: Rect | null, shape: RegionShape = 'rect') => {
    const n = r && pixelAllowedR.current ? r : null;
    const sh: RegionShape = n ? shape : 'rect';
    if (sameRect(n, pixelR.current) && sh === pixelShapeR.current) return;
    pixelR.current = n; setPixelState(n);
    pixelShapeR.current = sh; setPixelShapeState(sh);
  }, []);
  const clearPixelSelection = useCallback(() => setPixelSelection(null), [setPixelSelection]);
  const setPixelAllowed = useCallback((on: boolean) => { pixelAllowedR.current = on; if (!on) setPixelSelection(null); }, [setPixelSelection]);
  const setPixelLift = useCallback((fn: ((r: Rect, shape: RegionShape) => Promise<boolean>) | null) => { pixelLiftR.current = fn; }, []);

  const setSel = useCallback((ids: string[]) => {
    const order = new Map(hR.current.list.map((a, i) => [a.id, i]));
    const next = ids.filter((id, i) => order.has(id) && ids.indexOf(id) === i).sort((a, b) => order.get(a)! - order.get(b)!);
    if (next.length && pixelR.current) setPixelSelection(null); // an annotation takes over from the pixels
    if (sameIds(next, selR.current)) return;
    selR.current = next; setSelectedIds(next);
  }, [setPixelSelection]);
  const selected = (): Selected => { const ids = new Set(selR.current); return hR.current.list.filter((a) => ids.has(a.id)); };

  const baseWidth = () => { const d = docR.current; return d ? defaultStrokeWidth(d.width, d.height) : 2; };
  const wOf = (s: ToolStyle) => baseWidth() * SIZE_FACTORS[s.size];

  /** Straight lines, arrows and the highlighter: ⇧ snaps the drawn end to 0°, 30°, 45°, 60°, 90°… from the start. */
  /** ⇧ while drawing: rectangles and ellipses snap to 1:1, 4:3, 3:2, 16:9, 2:1 (either way). */
  /** Masking tools: ⇧ snaps the same ratios, and the snapped box shrinks evenly to stay on the picture. */
  /** ⇧ with the highlighter (a straight stroke) or smart draw (a straight arrow): from the start, at a snapped angle, in place of the free line. */
  const straightPen = (shift: boolean) => shift && toolR.current === 'pen' && styleR.current.pen !== 'pen';
  const drawEnd = (a: Point, b: Point, shift: boolean): Point => {
    if (!shift) return b;
    if (toolR.current === 'arrow' || straightPen(shift)) return snapLineAngle(a, b);
    if (toolR.current === 'redact') {
      const d = docR.current, a2 = d ? fitEndInDoc(a, a, d, false) : a, e = snapBoxRatio(a2, b);
      return d ? fitEndInDoc(a2, e, d, true) : e;
    }
    if (toolR.current !== 'shape') return b;
    return styleR.current.shape === 'line' ? snapLineAngle(a, b) : snapBoxRatio(a, b);
  };
  /** Bends of the arrow being drawn, from the path of the pointer; none with ⇧ (`straight`). */
  const drawnBends = (straight: boolean) => {
    if (straight) return {};
    const bends = arrowBends(pen.current, viewScale.current, bendsR.current);
    bendsR.current = bendCount(bends);
    return bends;
  };
  /** ⇧ held: a straight arrow, or a straight stroke of the highlighter or of smart draw. */
  const straightDraw = (shift: boolean) => shift && (toolR.current === 'arrow' || straightPen(shift));
  /** Seed of the draft shape being drawn: one for the whole drag, so its wobble does not change on every move. */
  const drawSeed = useRef(0);
  const build = (a: Point, b: Point, straight = false): Annotation | null => {
    const s = styleR.current, w = wOf(s), id = newId(), outline = borderFor(s.color, s.outline), draft = drawsDraft(s) ? { draft: drawSeed.current } : {};
    const arrow = (): Annotation => ({ kind: 'arrow', id, start: a, end: b, ...drawnBends(straight), stroke: { color: s.color, width: ARROW_WIDTH * w }, outline, ...draft });
    switch (toolR.current) {
      case 'arrow': return arrow();
      case 'shape': {
        if (s.shape === 'line') return { kind: 'arrow', id, start: a, end: b, stroke: { color: s.color, width: w }, outline, head: false, ...draft };
        const bounds = normRect(a, b), stroke = { color: s.color, width: w }, fill = s.shapeFill ? { ...s.color, a: s.color.a && 255 } : null;
        const marked = (a: Annotation) => highlightAnnotation(a, s.shapeHighlight, w);
        // one dim layer for the picture: a new spotlight takes the strength of the ones already there
        const lit = s.shapeSpotlight ? { spotlight: dimForNew(hR.current.list, s.spotlightDim) } : {};
        // the live drawing overlay has no pixels under it to enlarge
        const lens = s.shapeMagnifier && docR.current?.format !== 'live' ? { magnify: clampZoom(s.magnifierZoom), ...(s.magnifierGlass ? { glass: true } : {}), ...(s.magnifierShadow ? { castShadow: true } : {}) } : {};
        if (s.shape === 'ellipse') return marked({ kind: 'ellipse', id, bounds, stroke, fill, outline, ...lit, ...lens, ...draft });
        if (s.shape === 'triangle') return marked({ kind: 'triangle', id, bounds, stroke, fill, outline, ...lit, ...draft });
        return marked({ kind: 'rect', id, bounds, stroke, fill, cornerRadius: s.shape === 'roundRect' ? roundedCornerRadius(bounds.width, bounds.height, w) : 0, outline, ...lit, ...lens, ...draft });
      }
      case 'pen':
        if (s.pen === 'smart' && straight) return arrow();
        return s.pen === 'highlighter'
          ? { kind: 'pen', id, points: straight ? [a, b] : [...pen.current], stroke: { color: highlightInk(s.color), width: 6 * w }, highlighter: true }
          : { kind: 'pen', id, points: [...pen.current], stroke: { color: s.color, width: w }, highlighter: false, outline, ...draft };
      // masking tools stay on the picture: what is drawn past its edges is cut off (and never grows the canvas)
      case 'redact': {
        const bounds = docR.current ? clipRectToDoc(normRect(a, b), docR.current) : normRect(a, b);
        // the live drawing overlay has no pixels under it to blur: it covers with a solid box
        if (docR.current?.format === 'live') return { kind: 'redaction', id, bounds, method: 'solid' };
        return { kind: 'redaction', id, bounds, method: s.redact.startsWith('erase') ? 'erase' : 'pixelate', shape: s.redact === 'round' || s.redact === 'eraseRound' ? 'ellipse' : 'rect' };
      }
      default: return null;
    }
  };

  const openEditor = (ed: Omit<TextEditorState, 'key'>) => {
    const next = { ...ed, key: ++editorKey.current };
    if (editorR.current) { pending.current = next; return; }
    setEditor(next);
  };
  /** Changes the size of the text being typed (`fn`: as for an annotation); saved with the text, in the same undo step.
   * False when none is open, or when it is a line of the page's own text not edited yet: that one keeps the page's size. */
  const resizeEditor = (fn: (a: Annotation) => Annotation): boolean => {
    const ed = editorR.current;
    if (!ed || !canResizeEditor(ed)) return false;
    const a = fn(editorText(ed));
    if (a.kind === 'text' && a.size !== ed.size) { const n = { ...ed, size: a.size }; editorR.current = n; setEditor(n); }
    return true;
  };
  const closeEditor = () => { const n = pending.current; pending.current = null; setEditor(n); };
  const editExisting = (a: Extract<Annotation, { kind: 'text' }>) =>
    openEditor({ id: a.id, at: a.position, content: a.content, size: a.size, color: a.color, outline: a.outline ?? DEFAULT_STYLE.outline, rotation: a.rotation ?? 0, line: a.line, background: a.background });

  const clampToDoc = (p: Point): Point => {
    const d = docR.current; if (!d) return p;
    return { x: Math.min(Math.max(p.x, 0), d.width), y: Math.min(Math.max(p.y, 0), d.height) };
  };

  // ---- measure tool (annotate/ruler.ts)
  /** The exported area (the crop, else the picture grown by what is drawn past its edges): measured points stay inside it. */
  const exportArea = (): Rect | null => {
    const d = docR.current;
    return d ? canvasExtent(d.width, d.height, hR.current.list, hR.current.crop, measureText) : null;
  };
  const clearRuler = () => {
    probeSeq.current++; window.clearTimeout(rulerNoteTimer.current);
    setRuler(null); setRulerHover(null); setRulerBusy(false); setRulerNote(null);
  };
  /** Searches the item under `p` in the picture's pixels; `done` gets its box (null: nothing to search there) unless a newer search started. */
  const probeRuler = (p: Point, done: (rect: Rect | null) => void, tolerance = styleR.current.measureTolerance) => {
    const d = docR.current, fetch = tileFetchR.current, seq = ++probeSeq.current;
    if (!d || !fetch || !pixelAllowedR.current || d.format === 'live') { done(null); return; }
    const r = probeItem(fetch, d, p, tolerance, searchBounds(d.width, d.height, hR.current.crop));
    if (r instanceof Promise) void r.then((rect) => { if (seq === probeSeq.current && toolR.current === 'measure' && docR.current === d) done(rect); });
    else done(r);
  };
  const pixelOf = (p: Point): Point => ({ x: Math.floor(p.x), y: Math.floor(p.y) });
  /**
   * The distance of a drag to `p` (⇧: kept horizontal or vertical), on the pixel grid. Its end snaps to the elements and
   * the picture's center lines, with guides, as a dragged element does; with ⇧ only along the line.
   */
  const dragRuler = (dg: Extract<Drag, { t: 'measure' }>, p: Point, ctx?: ToolPointerCtx): SnapGuide[] => {
    const area = exportArea(); if (!area) { setRuler(null); return []; }
    const a = gridPoint(dg.from, area), end = ctx?.shift ? constrainAxis(a, p) : p;
    const only = !ctx?.shift ? undefined : end.y === a.y ? 'x' : 'y';
    const s = snapping(ctx) ? snapPoint(end, dg.targets, SNAP_TOLERANCE_PX / viewScale.current, only) : { p: end, guides: [] };
    const b = gridPoint(s.p, area);
    setRuler({ kind: 'distance', a, b });
    return s.guides.filter((g) => Math.abs(g.at - b[g.axis]) <= 0.5 + 1e-6); // not a line outside the exported area
  };
  const rulerScaleNow = () => scaleInUse(styleR.current.measureScale, pictureScaleR.current);

  const startHandleDrag = (hd: { kind: HandleKind; at: Point }, ctx: ToolPointerCtx) => {
    const sel = selected();
    const d: HandleDrag = {
      base: hR.current.list, ids: new Set(selR.current), frame: selectionFrame(sel, measureText),
      center: selectionCenter(sel, measureText), start: hd.at, shift: ctx.shift, alt: ctx.alt,
    };
    drag.current = { t: 'handle', kind: hd.kind, d, ids: [...selR.current], base: d.base, moved: false };
  };

  const downSelect = (p0: Point, ctx: ToolPointerCtx) => {
    const list = hitList(), scale = ctx.scale;
    // ⌘ (Ctrl) held at the press: an elliptical pixel selection, wherever it starts (annotations included)
    if (ctx.mod && pixelAllowedR.current) {
      textLayerR.current?.miss();
      drag.current = { t: 'marquee', start: p0, additive: false, baseSel: [], pixel: true };
      setPixelSelection(null); setSel([]);
      return;
    }
    const hd = hitSelectionHandle(selectionHandles(selected(), scale, measureText), p0, scale);
    if (hd) { startHandleDrag(hd, ctx); return; }
    const hit = hitTopmost(list, p0, 6 / scale, measureText);
    if (hit) {
      textLayerR.current?.miss();
      if (ctx.shift) {
        if (selR.current.includes(hit.id)) { setSel(selR.current.filter((id) => id !== hit.id)); return; }
        setSel([...selR.current, hit.id]);
      } else if (!selR.current.includes(hit.id)) setSel([hit.id]);
      drag.current = { t: 'move', start: p0, base: list, ids: [...selR.current], dup: ctx.alt, copies: null, moved: false };
      return;
    }
    // a press inside the pixel selection lifts those pixels when it drags (⌥ starts a new selection instead)
    if (!ctx.alt && !ctx.shift && !ctx.mod && pointInSelection(pixelR.current, pixelShapeR.current, p0)) {
      textLayerR.current?.miss();
      drag.current = { t: 'lift', start: p0, rect: pixelR.current!, shape: pixelShapeR.current, last: p0, lifting: false, released: false };
      return;
    }
    const tl = textLayerR.current;
    if (!ctx.shift && tl?.hit(p0)) {
      setSel([]);
      drag.current = { t: 'textSel', start: p0, moved: false };
      tl.down(p0);
      return;
    }
    tl?.miss();
    drag.current = { t: 'marquee', start: p0, additive: ctx.shift, baseSel: selR.current, pixel: ctx.alt && pixelAllowedR.current };
    setPixelSelection(null);
    if (!ctx.shift) setSel([]);
  };

  const downText = (p0: Point, tol: number) => {
    const list = hR.current.list;
    let hit: Extract<Annotation, { kind: 'text' }> | null = null;
    for (let i = list.length - 1; i >= 0 && !hit; i--) { const a = list[i]; if (a.kind === 'text' && hitTest(a, p0, tol, measureText)) hit = a; }
    drag.current = { t: 'text', at: p0, id: hit?.id ?? null };
  };

  const downCrop = (p0: Point, htol: number) => {
    const p = clampToDoc(p0), cd = cropDraftR.current, d = docR.current;
    // a press outside the picture starts the box at its edge (or corner)
    const press = d ? cropPressAt(cd, p0, d, htol) : { t: 'new' as const };
    if (press.t === 'resize' && cd) { drag.current = { t: 'cropResize', handle: press.handle, base: cd }; return; }
    if (press.t === 'move') { drag.current = { t: 'cropMove', last: p }; return; }
    drag.current = { t: 'cropNew', start: p, prev: cd };
    setCropDraft({ x: p.x, y: p.y, width: 0, height: 0 });
  };

  const placeMarker = (p: Point) => {
    const s = styleR.current, radius = 5 * wOf(s), id = newId(), draft = drawsDraft(s) ? { draft: newDraftSeed() } : {};
    push((l) => {
      const number = nextStepNumber(l, stepStartR.current, stepFadedR.current);
      return [...l, { kind: 'marker', id, position: p, number, color: s.color, radius, outline: borderFor(s.color, s.outline), ...draft }];
    });
  };

  const down = useCallback((p0: Point, ctx: ToolPointerCtx) => {
    if (!docR.current) return;
    setSuggestion(null);
    viewScale.current = ctx.scale;
    const t = toolR.current;
    if (t !== 'text' && editorR.current) return; // the blur is committing it
    if (t === 'select') { downSelect(p0, ctx); return; }
    // Drawing tools: the selection's handles (resize, rotate, bend, top corner) and its elements stay grabbable without leaving the tool.
    if (GRAB_TOOLS.has(t)) {
      const hd = hitSelectionHandle(selectionHandles(selected(), ctx.scale, measureText), p0, ctx.scale);
      if (hd) { startHandleDrag(hd, ctx); return; }
      const hit = hitTopmost(hR.current.list, p0, 4 / ctx.scale, measureText);
      if (hit) {
        if (!selR.current.includes(hit.id) || ctx.shift) setSel([hit.id]);
        drag.current = { t: 'move', start: p0, base: hR.current.list, ids: selR.current.includes(hit.id) && !ctx.shift ? [...selR.current] : [hit.id], dup: ctx.alt, copies: null, moved: false };
        return;
      }
    }
    setSel([]);
    switch (t) {
      case 'marker': drag.current = { t: 'marker', at: p0 }; break; // placed on pointer up: a pinch must not drop a marker
      case 'stamp': drag.current = { t: 'stamp', at: p0 }; break;
      case 'text': downText(p0, 6 / ctx.scale); break;
      case 'crop': downCrop(p0, CROP_HANDLE_PX / ctx.scale); break;
      case 'measure': {
        const targets = pointTargets(hitList(), measureText, visiblePicture());
        const from = snapping(ctx) ? snapPoint(p0, targets, SNAP_TOLERANCE_PX / ctx.scale).p : p0;
        drag.current = { t: 'measure', start: p0, from, targets, moved: false }; setRulerHover(null); break;
      }
      default:
        drag.current = { t: 'draw', start: p0 }; pen.current = [p0]; bendsR.current = 0; drawSeed.current = newDraftSeed();
        setDraft(build(p0, p0));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Snapping is on: advanced mode, and ⌘ (Ctrl) not held. */
  const snapping = (ctx?: ToolPointerCtx) => isAdvanced() && !ctx?.mod;
  /** The visible picture: the applied crop, or the whole document. */
  const visiblePicture = (): Rect | null => { const d = docR.current; return hR.current.crop ?? (d ? { x: 0, y: 0, width: d.width, height: d.height } : null); };
  const snapBasis = (list: Annotation[], moving: ReadonlySet<string>): SnapBasis =>
    ({ targets: snapTargets(list, moving, measureText, visiblePicture()), box: movingBox(list, moving, measureText) });

  const moveSelection = (dg: Extract<Drag, { t: 'move' }>, p0: Point, ctx?: ToolPointerCtx) => {
    let dx = p0.x - dg.start.x, dy = p0.y - dg.start.y;
    if (!dg.moved) {
      if (Math.hypot(dx, dy) * viewScale.current < MOVE_SLOP_PX) return;
      dg.moved = true; setTransforming(true);
      if (dg.dup) {
        const ids = new Set(dg.ids);
        dg.copies = dg.base.filter((a) => ids.has(a.id)).map((a) => ({ ...a, id: newId() }));
        setLive([...dg.base, ...dg.copies], dg.base);
        setSel(dg.copies.map((c) => c.id));
      }
    }
    const moving = new Set(dg.copies ? dg.copies.map((c) => c.id) : dg.ids);
    const list = dg.copies ? [...dg.base, ...dg.copies] : dg.base;
    if (snapping(ctx)) {
      const sb = dg.snap ??= snapBasis(list, moving);
      if (sb.box) { const r = snapMove(sb.box, dx, dy, sb.targets, SNAP_TOLERANCE_PX / viewScale.current); dx = r.dx; dy = r.dy; setSnapGuides(r.guides); }
    } else setSnapGuides([]);
    setLive(keepRedactionsInside(list.map((a) => (moving.has(a.id) ? translateAnnotation(a, dx, dy) : a)), docR.current, 'move', moving), dg.copies ? dg.base : undefined);
  };

  /**
   * The marquee for a drag to `p0`: ⇧ snaps it to 1:1, 4:3, 3:2, 16:9, 2:1 (either way), ⌘ (Ctrl) makes it an ellipse (an
   * elliptical pixel selection; ⇧⌘: a circle or a snapped ellipse). A pixel selection is kept inside the picture.
   */
  const marqueeGeom = (dg: Extract<Drag, { t: 'marquee' }>, p0: Point, ctx?: ToolPointerCtx): { r: Rect; ellipse: boolean; pixel: boolean } => {
    const d = docR.current;
    const ellipse = !!ctx?.mod && pixelAllowedR.current;
    const pixel = dg.pixel || ellipse;
    const canPixel = pixel || !dg.additive || dg.baseSel.length === 0;
    const snap = !!ctx?.shift && canPixel && pixelAllowedR.current;
    let start = dg.start, end = p0;
    if (d && (pixel || snap)) start = fitEndInDoc(start, start, d, false);
    if (snap) end = snapBoxRatio(start, p0);
    if (d && (pixel || snap)) end = fitEndInDoc(start, end, d, snap);
    return { r: normRect(start, end), ellipse, pixel };
  };

  /** The pointer of a resize or scale drag, moved so the dragged edges line up with similar elements (advanced mode). */
  const snapHandle = (dg: Extract<Drag, { t: 'handle' }>, p: Point, shift: boolean, ctx?: ToolPointerCtx): Point => {
    const kind = dg.kind, f = dg.d.frame;
    if (kind.k === 'top' && f && !ctx?.mod) {
      // in every mode, the top corner of a triangle snaps over the middle and the ends of its base; the others only in advanced mode
      const others = snapping(ctx) && !f.rotation ? (dg.snap ??= snapBasis(dg.base, dg.d.ids)).targets : [];
      const local = rotatePoint(topCornerAt(f, p, shift), f.pivot, -f.rotation);
      const r = snapPoint(local, [{ box: f.box, only: 'x' }, ...others], SNAP_TOLERANCE_PX / viewScale.current, shift ? 'x' : undefined);
      setSnapGuides(f.rotation ? [] : r.guides);
      return rotatePoint(r.p, f.pivot, f.rotation);
    }
    // a corner dragged with ⇧ keeps the proportions: snapping one edge would pull the other off
    const free = kind.k === 'scale' || (kind.k === 'resize' && !(shift && kind.h.length === 2));
    if (!snapping(ctx) || !free || !f || f.rotation) { setSnapGuides([]); return p; }
    const sb = dg.snap ??= snapBasis(dg.base, dg.d.ids), tol = SNAP_TOLERANCE_PX / viewScale.current;
    if (kind.k === 'resize') { const r = snapResize(f.box, kind.h, p, sb.targets, tol); setSnapGuides(r.guides); return r.p; }
    if (kind.k !== 'scale' || !sb.box) { setSnapGuides([]); return p; }
    const c = scaleAnchor(kind.h, { ...dg.d, alt: ctx?.alt ?? dg.d.alt }), k = scaleFactor(c, dg.d.start, p);
    if (k == null || k < 1e-9) { setSnapGuides([]); return p; }
    const r = snapScale(sb.box, c, k, sb.targets, tol);
    // applyHandleDrag keeps the scale within 0.02…50: a snap outside that would not land
    if (r.k < 0.02 || r.k > 50) { setSnapGuides([]); return p; }
    setSnapGuides(r.guides);
    const m = r.k / k;
    return { x: c.x + (p.x - c.x) * m, y: c.y + (p.y - c.y) * m };
  };

  const move = useCallback((p0: Point, ctx?: ToolPointerCtx) => {
    const dg = drag.current; if (!dg) return;
    if (ctx) lastMoveR.current = { p: p0, ctx };
    switch (dg.t) {
      case 'draw':
        if (toolR.current === 'pen' || toolR.current === 'arrow') pen.current.push(p0);
        { const shift = ctx?.shift ?? false; setDraft(build(dg.start, drawEnd(dg.start, p0, shift), straightDraw(shift))); }
        break;
      case 'move': moveSelection(dg, p0, ctx); break;
      case 'handle': {
        if (!dg.moved) { dg.moved = true; setTransforming(true); }
        const shift = ctx?.shift ?? false, alt = ctx?.alt ?? dg.d.alt;
        setLive(keepRedactionsInside(applyHandleDrag(dg.kind, { ...dg.d, shift, alt }, snapHandle(dg, p0, shift, ctx)), docR.current, 'clip', dg.d.ids));
        break;
      }
      case 'textSel': {
        if (!dg.moved && Math.hypot(p0.x - dg.start.x, p0.y - dg.start.y) * viewScale.current >= MOVE_SLOP_PX) dg.moved = true;
        textLayerR.current?.move(p0);
        break;
      }
      case 'measure': {
        if (!dg.moved) {
          if (Math.hypot(p0.x - dg.start.x, p0.y - dg.start.y) * viewScale.current < MOVE_SLOP_PX) break;
          dg.moved = true; setRulerBusy(true);
        }
        setSnapGuides(dragRuler(dg, p0, ctx));
        break;
      }
      case 'marquee': {
        if (Math.max(Math.abs(p0.x - dg.start.x), Math.abs(p0.y - dg.start.y)) * viewScale.current < MOVE_SLOP_PX) break;
        const { r, ellipse, pixel } = marqueeGeom(dg, p0, ctx);
        setMarquee(r); setMarqueeShape(ellipse ? 'ellipse' : 'rect');
        if (pixel) { if (!dg.additive && selR.current.length) setSel([]); break; } // ⌥ / ⌘: the marquee selects pixels, not annotations
        const ids = marqueeIds(hitList(), r, measureText);
        setSel(dg.additive ? [...dg.baseSel, ...ids] : ids);
        break;
      }
      case 'lift': {
        dg.last = p0;
        if (dg.lifting || Math.hypot(p0.x - dg.start.x, p0.y - dg.start.y) * viewScale.current < MOVE_SLOP_PX) break;
        dg.lifting = true;
        const lift = pixelLiftR.current;
        void (lift ? lift(dg.rect, dg.shape) : Promise.resolve(false)).then((ok) => {
          const ids = [...selR.current];
          if (!ok || !ids.length || dg.released || drag.current !== dg) { if (drag.current === dg) drag.current = null; return; }
          // carry on: the new layer follows the pointer from where the press began
          const mv: Extract<Drag, { t: 'move' }> = { t: 'move', start: dg.start, base: hR.current.list, ids, dup: false, copies: null, moved: false };
          drag.current = mv;
          moveSelection(mv, dg.last);
        });
        break;
      }
      case 'cropNew': {
        const d = docR.current; if (!d) break;
        const p = clampToDoc(p0), fixed = ratioValue(cropRatioR.current, d);
        // ⇧ with a free ratio: snap to the nearest of 1:1, 4:3, 3:2, 16:9, 2:1 (as a rectangle does)
        const ratio = fixed ?? (ctx?.shift ? nearestSnapRatio(Math.abs(p.x - dg.start.x), Math.abs(p.y - dg.start.y)) : null);
        setCropDraft(drawWithRatio(dg.start, p, ratio, d));
        break;
      }
      case 'cropMove': {
        const p = clampToDoc(p0), d = docR.current, cd = cropDraftR.current; if (!cd || !d) break;
        const dx = Math.min(Math.max(p.x - dg.last.x, -cd.x), d.width - cd.x - cd.width);
        const dy = Math.min(Math.max(p.y - dg.last.y, -cd.y), d.height - cd.y - cd.height);
        dg.last = { x: dg.last.x + dx, y: dg.last.y + dy };
        setCropDraft({ ...cd, x: cd.x + dx, y: cd.y + dy });
        break;
      }
      case 'cropResize': {
        const d = docR.current; if (!d) break;
        const p = clampToDoc(p0), fixed = ratioValue(cropRatioR.current, d);
        const free = fixed === null && ctx?.shift ? resizeRect(dg.base, dg.handle, p) : null;
        setCropDraft(resizeWithRatio(dg.base, dg.handle, p, fixed ?? (free ? nearestSnapRatio(free.width, free.height) : null), d));
        break;
      }
      default: break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const up = useCallback((p0: Point, ctx?: ToolPointerCtx) => {
    const dg = drag.current; if (!dg) return;
    drag.current = null; lastMoveR.current = null; setSnapGuides([]);
    switch (dg.t) {
      case 'draw': {
        if (toolR.current === 'pen' || toolR.current === 'arrow') pen.current.push(p0);
        const shift = ctx?.shift ?? false, a = build(dg.start, drawEnd(dg.start, p0, shift), straightDraw(shift));
        setDraft(null);
        if (!a) return;
        const tiny = a.kind === 'arrow' ? Math.hypot(p0.x - dg.start.x, p0.y - dg.start.y) < 1
          : 'bounds' in a ? a.bounds.width < 1 || a.bounds.height < 1
          : a.kind === 'pen' ? a.points.length < 2 : false;
        if (tiny) break;
        const box = a.kind === 'pen' && styleR.current.pen === 'smart' ? boundsOf(a.points) : null;
        if (a.kind === 'pen' && box && Math.max(box.width, box.height) * viewScale.current >= SMART_MIN_PX) {
          commit((s) => pushSmartDrawing(s, a, smartScores.current), hR.current);
        } else push((l) => [...l, a]);
        break;
      }
      case 'marker': placeMarker(dg.at); break;
      case 'stamp': if (stampR.current) { const a = placed(stampR.current, dg.at); push((l) => [...l, a]); } break;
      case 'text': {
        const ex = dg.id ? hR.current.list.find((a) => a.id === dg.id) : null;
        if (ex?.kind === 'text') editExisting(ex);
        else {
          const s = styleR.current, size = 8 * wOf(s);
          openEditor({ id: null, at: { x: dg.at.x, y: dg.at.y - 0.5 * size }, content: '', size, color: s.color, outline: borderFor(s.color, s.outline), rotation: 0, background: textBgR.current });
        }
        break;
      }
      case 'move': case 'handle':
        setTransforming(false);
        if (dg.moved) commit((s) => historyCommit(s, dg.base));
        break;
      case 'marquee': {
        setMarquee(null); setMarqueeShape('rect');
        const d = docR.current;
        const dragged = Math.max(Math.abs(p0.x - dg.start.x), Math.abs(p0.y - dg.start.y)) * viewScale.current >= MOVE_SLOP_PX;
        const { r, ellipse, pixel } = marqueeGeom(dg, p0, ctx);
        // nothing under the marquee (or ⌥ / ⌘): the area is a pixel selection; a plain click elsewhere drops it
        const px = d && dragged ? marqueeToPixels({ x: r.x, y: r.y }, { x: r.x + r.width, y: r.y + r.height }, {
          doc: d, scale: viewScale.current, slop: 0, alt: pixel, additive: dg.additive && !pixel && dg.baseSel.length > 0,
          hits: pixel ? 0 : marqueeIds(hitList(), r, measureText).length,
        }) : null;
        setPixelSelection(px, ellipse ? 'ellipse' : 'rect');
        break;
      }
      case 'lift': dg.released = true; break;
      case 'textSel': textLayerR.current?.up(p0, !dg.moved); break;
      case 'measure': {
        setRulerBusy(false);
        if (dg.moved) { dragRuler(dg, p0, ctx); noteRuler('measured'); break; }
        // a press released in place: the item under it
        const at = pixelOf(dg.start);
        probeRuler(at, (rect) => {
          setRuler(rect ? { kind: 'item', rect, at } : null);
          if (rect) noteRuler('measured'); else noteRuler('none', { at });
        });
        break;
      }
      case 'cropNew': {
        const cd = cropDraftR.current;
        // a click (no box drawn) keeps the box there was
        if (!cd || cd.width < 2 || cd.height < 2) setCropDraft(dg.prev);
        break;
      }
      default: break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = useCallback(() => {
    const dg = drag.current; drag.current = null; pen.current = []; lastMoveR.current = null; setSnapGuides([]);
    setDraft(null); setMarquee(null); setMarqueeShape('rect');
    if (dg?.t === 'textSel') textLayerR.current?.cancel();
    if (dg && (dg.t === 'move' || dg.t === 'handle')) {
      setTransforming(false);
      if (dg.moved) { setLive(dg.base); setSel(dg.ids); }
    }
    if (dg?.t === 'cropNew') setCropDraft(dg.prev);
    if (dg?.t === 'measure') { setRulerBusy(false); if (dg.moved) setRuler(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hover = useCallback((p0: Point, ctx: ToolPointerCtx): string | null => {
    // crop: the same hit test as a press (downCrop), so the pointer shows what a drag from here does
    if (toolR.current === 'crop') {
      const cd = cropDraftR.current, d = docR.current;
      return cd && d && !drag.current ? cropCursor(cropPressAt(cd, p0, d, CROP_HANDLE_PX / ctx.scale)) : null;
    }
    // measure: ⌥ shows the item under the pointer before a click keeps it
    if (toolR.current === 'measure') {
      if (drag.current) return null;
      if (ctx.alt) { const at = pixelOf(p0); probeRuler(at, (rect) => setRulerHover(rect ? { kind: 'item', rect, at } : null)); }
      else setRulerHover(null);
      return null;
    }
    if (toolR.current !== 'select') {
      if (!GRAB_TOOLS.has(toolR.current) || drag.current) return null;
      const hd = hitSelectionHandle(selectionHandles(selected(), ctx.scale, measureText), p0, ctx.scale);
      if (hd) return hd.cursor;
      return hitTopmost(hR.current.list, p0, 4 / ctx.scale, measureText) ? 'move' : null;
    }
    const hd = hitSelectionHandle(selectionHandles(selected(), ctx.scale, measureText), p0, ctx.scale);
    if (hd) return hd.cursor;
    if (hitTopmost(hitList(), p0, 6 / ctx.scale, measureText) || pointInSelection(pixelR.current, pixelShapeR.current, p0)) return 'move';
    const tl = textLayerR.current;
    return tl?.cursor?.(p0) ?? (tl?.hit(p0) ? 'text' : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Double-click in control mode: straighten a bent arrow (on its bend handle) or edit a text. True when consumed. */
  const doubleClick = useCallback((p0: Point, ctx: ToolPointerCtx): boolean => {
    // crop: a double-click in the box applies it (through the options bar, which also applies a straightening)
    if (toolR.current === 'crop') {
      const cd = cropDraftR.current;
      if (!cd || p0.x < cd.x || p0.y < cd.y || p0.x > cd.x + cd.width || p0.y > cd.y + cd.height) return false;
      window.dispatchEvent(new CustomEvent('sc-apply-crop'));
      return true;
    }
    if (toolR.current !== 'select' && !GRAB_TOOLS.has(toolR.current)) return false;
    const hd = hitSelectionHandle(selectionHandles(selected(), ctx.scale, measureText), p0, ctx.scale);
    if (hd?.kind.k === 'bend') {
      const id = selR.current[0];
      push((l) => l.map((a) => (a.id === id && a.kind === 'arrow' ? straightenArrow(a) : a)));
      return true;
    }
    const hit = hitTopmost(hitList(), p0, 6 / ctx.scale, measureText);
    // a stamp's text is edited in the options bar
    if (hit?.kind === 'stamp') { setSel([hit.id]); window.dispatchEvent(new CustomEvent('sc-edit-stamp-label')); return true; }
    if (hit?.kind !== 'text') return false;
    setSel([hit.id]); editExisting(hit);
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Right-click: selects the hit annotation (switching to control mode); returns its id. */
  const contextMenu = useCallback((p0: Point, ctx: ToolPointerCtx): string | null => {
    const hit = hitTopmost(hitList(), p0, 6 / ctx.scale, measureText);
    if (hit && !selR.current.includes(hit.id)) { setToolState('select'); setSel([hit.id]); }
    return hit?.id ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // pinch / rotate on a selection: one undo step per gesture
  const gestureStart = useCallback(() => {
    const sel = selected();
    gesture.current = { base: hR.current.list, ids: new Set(selR.current), center: selectionCenter(sel, measureText), moved: false };
    setTransforming(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const gestureUpdate = useCallback((k: number, deg: number) => {
    const g = gesture.current; if (!g) return;
    g.moved = true;
    setLive(g.base.map((a) => (g.ids.has(a.id) ? rotateAnnotation(scaleAnnotation(a, Math.min(Math.max(k, 0.02), 50), g.center), deg, g.center) : a)));
  }, [setLive]);
  const gestureEnd = useCallback(() => {
    const g = gesture.current; gesture.current = null;
    setTransforming(false);
    if (g?.moved) commit((s) => historyCommit(s, g.base));
  }, [commit]);

  const commitText = useCallback((content: string, key?: number) => {
    const ed = editorR.current;
    if (!ed || (key !== undefined && key !== ed.key)) return;
    editorR.current = null;
    if (ed.line) {
      // a line of the page's own text: its edit stays as long as the text differs from the original (empty = the line is deleted)
      const original = ed.line.text;
      if (ed.id) {
        if (content === original) push((l) => l.filter((a) => a.id !== ed.id));
        else {
          const cur = hR.current.list.find((a) => a.id === ed.id);
          if (cur?.kind === 'text' && (cur.content !== content || cur.size !== ed.size)) {
            push((l) => l.map((a) => (a.id === ed.id && a.kind === 'text' ? { ...a, content, size: ed.size } : a)));
          }
        }
      } else if (content !== original) {
        push((l) => [...l, { kind: 'text', id: newId(), position: ed.at, content, color: ed.color, size: ed.size, background: null, outline: ed.outline, line: ed.line }]);
      }
    } else if (ed.id) {
      const background = ed.background ?? null;
      if (content.trim() === '') push((l) => l.filter((a) => a.id !== ed.id));
      else {
        const cur = hR.current.list.find((a) => a.id === ed.id);
        if (cur?.kind === 'text' && (cur.content !== content || cur.size !== ed.size || !sameBg(cur.background, background))) {
          push((l) => l.map((a) => (a.id === ed.id && a.kind === 'text' ? { ...a, content, background, size: ed.size } : a)));
        }
      }
    } else if (content.trim() !== '') {
      push((l) => [...l, { kind: 'text', id: newId(), position: ed.at, content, color: ed.color, size: ed.size, background: ed.background ?? null, outline: ed.outline }]);
    }
    closeEditor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [push]);
  const cancelText = useCallback((key?: number) => {
    const ed = editorR.current;
    if (!ed || (key !== undefined && key !== ed.key)) return;
    editorR.current = null; closeEditor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyCrop = useCallback(() => {
    const cd = cropDraftR.current, d = docR.current; if (!cd || !d) return;
    const r = snapCrop(cd, d);
    // the whole picture is no crop
    const whole = r.width >= d.width && r.height >= d.height;
    if (whole ? hR.current.crop : r.width >= 1 && r.height >= 1) commit((s) => historySetCrop(s, whole ? null : r));
    setCropDraft(null);
  }, [commit]);
  const setCropRatio = useCallback((r: CropRatio) => {
    cropRatioR.current = r; setCropRatioState(r);
    const cd = cropDraftR.current, d = docR.current;
    if (cd && d) setCropDraft(refitToRatio(cd, ratioValue(r, d)));
  }, []);
  const clearCrop = useCallback(() => commit((s) => historySetCrop(s, null)), [commit]);
  /** Sets, changes or removes (null) the document's backdrop: one undo step. */
  const setBackdrop = useCallback((b: Backdrop | null) => commit((s) => historySetBackdrop(s, b)), [commit]);
  /** Removes the applied crop (one undo step); the crop tool's box then covers the whole picture. */
  const restoreCrop = useCallback(() => {
    const d = docR.current; if (!d) return;
    if (hR.current.crop) commit((s) => historySetCrop(s, null));
    if (cropDraftR.current) setCropDraft({ x: 0, y: 0, width: d.width, height: d.height });
  }, [commit]);
  const cancelCrop = useCallback(() => setCropDraft(null), []);
  /** Replaces the crop draft (document px, kept inside the image). */
  const setCropRect = useCallback((r: Rect) => {
    const d = docR.current; if (!d) return;
    const x = Math.max(0, Math.min(r.x, d.width - 1)), y = Math.max(0, Math.min(r.y, d.height - 1));
    setCropDraft({ x, y, width: Math.max(1, Math.min(r.width, d.width - x)), height: Math.max(1, Math.min(r.height, d.height - y)) });
  }, []);
  /** Applies `r` as the crop (one undo step). */
  const setCrop = useCallback((r: Rect) => {
    const d = docR.current; if (!d) return;
    const c = snapCrop(r, d);
    if (c.width >= 1 && c.height >= 1) commit((s) => historySetCrop(s, c));
  }, [commit]);
  /** Sets the crop draft's size in document px (kept inside the image, top-left fixed where possible). */
  const setCropSize = useCallback((width: number, height: number) => {
    const d = docR.current; if (!d || !(width > 0) || !(height > 0)) return;
    const cd = cropDraftR.current ?? { x: 0, y: 0, width: d.width, height: d.height };
    const w = Math.min(Math.round(width), d.width), hh = Math.min(Math.round(height), d.height);
    setCropDraft({ x: Math.min(cd.x, d.width - w), y: Math.min(cd.y, d.height - hh), width: w, height: hh });
  }, []);
  /** Replaces each selected annotation by `fn(a)` as one undo step (no step when nothing changes). */
  const updateSelected = useCallback((fn: (a: Annotation) => Annotation) => {
    const ids = new Set(selR.current); if (!ids.size) return;
    const list = hR.current.list;
    const next = list.map((a) => (ids.has(a.id) ? fn(a) : a));
    if (JSON.stringify(next) !== JSON.stringify(list)) push(() => next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Replaces each annotation of `ids` by `fn(a)` as one undo step (ids no longer there are skipped; no step when nothing changes). */
  const updateAnnotations = useCallback((ids: readonly string[], fn: (a: Annotation) => Annotation) => {
    const set = new Set(ids); if (!set.size) return;
    const list = hR.current.list;
    let changed = false;
    const next = list.map((a) => { if (!set.has(a.id)) return a; const b = fn(a); if (b !== a) changed = true; return b; });
    if (changed) push(() => next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- selection operations
  const select = useCallback((ids: string[]) => setSel(ids), [setSel]);
  const selectAll = useCallback(() => { setToolState('select'); setSel(hitList().filter((a) => !isLinkNote(a)).map((a) => a.id)); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setSel]);
  const setAnnotationsHidden = useCallback((on: boolean) => {
    if (hiddenR.current === on) return;
    hiddenR.current = on; setHiddenState(on); setSuggestion(null);
    if (on) { setSel([]); setDraft(null); }
  }, [setSel]);
  const deleteSelected = useCallback(() => {
    const ids = new Set(selR.current);
    if (!ids.size) return;
    setSel([]);
    push((l) => l.filter((a) => !ids.has(a.id)));
  }, [push, setSel]);
  const duplicateSelected = useCallback(() => {
    const ids = new Set(selR.current), off = 2 * baseWidth();
    const copies = keepRedactionsInside(hR.current.list.filter((a) => ids.has(a.id)).map((a) => ({ ...translateAnnotation(a, off, off), id: newId() })), docR.current, 'move');
    if (!copies.length) return;
    push((l) => [...l, ...joinDimLayer(l, copies)]); // one dim layer, one strength
    setSel(copies.map((c) => c.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [push, setSel]);
  const arrange = useCallback((where: ArrangeWhere) => {
    const ids = new Set(selR.current);
    if (!ids.size) return;
    const next = arrangeList(hR.current.list, ids, where);
    if (next.some((a, i) => a !== hR.current.list[i])) push(() => next);
  }, [push]);
  const nudge = useCallback((dx: number, dy: number) => {
    const ids = new Set(selR.current);
    if (!ids.size) return;
    const s = hR.current, now = performance.now();
    const next = keepRedactionsInside(s.list.map((a) => (ids.has(a.id) ? translateAnnotation(a, dx, dy) : a)), docR.current, 'move', ids);
    const merge = nudgeAt.current && now - nudgeAt.current.t < NUDGE_MERGE_MS && nudgeAt.current.list === s.list && s.past.length > 0;
    commit(() => (merge ? { ...s, list: next } : historyPush(s, next)));
    nudgeAt.current = { t: now, list: next };
  }, [commit]);
  const transformSelected = useCallback((fn: (a: Annotation, c: Point) => Annotation) => {
    const sel = selected(), ids = new Set(selR.current);
    if (!sel.length) return;
    const c = selectionCenter(sel, measureText);
    push((l) => l.map((a) => (ids.has(a.id) ? fn(a, c) : a)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [push]);
  const rotateSelected = useCallback((deg: number) => transformSelected((a, c) => rotateAnnotation(a, deg, c)), [transformSelected]);
  const scaleSelected = useCallback((k: number) => transformSelected((a, c) => scaleAnnotation(a, k, c)), [transformSelected]);
  const resetRotation = useCallback(() => {
    const ids = new Set(selR.current);
    push((l) => l.map((a) => (ids.has(a.id) && isRotatable(a) && a.rotation ? withRotation(a, 0) : a)));
  }, [push]);

  const emojiPlacedSize = useCallback((size?: SizeId): number | null => (docR.current ? emojiBoxSize(baseWidth(), size ?? styleR.current.size) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  []);
  /** A new emoji or stamp centered at `at` (document px). */
  const placed = (item: PlaceItem, at: Point, size?: SizeId): Annotation => {
    const s = styleR.current, w = wOf(s), id = newId(), outline = s.outline;
    return item.type === 'emoji'
      ? { kind: 'emoji', id, center: at, size: emojiBoxSize(baseWidth(), size ?? s.size), glyph: item.glyph, outline }
      : { kind: 'stamp', id, position: at, symbol: item.symbol ?? STAMPS[item.stamp].symbol, color: STAMPS[item.stamp].color, radius: 5 * w, label: t(STAMPS[item.stamp].label), outline,
        ...(item.icon ? { icon: item.icon } : {}), ...(drawsDraft(s) ? { draft: newDraftSeed() } : {}) };
  };
  const place = useCallback((item: PlaceItem, at: Point, size?: SizeId) => {
    const a = placed(item, at, size);
    setAnnotationsHidden(false);
    push((l) => [...l, a]);
    setToolState('select');
    setSel([a.id]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [push, setSel, setAnnotationsHidden]);

  const setTool = useCallback((t: ToolId) => {
    if (ADVANCED_TOOLS.includes(t) && !isAdvanced()) return; // simple mode does not have it, whatever asks (key, menu)
    setToolState(t); setSuggestion(null);
    if (t !== 'measure' || toolR.current !== 'measure') clearRuler(); // a measurement belongs to the tool: it goes with it
    if (t !== 'select') setAnnotationsHidden(false); // drawing shows what is drawn on
    if (t !== 'select') { setSel([]); setPixelSelection(null); }
    if (t !== 'crop') setCropDraft(null);
    // The crop tool starts from the current crop (or the whole image) so its size can be typed at once.
    else if (!cropDraftR.current && docR.current) {
      const d = docR.current;
      setCropDraft(hR.current.crop ?? { x: 0, y: 0, width: d.width, height: d.height });
    }
  }, [setSel, setPixelSelection, setAnnotationsHidden]);
  // back to simple mode with an advanced tool in hand: it is put down
  useEffect(() => subscribeAdvanced(() => { if (!isAdvanced() && ADVANCED_TOOLS.includes(toolR.current)) { cancel(); setTool('select'); } }), [cancel, setTool]);
  const armStamp = useCallback((item: PlaceItem) => { setStampItem(item); setTool('stamp'); }, [setTool]);
  /** Adds annotations on top as one undoable step; `select`: switch to the pointer and select them (docs/layers-selection.md). */
  const insertAnnotations = useCallback((list: Annotation[], select = true) => {
    if (!list.length) return;
    setAnnotationsHidden(false);
    push((l) => [...l, ...joinDimLayer(l, list)]); // a pasted spotlight takes the strength of the picture's dim layer
    if (select) { setTool('select'); setSel(list.map((a) => a.id)); } // setTool closes a crop draft and drops a pixel selection
  }, [push, setSel, setTool, setAnnotationsHidden]);

  // ---- measure tool: keys, copy, stamp
  const nudgeRuler = useCallback((dx: number, dy: number, start = false) => {
    const d = docR.current, area = exportArea();
    if (!d || !area || drag.current) return;
    const center = gridPoint({ x: area.x + area.width / 2, y: area.y + area.height / 2 }, area);
    // nothing measured yet: a distance starts at the center of the picture, and the key moves its end
    const m = rulerR.current ?? { kind: 'distance' as const, a: center, b: center };
    const n = nudgeMeasurement(m, dx, dy, start, m.kind === 'item' ? searchBounds(d.width, d.height, hR.current.crop) : area);
    setRulerHover(null);
    const announce = () => { window.clearTimeout(rulerNoteTimer.current); rulerNoteTimer.current = window.setTimeout(() => noteRuler('measured'), RULER_ANNOUNCE_MS); };
    if (n.kind === 'distance') { setRuler(n); announce(); return; }
    // an item: its edges are searched again from the moved point (the box stays when nothing is found there)
    probeRuler(n.at, (rect) => { setRuler({ kind: 'item', rect: rect ?? n.rect, at: n.at }); announce(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const copyRuler = useCallback((): boolean => {
    const m = rulerR.current; if (!m) return false;
    const text = sizeText(primaryValues(m, rulerScaleNow()).values).size;
    void (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'))).catch(() => {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
    });
    noteRuler('copied', { text });
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const stampRuler = useCallback((): boolean => {
    const m = rulerR.current, area = exportArea(); if (!m || !area) return false;
    const st = styleR.current, w = wOf(st), { values, logical } = primaryValues(m, rulerScaleNow());
    const label = (v: number) => t(logical ? '{size} pt' : '{size} px', { size: formatLength(Math.round(v * 10) / 10) });
    const list = stampMeasurement(m, { width: label(values.width), height: label(values.height), distance: label(values.distance ?? 0) },
      { color: st.color, outline: borderFor(st.color, st.outline), arrowWidth: ARROW_WIDTH * w, textSize: Math.max(10, 4 * w), area, measure: measureText });
    if (!list.length) return false;
    insertAnnotations(list, false); // the tool stays, for the next measurement
    setRuler(null); setRulerHover(null);
    noteRuler('stamped');
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insertAnnotations]);
  // ⌥ released: the preview of the item under the pointer goes
  useEffect(() => {
    const onAlt = (e: KeyboardEvent) => { if (e.key === 'Alt' && rulerHoverR.current) setRulerHover(null); };
    window.addEventListener('keyup', onAlt);
    return () => { window.removeEventListener('keyup', onAlt); window.clearTimeout(rulerNoteTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setStyle = useCallback((patch: Partial<ToolStyle>) => {
    setStyleState((s) => ({ ...s, ...patch })); setSuggestion(null);
    // another tolerance: the edges of the measured item are searched again with it
    const item = rulerR.current;
    if (patch.measureTolerance !== undefined && item?.kind === 'item') {
      probeRuler(item.at, (rect) => { if (rect) setRuler({ kind: 'item', rect, at: item.at }); }, patch.measureTolerance);
    }
    // the text being typed takes the size at once
    const newW = patch.size === undefined ? undefined : baseWidth() * SIZE_FACTORS[patch.size];
    const w = newW !== undefined && resizeEditor((a) => resizeAnnotation(a, newW)) ? undefined : newW;
    // With a selection, color / border / size / style also restyle it: one undo step, and only when something changes.
    const ids = new Set(selR.current);
    // a box shape (not the line) also switches the selected boxes to it
    const shape = patch.shape && patch.shape !== 'line' ? patch.shape : undefined;
    // a slider: the strength of the dim layer goes to every spotlight, selected or not; the zoom to the selected magnifiers
    if (patch.spotlightDim !== undefined || patch.magnifierZoom !== undefined) {
      const s = hR.current, now = performance.now();
      const dimmed = patch.spotlightDim === undefined ? s.list : setSpotlightDim(s.list, patch.spotlightDim);
      const next = patch.magnifierZoom === undefined ? dimmed : setMagnifierZoom(dimmed, ids, patch.magnifierZoom);
      if (next !== s.list) {
        // a slider drag sends many values: those close together are one undo step (like nudges)
        const last = sliderAt.current;
        const merge = last && now - last.t < NUDGE_MERGE_MS && last.list === s.list && s.past.length > 0;
        commit(() => (merge ? { ...s, list: next } : historyPush(s, next)));
        sliderAt.current = { t: now, list: next };
      }
    }
    if (!ids.size || (patch.color === undefined && patch.outline === undefined && w === undefined && patch.shapeFill === undefined && patch.shapeHighlight === undefined && patch.shapeSpotlight === undefined && patch.shapeMagnifier === undefined
      && patch.magnifierGlass === undefined && patch.magnifierShadow === undefined && patch.draft === undefined && !shape)) return;
    const list = hR.current.list, lineW = wOf(styleR.current), dim = dimForNew(list, styleR.current.spotlightDim);
    const next = list.map((a) => {
      if (!ids.has(a.id)) return a;
      // no highlight any more: first, so that the shape takes the other settings; a new one last, since it drops them
      const o = patch.shapeHighlight === false ? highlightAnnotation(a, false, lineW) : a;
      const f = restyleAnnotation(o, patch.color, w, patch.outline, patch.shapeFill);
      const b = patch.shapeSpotlight === undefined ? f : spotlightAnnotation(f, patch.shapeSpotlight, dim);
      const m = patch.shapeMagnifier === undefined ? b : magnifyAnnotation(b, patch.shapeMagnifier, styleR.current.magnifierZoom,
        { glass: styleR.current.magnifierGlass, shadow: styleR.current.magnifierShadow });
      const l = isMagnifier(m) && (patch.magnifierGlass !== undefined || patch.magnifierShadow !== undefined) ? withLook(m, { glass: patch.magnifierGlass, shadow: patch.magnifierShadow }) : m;
      const s = patch.draft === undefined ? l : draftAnnotation(l, patch.draft);
      const d = patch.shapeHighlight ? highlightAnnotation(s, true, lineW) : s;
      return shape ? convertBoxShape(d, shape, lineW) : d;
    });
    if (JSON.stringify(next) !== JSON.stringify(list)) push(() => next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [push, commit]);

  const stepSize = useCallback((delta: number) => {
    const cur = styleR.current, size = stepSizeId(cur.size, delta);
    if (size !== cur.size) {
      styleR.current = { ...cur, size }; // wheel events can come faster than renders
      setStyleState((s) => ({ ...s, size }));
    }
    if (resizeEditor((a) => stepAnnotationSize(a, delta, baseWidth()))) return;
    const ids = new Set(selR.current);
    if (!ids.size) return;
    // each selected element steps from its own size, live; steps close together are one undo step (like nudges)
    const s = hR.current, now = performance.now(), base = baseWidth();
    const next = s.list.map((a) => (ids.has(a.id) ? stepAnnotationSize(a, delta, base) : a));
    if (next.every((a, i) => a === s.list[i])) return;
    const last = sizeStepAt.current;
    const merge = last && now - last.t < NUDGE_MERGE_MS && last.list === s.list && s.past.length > 0;
    commit(() => (merge ? { ...s, list: next } : historyPush(s, next)));
    sizeStepAt.current = { t: now, list: next };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit]);

  const escape = useCallback(() => {
    if (drag.current) { cancel(); return; }
    if (suggestionR.current) { setSuggestion(null); return; }
    if (editorR.current) { cancelText(); return; }
    // Esc leaves the crop tool too (like every other tool), dropping the crop being drawn
    if (cropDraftR.current) { setCropDraft(null); if (toolR.current === 'crop') setTool('select'); return; }
    if (pixelR.current) { setPixelSelection(null); return; }
    // Esc first drops the measurement, then leaves the tool
    if (toolR.current === 'measure' && (rulerR.current || rulerHoverR.current)) { clearRuler(); return; }
    if (toolR.current !== 'select') { setTool('select'); return; }
    if (selR.current.length) setSel([]);
  }, [cancel, cancelText, setTool, setSel, setPixelSelection]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('[role=menu], [role=dialog], [role=listbox]')) return;
      const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
      if ((e.key === 'Delete' || e.key === 'Backspace') && selR.current.length) { e.preventDefault(); deleteSelected(); }
      else if (e.key === 'Enter' && cropDraftR.current) { e.preventDefault(); applyCrop(); if (toolR.current === 'crop') setTool('select'); }
      else if (arrow && selR.current.length) {
        e.preventDefault(); e.stopImmediatePropagation();
        const step = (e.shiftKey ? 10 : 1) / viewScale.current;
        nudge(arrow[0] * step, arrow[1] * step);
      } else if (e.key === 'Escape') escape();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteSelected, applyCrop, nudge, escape, setTool]);

  // ⇧ / ⌘ (Ctrl) pressed or released mid-drag: the snapped shape updates without waiting for the pointer to move
  useEffect(() => {
    const onMod = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' && e.key !== 'Meta' && e.key !== 'Control') return;
      const last = lastMoveR.current, dg = drag.current;
      if (!last || !dg || (dg.t !== 'marquee' && dg.t !== 'draw' && dg.t !== 'handle' && dg.t !== 'move' && dg.t !== 'measure')) return;
      move(last.p, { ...last.ctx, shift: e.shiftKey, mod: IS_MAC ? e.metaKey : e.ctrlKey });
    };
    window.addEventListener('keydown', onMod); window.addEventListener('keyup', onMod);
    return () => { window.removeEventListener('keydown', onMod); window.removeEventListener('keyup', onMod); };
  }, [move]);

  const resetTransient = () => {
    setDraft(null); setEditor(null); setCropDraft(null); setMarquee(null); setMarqueeShape('rect'); setTransforming(false);
    selR.current = []; setSelectedIds([]); pixelR.current = null; setPixelState(null); pixelShapeR.current = 'rect'; setPixelShapeState('rect');
    lastMoveR.current = null; hiddenR.current = false; setHiddenState(false);
    clearRuler(); setSuggestion(null);
    drag.current = null; gesture.current = null; pen.current = []; pending.current = null; nudgeAt.current = null; sizeStepAt.current = null; sliderAt.current = null;
  };

  /** Undo/redo; a crop draft belongs to one image, so it goes when the step shows another. */
  const stepHistory = (fn: (s: History) => History | null): boolean => {
    const next = fn(hR.current);
    if (!next) return false;
    const before = hR.current.image?.docId;
    steppingR.current = true;
    try { setSel([]); commit(() => next); } finally { steppingR.current = false; }
    if (next.image?.docId !== before) { setCropDraft(null); setPixelSelection(null); }
    return true;
  };
  /** One undo or redo; back on a smart drawing, the shapes it can become are offered. */
  const stepOnce = (fn: (s: History) => History): boolean => {
    jumpedR.current = false;
    const moved = stepHistory(fn);
    if (moved) setSuggestion(suggestionAt(hR.current, smartScores.current));
    return moved;
  };
  const pickShape = useCallback((shape: SmartShape) => {
    const sg = suggestionR.current, m = sg?.matches.find((x) => x.shape === shape);
    if (sg && m) push((l) => l.map((a) => (a.id === sg.id && a.kind === 'pen' ? smartAnnotation(a, m) : a)));
  }, [push]);
  const dismissShapes = useCallback(() => setSuggestion(null), []);
  const undoImageEdit = (docId: number) => stepHistory((s) => historyUndoImageEdit(s, docId));

  const applyImageEdit = useCallback((next: ImageSummary, map: PointMap | null, extra?: ImageEditExtra) => {
    commit((s) => {
      const mapped = map ? bakeLines(s.list).map((a) => mapAnnotation(a, map)) : s.list;
      const list = extra?.add?.length ? [...mapped, ...extra.add] : mapped;
      const crop = map && s.crop ? (isAffineOn(map, s.crop) ? mapRectBounds(s.crop, map) : null) : s.crop;
      return historyPush(s, list, crop, next);
    });
    setCropDraft(null);
    if (!extra?.keepPixelSelection) setPixelSelection(null);
    if (extra?.add?.length) { setToolState('select'); setSel(extra.add.map((a) => a.id)); }
  }, [commit, setPixelSelection, setSel]);
  const referencedDocIds = useCallback(() => historyDocIds(hR.current), []);
  const editSelectedText = useCallback(() => {
    const ids = selR.current; if (ids.length !== 1) return;
    const a = hR.current.list.find((x) => x.id === ids[0]);
    if (a?.kind === 'text') editExisting(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const straightenSelected = useCallback(() => {
    const ids = new Set(selR.current);
    if (!hR.current.list.some((a) => ids.has(a.id) && a.kind === 'arrow' && a.via)) return;
    push((l) => l.map((a) => (ids.has(a.id) && a.kind === 'arrow' && a.via ? straightenArrow(a) : a)));
  }, [push]);

  // selecting an element loads its settings: the next element drawn looks like it
  const selKey = selectedIds.join(',');
  useEffect(() => {
    const ids = new Set(selectedIds);
    const a = hR.current.list.find((x) => ids.has(x.id));
    // a free drawing selected while smart draw is the pen: it stays the pen
    if (a) setStyleState((s) => ({ ...s, ...toolStyleFromAnnotation(a, baseWidth()), ...(a.kind === 'pen' && !a.highlighter && s.pen === 'smart' ? { pen: s.pen } : {}) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey]);
  /** Style read back from the first selected element, so the chrome shows the selection's settings; the size is that of the
   * text being typed, when there is one. */
  const selectionStyle = useMemo((): Partial<ToolStyle> | null => {
    const a = h.list.find((x) => selectedIds.includes(x.id));
    const st = a ? styleOfAnnotation(a, baseWidth()) : null;
    return editor && canResizeEditor(editor) ? { ...st, size: styleOfAnnotation(editorText(editor), baseWidth()).size } : st;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [h.list, selectedIds, displayDoc, editor]);

  // a measurement is of one picture: an edit, an undo or another picture drops it
  const shownDocId = displayDoc?.docId;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (rulerR.current || rulerHoverR.current) clearRuler(); }, [shownDocId]);

  const canvasBindings = {
    annotating: tool !== 'select',
    selecting: tool === 'select',
    // the stamp tool's crosshair has no glyph: the item itself shows above it (ui/StampPreview.tsx)
    cursor: tool === 'select' ? undefined : tool === 'marker' ? markerCursor(nextStepNumber(h.list, stepStart, stepFaded), `rgb(${style.color.r}, ${style.color.g}, ${style.color.b})`) : toolCursor(tool === 'stamp' ? [] : toolGlyph(tool, style.shape, style.pen, style.redact),
      `rgb(${style.color.r}, ${style.color.g}, ${style.color.b})`, tool === 'text' ? 'beam' : 'cross'),
    hasSelection: selectedIds.length > 0,
    // Shift + wheel steps the size where the size control applies (the tool's, or a selected element's)
    onSizeWheel: (selectedIds.length
      ? h.list.some((a) => selectedIds.includes(a.id) && sizeContext('select', undefined, sizeSubject(a)) !== null)
      : sizeContext(tool, sizeVariant(tool, style)) !== null) ? stepSize : undefined,
    onToolDown: down, onToolMove: move, onToolUp: up, onToolCancel: cancel,
    onToolDoubleClick: doubleClick, onToolHover: hover, onToolContextMenu: contextMenu,
    onGestureStart: gestureStart, onGestureUpdate: gestureUpdate, onGestureEnd: gestureEnd,
    onViewScale: (s: number) => { viewScale.current = s; },
  };

  const api = {
    // AnnotatorApi
    tool, setTool, style, setStyle, stepSize,
    annotations: h.list, canUndo: h.past.length > 0, canRedo: h.future.length > 0,
    undo: () => stepOnce(historyUndo),
    redo: () => stepOnce(historyRedo),
    shapeSuggestion, pickShape, dismissShapes,
    undoImageEdit,
    // link notes (changes to the links of a PDF page) are not annotations to clear
    clear: () => { setSel([]); if (hR.current.list.some((a) => !isLinkNote(a))) push((l) => l.filter(isLinkNote)); setStepFaded(0); },
    /**
     * Takes annotations out for good (a drawing that faded out by itself): not an undo step, and undo and redo do not bring
     * them back. The other steps keep their numbers.
     */
    forget: (list: readonly string[]) => {
      const ids = new Set(list), s = hR.current;
      const steps = s.list.flatMap((a) => (a.kind === 'marker' && ids.has(a.id) ? [a.number] : []));
      const next = historyForget(s, ids);
      if (next === s) return;
      hR.current = next; setH(next);
      if (suggestionR.current && ids.has(suggestionR.current.id)) setSuggestion(null);
      if (steps.length) setStepFaded(Math.max(stepFadedR.current, ...steps));
      // a drag of other elements puts back the list it started from: without these too
      const without = (l: Annotation[]) => l.filter((a) => !ids.has(a.id)), dg = drag.current;
      if (dg?.t === 'move' || dg?.t === 'handle') dg.base = without(dg.base);
      if (dg?.t === 'handle') dg.d.base = without(dg.d.base);
      if (gesture.current) gesture.current.base = without(gesture.current.base);
      setSel(selR.current.filter((id) => !ids.has(id)));
    },
    /** Changes the links of a PDF page: `fn` gets the list and returns it with link notes added, changed or removed, as one undoable step (the selection stays). */
    changeLinks: (fn: (list: Annotation[]) => Annotation[]) => { push(fn); },
    textBackground,
    setTextBackground: (c: Color | null) => {
      setTextBg(c);
      const ed = editorR.current;
      if (ed) { const n = { ...ed, background: c }; editorR.current = n; setEditor(n); }
      const ids = new Set(selR.current);
      if (hR.current.list.some((a) => ids.has(a.id) && a.kind === 'text' && !sameBg(a.background, c))) {
        push((l) => l.map((a) => (ids.has(a.id) && a.kind === 'text' ? { ...a, background: c } : a)));
      }
    },
    nextStep: nextStepNumber(h.list, stepStart, stepFaded),
    setNextStep: (v: number) => {
      const l = hR.current.list, next = shiftToNextStep(l, v);
      if (!l.some((a) => a.kind === 'marker')) setStepStartState(Math.min(MAX_STEP, Math.max(MIN_STEP, Math.round(v))));
      else if (next !== l) push(() => next);
    },
    setStepNumber: (id: string, v: number) => { const l = hR.current.list, next = renumberStep(l, id, v); if (next !== l) push(() => next); },
    selectedIds, select, selectAll, deleteSelected, duplicateSelected, arrange, nudge, rotateSelected, scaleSelected, resetRotation, editSelectedText, straightenSelected, place, stampItem, armStamp, emojiPlacedSize, insertAnnotations,
    crop: h.crop, clearCrop, restoreCrop, backdrop: h.backdrop, setBackdrop, cropRatio, setCropRatio, cropDraft, setCropSize, setCropRect, setCrop, cancelCrop, applyCrop,
    updateSelected, updateAnnotations, selectionStyle,
    setTextLayer: (t: TextLayerHooks | null) => { textLayerR.current = t; },
    /** Every state of the history, oldest first, and the index of the current one. */
    timeline: (): { states: HistoryState[]; cursor: number } => {
      const s = hR.current;
      const states: HistoryState[] = [
        ...s.past.map((list, i) => ({ list, crop: s.pastCrop[i] ?? null, image: s.pastImage[i] ?? null, backdrop: s.pastBackdrop[i] ?? null })),
        { list: s.list, crop: s.crop, image: s.image, backdrop: s.backdrop },
        ...s.future.map((list, i) => ({ list, crop: s.futureCrop[i] ?? null, image: s.futureImage[i] ?? null, backdrop: s.futureBackdrop[i] ?? null })),
      ];
      return { states, cursor: s.past.length };
    },
    /** Moves to state `i` of the timeline (undoing or redoing as many steps). */
    goToStep: (i: number) => {
      const moved = stepHistory((s) => {
        let x = s;
        while (x.past.length > i) x = historyUndo(x);
        while (x.past.length < i && x.future.length) x = historyRedo(x);
        return x === s ? null : x;
      });
      if (moved) jumpedR.current = hR.current.future.length > 0;
      return moved;
    },
    setFutureGuard: (g: FutureGuard | null) => { guardR.current = g; },
    /**
     * Opens the text editor on a line of the PDF page's own text (`hit`, see viewer/pdfLine.ts): the line's existing edit
     * when it has one, else a new edit of the original with the caret `hit.caret` characters in (`selectWord`: with the
     * word there selected, as a double-click does).
     */
    editPdfLine: (hit: PdfLineHit, selectWord = false) => {
      const prior = hR.current.list.find((a) => a.kind === 'text' && a.line && Math.abs(a.line.baseline - hit.line.baseline) < 0.3 * hit.size
        && a.line.box.x < hit.line.box.x + hit.line.box.width && hit.line.box.x < a.line.box.x + a.line.box.width);
      if (prior?.kind === 'text') { editExisting(prior); return; }
      openEditor({ id: null, at: hit.at, content: hit.line.text, size: hit.size, color: hit.color, outline: { r: 0, g: 0, b: 0, a: 0 }, rotation: 0, line: hit.line, caret: hit.caret,
        select: selectWord && hit.word[1] > hit.word[0] ? hit.word : undefined });
    },
    image: h.image, applyImageEdit, referencedDocIds,
    annotationsHidden, setAnnotationsHidden,
    snapGuides,
    pixelSelection, pixelShape, setPixelSelection, clearPixelSelection, setPixelAllowed, setPixelLift,
    ruler, rulerHover, rulerBusy, rulerNote, rulerScale: scaleInUse(style.measureScale, pictureScale), nudgeRuler, copyRuler, stampRuler,
    /** Physical px per logical px the picture's file tells (1 when it tells nothing): the Measure tool's automatic scale. */
    pictureScale,
    setPictureScale: (v: number) => { const n = v > 0 && Number.isFinite(v) ? v : 1; pictureScaleR.current = n; setPictureScaleState(n); },
    /** The reader of the picture's tiles, for the Measure tool's edge search (null: none). */
    setTileFetch: (f: Fetch | null) => { tileFetchR.current = f; },
    /** The selection is being moved, resized or turned. */
    transforming,
    isEditing: editor !== null || cropDraft !== null || transforming,
    // App / layer wiring
    displayDoc, mainDoc, canvasBindings,
    /** The document's languages (null: only one), the picture of the one shown (null: the main picture), and its open document. */
    languages, languagePicture, languageDoc, setLanguageDoc,
    /** Reads the whole history in `lang`. Not an undo step: only the view changes. */
    showLanguage: (lang: string) => stepHistory((s) => { const n = historyShowLanguage(s, lang); return n === s ? null : n; }),
    /** A change of the document's languages (languages/languages.ts): one undo step, none when nothing changes. */
    changeLanguages: (fn: (l: Annotation[]) => Annotation[]) => commit((s) => { const list = fn(s.list); return list === s.list ? s : historyPush(s, list); }),
    draft, editor, marquee, marqueeShape, docSize: displayDoc,
    cancelText, commitText,
    addDemo: () => { const d = docR.current; if (d) push((l) => [...l, ...demoAnnotations(d.width, d.height)]); },
    /** The whole undo state (used for per-image persistence). */
    snapshot: (): History => h,
    restore: (n: History | null) => { const s = n ?? EMPTY_HISTORY; hR.current = s; setH(s); setStepStartState(MIN_STEP); setStepFaded(0); resetTransient(); },
    reset: () => { hR.current = EMPTY_HISTORY; setH(EMPTY_HISTORY); setStepStartState(MIN_STEP); setStepFaded(0); resetTransient(); },
  };
  const check: AnnotatorApi = api; void check;
  return api;
}

export type Annotator = ReturnType<typeof useAnnotator>;
