# Cloud surfaces: design tokens and components

The design system of SkitchCraft Cloud. It is part of the plan of issue #287 (section 4, quality bar). The words come
from [the cloud glossary](../i18n/cloud-glossary.md). The rest of the app follows [skitch-style.md](skitch-style.md).

## 1. Purpose and scope

**Surfaces.** Everything a user sees of the cloud:

| Where | Surfaces |
| --- | --- |
| App (Tauri + React, `app/src/`) | First-share sheet, result popover, shared chip, cloud library (sidebar, three views, preview pane), account panel, plan sheet, banners and moments |
| Site, served by the Worker (`site/src/`) | Share page and its viewer, 404/410/429/503 pages, web library, account pages (sign-in, done) |
| Site, static (`site/public/`) | `/cloud`, `/pricing` |
| Mail | Uses the colours and type of this file where mail clients allow (inline styles, no custom properties) |

**The rule: one set of tokens.** App cloud surfaces and site cloud pages read the same `--sc-*` custom properties
from one CSS file (section 3). No cloud surface writes a raw colour, size or duration. The editor chrome (tool strip,
bezel buttons, canvas) keeps its own look and its own variables; a cloud surface inside the app sits on top of it like
a sheet or a popover.

**Why.** Today the share page (`site/public/share.css`) has its own palette, the site (`site/public/styles.css`)
another, and the app a third. The same action looks different in each place.

## 2. Tokens

Values were taken from the app (`app/src/styles.css`) first, then from `share.css`. All contrast ratios below are
WCAG 2.2 ratios computed from the sRGB values (text needs 4.5:1, large text and UI parts 3:1).

### 2.1 Colour

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--sc-bg` | `#ffffff` | `#1c1c1e` | Page, sheet, popover body |
| `--sc-surface` | `#f4f4f6` | `#2a2a2d` | Card, sidebar, table header, field |
| `--sc-surface-raised` | `#e9e9ec` | `#38383c` | Hover row, meter track, skeleton base |
| `--sc-text` | `#1d1d1f` | `#ececf0` | Main text |
| `--sc-text-2` | `#5a5a60` | `#b0b0b8` | Secondary text, labels, facts |
| `--sc-text-3` | `#6e6e73` | `#98989f` | Hints, placeholders. Only on `--sc-bg` or `--sc-surface` |
| `--sc-border` | `rgba(0,0,0,.12)` | `rgba(255,255,255,.14)` | Dividers and card edges (decoration only) |
| `--sc-border-strong` | `#8a8a8f` | `#7c7c84` | Edges of fields, checkboxes, switch tracks (3:1) |
| `--sc-accent` | `#d42a62` | `#d42a62` | Primary button fill, selection fill, meter fill (light) |
| `--sc-accent-hover` | `#b81f53` | `#b81f53` | Primary button hover |
| `--sc-accent-active` | `#9c1a47` | `#9c1a47` | Primary button pressed |
| `--sc-on-accent` | `#ffffff` | `#ffffff` | Text on the accent fills |
| `--sc-accent-text` | `#c4184f` | `#ff7aa3` | Links, accent words, meter fill (dark) |
| `--sc-focus` | `#d42a62` | `#ff7aa3` | Focus ring |
| `--sc-success` | `#17693c` | `#5fd28c` | Check mark, "Copied" |
| `--sc-success-bg` | `#e4f3ea` | `#173a26` | Success banner |
| `--sc-warning` | `#8a5300` | `#f5b544` | Warning icon and text, meter at 80 % (fill `#b26a00` in light) |
| `--sc-warning-bg` | `#fff2d9` | `#3d2c0c` | Warning banner (text `#7a4a00` / `#ffd58a`) |
| `--sc-danger` | `#c62828` | `#ff8a80` | Danger text and danger button fill |
| `--sc-on-danger` | `#ffffff` | `#1c1c1e` | Text on the danger fill |
| `--sc-danger-bg` | `#fde3e3` | `#4a1c1c` | Error banner (text `#8f1a1a` / `#ffb4b4`) |
| `--sc-scrim` | `rgba(0,0,0,.22)` | `rgba(0,0,0,.35)` | Behind sheets |
| `--sc-strip-bg` | `#f6f6f4` | `#f6f6f4` | The SkitchCraft strip, drawn in a preview |
| `--sc-strip-text` | `#55565a` | `#55565a` | Its words |

