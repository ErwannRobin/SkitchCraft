# Improvement plan

Written on 2026-12-09 from a static survey of the repository at `c34e1ce`, and revised on 2026-12-10 against `82a1409`
and on 2026-12-11 against `0b2da58`. The app was not run and no test was executed for any survey. Effort figures are rough estimates in working days for
one person.

What changed in the revision: the repository is now public, the `CI` workflow runs only by hand (`6b851c1`), an
axe-core accessibility check runs on pull requests (`a11y.yml`, `ACCESSIBILITY.md`), dialogs give the focus back, and
the browser demo runs the real UI on a mock backend (`MockBackend` in `lib/backendMock.ts`). Task 3 is now "turn CI back
on", task 10 starts from `ACCESSIBILITY.md`, and tasks 6 and 9 reuse the mock and the Playwright setup of
`app/e2e/a11y.mjs`.

What changed on 2026-12-11: text contrast and Windows high contrast are fixed (`KNOWN` in `a11y.mjs` is empty), so
task 10 is down to three items. The App Store open points were all tested on a sandboxed build (`make appstore-local`)
and fixed where needed, so task 13 is now the submission itself. Step 1 of task 14 was already done before the first
revision (`OverlayWatch` in `sc-capture`), so task 14 starts at the overlay. Counts are refreshed.

**To use this file:** take the first unticked task of the earliest phase, paste its prompt into an agent session (or
follow it by hand), and tick the box in the pull request that completes it. One task = one pull request.

## Rules for every task

- Follow [`CLAUDE.md`](../CLAUDE.md): feature branch, Conventional Commits, translations in their own `i18n:` commit,
  and the checks under "Before committing the final history".
- Read only what the task needs (`rg` first, then small ranges). `app/src/App.tsx`, `commands.rs` and the two
  `record.rs` files are large: never read them whole.
- A task that moves code moves it and nothing else. No renames, no behavior changes, no drive-by fixes.
- If a task's premise turns out to be wrong (the survey was static), stop, say what you found, and update this file
  instead of forcing the change.

## Summary

| # | Task | Urgency | Expected benefit | Effort (days) | Phase |
|---|---|---|---|---|---|
| 1 | ESLint with `react-hooks` rules | High | Catches stale closures and missing effect dependencies before they ship | 1 to 3 | 1 |
| 2 | React error boundary | High | A render error shows a recover screen, not a blank window | 1 | 1 |
| 3 | Turn CI back on, with macOS on pull requests | High | Tests, typecheck and Rust checks run again before merge, on all three platforms | 0.5 | 1 |
| 4 | Self-test gates CI | High | A failing end-to-end self-test turns the run red | 0.1 | 1 |
| 5 | PRD P2 audit | Low | A true list of what is left to build | 0.5 | 1 |
| 6 | Component tests | Medium | UI regressions are caught; makes the `App.tsx` split safe | 3 to 4 | 2 |
| 7 | Split `App.tsx` | Medium | Smaller review surface, fewer re-renders, easier onboarding | 5 to 8 | 2 |
| 8 | Split `commands.rs` | Medium to low | Faster navigation, fewer merge conflicts | 1 to 2 | 2 |
| 9 | End-to-end scenarios | Medium | Real user flows are checked on each platform | 3 to 5 | 3 |
| 10 | Accessibility: the known problems | Medium | Closes the gaps listed in `ACCESSIBILITY.md` | 3 to 5 | 3 |
| 11 | Tighten the CSP `style-src` | Low | Removes one injection path in the webview | 1 to 3 | 3 |
| 12 | Split the two `record.rs` files | Low | Same as task 8 for the recording code | 3 | 3 |
| 13 | Mac App Store submission | High if a store release is planned, else low | A second distribution channel | 1 to 3, plus review time | 4 |
| 14 | Own capture overlay on Windows (done, issue 313) | Low | Mode choice, loupe and crosshair as on macOS | 5 to 8 | 4 |
| 15 | Tiled decode above the size cap | Low | Opens images that are refused today | 8 to 15 | 4 |

## Order and dependencies

| Phase | Tasks | Duration | Gate to enter the next phase |
|---|---|---|---|
| 1 · Quick wins | 3, then 1, 2, 4, 5 | about 1 week | `npm run lint` is green in CI on pull requests |
| 2 · Safe refactor | 6, 7, 8 | 2 to 3 weeks | `App.tsx` is under about 600 lines |
| 3 · Hardening | 9, 10, 11, 12 | 2 to 3 weeks | A store release is decided (or not) |
| 4 · Product bets | 13, 14, 15 | 4 to 7 weeks, optional | |

