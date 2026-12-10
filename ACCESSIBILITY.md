# Accessibility

We want SkitchCraft to work for everyone: with a keyboard, a screen reader, a zoomed screen, or less motion. This page
says what works today, what does not work yet, and how we check it. It is honest on purpose: if something here is wrong,
please tell us.

Our target is [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA for the app's interface. We do not meet it fully yet
(see [Known problems](#known-problems)).

## What works

- **Keyboard.** Every action is in the command palette (⌘K / Ctrl+K), every tool has a one-letter shortcut, and
  ⌘/ (Ctrl+/) lists all shortcuts. Controls show a visible focus ring. Dialogs and the command palette take the focus and
  keep it inside while they are open.
- **Screen readers.** Buttons and controls have names, tabs, menus, radio groups and dialogs have the right roles, and
  messages (toasts, progress, capture status) are announced through live regions.
- **System settings.** The app follows the system's light or dark theme, *reduce motion* and *increase contrast*
  settings.
- **Languages.** The interface is in 20 languages, and the page language is set for screen readers.
- **No time limits.** Nothing in the app closes or expires while you are working.

## Known problems

These are real gaps. Help to fix them is very welcome.

| Problem | Who it affects |
| --- | --- |
| **Arabic is not shown right to left.** The text is translated, but the layout is not mirrored. | Arabic readers |
| **Annotations are not visible to screen readers.** The picture is one image named "Image viewer"; its arrows, text and shapes are not listed. | Blind and low-vision users |
| **Some text has too little contrast**: white text on the pink accent (4.3:1, needs 4.5:1), the "Advanced" switch label and the pink "SkitchCraft" word in the empty window, and the group name in the selected command palette row. | Low-vision users |
| **Some scrolling areas cannot get keyboard focus**: the sticker grid and the Shortcuts tab of Settings. | Keyboard users |
| **Some names do not match the visible text**: the zoom button (shows a percentage, named "Zoom") and the shortcut recorders in Settings. | Voice control users |
| **The focus is lost when a dialog closes.** After Settings or the command palette closes, the focus goes to the page, not back to the control you were on. | Keyboard and screen reader users |
| **No Windows high-contrast mode styles** (`forced-colors`). | Windows high-contrast users |
| **No screen reader testing on real systems yet** (VoiceOver, NVDA, Narrator, Orca). | Screen reader users |

## How we check it

- **Automatic check in CI.** [`app/e2e/a11y.mjs`](app/e2e/a11y.mjs) opens the interface in Chromium with the browser
  mock, runs [axe-core](https://github.com/dequelabs/axe-core) (WCAG 2.2 A and AA rules) on the main screens (empty
  window in light, dark and Arabic, an open picture, the command palette, each tab of Settings), and fails on any
  problem that is not already listed. The [Accessibility workflow](.github/workflows/a11y.yml) runs it on every pull
  request that changes `app/`.
- **Run it yourself:**

  ```bash
  cd app && npx playwright install chromium
  ```

  ```bash
  make a11y
  ```

- **Limits of the automatic check.** axe finds about a third to a half of accessibility problems. It cannot tell if a
  screen reader experience is good, if the focus order makes sense, or if the canvas can be used without a mouse. Manual
  testing is still needed.

## For contributors

- Use real `<button>`, `<input>` and `<select>` elements, not clickable `<div>`s.
- Give icon-only buttons a name with `aria-label={t('…')}` (translated, like all text).
- Keep the visible focus ring; do not remove `:focus-visible` outlines.
- Check new colours for a 4.5:1 contrast ratio (3:1 for large text and icons).
- Run `make a11y` before you open a pull request that changes the interface. If you fix a known problem, remove its
  entry from `KNOWN` in `app/e2e/a11y.mjs` and from the table above.

## Report a problem

Open an [issue](https://github.com/ErwannRobin/SkitchCraft/issues/new/choose) and say which assistive technology,
system and version you use. You can also use **Help → Send feedback…** in the app.