The strip does not change with the theme: it is part of the picture (values from `site/src/share-plans.js`, recipe
`strip-1`). If the recipe changes, these two tokens change with it.

**One accent in both themes.** The brand pink is used in light and dark. Dark keeps the fill `#d42a62` (white text
stays at 4.88:1) and uses the lighter `#ff7aa3` for accent text and the focus ring.

### 2.2 Mapping to what exists

| Token | App variable (light / dark) | `share.css` (light / dark) | Agrees? |
| --- | --- | --- | --- |
| `--sc-bg` | `--raised` `#fff` / `#38383c` | `--bg` `#fff` / `#1c1c1e` | Dark differs: app raised is lighter |
| `--sc-surface` | `--bar` `#e4e4e4` / `#2a2a2d` | `--card` `#f4f4f6` / `#2a2a2d` | Light differs |
| `--sc-text` | `--text` `#232325` / `#ececf0` | `--fg` `#1d1d1f` / `#ececf0` | Near (light) |
| `--sc-text-2` | `--muted` `#66666b` / `#98989f` | `--fg-2` `#5a5a60` / `#b0b0b8` | Differs; share is darker in light, lighter in dark |
| `--sc-border` | `--border` `.18` / `.12` alpha | `--rule` `.12` / `.14` alpha | Near |
| `--sc-border-strong` | none | none | New |
| `--sc-accent` | `--accent` `#d42a62` / **`#0a84ff` (blue)** | `--accent` `#e0245e` / `#ff7aa3` | **Differs most** |
| `--sc-accent-text` | `--brand-ink` `#8f1444` / `#5aabff` | `--accent` | Differs |
| `--sc-focus` | system blue (`--menu-hi`) / `#0a6fdb` | `--accent` | Differs |
| `--sc-success` | none | none (site `--ok` `#17693c` / `#5fd28c`) | Taken from the site |
| `--sc-warning` | none | none | New |
| `--sc-danger` | `--danger` `#c62828` / `#ff6b6b` | accent used as danger | Differs |
| `--sc-danger-bg` | `--danger-bg` `#fde3e3` / `#4a1c1c` | none | Taken from the app |
| `--sc-scrim` | `--scrim` | none | Taken from the app |

Biggest disagreement: the accent. The app is pink in light and **blue** in dark; the share page and the site are pink
in both. Second: the share page uses the accent for warnings and danger, so "delete" and "Copied" look the same.

### 2.3 Contrast check

Pairs used today:

| Pair | Ratio | AA |
| --- | --- | --- |
| App `--muted` `#66666b` on `--bar` `#e4e4e4` | 4.49 | **Fails** (just under 4.5) |
| App accent `#d42a62` as text on `--bar` | 3.83 | **Fails** for text |
| App dark `--muted` `#98989f` on `--raised` `#38383c` | 4.07 | **Fails** |
| App dark accent `#0a84ff` as text on `#2a2a2d` | 3.92 | **Fails** for text |
| `share.css` accent `#e0245e` on `--card` `#f4f4f6` (`.sc-badge-sync`) | 4.17 | **Fails** |
| `share.css` dark: white check on `#ff7aa3` (`.sc-check`) | 2.45 | **Fails**, even as large text |
| `share.css` field edges (`--rule` on `--bg`) | 1.32 / 1.55 | **Fails** 1.4.11 (fields have no other edge) |
| App field and card edges (`--border`) | 1.53 / 1.47 | Fails 1.4.11 where it is the only edge |
| `share.css` text, `--fg-2`, accent on `--bg` (both themes) | 4.58 to 16.8 | Pass |
| The strip `#55565a` on `#f6f6f4` | 6.77 | Pass |

