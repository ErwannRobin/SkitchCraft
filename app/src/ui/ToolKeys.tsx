// The current tool's keys, as faint text on the left of the image (advanced mode with "Show shortcuts" on).
import { t } from '../i18n';
import { TOOL_KEYS, type PenVariant, type ShapeVariant, type ToolId } from '../annotate/toolState';
import { TOOL_LABEL } from './commands';
import { fmt } from './ShortcutsSheet';
import { useKeysShown } from './shortcutHints';

const SNAP_RATIO = 'Snap to 1:1, 4:3, 3:2, 16:9, 2:1';
const SNAP_ANGLE = 'Snap the angle: 0°, 30°, 45°, 60°, 90°…';
const STRAIGHT_LINE = 'Straight line, angle snapped: 0°, 30°, 45°, 60°, 90°…';
const STRAIGHT_ARROW = 'Straight arrow, angle snapped: 0°, 30°, 45°, 60°, 90°…';
const ESC_TOOL = 'Back to Select';

/** The rows for a tool, keys written for macOS (`fmt` converts them): [keys, English label]. */
export function toolKeyRows(tool: ToolId, shape: ShapeVariant, selected: boolean, pen: PenVariant = 'pen'): [string, string][] {
  switch (tool) {
    case 'select': return selected
      ? [['⇧ + click', 'Add to or remove from the selection'], ['⌥ + drag', 'Drag a copy; on a corner handle, scale from the center'], ['Arrows', 'Nudge (⇧: 10 px)'],
        ['⇧ + wheel', 'Change the stroke or text size of the selection'],
        ['⌘C / ⌘X / ⌘V', 'Copy, cut, paste the selected annotations (without the picture)'], ['⌘D', 'Duplicate'], ['⌫', 'Delete'], ['Esc', 'Deselect']]
      : [['⇧ + click', 'Add to or remove from the selection'], ['⌥ + drag', 'Select pixels'], ['⇧ + drag', 'Pixel selection: snap to 1:1, 4:3, 3:2, 16:9, 2:1'],
        ['⌘ + drag', 'Elliptical pixel selection (⇧⌘: snapped)'], ['⌘A', 'Select all']];
    case 'arrow': return [['⇧ + drag', STRAIGHT_LINE], ['Esc', ESC_TOOL]];
    case 'shape': return [['⇧ + drag', shape === 'line' ? SNAP_ANGLE : SNAP_RATIO], ['Esc', ESC_TOOL]];
    case 'pen': return pen === 'pen' ? [['Esc', ESC_TOOL]] : [['⇧ + drag', pen === 'smart' ? STRAIGHT_ARROW : STRAIGHT_LINE], ['Esc', ESC_TOOL]];
    case 'redact': return [['⇧ + drag', SNAP_RATIO], ['Esc', ESC_TOOL]];
    case 'crop': return [['⇧ + drag', SNAP_RATIO], ['↩', 'Apply the crop'], ['Esc', 'Cancel']];
    case 'measure': return [['Drag', 'Measure a distance'], ['⇧ + drag', 'Keep it horizontal or vertical'], ['⌘ + drag', 'No snapping'], ['Click', 'Measure the item under the pointer'], ['⌥', 'Show the item under the pointer'],
      ['Arrows', 'Move the end point (⇧: 10 px)'], ['⌥ + arrows', 'Move the start point'], ['↩', 'Copy the size'], ['Space / ⇧↩', 'Stamp on the picture'], ['Esc', 'Clear, then back to Select']];
    default: return [['Esc', ESC_TOOL]];
  }
}

export function ToolKeys({ tool, shape, pen, selected, mac }: { tool: ToolId; shape: ShapeVariant; pen: PenVariant; selected: boolean; mac: boolean }) {
  if (!useKeysShown()) return null;
  const rows = toolKeyRows(tool, shape, selected, pen);
  return (
    <div className="tool-keys" aria-hidden="true">
      <p className="tool-keys-name">{t(TOOL_LABEL[tool])} {TOOL_KEYS[tool] && <span>{TOOL_KEYS[tool].toUpperCase()}</span>}</p>
      {rows.map(([k, label]) => <p key={k}><span>{fmt(k, mac)}</span>{t(label)}</p>)}
    </div>
  );
}
