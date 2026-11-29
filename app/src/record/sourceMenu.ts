// The menus behind the small arrows next to Microphone and Camera in the recording bar. Native menus: the bar's window is
// only as big as its rows, an HTML menu would not fit in it.
import { isTauri } from '../lib/backend';

/** A source in the menu; `id` null is the default source. */
export interface SourceChoice { id: string | null; label: string }

/** Shows `choices` under `anchor`, `current` checked (the default one when `current` is not listed), the default source
 *  set apart from the others. `note`: a greyed line at the end. Resolves once the menu is up (it closes on its own). */
export async function popupSourceMenu(anchor: HTMLElement, choices: SourceChoice[], current: string | null, pick: (id: string | null) => void, note?: string) {
  if (!isTauri()) return;
  const [{ Menu, CheckMenuItem, MenuItem, PredefinedMenuItem }, { LogicalPosition }] = await Promise.all([import('@tauri-apps/api/menu'), import('@tauri-apps/api/dpi')]);
  const listed = choices.some((c) => c.id === current);
  const items: Awaited<ReturnType<typeof MenuItem.new | typeof CheckMenuItem.new | typeof PredefinedMenuItem.new>>[] = [];
  for (const c of choices) {
    if (c.id !== null && items.length === 1) items.push(await PredefinedMenuItem.new({ item: 'Separator' }));
    const checked = c.id === current || (c.id === null && !listed);
    items.push(await CheckMenuItem.new({ text: c.label, checked, action: () => pick(c.id) }));
  }
  if (note) {
    items.push(await PredefinedMenuItem.new({ item: 'Separator' }));
    items.push(await MenuItem.new({ text: note, enabled: false }));
  }
  const menu = await Menu.new({ items });
  const r = anchor.getBoundingClientRect();
  await menu.popup(new LogicalPosition(r.left, r.bottom + 4));
}