Proposed tokens (light / dark):

| Pair | Light | Dark |
| --- | --- | --- |
| `--sc-text` on `--sc-bg` / `--sc-surface` / `--sc-surface-raised` | 16.83 / 15.32 / 13.89 | 14.44 / 12.14 / 9.91 |
| `--sc-text-2` on the same three | 6.85 / 6.24 / 5.65 | 7.90 / 6.64 / 5.42 |
| `--sc-text-3` on `--sc-bg` / `--sc-surface` | 5.07 / 4.62 | 5.94 / 4.99 |
| `--sc-accent-text` on `--sc-bg` / `--sc-surface` / `--sc-surface-raised` | 5.85 / 5.32 / 4.83 | 6.94 / 5.84 / 4.76 |
| `--sc-on-accent` on `--sc-accent` / hover / active | 4.88 / 6.25 / 7.92 | same |
| `--sc-focus` on `--sc-bg` / `--sc-surface` (3:1 needed) | 4.88 / 4.44 | 6.94 / 5.84 |
| `--sc-border-strong` on `--sc-bg` / `--sc-surface` (3:1) | 3.44 / 3.13 | 4.11 / 3.46 |
| `--sc-success` on `--sc-bg` / its banner | 6.73 / 5.86 | 8.98 / 8.42 |
| Warning text on its banner | 6.75 | 9.68 |
| `--sc-danger` on `--sc-bg`; `--sc-on-danger` on `--sc-danger` | 5.62 / 5.62 | 7.45 / 7.45 |
| Error text on `--sc-danger-bg` | 7.41 | 8.44 |
| Meter fill on track (3:1): normal / 80 % / full | 4.02 / 3.50 / 4.64 | 4.76 / 6.24 / 4.96 |

Rule: `--sc-text-3` never sits on `--sc-surface-raised` (4.19 in light). Disabled controls are exempt from contrast
but keep their label readable (opacity `.45` minimum).

### 2.4 Type

System fonts everywhere (app `--font`): `-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`.
Monospace: `ui-monospace, "SF Mono", Menlo, Consolas, monospace`. Gabarito (`site/public/fonts/`) only for the display
titles of `/cloud` and `/pricing`.

The app is dense (13 px body), the web is read on phones (16 px body). The scale is shared; only the body step differs.

| Token | Size / line height | Weight | Use |
| --- | --- | --- | --- |
| `--sc-type-caption` | 12 / 16 px | 400 | Facts, dates, table cells in the app |
| `--sc-type-body` | app 13 / 18 px, web 16 / 24 px | 400 | Body text |
| `--sc-type-label` | app 13 / 16 px, web 15 / 20 px | 600 | Buttons, chips, column headers |
| `--sc-type-title` | 17 / 22 px | 600 | Sheet and card titles |
| `--sc-type-heading` | 24 / 30 px | 700 | Page titles (web), plan prices |
| `--sc-type-display` | `clamp(32px, 6vw, 48px)` / 1.1 | 800 | Hero of `/cloud` and `/pricing` only |
| `--sc-type-code` | 28 / 1 px, monospace | 700 | The 6-digit code field |

Numbers in tables and meters use `font-variant-numeric: tabular-nums`. Never set a fixed line count: German runs
about 30 % longer than English.

### 2.5 Spacing, radius, elevation

Spacing is a 4 px scale: `--sc-space-1` 4 px, `-2` 8, `-3` 12, `-4` 16, `-5` 24, `-6` 32, `-7` 48. Gaps inside a
control use 1–2, between controls 2–3, inside cards 4, between sections 5–6.

