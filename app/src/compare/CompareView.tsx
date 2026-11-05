// Side-by-side comparison with synchronized zoom (PRD P1 "Image comparison"). Contract: docs/p1-foundations.md "UI (viewer)".
// Owner: viewer agent. This stub only fixes the props so App.tsx can be wired in parallel.
import type { Backend } from '../lib/backend';
import type { ImageSummary } from '../lib/types';

/** View independent of image size: `zoom` = scale / fit scale; `fx`, `fy` = viewport centre as fractions of the image. */
export interface NormView { zoom: number; fx: number; fy: number }

export interface CompareViewProps {
  backend: Backend;
  left: ImageSummary;
  right: ImageSummary;
  onClose(): void;
  onSwap(): void;
}

export function CompareView({ left, right, onClose }: CompareViewProps) {
  return (
    <div className="compare-view" role="region" aria-label="Compare images">
      <p>{left.fileName} ↔ {right.fileName}</p>
      <button type="button" onClick={onClose}>Close</button>
    </div>
  );
}
