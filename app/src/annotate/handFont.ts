// The writing of the Draft style: Community Sans (SIL Open Font License 1.1; `@font-face` at the end of styles.css). It is
// fetched the first time something is written with it, never at start. The exporter has its own copy of the same version
// (assets/fonts). The letters it does not have are in the usual font, on both sides.
import { useSyncExternalStore } from 'react';
import fontUrl from '../CommunitySans.woff2';
import { FONT_STACK } from './geometry';

const FAMILY = 'Community Sans';
/** The fonts of a text: by hand in the Draft style. */
export const fontStack = (hand: boolean): string => (hand ? `"${FAMILY}", ${FONT_STACK}` : FONT_STACK);

/** `done`: what is measured now is final (the font is there, or could not be loaded). */
let done = typeof document === 'undefined' || !document.fonts;
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Loads the font (once). */
export function loadHandFont(): Promise<void> {
  if (done) return Promise.resolve();
  pending ??= document.fonts.load(`bold 16px "${FAMILY}"`).then(() => {}, () => {}).then(() => { done = true; for (const l of listeners) l(); });
  return pending;
}
/** Whether the font is there; asks for it when it is not. */
export function handFontReady(): boolean { if (!done) void loadHandFont(); return done; }

/** Resolves once no load is running and the page has drawn its texts again (at once when none is). */
export const handFontSettled = async (): Promise<void> => { if (pending && !done) { await pending; await new Promise((next) => setTimeout(next)); } };

/** Draws the component again when the font arrives: the texts then have other widths. */
export const useHandFont = (): boolean => useSyncExternalStore(subscribe, () => done, () => done);

/** Puts the font inside `svg` when something in it is written by hand: a picture made from an SVG loads nothing, and does
 * not see the fonts of the page. */
export async function embedHandFont(svg: SVGSVGElement): Promise<void> {
  if (![...svg.querySelectorAll('text')].some((n) => n.getAttribute('font-family')?.includes(FAMILY))) return;
  const blob = await (await fetch(fontUrl)).blob();
  const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = `@font-face { font-family: "${FAMILY}"; src: url("${url}") format("woff2"); font-weight: 400 700; }`;
  svg.prepend(style);
}
