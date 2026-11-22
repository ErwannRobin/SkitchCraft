// What the pixel selection's bar and keys do (docs/layers-selection.md §5): copy, cut, delete, lift into an image layer,
// colour filters and pixelate over the selected region of the picture.
import { useMemo, useRef, type RefObject } from 'react';
import type { Backend } from '../lib/backend';
import type { Adjustments, EditOp, ImageSummary, Rect, RegionShape } from '../lib/types';
import { t } from '../i18n';
import type { ImageEdits, Notify } from '../edit/useImageEdits';
import { newId } from './geometry';
import type { Annotator } from './useAnnotator';

export interface PixelOps {
  /** Copies the selected pixels to the clipboard. */
  copy(): Promise<boolean>;
  /** Copies them, then makes them transparent. */
  cut(): Promise<void>;
  /** Makes the selected pixels transparent. */
  del(): void;
  /** Moves the selected pixels into an image layer above the picture (one undo step); resolves true once it is selected. */
  lift(rect?: Rect, shape?: RegionShape): Promise<boolean>;
  /** Runs an image edit on the selection only (the picture keeps its size). */
  filter(op: EditOp): void;
  /** Covers the selection with a pixelate redaction. */
  pixelate(): void;
  /** Reddened pupils: one circle over the whole region. */
  fixRedEye(): void;
}

/** The colour presets of the Filters menu (values of the `adjust` edit, each -100..100). */
export const FILTER_PRESETS: { id: string; label: string; adjust: Partial<Adjustments> }[] = [
  { id: 'brighten', label: 'Brighten', adjust: { exposure: 20, brightness: 10 } },
  { id: 'darken', label: 'Darken', adjust: { exposure: -20, brightness: -10 } },
  { id: 'contrast', label: 'Increase contrast', adjust: { contrast: 30 } },
  { id: 'bw', label: 'Black & white', adjust: { saturation: -100 } },
  { id: 'saturate', label: 'Saturate', adjust: { saturation: 40 } },
  { id: 'warmer', label: 'Warmer', adjust: { temperature: 30 } },
  { id: 'cooler', label: 'Cooler', adjust: { temperature: -30 } },
];
export const presetOp = (p: { adjust: Partial<Adjustments> }): EditOp => ({ op: 'adjust', exposure: 0, temperature: 0, brightness: 0, contrast: 0, saturation: 0, ...p.adjust });

interface Opts {
  backend: Backend;
  annot: RefObject<Annotator>;
  edits: RefObject<ImageEdits>;
  notify: Notify;
  fail(e: unknown): void;
}

/** Stable handlers (they read the latest annotator, edits and document through refs). */
export function usePixelOps(o: Opts): PixelOps {
  const latest = useRef(o); latest.current = o;
  return useMemo<PixelOps>(() => {
    const ctx = (): { doc: ImageSummary; rect: Rect; shape: RegionShape } | null => {
      const a = latest.current.annot.current, rect = a?.pixelSelection, doc = a?.displayDoc;
      return a && rect && doc ? { doc, rect, shape: a.pixelShape } : null;
    };
    const busy = () => latest.current.edits.current?.busy ?? false;
    const copy = async (): Promise<boolean> => {
      const c = ctx(); if (!c) return false;
      try {
        await latest.current.backend.copyRegion(c.doc.docId, c.rect, c.shape);
        latest.current.notify('clipboard', t('Copied {w}×{h} to the clipboard', { w: c.rect.width, h: c.rect.height }));
        return true;
      } catch (e) { latest.current.fail(e); return false; }
    };
    const clear = (rect: Rect, shape: RegionShape, done?: (ok: boolean) => void) =>
      latest.current.edits.current?.runOp({ op: 'clear' }, undefined, { region: rect, shape, done });
    const lift = async (r?: Rect, sh?: RegionShape): Promise<boolean> => {
      const c = ctx(), rect = r ?? c?.rect, doc = c?.doc ?? latest.current.annot.current?.displayDoc;
      const shape: RegionShape = r ? sh ?? 'rect' : c?.shape ?? 'rect';
      if (!rect || !doc || busy()) return false;
      try {
        const layer = await latest.current.backend.regionImage(doc.docId, rect, shape);
        const a = latest.current.annot.current;
        if (!a || a.displayDoc?.docId !== doc.docId) return false;
        // the pixels become transparent and the layer appears in the same undo step
        return await new Promise<boolean>((resolve) => {
          latest.current.edits.current?.runOp({ op: 'clear' }, undefined, {
            region: rect, shape, add: [{ kind: 'image', id: newId(), bounds: rect, src: layer.dataUrl }],
            done: (ok) => { if (ok) latest.current.annot.current?.clearPixelSelection(); resolve(ok); },
          });
        });
      } catch (e) { latest.current.fail(e); return false; }
    };
    return {
      copy,
      cut: async () => {
        const c = ctx(); if (!c || busy()) return;
        if (await copy()) clear(c.rect, c.shape, (ok) => { if (ok) latest.current.annot.current?.clearPixelSelection(); });
      },
      del: () => { const c = ctx(); if (c && !busy()) clear(c.rect, c.shape, (ok) => { if (ok) latest.current.annot.current?.clearPixelSelection(); }); },
      lift,
      filter: (op) => { const c = ctx(); if (c && !busy()) latest.current.edits.current?.runOp(op, undefined, { region: c.rect, shape: c.shape }); },
      pixelate: () => {
        const c = ctx(); if (!c) return;
        latest.current.annot.current?.insertAnnotations([{ kind: 'redaction', id: newId(), bounds: c.rect, method: 'pixelate', shape: c.shape }]);
      },
      fixRedEye: () => {
        const c = ctx(); if (!c || busy()) return;
        // the edit sees the region as its own picture: one circle covering all of it
        const { width: w, height: h } = c.rect;
        latest.current.edits.current?.runOp({ op: 'redEye', eyes: [{ x: w / 2, y: h / 2, radius: Math.hypot(w, h) / 2 }] }, undefined, { region: c.rect });
      },
    };
  }, []);
}
