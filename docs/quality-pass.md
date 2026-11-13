# Quality pass — backlog

Branch: `feature/window-menus-history` (PR #25). One task = one commit; tick the box in the same commit.

**To resume (any session / account):** open this file, take the first unticked task, follow its brief and the rules
below. Nothing else needs to be remembered.

## Rules for every task

- Read only what the task needs (`rg` first, then small ranges). `app/src/App.tsx` and `commands.rs` are large: never
  read them whole.
- Do not touch the untracked files at the repo root (`agent-session.jsonl`, `attachments/`, `capture/`, `inbox/`,
  `reference/`, `*.json`, `investigation.cany/`). Stage files by name, never `git add -A`.
- Every user-visible string goes through `t()` and gets a key in **every** file of `app/src/i18n/locales/` (there is a
  test that checks this; translate properly, do not copy English).
- Before committing: `cd app && npm run typecheck && npm test`; when Rust changed also
  `cargo fmt --all && cargo clippy -p skitchcraft --all-targets -- -D warnings && cargo test -p <crates touched>`
  (check the package name in `app/src-tauri/Cargo.toml`).
- Commit with a Conventional Commit message, then `git push`. Never commit to `main`, never force-push.
- Keep the design language of `docs/ui/skitch-style.md`. Simple first: no new settings unless the task asks for one.
- Report in under 150 words: what changed, what was verified and how, what is left.

## Tasks

- [x] **T1 — Full screen fills the screen (macOS).**
  Cause: the macOS window is created `resizable: false`, `transparent`, `shadow: false`
  (`app/src-tauri/tauri.macos.conf.json`, `windows.rs` builder ~l.265-280). macOS shows a non-resizable window centred
  on black in full screen. `toggle_full_screen` (`windows.rs` ~l.495) adds the resizable mask first, but the green
  button, the Window menu's native item and Mission Control do not go through it, and the mask change can race.
  Do: on macOS observe `NSWindowWillEnterFullScreenNotification` / `NSWindowDidExitFullScreenNotification` (and
  `DidFailToEnter`) for each app window (in `enable_full_screen`, called for every window) and add / remove
  `NSWindowStyleMask::Resizable` there, so every path behaves the same; make `toggle_full_screen` rely on it. Emit a
  `fullscreen-changed` event (bool) to that window and have `App.tsx` (~l.1356) listen to it instead of guessing from
  `resize`. In full screen the UI must have no rounded corners, no transparent strip under the status bar
  (`html.overhang`, `--tab-drop` in `styles.css` ~l.346), no traffic-light inset, and the custom resize handles off.
  Leaving full screen restores the previous frame and the non-resizable mask.
  Verify: add a check to the self-test (`app/src-tauri/src/selftest.rs`, `app/src/selftest.ts`, `make selftest`) that
  enters full screen, waits for the transition, and asserts the window's inner size equals the monitor size (and the
  web view's `innerWidth/innerHeight` match), then leaves and asserts the old size is back. Run it.

- [ ] **T2 — Notification types are a fixed catalogue.**
  Today a type is guessed from the text (`notifyType` in `app/src/ui/notifications.ts`), so Settings only lists types
  already met and the centre groups by sentence. Replace with a catalogue in `notifications.ts`: an ordered list of
  `{ id, label, description, defaultPolicy }`, about 8-10 types covering every call site, e.g. `save` (saved,
  exported), `capture`, `clipboard`, `edit` (image edits, undo offers), `file-change` (changed / moved on disk,
  recovery), `pdf`, `share`, `text` (recognition, copy), `app` (updates, permissions), `error` (anything that failed;
  cannot be hidden, only muted). Add a required `type` to `Notify` / `push` / `record` and pass it at every call site
  (`rg -n "notify\(|push\(|fail\(" app/src`); `fail()` uses `error`. Migrate or drop stored policies with unknown keys.
  Notification centre (`NotificationCenter.tsx`): one section per catalogue type that has entries, in catalogue order,
  with icon, label, count, newest time; entries newest first with relative time; per-section clear; type filter chips
  are not needed. Settings (`SettingsSheet.tsx` `NotificationSettings`): always list **all** catalogue types with label,
  one-line description and the Show / Mute / Hide control, plus "Reset to defaults". Update `Toasts.tsx`
  (`PolicyControl`) and the tests (`Toasts.test.ts`); add tests for the catalogue and migration.

- [ ] **T3 — PDF text: real selection.**
  Today `pageText` in `app/src/lib/pdf.ts` approximates word boxes by character count and skips turned text; selection
  is word-by-word, hand-made (`annotate/textSelection.ts`, `App.tsx` ~l.1604-1672) and only works with no tool picked.
  Replace, for PDF pages, with pdf.js's own text layer (`new pdfjs.TextLayer({ textContentSource, container, viewport })`
  from `pdfjs-dist` v5, plus the needed rules of `pdfjs-dist/web/pdf_viewer.css` copied into `styles.css`): a DOM layer
  over the page, positioned and scaled with the view exactly like `PdfPageUnderlay` (`App.tsx` ~l.202-240), re-laid out
  on zoom. Selection is then native and glyph-exact: drag, double-click a word, triple-click a line, shift-click,
  ⌘A selects the page's text when the pointer tool is active and no annotation is selected, ⌘C copies with correct
  line breaks and spaces, right-click offers Copy / Select All, turned and RTL text work. The layer takes pointer events
  only with the pointer (select) tool and never above annotations; selection colour follows the accent. Keep the
  existing hand-made path for recognised (OCR) text in plain pictures. Works in the browser mock too (`npm run dev`,
  mock PDF in `backend.ts` ~l.564). Add unit tests for the pure parts (layer placement maths).