- Task 3 comes first: tasks 1, 4 and 9 add CI steps, and today the `CI` workflow only runs when started by hand.
- Tasks 1 and 6 come before task 7: the lint rule and the component smoke test are what detect a callback or effect
  that changed behavior when it moved.
- Task 9 comes before task 11, which needs a scenario to guard the policy.
- In task 13, the minimum macOS decision comes before the first upload.
- Everything else is independent. Each phase 4 task needs a product decision first.

---

## Phase 1 — Quick wins

### - [ ] 1. ESLint with the hooks rules

**Urgency: high. Benefit: high. Effort: 1 to 3 days.**

No linter is configured. `App.tsx` alone has 120 `useCallback` and 51 `useEffect` calls, and nothing checks
their dependency lists. A wrong list gives a stale closure: a handler that acts on an old document or selection.
`app/src` already holds 42 `eslint-disable` comments (for example `react-hooks/exhaustive-deps` in `useAnnotator.ts`):
they were written as if a linter ran, and nothing checks them today.

1. Add `app/eslint.config.js` (flat config) with `typescript-eslint` and `eslint-plugin-react-hooks`. Enable
   `rules-of-hooks` as an error and `exhaustive-deps` as a warning.
2. Keep the rule set small: the two hooks rules, `no-floating-promises`, `no-misused-promises`. `tsc` already covers
   unused code.
3. Sort the `exhaustive-deps` findings into real bugs, safe additions and intended omissions. Fix the first two; give
   each intended omission a disable comment that says why. Check the 42 existing comments too: turn on
   `reportUnusedDisableDirectives` and remove the ones that hide nothing.
4. Add `npm run lint`, call it from the `ui` job in `ci.yml`, and add it to the pre-commit list in `CLAUDE.md`.
5. Turn `exhaustive-deps` into an error once the count is zero.

Open question: `package.json` pins TypeScript 7. Check that `typescript-eslint` supports it. If not, use a linter with
its own parser that ships the two hooks rules (oxlint or Biome).

Done when: `npm run lint` passes in CI with zero warnings.

```text
Implement task 1 of docs/improvement-plan.md (ESLint with the hooks rules). Read that task and the "Rules for every
task" section first.

First check whether typescript-eslint supports the TypeScript version pinned in app/package.json. If it does not, use
oxlint or Biome instead and say so. Then add the config with rules-of-hooks (error), exhaustive-deps (warning),
no-floating-promises and no-misused-promises, and an `npm run lint` script.

Run it and report the number of findings per rule before fixing anything, and how many of the existing
`eslint-disable` comments in app/src are unused (reportUnusedDisableDirectives). For exhaustive-deps, classify each finding
as real bug, safe addition or intended omission. Fix real bugs in their own `fix:` commits with a one-line explanation
of the stale value. Apply safe additions. Give each intended omission a disable comment that says why. Do not
restructure components to satisfy the rule: App.tsx is split later, in task 7.

When the count is zero, switch exhaustive-deps to error, add the lint step to the `ui` job in .github/workflows/ci.yml
(task 3 must be merged so that step runs), add `npm run lint` to the pre-commit list in CLAUDE.md, tick the task box,
and open a pull request. List every real bug you fixed in the pull request description.
```

### - [ ] 2. React error boundary

**Urgency: high. Benefit: high. Effort: 1 day.**

`main.tsx` mounts five lazy roots (`App`, `RecordBar`, `LiveDraw`, `CameraBubble`, `LiveChrome`) under `Suspense` with
no boundary. A throw during render unmounts the tree and leaves an empty window. Unsaved annotations are still in the
recovery store, but the user cannot see that. The public browser demo runs the same roots, so visitors see the blank
page too.

1. Add `app/src/ui/ErrorBoundary.tsx` (class component, `getDerivedStateFromError`, `componentDidCatch`).
2. In `componentDidCatch`, write the error and the component stack through the existing log path in `useSupport.tsx`.
3. Main-window fallback: a short message, "Reload" (`location.reload()`, so the recovery list offers the unsaved work)
   and "Send feedback" opening the existing feedback sheet.
4. Recording windows get a silent variant: log, then close the window, so a broken overlay never covers the screen.
5. Wrap each root in `main.tsx`. Add an inner boundary around the inspector panel and the sticker panel so a fault
   there keeps the canvas alive.
6. Translate the new strings in every locale file, in their own `i18n:` commit.

Done when: a component that throws on purpose (behind a dev-only command) shows the fallback, and Reload offers the
recovered document.

