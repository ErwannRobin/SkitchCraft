export interface LevelInfo { width: number; height: number; cols: number; rows: number }
export interface ImageSummary {
  docId: number; path: string; fileName: string; format: string; fileSize: number;
  width: number; height: number; tileSize: number; levels: LevelInfo[];
  exifOrientation: number; iccProfile: string | null; colorConverted: boolean;
  sourceBitDepth: number; hasAlpha: boolean;
  timings: { decodeMs: number; orientMs: number; colorMs: number; pyramidMs: number; totalMs: number };
  memoryBytes: number; fromCache: boolean;
  /** v3: true for an in-session result of `edit_image` (backed by a temp file; `path` is that file). */
  derived?: boolean;
}
export interface FolderEntry { path: string; name: string; size: number; modifiedMs: number }
export interface FolderListing { listingId: number; folder: string; entries: FolderEntry[]; selectedIndex: number | null }
export interface ExportReport {
  outPath: string; width: number; height: number; renderMs: number; encodeMs: number;
  bytes: number; redactionsVerified: boolean; warnings: string[];
}
export interface EngineStats {
  openImages: number; residentBytes: number; budgetBytes: number;
  tilesServed: number; avgTileMs: number; thumbsServed: number; avgThumbMs: number;
}
export interface CmdError {
  code: 'not_found' | 'unsupported' | 'too_large' | 'decode_failed' | 'io' | 'invalid' | 'redaction_failed'
    | 'cancelled' | 'busy' | 'unavailable';
  message: string;
}

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type Color = { r: number; g: number; b: number; a: number };
export type Stroke = { color: Color; width: number };
export type StampSymbol = 'check' | 'cross' | 'heart' | 'star' | 'question' | 'exclamation';

/**
 * Annotation model v3 (contract: docs/phase0/prototype-architecture.md, "vw-annotate").
 * - `rotation`: degrees, clockwise on screen, around the kind's pivot (absent = 0).
 * - `outline`: halo ("border") colour; absent = opaque white; alpha 0 = no halo.
 * - arrow `via`: point the centreline passes through at t = 0.5 (absent/null = straight).
 */
export type Annotation =
  | { kind: 'arrow'; id: string; start: Point; end: Point; stroke: Stroke; via?: Point | null; outline?: Color }
  | { kind: 'rect'; id: string; bounds: Rect; stroke: Stroke | null; fill: Color | null; cornerRadius: number; rotation?: number; outline?: Color }
  | { kind: 'ellipse'; id: string; bounds: Rect; stroke: Stroke | null; fill: Color | null; rotation?: number; outline?: Color }
  | { kind: 'text'; id: string; position: Point; content: string; color: Color; size: number; background: Color | null; rotation?: number; outline?: Color }
  | { kind: 'marker'; id: string; position: Point; number: number; color: Color; radius: number; rotation?: number; outline?: Color }
  | { kind: 'stamp'; id: string; position: Point; symbol: StampSymbol; color: Color; radius: number; label: string | null; rotation?: number; outline?: Color }
  | { kind: 'emoji'; id: string; center: Point; size: number; glyph: string; rotation?: number; outline?: Color }
  | { kind: 'highlight'; id: string; bounds: Rect; color: Color; rotation?: number }
  | { kind: 'redaction'; id: string; bounds: Rect; method: 'solid' | 'pixelate' }
  | { kind: 'pen'; id: string; points: Point[]; stroke: Stroke; highlighter: boolean; outline?: Color };
export type AnnotationKind = Annotation['kind'];
export interface CopyReport { width: number; height: number; renderMs: number; redactionsVerified: boolean; warnings: string[] }

// ------------------------------------------------------------ image edits (v3)

/** Quad corners in document px, ordered top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];
export interface RedEye { x: number; y: number; radius: number }
export type RemoveBackgroundMethod = 'auto' | 'vision' | 'flat';
/** One destructive image operation. The result is a new derived document; annotations are mapped by the UI. */
export type EditOp =
  | { op: 'rotate'; quarterTurns: 1 | 2 | 3 }                     // clockwise
  | { op: 'flip'; axis: 'horizontal' | 'vertical' }
  | { op: 'crop'; rect: Rect }
  | { op: 'extend'; left: number; top: number; right: number; bottom: number } // px, content-aware fill
  | { op: 'upscale'; factor: 2 | 4 }
  | { op: 'perspective'; quad: Quad }
  | { op: 'redEye'; eyes: RedEye[] }
  | { op: 'removeBackground'; method: RemoveBackgroundMethod };
export interface EditResult {
  summary: ImageSummary;
  /** Human-readable notes (method used, "no red-eye found", quality caveats). */
  notes: string[];
}
export interface DocumentQuad { quad: Quad | null; confidence: number }
export interface EditCapabilities {
  /** Methods usable on this machine, best first ('vision' = Apple Vision, macOS 14+). */
  removeBackground: Exclude<RemoveBackgroundMethod, 'auto'>[];
  /** Largest output in pixels an edit may produce. */
  maxPixels: number;
}
export interface EditProgress { fraction: number; stage: string }
