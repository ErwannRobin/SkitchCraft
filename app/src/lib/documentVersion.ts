// The `.skitchcraft` version rule, as in app/src-tauri/src/commands.rs (`DOC_VERSION`, `document_version`). Pure.
import type { Annotation } from './types';

/** The newest `.skitchcraft` version this app reads; a newer file is refused ("saved by a newer SkitchCraft"). */
export const DOCUMENT_VERSION = 2;

/**
 * The version a document holding `annotations` is written with: the lowest that can read it, so an older app still
 * opens every document it understands. 2 with a spotlight (version 1 apps do not know that kind), else 1.
 */
export const documentVersion = (annotations: readonly Pick<Annotation, 'kind'>[]): number =>
  (annotations.some((a) => a.kind === 'spotlight') ? 2 : 1);
