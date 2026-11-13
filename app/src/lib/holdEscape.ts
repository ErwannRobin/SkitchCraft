// In macOS full screen an Escape that the page leaves unhandled travels up to the window, which leaves full screen.
// Escape belongs to the tools here (back to the pointer, deselect, close a bar…), so while the window is in full screen
// every Escape is marked handled — but only once every other listener has seen it, because several of them skip an
// event that is already `defaultPrevented`. Leaving full screen stays on ⌃⌘F / ⌘↩, the green button and the menu.

type KeyLike = Event & { key?: string };

/** Starts holding Escape on `target` (the window). Returns the function that stops it. */
export function holdEscape(target: EventTarget): () => void {
  const onCapture = (e: Event) => {
    const ev = e as KeyLike;
    if (ev.key !== 'Escape') return;
    // a listener that stops the event treats it as handled: so is it for the window
    const stop = ev.stopPropagation.bind(ev), stopNow = ev.stopImmediatePropagation.bind(ev);
    ev.stopPropagation = () => { ev.preventDefault(); stop(); };
    ev.stopImmediatePropagation = () => { ev.preventDefault(); stopNow(); };
    // added during capture, this bubble listener still runs for this very event, after everything else on the way
    const late = (x: Event) => { if (x === ev) ev.preventDefault(); target.removeEventListener('keydown', late); };
    target.addEventListener('keydown', late);
  };
  target.addEventListener('keydown', onCapture, true);
  return () => target.removeEventListener('keydown', onCapture, true);
}
