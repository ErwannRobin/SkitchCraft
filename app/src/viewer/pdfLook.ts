// What a PDF font's name says about its look, for text typed in its place: the weight, the slant, and the families a
// character missing from the page's (subset) font is taken from. pdf.js hands the app the font's name and little else.

export interface FontLook {
  /** CSS weight, 100 to 900 (variable fonts: any value of their axis). */
  weight: number;
  italic: boolean;
  /** CSS families that are the same typeface when installed, best first (already quoted where needed). */
  families: string[];
}

/** Weight words of a font name, the longer ones first ("ExtraBold" is not "Bold"). */
const WEIGHTS: [RegExp, number][] = [
  [/thin|hairline/i, 100], [/(extra|ultra)[ -]?light/i, 200], [/(semi|demi)[ -]?bold|demi/i, 600], [/(extra|ultra)[ -]?bold/i, 800],
  [/black|heavy/i, 900], [/light/i, 300], [/medium/i, 500], [/bold/i, 700],
];

/** `HelveticaNeue` → `Helvetica Neue`. */
const spaced = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').trim();
const quote = (s: string) => `"${s.replace(/["\\]/g, '')}"`;

/**
 * The look of the PDF font called `name` (`ABCDEF+Family-Style`, or a variable font instance such as
 * `.SFNS-Regular_wdth_opsz180000_GRAD_wght2BC0000`); `generic` is the CSS generic family pdf.js found for it.
 */
export function fontLook(name: string, generic = 'sans-serif'): FontLook {
  const base = name.replace(/^[A-Z]{6}\+/, '').trim();
  // a variable font instance names its weight axis as 16.16 fixed point, in hex
  const axis = /wght([0-9A-Fa-f]{5,8})(?![0-9A-Fa-f])/.exec(base);
  const fromAxis = axis ? Math.round(parseInt(axis[1], 16) / 65536) : 0;
  const words = base.replace(/_(wdth|opsz|GRAD|wght|slnt)[0-9A-Fa-f]*/g, '');
  const weight = fromAxis >= 1 && fromAxis <= 1000 ? fromAxis : WEIGHTS.find(([re]) => re.test(words))?.[1] ?? 400;
  const italic = /italic|oblique/i.test(words);
  const families: string[] = [];
  const add = (f: string) => { if (f && !families.includes(f)) families.push(f); };
  if (/^\.|^(SF ?(NS|UI|Pro|Compact)|AppleSystemUIFont)/i.test(base)) {
    // the system's own typeface (it has no name a page can ask for)
    if (/mono/i.test(base)) add('ui-monospace'); else if (/NewYork|New York|serif/i.test(base)) add('ui-serif'); else { add('system-ui'); add('-apple-system'); }
  } else {
    const family = base.split(/[-,_]/)[0].replace(/(PS)?MT$|PS$/, '').replace(/\s*(Bold|Italic|Oblique|Regular)+$/i, '').trim();
    if (/^[\w .'&]+$/.test(family) && family.length > 1) { add(quote(spaced(family))); add(quote(family)); }
  }
  add(/mono|courier|consolas|menlo/i.test(base) ? 'monospace' : generic);
  return { weight, italic, families };
}