```text
Implement task 2 of docs/improvement-plan.md (React error boundary). Read that task and the "Rules for every task"
section first.

Look at app/src/main.tsx to see how the five roots are mounted, and at app/src/support/useSupport.tsx to find the
existing log function and how the feedback sheet is opened. Reuse both; do not add a second logging path.

Build app/src/ui/ErrorBoundary.tsx with two fallbacks: a visible one for the main window (message, Reload, Send
feedback) and a silent one for the recording windows that logs and closes the window. Style the visible fallback with
the existing sheet styles. Wrap every root in main.tsx and add an inner boundary around the inspector panel and the
sticker panel.

Add a dev-only command in the command palette that makes a component throw during render, and use it to verify both
fallbacks. Add a unit test for whatever pure logic you extract. Every new string goes through t() and is translated
for real in every file of app/src/i18n/locales/, in a separate `i18n:` commit. Tick the task box and open a pull
request with a screenshot of the fallback.
```

### - [ ] 3. Turn CI back on, with macOS on pull requests

**Urgency: high. Benefit: high. Effort: half a day.**

Since `6b851c1` the `CI` workflow (`ci.yml`) has only `workflow_dispatch`: no test, typecheck or Rust check runs on a
pull request or on `main` unless someone starts it by hand. Only `a11y.yml` and `site.yml` run by themselves. The
header of `ci.yml` still explains cost tiers for a private repository, where macOS minutes bill at 10 times the Linux
rate. The repository is now public, and GitHub-hosted standard runners are free for public repositories (check the
current GitHub billing page before relying on this). The reason for the switch-off is not in the commit message.

1. Ask the owner why CI was switched off (cost, noise, flaky runs) before changing it, and record the answer.
2. Restore `pull_request` and `push: branches: [main]` triggers, keeping `workflow_dispatch` and the draft skip.
3. If runners are free, add `macos-latest` to the pull request matrix of the `native` job, so Mac-only code
   (`*_mac.rs`, `macos.rs`, the Objective-C calls in `app/src-tauri/src/windows.rs`) is compiled before merge. If cost
   still matters, add instead a `mac` paths filter and a small `native-mac-check` job (clippy and tests only).
4. Rewrite the cost-tier comment at the top of `ci.yml` to match.
5. Same question for `promo.yml`: restore its pull request trigger with a `promo/**` paths filter if it is cheap.

Done when: a pull request that breaks a test, the typecheck or a `*_mac.rs` file shows a red check before merge.

```text
Implement task 3 of docs/improvement-plan.md (turn CI back on). Read that task and the "Rules for every task" section
first, then read .github/workflows/ci.yml whole.

Before editing, ask me why CI was switched to manual runs in commit 6b851c1, and wait for the answer. Then check on
GitHub's current billing documentation whether standard hosted runners (Linux, Windows, macOS) are free for public
repositories, and say what you found.

Restore the pull_request and push-to-main triggers, keep workflow_dispatch and the draft skip. If runners are free and
I agree, add macos-latest to the pull request matrix of the native job; otherwise add a `mac` paths filter and a
native-mac-check job that runs clippy and tests only when macOS-specific files change. Rewrite the cost-tier comment to
match what now runs. Do the same review for promo.yml. Tick the task box and open a pull request that states what runs
on a pull request and on main, and the expected minutes per run.
```

### - [ ] 4. Self-test gates CI

**Urgency: high. Benefit: high for its size. Effort: under an hour, after task 3.**

The end-to-end self-test step in `ci.yml` (the real app opens a 100 MP JPEG) has `continue-on-error: true`, so a
failure does not turn the run red.

1. Find out why the flag was added (`git log -S'continue-on-error' -- .github/workflows/ci.yml`).
2. If the test is reliable, remove the flag. If it is flaky on one platform, keep the flag there only and add a
   following step that fails when the report file is missing or reports a failure.

The step only runs on push to `main` or a manual run, so it does nothing until task 3 turns CI back on.

Done when: a self-test failure fails the job on at least Linux.

```text
Implement task 4 of docs/improvement-plan.md (self-test gates CI). Read that task first.

Use git log on .github/workflows/ci.yml to find the commit that added `continue-on-error: true` to the end-to-end
self-test step, and read its message. Look at how app/src/selftest.ts and app/src-tauri/src/selftest.rs report success
or failure and what exit code the app returns.

If nothing says the test is flaky, remove the flag. If it is known to be flaky on a platform, keep the flag for that
platform only and add a step after it that parses the JSON report and fails the job when the report is missing or
says failed. Tick the task box and open a pull request that explains which of the two you chose and why.
```

### - [ ] 5. PRD P2 audit

