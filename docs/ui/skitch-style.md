# Skitch-style workspace (UI v1)

The annotation workspace mirrors the layout and interaction model of the classic Skitch app on macOS. The goal is the same "open, mark up, copy, move on" immediacy (PRD §3.1, Mode 2).

**Originality rule:** we reuse layout and interaction *patterns* only. No Skitch or Evernote name, logo, icon artwork, sign-in prompt or copy appears in the product. Every icon is drawn for this project (inline SVG), and the product name stays our own.

## Layout

```text
┌──────────────────────────────────────────────────────────────────────┐
│ ▣ photo.png ▾            [ ⤓ Open  ▾ ]                    ⧉  ⇪  🗑  │  top bar (44 px)
├────┬─────────────────────────────────────────────────────────────────┤
│ ↖  │                                                                 │
│ ➚  │                                                                 │
│ a  │                       image canvas                              │
│ ▢◢ │           (dark backdrop, image centred, soft border)           │
│ ✎◢ │                                                                 │
│ ✓◢ │                                                                 │
│ ▦◢ │                                                                 │
│ ⌗  │                                                                 │
│ ── │                                                                 │
│ ●◢ │                                                                 │
│ ⊘◢ │                                                                 │
├────┴─────────────────────────────────────────────────────────────────┤
│ 100% ▾  photo.png  .png ▾          ╭──[▤]──╮          1234 × 567  ▦ │  status bar (28 px) + drag tab
└──────────────────────────────────────────────────────────────────────┘
```

- **Top bar.**
  - Left: document name with a menu (Reveal, Close).
  - Centre: a split button. The primary action is *Open image…*; the menu adds *Open folder…*. This is the slot where screen capture lands in PRD Phase 2.
  - Right, as icon buttons: *Copy* (flattened image to the clipboard), *Export…*, and *Clear annotations* (undoable).
- **Tool palette** (left, 56 px, vertically centred).
  - Tools: select, arrow, text, shape◢, pen◢, stamp◢, redact◢, crop.
  - A divider, then colour◢ and size◢.
  - ◢ marks a tool with variants. Clicking the active tool, or its corner, opens a popover.
- **Canvas.** Dark backdrop with the image centred. The empty state invites dropping an image or pressing ⌘O.
- **Status bar.**
  - Left: zoom menu (Fit, 50, 100, 200, 400 %), file name, export format (.png / .jpg).
  - Centre: a raised **drag tab**. A click exports; dragging out to other apps follows in Phase 2 with native drag support.
  - Right: dimensions and toggles for the filmstrip and the performance HUD.
- **Filmstrip.** Hidden by default. It opens automatically when a folder is opened, or via its toggle. The HUD is hidden by default (⇧⌘H).

## Tools and variants

| Tool | Key | Variants (popover) | Creates |
|---|---|---|---|
| Select | V | — | Click selects; drag moves; Delete removes; drag on empty canvas pans |
| Arrow | A | — | `arrow` (tapered) |
| Text | T | — | `text` (bold, white halo); inline editor, Enter commits, ⇧Enter newline, Esc cancels |
| Shape | R | rounded rect (default), rect, ellipse, highlight box | `rect` (cornerRadius 2.5·w or 0), `ellipse`, `highlight` |
| Pen | P | pen (default), highlighter | `pen` (`highlighter` flag) |
| Stamp | S | check (default), cross, heart, star, question, exclamation, "Approved", "Rejected", numbered marker | `stamp` (label for Approved/Rejected), `marker` |
| Redact | B | pixelate "obscure — not secure" (default), solid "redact — secure" | `redaction` |
| Crop | C | — | Session crop rect: Enter applies, Esc cancels; used by export and copy |

Space + drag pans with any tool. ←/→ change image when no text editor is focused.

## Style

- **Palette:**

  | Name | RGB |
  |---|---|
  | Pink (default) | 240, 50, 110 |
  | Red | 232, 48, 48 |
  | Orange | 255, 149, 0 |
  | Yellow | 255, 204, 0 |
  | Green | 52, 199, 89 |
  | Blue | 10, 132, 255 |
  | Purple | 175, 82, 222 |
  | Black | 28, 28, 30 |
  | White | 255, 255, 255 |

- **Sizes** S, M, L, XL scale the base width w₀ = max(2, round(min(imageW, imageH) / 300)) by 0.6, 1, 1.6 and 2.4.
- **Derived sizes:**

  | Element | Size |
  |---|---|
  | Arrow width | 2.2·w |
  | Shape and pen stroke | w |
  | Highlighter | 6·w, alpha 115 |
  | Text size | 8·w |
  | Marker and stamp radius | 5·w |

- **Finish:** white halo and soft shadow, as specified in the geometry rules in [prototype-architecture.md](../phase0/prototype-architecture.md#geometry-rules-v2).
- **Chrome theme:** dark by default (window #1f1f1f, bars #2a2a2a, palette #262626, canvas #2b2b2b, separators #111), with a light variant under `prefers-color-scheme: light`. Controls get visible focus rings and tooltips that show their shortcut.

## Keyboard

| Shortcut | Action |
|---|---|
| ⌘O / ⇧⌘O | Open image / open folder |
| ⌘C | Copy the flattened image (when nothing editable is focused) |
| ⌘S / ⇧⌘S | Export |
| ⌘Z / ⇧⌘Z | Undo / redo |
| ⌫ | Delete the selection |
| ⌘0 / ⌘1 / ⌘= / ⌘− | Fit / actual size / zoom in / zoom out |
| V A T R P S B C | Tools |
| ⇧⌘H | Toggle the HUD |
| Esc | Cancel the draft or crop, or deselect |
