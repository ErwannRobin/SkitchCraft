// The `.skitchcraft` version rule, as in app/src-tauri/src/commands.rs (`DOC_VERSION`, `document_version`). Pure.
import type { Annotation } from './types';

/** The newest `.skitchcraft` version this app reads; a newer file is refused ("saved by a newer SkitchCraft"). */
export const DOCUMENT_VERSION = 3;

/**
 * The version a document holding `annotations` is written with: the lowest that can read it, so an older app still
 * opens every document it understands: the highest version one of its kinds needs. 3 with a magnifier, 2 with a
 * spotlight (apps of an older version do not know the kind: they could neither draw nor save it), else 1.
 */
export const documentVersion = (annotations: readonly Pick<Annotation, 'kind'>[]): number =>
  annotations.reduce((v, a) => Math.max(v, a.kind === 'magnifier' ? 3 : a.kind === 'spotlight' ? 2 : 1), 1);

/** Whether an app that reads `.skitchcraft` files up to version `newest` opens one of `version` (absent: version 1). */
export const readsDocumentVersion = (version: number | undefined, newest: number = DOCUMENT_VERSION): boolean => (version ?? 1) <= newest;