**Urgency: low. Benefit: sets the scope of later work. Effort: half a day.**

`docs/PRD.md` lists six P2 rows: overlay comparison, pixel inspector, favorites, contact sheets, gradients and blend
modes. The code suggests some are done or started (`CompareView.tsx` mentions overlay and opacity, the OpenRaster
model has multiply and screen, `sc-db` and `ui/commands.ts` mention favorites). The format table in §5 also marks
PSD, RAW, JPEG XL, ICO, TGA, QOI, EXR and HDR as P2; decision D19 says they now open.

1. For each row, find the command or UI entry and the code behind it.
2. Add a status column to the PRD tables: shipped, partial, not started, dropped.
3. List each row that is kept and not shipped at the end of this file as a new task.

```text
Implement task 5 of docs/improvement-plan.md (PRD P2 audit). Read that task first. This is a documentation task: do
not change any code.

In docs/PRD.md, find every feature row marked P2, including the format rows (check them against decision D19 in
docs/decisions.md). For each one, search the code (app/src, crates, app/src-tauri/src)
for the command, the UI entry and the implementation, and decide: shipped, partial, or not started. Cite the file and
line that proves it. "Partial" needs one sentence on what is missing.

Add a Status column to those PRD tables. Append to docs/improvement-plan.md one new unticked task per row that is
partial or not started, in the same format as the others (urgency, benefit, effort, steps, prompt), and mark them as
needing a product decision. Tick the task box and open a pull request with the findings as a table in its description.
```

---

## Phase 2 — Safe refactor

### - [ ] 6. Component tests

**Urgency: medium. Benefit: high, and the precondition for task 7. Effort: 3 to 4 days.**

The UI has 78 test files, all on pure logic: Vitest runs in the `node` environment and only picks up `*.test.ts`. No
component is rendered in a unit test. `app/e2e/a11y.mjs` does mount the real UI in Chromium on the mock backend, but it
only runs axe and the focus-return checks.

1. Add `@testing-library/react`, `@testing-library/user-event` and `happy-dom` as dev dependencies.
2. In `vite.config.ts`, widen `include` to `src/**/*.test.{ts,tsx}` and select the DOM environment per file with the
   `// @vitest-environment happy-dom` comment, so the existing tests keep running in `node`.
