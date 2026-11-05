// Keyboard navigation for GridView as a pure reducer. Returns the new focused index.

export type NavKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'PageUp' | 'PageDown';

export interface NavState {
  /** Focused index, or null when nothing is focused yet. */
  index: number | null;
  count: number;
  cols: number;
  /** Rows moved by PageUp/PageDown. */
  pageRows: number;
}

const KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
export function isNavKey(key: string): key is NavKey { return KEYS.has(key); }

/**
 * - Left/Right move by one and stop at the first/last item.
 * - Up/Down move by a row; Up on the first row and Down on the last row stay put,
 *   but Down from a row above a short last row lands on the last item.
 * - PageUp/PageDown move by `pageRows` rows with the same edge rules.
 * - Home/End jump to the first/last item.
 */
export function navigate(s: NavState, key: NavKey): number | null {
  const { count } = s;
  if (count <= 0) return null;
  const cols = Math.max(1, s.cols), last = count - 1;
  if (s.index == null) return key === 'End' || key === 'ArrowUp' || key === 'PageUp' ? last : 0;
  const i = Math.min(last, Math.max(0, s.index));
  const lastRow = Math.floor(last / cols);
  const down = (rows: number) => {
    const row = Math.floor(i / cols);
    if (row >= lastRow) return i;
    return Math.min(last, i + rows * cols);
  };
  const up = (rows: number) => {
    const row = Math.floor(i / cols);
    if (row === 0) return i;
    return Math.max(i % cols, i - rows * cols);
  };
  const page = Math.max(1, s.pageRows);
  switch (key) {
    case 'ArrowLeft': return Math.max(0, i - 1);
    case 'ArrowRight': return Math.min(last, i + 1);
    case 'ArrowUp': return up(1);
    case 'ArrowDown': return down(1);
    case 'PageUp': return up(page);
    case 'PageDown': return down(page);
    case 'Home': return 0;
    case 'End': return last;
  }
}