- [ ] **T4 — PDF text: edit in place.**
  Today a click covers a whole run with a paper-coloured box and puts a generic text annotation on it
  (`editPictureText`, `useAnnotator.ts` ~l.36; saved by `crates/vw-pdf`, which removes the original text under the
  cover). Make it feel like editing the document: double-click (or Enter on a selection, or right-click ▸ Edit Text)
  on PDF text opens an inline editor exactly over the **line** (runs on the same baseline that touch are merged), with
  the original font when pdf.js has loaded it (`page.commonObjs` / the `fontFamily` in `textContent.styles`, falling
  back to a metric-compatible serif / sans / mono), the original size, colour, weight and slant, caret placed where the
  click was. Enter commits, Esc cancels, an unchanged text leaves no edit. Edited lines can be re-edited, moved and
  deleted like other annotations, appear in the action history and undo. Check the round trip in `crates/vw-pdf`
  (add tests): after save the old text is gone from the content stream (not only covered), the new text is real,
  selectable, searchable PDF text (embedded standard font or the page's font when it has the glyphs), not a picture.

- [ ] **T5 — PDF: find, pages, zoom.**
  ⌘F opens a small find bar (top right of the canvas): matches across all pages using the text from T3, highlight
  all / current, Enter and ⇧Enter step, count "3 of 12", Esc closes; stepping changes page when needed. Filmstrip shows
  page numbers for PDF pages; ⌥↑/⌥↓ or PageUp/PageDown change page; the status bar shows "Page n of m" and lets the
  user type a page number. Commands for these go in `app/src/ui/commands.ts` (palette) and `menu.rs` (native menu,
  translated like the other items). Password-protected PDFs ask for the password instead of failing; a broken PDF
  gives a clear notification (type `pdf`).

- [ ] **T6 — Polish pass.**
  (a) Context menus: right-click on the canvas, an annotation, a filmstrip item and text uses one consistent menu
  component with the same items as the command palette. (b) Accessibility: every control reachable by keyboard with a
  visible `:focus-visible` ring, `prefers-reduced-motion` honoured by every transition, `prefers-contrast: more`
  supported, toasts in an `aria-live` region, dialogs trap focus and restore it. (c) Empty state: drop target, Open,
  Capture, Paste and recent files, each with its shortcut. (d) Settings sheet: grouped sections with a left list
  (General, Capture, Shortcuts, Notifications), search is not needed. (e) Shortcuts sheet matches the real bindings
  (it says ⌘↩ for full screen; the menu says ⌃⌘F — keep both working, show ⌃⌘F). Skip anything already right; list
  what was skipped in the report.

- [ ] **T7 — Review and PR.**
  Review the branch diff since `220b0f5` for bugs and leftovers (dead code from the old notification typing and
  word-box text path), run the full checks (`make check`, `make test`, `make selftest`), update `README.md` where
  behaviour changed, update PR #25's description (summary, why, details, tests, risks).
