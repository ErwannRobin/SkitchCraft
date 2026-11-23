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
  `cargo fmt --all && cargo clippy -p sc-app --all-targets -- -D warnings && cargo test -p <crates touched>`
  (check the package name in `app/src-tauri/Cargo.toml`).
- Commit with a Conventional Commit message, then `git push`. Never commit to `main`. Rewriting history follows
  [CLAUDE.md](../CLAUDE.md) (`--force-with-lease`, own feature branch only).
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

- [x] **T2 — Notification types are a fixed catalogue.**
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

- [x] **T3 — PDF text: real selection.**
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

- [x] **T4 — PDF text: edit in place.**
  Ways in (T3 gave PDF text pdf.js's own text layer, so selection is native and double-click keeps selecting a word;
  the Alt + double-click stopgap is gone): (1) with the **Text tool**, a click on existing PDF text edits that line (a
  click elsewhere still makes a new text; the pointer is a text cursor over PDF text); (2) with the pointer tool,
  **Enter** while PDF text is selected edits the line holding the selection start, caret at the selection start;
  (3) right-click on PDF text ▸ **Edit text**; plus an "Edit text" palette command, enabled while a PDF text selection
  exists. The line, its box, baseline, size, font family / weight / slant come from the text layer's runs and
  pdf.js's loaded font (`viewer/pdfLine.ts`, `viewer/pdfRuns.ts`); ink and paper are read off a fresh drawing of the
  line's box (`samplePdfInk`). An edit is one text annotation carrying `line` (so it moves, re-edits, deletes —
  deleting restores the original —, undoes and shows in history); empty text deletes the line; text equal to the
  original leaves no edit. Turned or right-to-left lines are refused with a `pdf` notification (can be copied, not
  edited). Saving: `sc-pdf` (`text.rs`) empties the original runs in the page's content stream and writes the new
  line as real text, in the page's font when it has every letter (full font: its encoding; subset font: the letters the
  page already shows in it), else in the nearest standard font; a line whose old text cannot be found is covered with
  its paper instead, characters no font can write become `?`; none of this fails the save, a `pdf` notification
  reports the counts. Pages saved as pictures (redactions, edited picture) bake the edit into the picture.
  Limits: text inside form XObjects, Type 3 fonts and inline images fall back to the cover; chained runs are matched by
  baseline and text, not exact widths.

