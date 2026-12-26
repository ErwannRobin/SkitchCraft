# Accessibility

We want SkitchCraft to work for everyone: with a keyboard, a screen reader, a zoomed screen, or less motion. This page
says what works today, what does not work yet, and how we check it. It is honest on purpose: if something here is wrong,
please tell us.

Our target is [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA for the app's interface. We do not meet it fully yet
(see [Known problems](#known-problems)).

## What works

- **Keyboard.** Every action is in the command palette (⌘K / Ctrl+K), every tool has a one-letter shortcut, and
  ⌘/ (Ctrl+/) lists all shortcuts. Controls show a visible focus ring. Dialogs and the command palette take the focus, keep
  it inside while they are open, and give it back to the control you were on when they close. Scrolling areas can be
  reached with the keyboard.
- **Screen readers.** Buttons and controls have names, tabs, menus, radio groups and dialogs have the right roles, and
  messages (toasts, progress, capture status) are announced through live regions.
- **System settings.** The app follows the system's light or dark theme, *reduce motion* and *increase contrast*
  settings.
- **Contrast.** Text meets the 4.5:1 ratio of WCAG AA in the light and dark themes, including white text on the accent
  colour.
- **Windows high contrast** (`forced-colors`). Selected tabs, options, tools and menu rows are shown with the system's
  highlight colour, the switch shows its state, and colour swatches and stamps keep their real colours. Checked with
  Chromium's forced-colours emulation, not yet on Windows itself.
- **Languages.** The interface is in 20 languages, and the page language is set for screen readers. Arabic is shown right
  to left.
- **SkitchCraft Cloud and the website.** The share page, the web library, the account and sign-in pages and the public
  pages pass the same automatic rules, down to a screen 320 px wide.
- **No time limits.** Nothing in the app closes or expires while you are working.
- **Messages that go away.** A notification popup waits while you point at it or while it has the focus. Short
  confirmations ("Copied…") leave after 3 seconds, longer texts stay up to 4.5 seconds, and errors and popups with a
  button stay 8 to 9 seconds. Every message is kept in the notification centre (Window → Notifications), which the
  "All notifications" button above a popup opens.

## Known problems

These are real gaps. Help to fix them is very welcome.

| Problem | Who it affects |
| --- | --- |
| **Annotations are not visible to screen readers.** The picture is one image named "Image viewer"; its arrows, text and shapes are not listed. | Blind and low-vision users |
| **No screen reader testing on real systems yet** (VoiceOver, NVDA, Narrator, Orca). | Screen reader users |

## How we check it

- **Automatic check in CI.** [`app/e2e/a11y.mjs`](app/e2e/a11y.mjs) opens the interface in Chromium with the browser
  mock, runs [axe-core](https://github.com/dequelabs/axe-core) (WCAG 2.2 A and AA rules) on the main screens (empty
  window in light, dark and Arabic, an open picture, the command palette and Settings in light and dark, a pinned picture), checks that the focus comes
  back when a dialog closes, and fails on any problem that is not already listed. The [Accessibility workflow](.github/workflows/a11y.yml) runs it on every pull
  request that changes `app/`.
- **The same for the site.** [`app/e2e/site-a11y.mjs`](app/e2e/site-a11y.mjs) runs the site with made-up data and checks
  its pages in light, dark, Arabic and at 320 px, on every pull request that changes `app/` or `site/`.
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
  entry from `KNOWN` in `app/e2e/a11y.mjs` (or `app/e2e/site-a11y.mjs`) and from the table above.

## Report a problem

Open an [issue](https://github.com/ErwannRobin/SkitchCraft/issues/new/choose) and say which assistive technology,
system and version you use. You can also use **Help → Send feedback…** in the app.
