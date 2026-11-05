export interface LevelInfo { width: number; height: number; cols: number; rows: number }
export interface ImageSummary {
  docId: number; path: string; fileName: string; format: string; fileSize: number;
  width: number; height: number; tileSize: number; levels: LevelInfo[];
  exifOrientation: number; iccProfile: string | null; colorConverted: boolean;
  sourceBitDepth: number; hasAlpha: boolean;
  timings: { decodeMs: number; orientMs: number; colorMs: number; pyramidMs: number; totalMs: number };
  memoryBytes: number; fromCache: boolean;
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
  code: 'not_found' | 'unsupported' | 'too_large' | 'decode_failed' | 'io' | 'invalid' | 'redaction_failed';
  message: string;
}

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type Color = { r: number; g: number; b: number; a: number };
export type Stroke = { color: Color; width: number };
export type StampSymbol = 'check' | 'cross' | 'heart' | 'star' | 'question' | 'exclamation';
export type Annotation =
  | { kind: 'arrow'; id: string; start: Point; end: Point; stroke: Stroke }
  | { kind: 'rect'; id: string; bounds: Rect; stroke: Stroke | null; fill: Color | null; cornerRadius: number }
  | { kind: 'ellipse'; id: string; bounds: Rect; stroke: Stroke | null; fill: Color | null }
  | { kind: 'text'; id: string; position: Point; content: string; color: Color; size: number; background: Color | null }
  | { kind: 'marker'; id: string; position: Point; number: number; color: Color; radius: number }
  | { kind: 'stamp'; id: string; position: Point; symbol: StampSymbol; color: Color; radius: number; label: string | null }
  | { kind: 'highlight'; id: string; bounds: Rect; color: Color }
  | { kind: 'redaction'; id: string; bounds: Rect; method: 'solid' | 'pixelate' }
  | { kind: 'pen'; id: string; points: Point[]; stroke: Stroke; highlighter: boolean };
export interface CopyReport { width: number; height: number; renderMs: number; redactionsVerified: boolean; warnings: string[] }
