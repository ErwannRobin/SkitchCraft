# Skitch-style workspace (UI v2)

The annotation workspace mirrors the layout and interaction model of the classic Skitch app on macOS. The goal is the same "open, mark up, copy, move on" immediacy (PRD §3.1, Mode 2). UI v2 adds a control mode, gestures, emoji stickers, image commands and the usual modern affordances (command palette, context menus, transform handles).

**Originality rule:** we reuse layout and interaction *patterns* only. No Evernote name, Skitch/Evernote logo, icon artwork, sign-in prompt or copy appears in the product. The product is named **SkitchCraft** at the owner's request, with the owner's own app icon (`app/src-tauri/icons`, `app/src/assets/app-icon.png`). Every UI icon is drawn for this project (inline SVG, `app/src/ui/toolGlyphs.ts`). Emoji stickers use the platform's own emoji font (Apple Color Emoji, Segoe UI Emoji); the bundled Microsoft Fluent Emoji Flat artwork (MIT, `assets/emoji/LICENSE`) is the fallback where the platform has no color emoji.

**Update (UI v3):**
- *Themes:* light (default) and dark (the earlier dark palette); "Match system" by default, switchable in Settings → Appearance and the command palette.
- *Top bar:* document menu (left); Capture and Open split buttons (center); an **Advanced** on/off switch, Copy, Export, Clear, Inspector, Stickers and the app menu (right). Image commands no longer crowd the top bar: the switch shows or hides a second bar with them (persisted). *Replace image* and *Crop* left the bar (command palette and context menu; crop stays a tool).
- *Tool strip:* new filled glyphs; option flyouts are icon-only bands attached to the strip, without separators.
- *Cursor:* drawing tools show a crosshair with the tool's glyph floating at its top right, in the current ink color. With a drawing tool (arrow, shape, pen, redact) hovering an element shows the move cursor and dragging moves it, without leaving the tool.
- *Drag tab:* a light tab under the status bar; dragging it carries the flattened image (current export format) into another app as a file (`tauri-plugin-drag`), clicking exports. On macOS the window is transparent below the status bar so the tab hangs out of the window.
- *Closing an image* no longer asks; ⌘Z (or the toast's Undo) brings it back with its annotations and history.
- *Pixelate:* finer blocks, max(6, ceil(max(w, h) / 24)).

**Update (UI v4):**
- *No select tool:* the strip has no select button. Clicking the picked tool again puts it down (control mode). Tools with variants open their flyout from the corner triangle, a long press or a right-click.
- *Any tool can edit:* with a drawing tool, pressing an element moves it, and the selection's handles (resize, rotate, bend) stay draggable. Double-clicking a stamp edits its text.
- *Options bar* above the image: with the crop tool, ratio chips, a portrait switch, the width × height in px, Cancel and Apply (the crop flyout is gone). With a selection, the element's own settings: shape and fill (shapes), background (text), size, text and icon (stamps), effect and shape (obscured areas). The color and the border are only in the strip, whose color, border and size wells show the selection's values; ⌫ or the context menu deletes.
- *Transparent* is the last choice of the strip's color well: only the border is drawn and the picture shows through the rest. Such an element always has a border (none becomes white). Highlights, stamps and edited PDF lines cannot be transparent.
- *Arrows* bend along a circular arc through the bend point (`arrowCenter` / `Curve::new`), so even extreme bends stay smooth. With two bend points, a smooth S-shaped curve.
- *The arrow tool* follows the pointer: the arrow comes out straight, with one bend or with two (`annotate/arrowPath.ts`); ⇧ keeps it straight.
- *Obscure tool:* rectangle or round (an ellipse, `RedactionShape::Ellipse`). The solid "redact" option left the UI; old documents still render it.
- *Stamps:* Approved, Rejected, Warning (orange), Info (blue), Notice (purple), Love (pink), Confidential (black), On hold (gray), using the new symbols `info`, `flag`, `lock` and `pause`. Step numbers is a separate tool button, not a stamp.
- *Light theme* follows the original's light mode: a light tool strip with dark glyphs, the picked tool in a dark well, and a mid-gray canvas (#939396).

## Layout

```text
┌────────────────────────────────────────────────────────────────────────────────┐
│ ●●● ▣ photo.png ▾   [⤓ Open ▾] │ ✂︎BG ⇱Upscale▾ ⇄Replace ⌗Crop ⤢Extend ⊿Straighten ◉Eyes │ ⧉ ⇪ 🗑 ☺ │ top bar 44
├────┬──────────────────────────────────────────────────────────────┬─────────────┤
│ ↖  │                                                              │ 🔍 Search    │
│ ➚  │                                                              │ Recent       │
│ a  │                     image canvas                             │ 😀👍❤️✅…     │
│ ▢◢ │        (dark backdrop, image centered, soft border)           │ Smileys …    │
│ ✎◢ │                                                              │ ─────────── │
│ ▦◢ │                                                              │ Stamps       │
│ ⌗  │                                                              │ [Approved]   │
│ ── │                                                              │ [Rejected]   │
│ ●◢ │  color                                                      │ [① Step]     │
│ ◌◢ │  border                                                      │             │
│ ⊘◢ │  size                                                        │  (264 px,   │
│    │                                                              │ collapsible)│
├────┴──────────────────────────────────────────────────────────────┴─────────────┤
│ 100% ▾  photo.png  .png ▾            ╭──[▤]──╮            1234 × 567  ▦  ▤  ⓘ   │ status bar 28
└────────────────────────────────────────────────────────────────────────────────┘
```

- **Top bar.**
  - Left: on macOS the window uses an overlay title bar, so the traffic lights sit inside the top bar (leave 78 px; none in fullscreen). Then the document name with a menu (Reveal, Close).
  - Center-left: the *Open* split button (Open image… / Open folder…). This is the slot where screen capture lands in PRD Phase 2.
  - Center: the **image commands** group (see below). Icon + short label; labels collapse to icons when the window is narrow, then overflow into a "More ▾" menu.
  - Right: *Copy* (flattened image to the clipboard), *Export…*, *Clear annotations* (undoable), and the emoji panel toggle.
  - Empty top-bar space drags the window (`data-tauri-drag-region`).
- **Tool palette** (left, 56 px, vertically centered).
  - Tools: select, arrow, text, shape◢, pen◢, redact◢, crop, measure (advanced mode only). The stamp tool is gone: stickers live in the right panel.
  - A divider, then color◢, border◢, size◢ and, in advanced mode only, style◢.
  - ◢ marks a button with a popover. Clicking the active tool, or its corner, opens it.
- **Right panel** ("Stickers", 264 px, collapsible with its toggle or `E`; the state persists per viewer).
  - Search field (name and keywords), "Recent" row (last 16 used, per viewer), category tabs, then a grid of emoji (44 px cells).
  - "Stamps" section: *Approved* and *Rejected* label stamps, and *Step marker* (numbered 1, 2, 3…).
  - Click an emoji or stamp: it is placed at the center of the visible canvas, selected, and the tool switches to select (control mode), so pinch and rotate apply to it at once.
  - Drag an emoji or stamp onto the canvas: a ghost follows the pointer and it is placed where it is dropped. Implemented with pointer events, not HTML5 drag and drop (Tauri's file-drop handler disables HTML5 drag and drop on Windows).
  - *Step marker* arms the `marker` tool: each canvas click places the next number until Esc.
- **Canvas.** Dark backdrop with the image centered. The empty state invites dropping an image, pressing ⌘O, or ⌘K, and lists recent files.
- **Status bar.**
  - Left: zoom menu (Fit, 50, 100, 200, 400 %), file name (with an "edited" dot after image edits), export format (.png / .jpg).
  - Center: a raised **drag tab**. A click exports; dragging out to other apps follows in Phase 2 with native drag support.
  - Right: dimensions, then toggles for the filmstrip, the performance HUD and the shortcuts sheet.
- **Filmstrip.** Hidden by default. It opens automatically when a folder is opened, or via its toggle. The HUD is hidden by default (⇧⌘H).

## Modes

- **Control mode** is the select tool. **Esc** always leads there: it first cancels whatever is in progress (text editor, drag, crop draft, an armed placement, an image-command mode), and if nothing is in progress it switches the tool to select. In control mode, Esc clears the selection.
- In control mode every annotation can be selected and moved, whatever its kind:
  - Click selects (topmost hit); ⇧-click adds or removes; ⌘A selects all.
  - Dragging on empty canvas draws a marquee; annotations whose bounds intersect it are selected (⇧ adds).
  - Dragging a selected annotation moves the whole selection; ⌥-drag duplicates first.
  - Arrow keys nudge the selection by 1 px (⇧: 10 px, in screen px converted to document px). Without a selection, ←/→ change image.
  - Double-click a text annotation to edit it.
- Drawing tools keep the tool active after each annotation (Skitch behavior).

## Selection and transform handles

- **Single element with a box** (rect, ellipse, triangle, highlight, redaction): 8 resize handles in the element's own (rotated) frame, plus a rotate handle (redactions: no rotate handle).
- **Triangle:** also a round handle on its top corner, in place of the resize handle it covers. Dragging it moves that corner alone (⇧: only along the base), so
  the triangle can be of any form. It snaps over the middle and the ends of the base within 6 screen px, in simple mode too (⌘ or Ctrl held: no snapping).
  Dragged past an end of the base, the longest side becomes the base, and the box turns with it.
- **Text, marker, stamp, emoji:** 4 corner handles that scale uniformly, keeping the opposite corner in place (⌥: around the center), plus a rotate handle.
- **Arrow:** handles on both ends and a **bend handle** at the curve's midpoint (`via`). Dragging the bend handle curves the arrow; double-clicking it straightens the arrow. An arrow with two bends has two of them (`via`, `via2`); double-clicking either removes both. Dragging an end keeps the bends' relative position.
- **Pen:** box with 4 corner handles (uniform scale) and a rotate handle.
- **Multiple elements:** one axis-aligned box around them all, 4 corner handles (uniform scale, opposite corner fixed; ⌥: around the center) and a rotate handle.
- The rotate handle sits 24 screen px above the top edge. ⇧ snaps rotation to 15° steps and resize to the original aspect ratio.
- Advanced mode: dragged or resized texts, rectangles, ellipses, triangles, step numbers, stamps and emoji snap to one another,
  whatever their kind: edges and centers line up within 6 screen px, and pink guide lines show what lined up. Rotated
  elements do not snap to one another. Any element or selection also snaps to the center lines of the picture (of the
  crop when there is one). ⌘ (Ctrl) held: no snapping. Both ends of a distance of the Measure tool snap the same way, to
  unrotated elements of every kind (an arrow by its ends and their middle).
- Handles have a constant on-screen size (8 px squares, 10 px circles) and a 6 px hit tolerance; the cursor shows the action.

## Pointer, wheel and gestures

| Input | No selection | With a selection |
|---|---|---|
| Mouse wheel | Zoom around the cursor (×1.2 per notch, smooth) | Same |
| Trackpad two-finger scroll | Pan | Same |
| Shift + wheel or two-finger scroll (scroll up = bigger) | Step the size of the current tool (S to XXL, one step per notch or per 60 px of scroll) | Step each selected element from its own size, live (mixed sizes keep their differences; an element at S or XXL stays there); steps less than 600 ms apart are one undo step |
| Pinch (macOS gesture, ⌘/Ctrl + wheel, two-finger touch) | Zoom around the fingers | Scale the selection around its center (one undo step per gesture) |
| Rotate (macOS trackpad gesture, two-finger touch) | Rotate the view live; on release snap to the nearest quarter turn and apply a rotate edit (dead zone ±10°) | Rotate the selection around its center (one undo step per gesture) |
| Space + drag, middle-button drag | Pan | Pan |
| Double-click empty canvas | Toggle Fit / 100% (control mode only) | — |
| Right-click | Context menu | Context menu (right-clicking an unselected element selects it first) |

- Mouse wheel vs trackpad is detected per event: `deltaMode` lines/pages, or whole-number deltas of 50+ px with no horizontal component, or `wheelDeltaY` multiples of 120, mean a mouse wheel. The detection can be overridden in the command palette ("Wheel: zoom / pan / auto").
- Shift + wheel changes the size only where the size control applies (a drawing tool other than crop, obscure or highlight, or a selection with a sized element); elsewhere it pans as before. macOS turns Shift + mouse wheel into a horizontal scroll, so the larger axis counts.
- WebView2 (Windows) exposes no trackpad rotation gesture; on Windows use the rotate handle, the context menu or ⌘R/⌘L (Ctrl+R/Ctrl+L).

## Image commands

All run on-device (decision D11) and are undoable like annotations (D12). While one runs, a progress bar with *Cancel* covers the canvas; other commands are disabled.

| Command | Flow |
|---|---|
| Remove background | Runs at once (`auto`: Apple Vision on macOS 14+, else plain-background flood fill). The toast names the method |
| Upscale ▾ | 2× or 4×. Disabled if the result would exceed the engine limit |
| Replace… | Picks another image; it becomes the base image and the annotations stay, scaled by min(newW/oldW, newH/oldH) from the top-left |
| Crop | Arms the crop tool (non-destructive session crop used by export and copy) |
| Extend… | Popover: +10% / +25% on every side, square canvas, 16:9 canvas, or custom px per side. The new canvas is previewed as a dashed frame around the image; Apply fills the margins (content-aware) |
| Straighten | Mode: 4 corner handles over the image (auto-detected document corners, else the image corners inset 5%), *Auto-detect* button, Enter applies a perspective correction, Esc cancels |
| Fix eyes | Mode: drag a circle over each red eye (click = default radius); circles can be removed by clicking them; Enter applies, Esc cancels |
| Rotate left / right, Flip | In the "More" menu, the command palette and the context menu (⌘L / ⌘R) |

## Command palette and other affordances

- **⌘K** opens the command palette: a centered search box over every command (tools, file, view, image commands, annotation arrange actions, panels, fullscreen, wheel mode) and recent files. Fuzzy matching on title and keywords, arrow keys + Enter, shortcuts shown on the right, Esc closes.
- **Context menu** (right-click): on a selection: Duplicate, Delete, Bring to front, Send to back, Rotate 90° left/right, Reset rotation, Edit text (text only), Straighten arrow (bent arrows). On empty canvas: Select all, Paste (none yet), Zoom to fit, Rotate image left/right.
- **Shortcuts sheet:** ⌘/ (or ?) shows every shortcut in a modal.
- **Fullscreen:** ⌘↩ (Ctrl+Enter) toggles fullscreen.
- **Toasts** may carry an action button (for example *Undo* after an image command).
- Popovers, menus, the palette and modals close on Esc and on outside click, trap focus while open, and return focus to their trigger.

## Tools and variants

| Tool | Key | Variants (popover) | Creates |
|---|---|---|---|
| Select | V, Esc | — | Control mode (see Modes) |
| Arrow | A | — | `arrow` (curved, tapered; follows the pointer; one or two bend handles when selected) |
| Text | T | — | `text` (bold, outlined); click opens the inline editor, Enter commits, ⇧Enter newline, Esc cancels; click an existing text to edit it |
| Shape | R | rounded rect (default), rect, ellipse, triangle, line | `rect` (cornerRadius max(w, 0.14·min(width, height)) or 0, kept in proportion when resized), `ellipse`, `triangle` (drawn pointing up; rotate it for another direction). Fill choice: outline (default), filled, **highlight** (a translucent area without a line, for every shape but the line), **spotlight** (every shape but the line) or **magnifier** (not for a triangle: grayed out). Spotlight: the shape keeps its outline and everything outside it is darkened by one dim layer shared by every spotlight. Dimming 10–90 % (default 55 %), one value for the whole picture. Magnifier: the shape shows what is behind it enlarged, 1.5–6× (default 2×), for the selected magnifiers or the next one drawn, with two switches: **Shadow** and **Reflection** (both on by default). Spotlight and magnifier show in advanced mode; in simple mode one shows only while it is on, to turn it off |
| Pen | P | pen (default), highlighter, smart draw | `pen` (`highlighter` flag). **Smart draw** (`annotate/recognize.ts`): on release the free drawing becomes a clean `arrow` (straight, one bend, or two for a clear S), `rect` (rounded; square when the sides are almost equal), `ellipse` (circle when almost round) or `triangle` (a side almost level or upright becomes so, else it keeps its angle), each with the stroke width of its own tool, never filled; when in doubt it stays a `pen`. The drawing and its clean shape are two history steps: undo brings the drawing back and offers the shapes with their similarity (each has its own score) until any other action or Esc. ⇧: a straight arrow, angle snapped. |
| Redact | B | pixelate "obscure — not secure" (default), solid "redact — secure" | `redaction`. The live preview while dragging shows the real pixelation. Redactions affect the image only, never other annotations |
| Crop | C | — | Session crop rect: Enter applies, Esc cancels; used by export and copy |
| Measure (advanced mode only) | M | — | Nothing in the document: an overlay of the tool, never saved or exported. Drag: a distance (width, height, straight distance; ⇧ keeps it horizontal or vertical). Click: the item under the pointer, its edges found in the picture's pixels (⌥ previews it); tolerance 0–96, default 16. Values in document px (= exported px), and in logical px when the picture has a scale (automatic from an `@2x` name or a capture's resolution, or 1x / 2x / 3x). Arrows move the end point (⇧: 10 px, ⌥: the start point), ↩ copies the size, Space (tapped; held, it pans) or ⇧↩ stamps it as dimension arrows made of two `arrow`s and a `text` (no new annotation kind). The readout has both actions: a click on the values copies (copy icon on hover), the stamp icon in its top right corner stamps. The options bar has the scale and the tolerance only: a stamp takes the current color, border and size. Esc clears then leaves |
| Step marker | N (or right panel) | — | `marker`, numbered in placement order |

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

- **Border (halo) color:** White (default), Black, None, then the palette colors. It applies to new annotations and, like color and size, restyles the selection.
- **Style** (advanced mode only): Clean (default) or Draft, which makes arrows, lines, shapes, pen strokes, step markers and stamps look drawn by hand, in chalk, and writes texts, step numbers and stamp labels in a handwritten font (Community Sans). It applies to new annotations and restyles the selection; both styles can be mixed in one picture. Highlights (the highlighter too), emoji, pictures and obscured areas do not change; the button is grayed out for them. In simple mode new annotations are clean, and the ones already in Draft keep their look.
- **Sizes** S, M, L, XL scale the base width w₀ = max(2, round(min(imageW, imageH) / 300)) by 0.6, 1, 1.6 and 2.4.
- **Derived sizes:**

  | Element | Size |
  |---|---|
  | Arrow width | 3·w |
  | Shape and pen stroke | w |
  | Highlighter | 6·w, alpha 115 |
  | Text size | 8·w |
  | Marker and stamp radius | 5·w |
  | Emoji size (box side) | 14·w |

- **Finish:** halo in the border color and a soft shadow, as specified in the geometry rules in [prototype-architecture.md](../phase0/prototype-architecture.md#geometry-rules-v3).
- **Chrome theme:** light gray "classic Mac annotator" look (always light, like the original app): gradient top and status bars with bezel buttons, a dark charcoal tool strip whose active tool is drawn in the current ink color (light well for very dark inks), a mid-gray canvas (#b3b3b6, kept in sync with the WebGL clear color in viewer/renderer.ts), a raised dark drag tab with a grip, and a hot-pink accent (#d42a62, dark enough for white text at 4.5:1); menus and the command palette highlight in system blue. Design tokens live in CSS custom properties in styles.css. Motion: 120–180 ms ease-out for popovers and panels, disabled under `prefers-reduced-motion`.

## Keyboard

⌘ is Ctrl on Windows.

| Shortcut | Action |
|---|---|
| ⌘K | Command palette |
| ⌘O / ⇧⌘O | Open image / open folder |
| ⌘C | Copy the flattened image (when nothing editable is focused) |
| ⌘S / ⇧⌘S | Export |
| ⌘Z / ⇧⌘Z | Undo / redo (annotations and image commands) |
| ⌘A | Select all annotations |
| ⌘D | Duplicate the selection |
| ⌫ | Delete the selection |
| ⌘] / ⌘[ | Bring forward / send backward (⇧: to front / to back) |
| Arrows | Nudge the selection (⇧: 10 px); without a selection ←/→ change image |
| ⌘0 / ⌘1 / ⌘= / ⌘− | Fit / actual size / zoom in / zoom out |
| ⌘L / ⌘R | Rotate image left / right |
| ⌘↩ | Toggle fullscreen |
| ⌘/ or ? | Shortcuts sheet |
| V A T R P B C N | Tools (N = step marker) |
| E | Toggle the stickers panel |
| ⇧⌘H | Toggle the HUD |
| Esc | Cancel what is in progress, else switch to control mode, else deselect |

**Update (UI v5):**
- *Languages:* the interface comes in 22 languages (`app/src/i18n`; the English text is the key, with English as the fallback). The default follows the system language; Settings → Language changes it. The native macOS menu bar and some rare messages are still in English.
- *Images and ⌘Z:* ⌘W closes the image (back to the start screen) and ⇧⌘W closes the window. Closed images, and images replaced by a screenshot or a pasted image, are parked (up to 6). Once an image has nothing left to undo, ⌘Z brings back the one before it.
- *Restart:* the image open when the app quits (a file, not edited) reopens at the next start with its annotations but without their undo history (localStorage `sc.lastImage`).
- *Stamps:* recoloring a stamp switches it to the symbol of that color (green ✓, red ✕, orange !, blue i, purple flag, pink ♥, black lock, gray pause), and to that stamp's default text unless the text was customized.
- *Side panel:* no Stickers/Info switch; the top bar buttons pick the panel.
- *macOS window:* no native shadow (it outlined the transparent area around the tab); a hairline marks the window edge, and zones along the visible bottom edge and corners resize the window.
- Obscured areas no longer show an "obscure" label on hover, and the tool badge on the cursor is the size of the strip's icons.

**Update (UI v6, obscure tool):**
- *Effects:* Pixelate, or Remove (`RedactionMethod::Erase`): the area becomes a Coons-patch blend of the colors just outside it. Sides at the image edge are interpolated from their corners, so the hidden pixels are never read. Both effects come as a rectangle or round. Pick them in the tool's flyout, or change them for a selected area in the options bar (Effect, Shape).
- *Squares* follow the smaller side: block = max(4, ceil(min(w, h) / 6)), in both the UI and the exporter.
- *Preview:* computed from a shared tile cache with deduplicated requests, rebuilt as soon as the tiles are cached. Until the first result arrives, the previous preview stays (stretched); the gray hatched placeholder is gone.
- *Icons:* a loose cluster of shaded squares (after the original's pixelate icon); the round variant is a borderless round cluster; Remove uses fading bands and rings.

**Update (UI v7, window edge and drag tab):**
- *macOS resizing:* native resizing is off (its edge sat in the transparent area under the tab, and tao cannot start a native resize on macOS). Zones along the visible border and corners (`WindowEdges` in App.tsx) resize the window through `set_window_frame`. When the window shrinks, the page is laid out at the new size before the window gets smaller, so the tab is never cut.
- *Drag tab:* one SVG drawn after the original: a light body with smooth flared shoulders and no outline, a soft shade along the bottom, embossed grip lines on both sides, and a page with a folded corner and a pink format band.

**Update (media viewer):**
- *Formats:* animated GIF, APNG, animated WebP, AVIF (still or animated) and videos (MP4, M4V, MOV, WebM; MKV and others when the web view can play them) open in a media viewer instead of the tile canvas. `sc_engine::probe_media` decides; still GIF / PNG / WebP stay with the image engine. The web view plays the file through Tauri's asset protocol, allowed per opened file (`open_media`). Opening a video checks for media before the folder routing, so a file the folder listing does not show still opens as a file.
- *Rotate / flip:* ⌘L / ⌘R, the advanced bar and the command palette turn and mirror the picture instantly (CSS). The transform is a horizontal mirror, then a clockwise turn (`media/transform.ts`). ⌘Z steps back through rotations, then to the image the media replaced. Annotation tools are off.
- *Save (⌘S / ⇧⌘S) and drag-out* write a rotated / flipped copy in the same format:
  - GIF, APNG and animated WebP are re-encoded frame by frame.
  - MP4 / MOV / M4V / 3GP are rewritten losslessly: only the video track's display matrix (tkhd) changes.
  - WebM, MKV and AVIF go through `ffmpeg` when it is installed; without it, saving them is refused with a clear message.
- *Not yet:* annotating animations or videos, copying them to the clipboard, and showing videos in the folder grid or filmstrip.