3. Reuse `MockBackend` from `lib/backendMock.ts` (the browser demo's backend): wrap it so each call is recorded, rather
   than writing a second fake. `App` takes `backend` as a prop, so Tauri does not need mocking.
4. First tests, in order of risk: `CommandPalette`, `ToolPalette`, `ContextBar`, `Toasts` and `NotificationCenter`,
   `Popover` and `ContextMenu` (focus return, Escape), then one `App` smoke test: open a document, save, check the
   backend calls.
5. Canvas and WebGL output stay out of scope: they belong to task 9.

Done when: about 15 component tests run in CI and add under 10 seconds.

```text
Implement task 6 of docs/improvement-plan.md (component tests). Read that task and the "Rules for every task" section
first.

Set up the tooling in one commit: dev dependencies, the widened `include` in app/vite.config.ts, and per-file DOM
environment so the existing node tests are untouched. Confirm the existing suite still passes and report its run time
before and after.

Reuse the MockBackend class in app/src/lib/backendMock.ts (it backs the browser demo): write a small wrapper in a test
helper that records every call and delegates to it. Write a separate fake only if MockBackend cannot run under
happy-dom, and say why. Do not read backendMock.ts or backend.ts whole: rg for `class MockBackend` and the Backend
interface and read those ranges.

Then write the tests in the order the task lists, one commit per component. Test behavior a user can see (roles,
names, keyboard, focus), not implementation details. The App smoke test must mount the real App with the fake backend,
open a document, trigger save through the command palette, and assert the backend calls. If App cannot mount under
happy-dom because of canvas or WebGL, stub only that boundary and say exactly what you stubbed. Tick the task box and
open a pull request.
```

### - [ ] 7. Split `App.tsx`

**Urgency: medium. Benefit: high. Effort: 5 to 8 days, after tasks 1 and 6.**

`app/src/App.tsx` is 2661 lines: one component from line 353 to the end. It already delegates to about 20 custom hooks
(`useAnnotator`, `useSave`, `usePdfFind`…), so the pattern exists. What is left inline is the glue: 120 callbacks and
51 effects that any state change re-evaluates.

1. Move the helper components above `App` (`WindowEdges`, `TextSelectionView`, `PdfPageUnderlay`, `PictureProbe`,
   `AnimatedUnderlay`) into `viewer/` and `ui/`.
2. Move the `localStorage` keys and their helpers into `lib/prefs.ts` with one typed accessor per key.
3. Group the remaining effects and callbacks by the state they touch and extract one hook per group. Likely groups, to
   confirm while reading: document lifecycle (open, close, fork, derived documents and their grace timer), folder
   navigation and preloading, keyboard and command wiring, window chrome and resize, clipboard and drag-out, media and
   animation playback.
4. Split the returned JSX into `ViewerStage`, `FolderStage` and `Panels` containers that receive hook results as props.
5. Stop when `App.tsx` is under about 600 lines. A lower number is not a goal.

Risk: moving a callback changes its identity and can change when an effect fires. Tasks 1 and 6 are the guard.

```text
Work on task 7 of docs/improvement-plan.md (split App.tsx). Read that task and the "Rules for every task" section
first. Tasks 1 and 6 must be merged: check that `npm run lint` exists and that an App smoke test exists, and stop if
either is missing.

This task is a series of pull requests, one extraction each. Do exactly one per session:

1. Run `wc -l app/src/App.tsx` and `rg -n "^  const \w+ = use|^  use(Effect|LayoutEffect)\(" app/src/App.tsx` to map
   what is left. Do not read the file whole.
2. Pick the next extraction in the order of the task's steps (helper components, then prefs, then one hook group, then
   the JSX containers). Name the group and list the state, refs, callbacks and effects that move.
3. Move them with no behavior change: same dependency lists, same order of effects relative to each other where they
   share state. If two effects must keep their order, keep them in the same hook.
4. Run tsc, lint, and the full vitest suite. Then launch the app and exercise the moved behavior by hand; say what
   you checked.
5. Open a pull request titled `refactor(app): extract <name> from App.tsx` that states the line count before and
   after and what moved.

When App.tsx is under about 600 lines, tick the task box in that last pull request.
```

### - [ ] 8. Split `commands.rs`

**Urgency: medium to low. Benefit: medium. Effort: 1 to 2 days.**

`app/src-tauri/src/commands.rs` is 3709 lines: about 1020 of code (43 commands for images, media, PDF, clipboard and
drag) and about 2690 of tests after line 1023.

1. Turn the file into a `commands/` directory: `image.rs`, `media.rs`, `pdf.rs`, `clipboard.rs`, `drag.rs`, `misc.rs`.
2. Re-export every command from `commands/mod.rs` so the `generate_handler!` list in `lib.rs` and the names used by
   `backend.ts` do not change.
3. Move each test with the code it covers into a `tests` submodule of the new file.

Done when: pure move, one commit, `cargo clippy -- -D warnings` and `cargo test` green, same number of tests.

```text
Implement task 8 of docs/improvement-plan.md (split commands.rs). Read that task and the "Rules for every task"
section first.

List the commands with `rg -n -A3 '#\[tauri::command\]' app/src-tauri/src/commands.rs` and the private helpers with
`rg -n '^(pub(\(crate\))? )?(async )?fn ' app/src-tauri/src/commands.rs`. Propose the grouping as a table (function →
new file) before moving anything, and put helpers used by several groups in commands/mod.rs or a shared.rs.

Record `cargo test -p <the tauri crate> 2>&1 | tail -3` before the move. Then do the move: no signature changes, no
renames, every command re-exported from commands/mod.rs so lib.rs compiles unchanged or with only its `use` line
changed. Move each test next to the code it covers.

Run cargo fmt on the touched files, cargo clippy -- -D warnings and cargo test, and confirm the test count is
identical. Keep CARGO_TARGET_DIR outside the repository or under target/. One `refactor:` commit. Tick the task box
and open a pull request with the grouping table and the before/after test counts.
```

---

## Phase 3 — Hardening

### - [ ] 9. End-to-end scenarios

**Urgency: medium. Benefit: medium. Effort: 3 to 5 days, after tasks 3 and 4.**

Two harnesses exist. The native self-test (`selftest.ts`, driven by `SC_SELFTEST`) makes the real app open a 100 MP
JPEG. The accessibility check (`app/e2e/a11y.mjs`) drives the UI in Chromium with Playwright on the mock backend.

1. Put UI-only flows (command palette, tool choice, folder grid, settings) in Playwright on the mock, next to
   `a11y.mjs`: cheap, and it can run on every pull request on Linux.
2. Keep in the native self-test what needs the real engine and host: decode, export, PDF save, file round trips. Turn
   `selftest.ts` into a list of named scenarios.
3. Native scenarios: open a PNG, add an arrow and a pixelate box, export, reopen the export and check that the
   redacted area has no original pixels; open a PDF, edit a line, save, reopen; open a `.skitchcraft` file and check
   the annotations are still objects; fail on any `securitypolicyviolation` event.
4. Report one line per scenario in the JSON file and in the CI step summary.
5. Keep the in-app approach for native scenarios: it works on all three platforms, and WebDriver for Tauri does not
   support macOS.

Done when: the UI flows run on each pull request, five native scenarios run on Linux, macOS and Windows on each push to
`main`, and a failure fails the job.

```text
Implement task 9 of docs/improvement-plan.md (end-to-end scenarios). Read that task and the "Rules for every task"
section first. Tasks 3 and 4 must be merged.

Read app/e2e/a11y.mjs to see how the UI is driven in Chromium on the mock backend; put UI-only flows there (a new
script next to it, sharing its setup) and run them in the a11y workflow or a new job. Then read app/src/selftest.ts
and app/src-tauri/src/selftest.rs to learn how the self-test starts, drives the app and writes its report. Refactor
it into a scenario runner: each scenario has a name, runs in isolation, and reports passed/failed with a message and a
duration. Keep the existing 100 MP scenario working first.

Add the scenarios the task lists, one commit each. Use small fixture files committed under a test fixtures folder, or
generate them at run time; do not download anything. The redaction scenario is the most important: it must read the
exported pixels back and fail if any pixel inside the redacted rectangle matches the source.

Update the CI step so the summary shows one line per scenario and any failure fails the job. Run the self-test
locally and paste the report. Tick the task box and open a pull request.
```

### - [ ] 10. Accessibility: the known problems

**Urgency: medium. Benefit: medium to high for the people affected. Effort: 3 to 5 days, most of it for items 2 and 3.**

`a11y.yml` runs axe-core (WCAG 2.2 AA) on pull requests, dialogs give the focus back, text contrast meets 4.5:1 in both
themes and Windows high contrast has its own styles (`0b704e1`, `2b19571`): `KNOWN` in `app/e2e/a11y.mjs` is empty.
The known-problems table in `ACCESSIBILITY.md` has three rows left. This task closes them, cheapest first:

1. A keyboard path for annotations. Arrow keys already move the selection (Shift for 10 px) and Delete removes it
   (`useAnnotator.ts`). Missing: a way to select the next and previous annotation without the mouse.
2. Annotations for screen readers: expose the annotation list (kind and text of each) next to the canvas, for example
   as a hidden list or a live summary of the selection. Item 1 and this list can share the same order.
3. Arabic right to left: `dir="rtl"` on the document and logical CSS properties (`margin-inline-start`…) where the
   layout breaks. Large: split into one pull request per area.
4. Real screen reader sessions (VoiceOver, NVDA) and a check of high contrast on Windows itself need a person: list
   them in `ACCESSIBILITY.md` once done.

Update `ACCESSIBILITY.md` in the same pull request as each fix.

Done when: each row of the known-problems table in `ACCESSIBILITY.md` is fixed or has its own task, and `KNOWN` is
still empty.

```text
Work on task 10 of docs/improvement-plan.md (accessibility: the known problems). Read that task, ACCESSIBILITY.md and
the "Rules for every task" section first, then the top of app/e2e/a11y.mjs.

Do one item per pull request, in the order of the task. For the annotation keyboard path and the screen reader list,
first report what exists (rg the keyboard handler in app/src/annotate/useAnnotator.ts; do not read App.tsx whole),
then propose the design before coding: which keys select the next and previous annotation, how they avoid the tool
shortcuts and the browser's Tab order, and what the list announces. For right to left, start with an audit of the
physical CSS properties (margin-left, left:, text-align: left…) and propose the split into pull requests. Every new
string goes through t() and is translated for real in every locale file, in a separate i18n: commit. Run
`npm run test:a11y` and add a scene to a11y.mjs for anything new it can check. Update ACCESSIBILITY.md in each pull
request. Tick the task box when the done condition holds.
```

### - [ ] 11. Tighten the CSP `style-src`

**Urgency: low. Benefit: low to medium. Effort: 1 to 3 days, most of it finding out. After task 9.**

The policy in `tauri.conf.json` is strict except for `style-src 'self' 'unsafe-inline'`. The app opens untrusted PDFs
and pictures. The exposure is small: scripts are already limited to `'self'`.

1. Remove `'unsafe-inline'` in a local build, exercise every screen with the web inspector open, record each violation.
2. Expected to be fine: React `style={...}` props and direct `.style` writes. They go through the CSS object model,
   which `style-src` does not restrict.
3. Expected suspect: `pdfjs-dist`. If it is the only source, try `style-src-attr 'unsafe-inline'` with
   `style-src-elem 'self'`, which still blocks injected `<style>` elements.
4. Guard the result with the `securitypolicyviolation` scenario from task 9.

Done when: the shipped policy has no `'unsafe-inline'` for style elements, or a note in `docs/decisions.md` records
why it must stay.

```text
Implement task 11 of docs/improvement-plan.md (tighten the CSP style-src). Read that task and the "Rules for every
task" section first.

Read the "csp" value in app/src-tauri/tauri.conf.json. Add a temporary listener for `securitypolicyviolation` that
logs the violated directive, the source file and a sample, then build the app with 'unsafe-inline' removed from
style-src and run the self-test scenarios plus a manual pass over: annotate, PDF open and text edit, folder grid,
compare, recording bar, every sheet. Report every violation with its source.

Choose the tightest policy that produces no violation: first try no 'unsafe-inline' at all; if a dependency writes
style attributes, try `style-src-elem 'self'; style-src-attr 'unsafe-inline'`. Do not patch a dependency. If nothing
tighter works, leave the policy and add a decision entry to docs/decisions.md explaining what requires it.

Remove the temporary listener unless task 9's scenario already provides it. Tick the task box and open a pull request
that lists the violations found and the final policy.
```

### - [ ] 12. Split the two `record.rs` files

**Urgency: low. Benefit: medium. Effort: 3 days.** Do this the next time recording gets a feature, not before.

1. `crates/sc-capture/src/record.rs` (2267 lines, tests from 1678) becomes `record/`: `plan.rs` (the `Plan` builder
   and argument lists), `runner.rs` (process control and stop signals), `encoder.rs`, `audio.rs` (`AudioInput`), with
   `Recording` in `mod.rs`.
2. `app/src-tauri/src/record.rs` (2197 lines, tests from 1881) becomes `record/`: `state.rs` (`RecordState`, `Phase`,
   `Clock`), `geometry.rs` (`PhysRect`, `CssRect`, `CssWindow`), `pointer.rs`, `blur.rs` (`BlurBox`), with the 20
   commands in `commands.rs`.
3. Repeat by hand the recording checks described in `docs/video-capture.md` on each platform; the automated tests do
   not start a real capture.

```text
Implement task 12 of docs/improvement-plan.md (split the two record.rs files). Read that task and the "Rules for
every task" section first. Do the two files in two separate pull requests, the crate first.

For the file at hand, list its items with `rg -n '^(pub(\(crate\))? )?(struct|enum|impl|fn|mod|trait|const|static) '`
and propose the grouping as a table (item → new file) before moving anything. Keep the public API of the module
identical: re-export from mod.rs so no caller changes.

Record the test count before the move, move the code and each test next to what it covers, run cargo fmt on the
touched files, cargo clippy -- -D warnings and cargo test, and confirm the count is identical. Build for the current
platform and make one real recording by hand; say which platforms you could not check, so a person can. One
`refactor:` commit per file. Tick the task box in the second pull request.
```

---

## Phase 4 — Product bets

Each task here needs a product decision before it starts.

### - [ ] 13. Mac App Store submission

**Urgency: high if a store release is planned, otherwise low. Benefit: a second distribution channel. Effort: 1 to 3
days, plus App Review time.**

The sandbox work is done. Every open point in [`app-store.md`](app-store.md) was tested with `make appstore-local`:
screenshots and Set Desktop Picture work, recordings use ScreenCaptureKit in the sandbox (`2ba4e00`), recent files and
folders reopen through security-scoped bookmarks (`a36e642`, `bookmarks.rs`), the private occlusion call is behind the
`webkit-private` feature that the store build leaves out (`ea9c3c6`), and the data folder stays separate (decided).
`release.yml` remembers the store settings and numbers builds (`c616ecf`). What is left:

| Point | Plan | Risk |
|---|---|---|
| Recording below macOS 15 | In the sandbox, recording still runs `screencapture` and fails there. Either set the store build's minimum macOS to 15, or hide recording in the store build on older systems with a message | Medium: a broken feature in review or for users |
| Recording checks | Run the checks `app-store.md` lists (pointer on and off, microphone, pause, region, open the saved file) on a sandboxed build | Low |
| Transparent web views | wry sets the private KVC key `drawsBackground`; no public way exists. Submit as is and let App Review decide. If rejected, the ways out are large (native overlays) and need their own task | High, but only known after review |
| First upload | TestFlight build through `release.yml`, then the `.pkg` and the store listing, which `make appstore-local` does not test | Low |

```text
Work on task 13 of docs/improvement-plan.md (Mac App Store submission). Read that task, docs/app-store.md and the
"Rules for every task" section first.

Before any code, ask me to choose for recording below macOS 15 in the store build: a minimum system of macOS 15, or
recording hidden on older systems. Then do that choice as one pull request: for the minimum, set
bundle.macOS.minimumSystemVersion in tauri.appstore.conf.json only (no tauri config sets one today) and say what it
changes for users; for hiding, the native side knows it is sandboxed (APP_SANDBOX_CONTAINER_ID, see bookmarks.rs) but
the UI has no store flag today: propose how the UI learns it before adding one. Every new string goes through
t() and is translated for real in every locale file, in a separate i18n: commit. The direct-download build must not
change.

Then list for me, as a checklist, what a person must do with the certificates: the recording checks in
docs/app-store.md, the TestFlight upload and the submission. Record each result in docs/app-store.md. Tick the task
box when the app is accepted, or when a rejection is recorded with its reason and a follow-up task in this file.
```

### - [x] 14. Own capture overlay on Windows

**Done with issue 313** (decision D13): the recording's pickers, over a live screen instead of a frozen one, without a
loupe. The system overlay stays as a fallback setting. Not yet checked on a real Windows PC.

**Urgency: low. Benefit: medium for Windows users. Effort: 5 to 8 days.**

Window and region capture on Windows open the system snipping overlay (`ms-screenclip:`) and wait for the clipboard to
change. Decision D13 records the cost: the overlay chooses the mode. A cancel is no longer a long wait:
`OverlayWatch` (`crates/sc-capture/src/util.rs`) ends the wait when `ScreenClippingHost.exe` exits without a clipboard
change, with a hard timeout as a fallback.

1. Decide first whether this is still worth building, now that cancel is quick. Check feedback for complaints about the
   Windows capture.
2. Build the overlay: one transparent, always-on-top window per monitor showing a frozen GDI capture, with a crosshair,
   a loupe and a size readout. The recording region picker (`RegionPicker.tsx`) is the starting point.
3. Handle mixed-DPI monitors and Escape; crop from the frozen capture so the result does not include the overlay.
4. Keep the system overlay as a fallback behind a setting for one release.

```text
Work on task 14 of docs/improvement-plan.md (Windows capture overlay). Read that task, decision D13 in
docs/decisions.md and the "Rules for every task" section first.

Start only if I confirm step 1 (the overlay is still wanted). Then design before code: read RegionPicker.tsx and how
the macOS capture overlay is opened, and propose how the Windows overlay windows are created per monitor, how the
frozen capture reaches them, and how the crop maps physical pixels across monitors with different scales. Write it as
a new decision entry in docs/decisions.md and open it as a draft pull request. This code only builds on Windows: say
whether you could build and test it, and if not, what a person must check. Tick the task box when the overlay ships
with the system overlay kept as a fallback setting.
```

### - [ ] 15. Tiled decode above the size cap

**Urgency: low. Benefit: low for most users, decisive for very large scans or panoramas. Effort: 8 to 15 days.**

Decision D5 caps an image at 2^28 pixels (about 268 megapixels, roughly 1.4 GB in memory with its pyramid). Larger
files are refused.

1. Measure demand first: count "too large" errors in feedback (bug reports from the app and the demo now become public
   GitHub issues). Skip the task if there are none.
2. Smallest useful version: for files above the cap, decode at reduced size (JPEG can decode at 1/2, 1/4 or 1/8 scale)
   and open the result read-only with a banner that says it is a preview.
3. Full version: region decoding behind the existing decode boundary, by format (tiled TIFF, JPEG restart markers) or
   with libvips, which decision D3 deferred because of Windows packaging and license work.

```text
Work on task 15 of docs/improvement-plan.md (tiled decode above the size cap). Read that task, decisions D3 and D5 in
docs/decisions.md and the "Rules for every task" section first.

Do step 2 only (reduced-size preview), and only after I confirm there is demand. Find where the pixel cap is enforced
in the decode path of crates/sc-engine and what error reaches the UI. For JPEG, check whether the decoder in use
supports scaled decoding; for the other formats, say what is possible without a new dependency.

Design before code: write the proposal as a new decision entry in docs/decisions.md (what opens as a preview, at what
scale, what is disabled in the UI, how the user is told, memory bound) and open that as a draft pull request for
review. Implement only after the decision is accepted, with a test that opens a generated image above the cap and
checks the reduced size and the read-only flag. Step 3 (true tiled decode) is a separate decision.
```