| Token | Value | Use | Today |
| --- | --- | --- | --- |
| `--sc-radius-s` | 6 px | Fields, thumbnails, table rows | App `--radius-s`, share pictures |
| `--sc-radius-m` | 8 px | Buttons, banners, menu items | App `--radius-m`; share buttons are pills (18 px) |
| `--sc-radius-l` | 12 px | Cards, popovers, sheets | App `--radius-l`; share cards 10–14 px |
| `--sc-radius-pill` | 999 px | Chips, badges, switch | Share badges |

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--sc-shadow-0` | none | none | Flat cards (a border is enough) |
| `--sc-shadow-1` | `0 1px 2px rgba(0,0,0,.2)` | `0 1px 3px rgba(0,0,0,.35)` | Thumbnail tiles, hover lift |
| `--sc-shadow-2` | `0 8px 26px rgba(0,0,0,.22), 0 0 0 1px rgba(0,0,0,.08)` | `0 8px 28px rgba(0,0,0,.5), 0 0 0 1px rgba(0,0,0,.25)` | Popovers, menus |
| `--sc-shadow-3` | `0 24px 64px rgba(0,0,0,.3), 0 0 0 1px rgba(0,0,0,.1)` | `0 24px 64px rgba(0,0,0,.6), 0 0 0 1px rgba(0,0,0,.3)` | Sheets, the viewer |

All four shadows are the app's (`--shadow-1`, `--shadow`, `--shadow-3`). In dark, raise a surface by its colour too
(`--sc-surface-raised`), not only by its shadow.

### 2.6 Motion

| Token | Value | Use |
| --- | --- | --- |
| `--sc-dur-fast` | 150 ms | Hover, press, colour changes, "Copied" |
| `--sc-dur` | 200 ms | Popover and menu open, banner in, row insert |
| `--sc-dur-slow` | 250 ms | Sheet open, progress turning into a check mark |
| `--sc-dur-move` | 200 ms (0 s with reduced motion) | Transforms and size changes |
| `--sc-ease-out` | `cubic-bezier(.2,.7,.2,1)` | Things that appear (the app's `--ease`) |
| `--sc-ease-in-out` | `cubic-bezier(.4,0,.2,1)` | Things that move or resize |

Motion only shows a change of state. Nothing loops except progress and the skeleton.

Under `prefers-reduced-motion: reduce`: no movement, no scale, no celebration. Opacity changes stay, at
`--sc-dur-fast` or less. The skeleton is static. Progress bars still fill (they carry information) but without easing.
Components time movement (transform, size) with `--sc-dur-move`, which the file sets to `0s` under reduced motion,
and opacity with `--sc-dur-fast`, which stays. So components need no extra code.

## 3. Names and the shared file

- Prefix: `--sc-` (as in section 2). Component classes: `sc-` too (`sc-button`, `sc-chip`…), which the share page
  already uses. App React components keep their names (`CloudButton`…) but render these classes.
- **Path:** `site/public/cloud-tokens.css`. The site has no build step and serves this folder as is, so the share
  page, the library, the account pages, `/cloud` and `/pricing` link it directly. The app imports the same file
  (`app/src/cloud/tokens.css` holds one `@import` of `../../../site/public/cloud-tokens.css`; Vite inlines it, and
  `server.fs.allow` needs the site folder in dev). One file, no copy to keep in sync.
- **Themes:** light in `:root`, dark in `:root[data-theme="dark"]` (the app and the site always set `data-theme`),
  and the same dark values in `@media (prefers-color-scheme: dark) { :root:not([data-theme]) }` for the share page,
  which has no script. `prefers-contrast: more` darkens `--sc-text-2` and `--sc-border` as the app does today.
  `forced-colors: active`: components use `ButtonText`, `Highlight` and real borders, never colour alone.
- `share.css` then keeps only layout and reads `--sc-*`. Its old names (`--bg`, `--fg`…) go away in the same change.

## 4. Components

All components: targets at least 24 × 24 px (WCAG 2.5.8), 32 px in the app and 44 px on touch widths for main
actions. Focus is a 2 px `--sc-focus` ring with 2 px offset, shown on `:focus-visible` only. Logical properties
(`margin-inline-start`, `inset-inline-end`) everywhere, so RTL works without extra rules. Icons that point (arrows,
chevrons, "back") are mirrored in RTL; the logo, the picture and the strip are never mirrored.

Shared states: **hover** = background `color-mix` 8 % of `--sc-text`; **active** = 14 %; **disabled** = opacity `.45`,
no pointer, `aria-disabled` when it must stay focusable; **loading** = the label stays (width does not jump), a
spinner replaces the icon, `aria-busy="true"`.

### 4.1 Buttons

| Level | Look | Use |
| --- | --- | --- |
| Primary | `--sc-accent` fill, `--sc-on-accent` text | One per surface: "Share link", "Copy link", "Upgrade to Pro" |
| Secondary | `--sc-surface` fill, `--sc-border-strong` edge, `--sc-text` | Other actions ("Download", "Open") |
| Quiet | No fill, `--sc-text` (or `--sc-accent-text` as a link), fill on hover | Toolbars, "How it works", "Cancel" |
| Danger | Secondary look with `--sc-danger` text; filled `--sc-danger` only in the confirming step | "Delete", "Delete account" |

Anatomy: optional icon (16 px), label, optional trailing chevron for a menu. Sizes: small 28 px (app toolbars),
medium 32 px (app default), large 44 px (web, sheets' main action). Padding `0 --sc-space-3`; radius `--sc-radius-m`.
A11y: a real `<button>` (or `<a>` for navigation); icon-only buttons have `aria-label` and a tooltip. A menu button
has `aria-haspopup="menu"` and `aria-expanded`. Two equal choices (the full-storage sheet) use two secondary buttons,
never primary against quiet.

### 4.2 Card

A group with a title: plan card, account blocks, storage breakdown. `--sc-surface` (or `--sc-bg` on a surface),
`--sc-border`, `--sc-radius-l`, padding `--sc-space-4`, no shadow unless it floats. A clickable card is a link or
button covering the card with one visible label; no nested buttons inside an all-card link. States: hover lifts to
`--sc-shadow-1`; selected uses a 2 px `--sc-accent` edge plus a check icon (not colour alone).

### 4.3 Chip

Small pill: the shared chip in the top bar, the Pro chip, filters, tags. Height 24 px (28 px on web), radius pill,
`--sc-type-label` at 12 px. Variants: neutral (`--sc-surface`), accent (`--sc-accent-text` on `--sc-bg` with accent
edge), warning (`--sc-warning` on `--sc-warning-bg`), tag (a 8 px dot in the tag's colour, then the name in
`--sc-text`, so contrast never depends on the tag colour). A chip that acts is a button; a filter chip is
`aria-pressed`; a removable tag has a separate remove button labelled "Remove tag {name}".

### 4.4 Storage meter

Shows used against allowed, with the figures from the service. Anatomy: label ("Storage"), bar (8 px, radius pill,
track `--sc-surface-raised`), figures ("120 MB of 250 MB", through `Intl`), optional breakdown (pictures, editable
copies). Fill: accent under 80 %, warning from 80 %, danger at 100 %, and the text says so too ("Almost full",
"Full"). `role="meter"` with `aria-valuemin/max/now` and `aria-valuetext` equal to the visible figures (use
`role="progressbar"` where `meter` is not read). The fill grows from the inline start, so it runs right to left in
RTL. Loading: skeleton bar and figures.

### 4.5 Skeleton

Stands in for content while it loads: rows, tiles, preview, meter. Blocks of `--sc-surface-raised` with
`--sc-radius-s`, the size of the real content so nothing jumps. A soft shimmer (1.2 s, linear) unless reduced motion.
Shown after 150 ms only (no flash for fast answers). The container has `aria-busy="true"`; screen readers hear one
"Loading…" from a polite live region, not each block.

### 4.6 Empty state

Centred: an illustration or icon (48–96 px, decorative, `alt=""`), a title, one or two lines, one primary action.
Cloud library: "Share your first picture" with the three facts of 3.2. A filtered view: "Nothing matches" with
"Clear filters". Never a blank area. The title is a heading of the right level.

### 4.7 Inline banner

A message across the top of a surface: offline, `past_due` "Update your card", grace period, service notice.
Anatomy: icon, text (one sentence, may hold a figure from the service), optional action (quiet button), optional
close. Tones: info (`--sc-surface`), success, warning, danger (their `-bg` tokens and text colours of 2.1). The icon
differs by tone, so colour is never the only signal. `role="status"` for info and success, `role="alert"` only for
errors the user must act on now. Closing moves focus to the next logical element. Text wraps; the action goes under
the text on narrow widths.

### 4.8 Result popover

Anchored to the "Share link" button (3.3). Width 320–360 px, `--sc-bg`, `--sc-radius-l`, `--sc-shadow-2`, arrow on
the anchor side. States: **uploading** (thumbnail, determinate progress bar, "Cancel"); **done** (link in monospace,
"Copied" with the check, the copy actions, "Open", "Delete", folder and tags); **error** (what happened in one line,
"Try again", and "Copy without uploading" where possible); **offline** (says the link will be made when back online,
or that it cannot be made). Progress turns into the check mark in `--sc-dur-slow`. A11y: `role="dialog"` with a label,
focus moves into it on open only when opened by the keyboard; otherwise the link is announced through a polite live
region ("Link copied"). Esc closes and returns focus to the button. In RTL it anchors to the mirrored side.

### 4.9 Plan table

Free and Pro side by side (and any later plan, in the service's order, 3.8). Each plan is a card: name, price (from
the service, `Intl.NumberFormat` currency), period switch (monthly, yearly with the saving), benefits as a list with
check icons, one button. The current plan has a "Your plan" chip, not a disabled button. On narrow widths the cards
stack; the comparison rows become a list under each card. Markup: a list of cards, or a real `<table>` with `<th
scope>` when shown as a grid. The period switch is a radio group (`role="radiogroup"`, arrows move). Mac App Store
build: no price, no button (`purchases`).

### 4.10 Code field (6 digits)

Typing the code from the mail (3.7). One `<input>` with `inputmode="numeric"`, `autocomplete="one-time-code"`,
`maxlength="6"`, `pattern="[0-9]*"`, drawn as six boxes (`--sc-type-code`, letter spacing; boxes are decoration).
One input, not six, so paste, autofill and screen readers just work. Digits are always left to right, even in RTL
(`dir="ltr"` on the input). States: empty, typing, checking (spinner, read-only), wrong (`--sc-danger` edge, the
error under it, linked by `aria-describedby`, tries left from the service), expired ("Send again"), done. Full width
digits and other scripts' digits are converted to ASCII before checking.

### 4.11 Explorer pieces (3.5, 3.6)

| Piece | Anatomy | States and keyboard | A11y and RTL |
| --- | --- | --- | --- |
| Sidebar item | Icon, label, optional count; folders have a disclosure chevron; tags a colour dot | Hover, selected (accent-tinted `--sc-surface-raised`, bold), drop target (2 px accent outline), renaming. Arrows move, Right/Left open/close | `role="tree"` / `treeitem` with `aria-expanded`, `aria-selected`. Chevron and indent mirror in RTL |
| Path bar | Ancestors as quiet buttons, separated by chevrons; the last is plain text | Long paths collapse the middle into "…" (a menu). Each part is a drop target | `<nav aria-label="Path">` with an ordered list; last part `aria-current="page"`. Chevrons mirror |
| View switch | Three icon buttons: List, Details, Preview | One pressed. Arrows move within it | Radio group (`role="radiogroup"`) with labels; icons are not mirrored |
| List row | 16 px icon or thumbnail, title, date; 28 px high (app), 44 px (touch) | Hover, selected, focused, renaming (inline field), dragging, pending delete (struck, with Undo) | `role="grid"` with rows (or `listbox` when single column). Date aligns to the inline end |
| Details table header | Column name, sort arrow, resize handle | Click sorts, again reverses; drag reorders; a menu picks columns | `<th aria-sort>`; reorder and pick also from the header menu (keyboard). Numbers align to the end, text to the start |
| Thumbnail tile | Picture (`thumb_url`) on a checker, title under it, badges (strip, editable copy, expiring) | Size slider 96–256 px. Selected: accent edge + check in the corner. Rectangle selection | Grid of `gridcell`s; `alt` = title. Check sits at the inline start corner |
| Preview pane | Large preview, link, views (page, file), dates, expiry countdown, strip, folder, tags, "Open to edit" | Can be hidden (remembered). Shows the selection count for many | `<aside aria-label>`; its fields are a `<dl>`. Placed at the inline end, so on the left in RTL |
| Selection | Accent tint for selected, focus ring for the current item; count in the status line | Click, Shift, Cmd/Ctrl, select all; Space previews; F2 renames; Delete waits 5 s with Undo | `aria-multiselectable`; the count and "Deleted, Undo" go to a polite live region |

Selection colour: `--sc-accent` at 14 % mixed into the background, plus the check mark or edge. Never colour alone.

## 5. The states rule

Every surface defines all six states, in the mock-ups (mission 0.4) and in code:

| State | What it shows | Never |
| --- | --- | --- |
| Loading | Skeleton of the real layout, after 150 ms | "Loading…" text alone, a blank area, a spinner on the whole page |
| Empty | Empty state (4.6) with one action | A blank list |
| Error | What happened, in plain words, and a way out: "Try again", "Go back", "Sign in again", "Free up space" | A code alone, a dead end |
| Offline | The last known data, read-only, with a banner; actions that need the network disabled with a reason | Spinners that never end |
| Partial | What worked and what did not ("38 of 40 moved. 2 could not be moved: Try again") | Hiding the failures |
| Success | A short confirmation where the action happened ("Copied", check mark), announced politely | A toast far from the action, a blocking dialog |

## 6. Layout notes

- **Phone widths (web).** Design at 360 px first. The explorer becomes one column: the sidebar is a drawer (button
  in the toolbar), the preview pane a full-screen page with "Back", Details falls back to List. Main actions are
  44 px high. The share page picture is fitted to the width; actions wrap. No horizontal scroll at 320 px (WCAG 1.4.10).
- **RTL (Arabic, Hebrew, Persian, Urdu).** `dir` is set on `<html>`. Use logical properties and flex/grid only; no
  `left`/`right`. Mirror the layout (sidebar on the right, preview pane on the left, path bar flows right to left)
  and pointing icons. Do not mirror: pictures, the strip, the logo, the code field, links, file sizes and progress
  that shows time (media).
- **Long languages (German).** Leave room for 30–40 % longer text. Buttons grow in width and wrap to two lines rather
  than truncate; no fixed widths on buttons or chips. Truncate only titles of pictures, with the full title in a
  tooltip and to screen readers. Check every screen in German, Arabic and Japanese (section 4 of the plan).
- **Focus order.** Follows reading order: top bar, sidebar, toolbar (path bar, search, view switch), content,
  preview pane. A sheet or popover traps focus while open and gives it back to its opener on close. After a delete,
  focus moves to the next item; after a rename, it stays on the item. Skip link "Skip to content" on web pages.
- **Figures.** Every figure (sizes, prices, counts, dates) comes from the service and is formatted with `Intl`; no
  figure is written in a string.

## 7. Decisions (owner, 19 December 2026)

- **Accent: pink everywhere.** The brand pink is the accent in light and dark, on cloud surfaces and in the whole app.
  The app's dark-mode blue (`#0a84ff`, `--brand-ink` `#5aabff`) goes away. To do in package 3 (app), with the focus
  ring checked again in dark.
- **Buttons: 8 px corners everywhere.** The share page's pill buttons become `--sc-radius-m`. Chips and badges keep
  the pill shape.
- **Body text: 13 px in the app, 16 px on the web**, on the one shared type scale.