- [x] **T6 — PDF text: editing is found without being told.**
  T4's ways in (Text tool click, Enter on a selection, right-click) all worked but nothing on screen pointed to them,
  and the app opens with the Arrow tool, where PDF text does nothing. Now: a **double-click** on PDF text edits its line
  with the word under the pointer selected (the pointer, Arrow, Shape and Obscure tools; not the tools that act on a
  single click: Text, Pen, Step marker, nor Crop), through `onTextDoubleClick` of the canvas, after the annotations had
  their turn; the run is found by its box (`pdfSpanAtPoint`), so it does not depend on what takes the pointer. A
  selection shows **Edit text / Copy text** buttons at its end (`.pdf-sel-bar`). While a text is typed the layer lets
  the pointer through, so a click in the field moves the caret. Fixed on the way: the drag catch-all `.pdf-text-end`
  lay over the runs (its z-index lost to the layer's child rule), so a drag never extended a selection; Select All
  then Enter found no line (the selection starts on the layer, not in a run). A PDF page with no text of its own (a
  scan) now shows its recognised text for selecting and copying, like any picture. Checked in WebKit and Chromium.

- [x] **T7 — PDF: a PDF comes back as a PDF.**
  The image left open when the app quits is remembered to come back at the next start. For a PDF page that was the
  path of the page's picture (a temporary PNG): at the next start the folder of those pictures opened, which looks
  like the PDF (same pages in the filmstrip) but is plain pictures: recognised text only (Copy text, no editing), no
  page field, no find. Recent files listed those pictures too. Now the PDF and its page are remembered
  (`LastImage.page`), `openPdf(path, start)` goes back to that page with its annotations, the recent file is the PDF,
  and pictures of pages are never remembered nor listed (`isPdfPagePicture`, `is_pdf_page_picture`; rows and a
  remembered path an older version left are dropped). `?restore=1` lets the mock restore, for tests.

- [x] **T8 — PDF text never arrived in the app itself.**
  pdf.js reads a page's text with `for await` on a ReadableStream (`getTextContent`). The macOS system web view
  (WKWebView, Safari 26.6) has no async iteration of streams: every read threw `TypeError: undefined is not a function
  (near '...value of readableStream...')`, caught silently in two places. So in the app a PDF page had no text layer
  (nothing to select or edit, find found nothing), and since T6 it passed for a scan and showed recognised text
  ("Copy text" only). Chrome and Playwright's newer WebKit have it, which is why every check passed. Fix:
  `lib/streamIteration.ts` adds the standard iterator when missing, before pdf.js is used; failed reads are logged.
  Tests take the iteration away (`NO_STREAM_ITER=1` in the end-to-end scripts) to match the app. Checked in the running
  app: 30 runs on page 1 of a real PDF, where there were none.

- [x] **T9 — PDF text: an edited line looks like the line it replaces.**
  The page's own (embedded, subset) font was already used, but the edit still showed: lighter strokes, a baseline about
  a pixel off, looser or tighter letters, and letters the subset lacks in the wrong typeface and weight. Now
  (`annotate/lineFont.ts` `lineStyle`, `viewer/pdfLook.ts`, `viewer/pdfLine.ts`): the weight is read from the font's name
  (weight words, or the `wght` axis of a variable instance such as `.SFNS-…_wght2BC0000` = 700); missing letters come
  from the same typeface as installed (`Georgia`, `Arial`, the system font for `.SFNS`), then its kind; the letter
  spacing of the original is measured on the run (page width against the font's own advances, kerning and ligatures
  off as in a PDF) and kept in `PdfLine.tracking`, on screen and in the saved PDF (`Tc`, `LineEdit.tracking`); the
  baseline is the PDF's own (`PdfRun.baseline`, from the text matrix), not the stand-in font's; no faked bold or
  slant; and the text is drawn with the same font smoothing as the page (`subpixel-antialiased`: measured ink within
  0.2 % of the page's, 15 % lighter before). Limits: one style for the line (a link or a bold word inside it takes the
  line's), and nothing reflows.

- [x] **T10 — PDF: links.**
  The link annotations of a page (pdf.js `getAnnotations`, `lib/pdf.ts` `loadPdfLinks`) work with the pointer tool:
  hovering one shows its box, a pointer cursor and where it goes (the address, or "Page n"); a click opens a web or
  mail address in the default application, or goes to the page of an internal link (table of contents); the context
  menu has **Open link** and **Copy link address**. `viewer/PdfLinkLayer.tsx` never takes the pointer: it listens on
  the canvas, so text selection, the annotations (which win over a link under them) and the double-click that edits a
  line keep working; a click waits 250 ms so that a double-click cancels it. A PDF is not trusted: only `http`,
  `https` and `mailto` are opened (`safeLinkUrl`, and `open_url` on the Rust side, which took `https` only), the
  address is shown before the click, other schemes get a `pdf` notification. Links stay in a saved PDF, except on
  pages saved as pictures (as before). Not done: adding, editing or removing a link; addresses that are only text.

- [x] **T11 — PDF links: edit, remove, make, and keep while editing text.**
  A change to a page's links is a *link note*: an invisible `highlight` annotation carrying `link` (`LinkNote` in
  `types.ts`), so it is undone, redone and kept with the page like any annotation, the way an edited line is a `text`
  annotation carrying `line`. The annotator never treats it as an annotation (not drawn, hit, selected, cleared:
  `isLinkNote`). `effectiveLinks(own, list)` = the PDF's own links without those a note replaces or removes, plus the
  notes. Ways in, pointer tool: context menu on a link ▸ **Edit link…** / **Remove link**; selected text ▸ **Add
  link…** (selection bar, context menu, palette): one box a line of the selection. The target is typed in
  `viewer/LinkEditor.tsx`: a web address (`example.com` gets `https://`), a mail address, or a page number.
  Saving: `PdfPageSpec.links` (the page's links must be exactly these) is sent for a page with a link note or saved
  as a picture; `sc-pdf` (`links.rs`, `PageEdit.links`) removes the page's Link annotations and writes these, the
  other annotations stay; a page saved as a picture keeps its links now, except those under an obscured area
  (`linksToSave`). Editing text: a line with links on it is edited piece by piece (before a link, the link's text,
  after it: `linePieces` in `viewer/pdfLine.ts`), so each piece keeps its colour and the link stays over its text.
  Limits: a link's box does not follow its text when that text is made longer or shorter; a link of the PDF the app
  cannot follow (an action that is neither an address nor a page) is dropped from a page whose links are rewritten.

- [x] **T5 — PDF: find, pages, zoom.**
  ⌘F opens a small find bar (top right of the canvas): matches across all pages using the text from T3, highlight
  all / current, Enter and ⇧Enter step, count "3 of 12", Esc closes; stepping changes page when needed. Filmstrip shows
  page numbers for PDF pages; ⌥↑/⌥↓ or PageUp/PageDown change page; the status bar shows "Page n of m" and lets the
  user type a page number. Commands for these go in `app/src/ui/commands.ts` (palette) and `menu.rs` (native menu,
  translated like the other items). Password-protected PDFs ask for the password instead of failing; a broken PDF
  gives a clear notification (type `pdf`).

- [x] **T6 — Polish pass.**
  (a) Context menus: right-click on the canvas, an annotation, a filmstrip item and text uses one consistent menu
  component with the same items as the command palette. (b) Accessibility: every control reachable by keyboard with a
  visible `:focus-visible` ring, `prefers-reduced-motion` honoured by every transition, `prefers-contrast: more`
  supported, toasts in an `aria-live` region, dialogs trap focus and restore it. (c) Empty state: drop target, Open,
  Capture, Paste and recent files, each with its shortcut. (d) Settings sheet: grouped sections with a left list
  (General, Capture, Shortcuts, Notifications), search is not needed. (e) Shortcuts sheet matches the real bindings
  (it says ⌘↩ for full screen; the menu says ⌃⌘F — keep both working, show ⌃⌘F). Skip anything already right; list
  what was skipped in the report.

- [x] **T7 — Review and PR.**
  Review the branch diff since `220b0f5` for bugs and leftovers (dead code from the old notification typing and
  word-box text path), run the full checks (`make check`, `make test`, `make selftest`), update `README.md` where
  behaviour changed, update PR #25's description (summary, why, details, tests, risks).
