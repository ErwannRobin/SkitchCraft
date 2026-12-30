// Translated release notes. A notes file (and the release tag's message) holds the English notes first, then one
// section per language, each opened by a line "--- <code>":
//
//   - ✨ Blur faces in one click
//     Select a face and press B: it is hidden before you share the picture.
//
//   --- fr
//   - ✨ Flouter les visages en un clic
//     Sélectionnez un visage et appuyez sur B : il est masqué avant que vous partagiez l’image.
//
// Published, they are a file of their own in the bucket, apart from the update manifest, so they can be translated or
// fixed after the release: notes/<version>.json, { "version": "0.1.5", "notes": { "en": "…", "fr": "…" } }. The site's
// /download/releases.json gives them to the app, which shows the notes of its interface language, or the English.
// latest.json keeps the English notes only (manifest.mjs): Tauri's updater, and apps older than the translations,
// read them there. scripts/release/notes.sh makes them, scripts/release/notes-upload.sh uploads them:
//
//   node scripts/release/notes-i18n.mjs languages                  the app's languages but English, one code per line
//   node scripts/release/notes-i18n.mjs prompt <code> <english>    the translation prompt for one language
//   node scripts/release/notes-i18n.mjs check <english> <file>     fails when a translation does not match the English
//   node scripts/release/notes-i18n.mjs join <english> <dir>       the English, then each <dir>/<code>.md, as above
//   node scripts/release/notes-i18n.mjs json <file> <version>      notes/<version>.json from a notes file
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const LOCALES = join(ROOT, "app/src/i18n/locales");

/** The line that opens a language's section. */
export const SECTION = /^--- ([a-z]{2,3}(?:-[A-Za-z]{2,4})?)\s*$/;

/** Splits a notes file into the English notes and the translations by language code. */
export function splitNotes(text = "") {
  const parts = { "": [] };
  let lang = "";
  for (const line of text.split(/\r?\n/)) {
    const m = SECTION.exec(line);
    if (m) { lang = m[1]; parts[lang] = []; } else parts[lang].push(line);
  }
  const { "": english, ...rest } = parts;
  const i18n = {};
  for (const [code, lines] of Object.entries(rest)) {
    const notes = lines.join("\n").trim();
    if (notes) i18n[code] = notes;
  }
  return { notes: english.join("\n").trim(), i18n };
}

/** The English notes, then a section for each translation. */
export function joinNotes(notes, i18n = {}) {
  return [notes.trim(), ...Object.entries(i18n).map(([code, text]) => `--- ${code}\n${text.trim()}`)].join("\n\n") + "\n";
}

/** The published notes of a version (notes/<version>.json) from a notes file: the English, then each translation. */
export function notesJson(text, version) {
  const { notes, i18n } = splitNotes(text);
  return { version, notes: notes ? { en: notes, ...i18n } : {} };
}

/** The app's interface languages other than English: the files of app/src/i18n/locales. */
export function languages(dir = LOCALES) {
  return readdirSync(dir).flatMap((f) => (/^[a-z]{2,3}(-[A-Za-z]{2,4})?\.ts$/.test(f) && f !== "index.ts" ? [f.slice(0, -3)] : [])).sort();
}

/** A language's English name, as the prompt gives it. */
export function languageName(code) {
  if (code === "zh") return "Simplified Chinese";
  if (code === "zh-Hant") return "Traditional Chinese, as written in Taiwan";
  if (code === "pt") return "Brazilian Portuguese";
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code; } catch { return code; }
}

/** The interface strings of a locale file (`"English": "translation",` lines), English to translation. */
export function readStrings(text) {
  const strings = {};
  for (const line of text.split("\n")) {
    const m = /^\s*("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*"),?\s*$/.exec(line);
    if (!m) continue;
    try { strings[JSON.parse(m[1])] = JSON.parse(m[2]); } catch { /* not a plain string */ }
  }
  return strings;
}

/** The app's words that the notes use (menus, buttons, settings), so the translation names them as the app does. A
 * single word counts only inside a sentence, where its capital shows a name ("open Settings"): at the start of one,
 * "Select a face" is the verb, not the app's "Select". */
export function glossary(notes, strings, max = 80) {
  const found = [];
  const named = (word, at) => {
    const before = notes[at - 1], after = notes[at + word.length];
    if ((before && /[\p{L}\p{N}]/u.test(before)) || (after && /[\p{L}\p{N}]/u.test(after))) return false;
    if (/\s/.test(word)) return true;
    const lead = notes.slice(0, at).replace(/[ \t]+$/, "");
    return lead !== "" && !/[\n.:!?;\p{Extended_Pictographic}\uFE0F-]$/u.test(lead);
  };
  for (const [en, tr] of Object.entries(strings)) {
    const word = en.replace(/…$/, "");
    if (word.length < 4 || word.includes("{") || word.length > 60) continue;
    for (let at = notes.indexOf(word); at >= 0; at = notes.indexOf(word, at + 1)) {
      if (named(word, at)) { found.push([en, tr]); break; }
    }
  }
  // the longest first: "Release notes" before "Release"
  return found.sort((a, b) => b[0].length - a[0].length).slice(0, max);
}

// The emoji that opens an item, as the app reads it (app/src/support/ReleaseNotesSheet.tsx).
const LEADING_EMOJI = /^(\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier}|‍\p{Extended_Pictographic})*)/u;

/** The items of the notes: the emoji of each "- " line (or "" without one) and how many detail lines follow it. */
export function outline(notes) {
  const items = [];
  for (const raw of notes.split(/\r?\n/)) {
    const item = /^[-*•]\s+(.*)$/.exec(raw.trim());
    if (item) items.push({ emoji: (LEADING_EMOJI.exec(item[1])?.[1] ?? "").replace(/️/g, ""), details: 0 });
    else if (raw.trim() && /^\s/.test(raw) && items.length) items[items.length - 1].details++;
  }
  return items;
}

/** Why a translation does not match the English notes, or null when it does: same items, same emojis, details kept. */
export function checkTranslation(english, translated) {
  const text = translated.trim();
  if (!text) return "empty";
  if (text.split("\n").some((l) => SECTION.test(l))) return "holds a section line";
  const a = outline(english), b = outline(text);
  if (a.length !== b.length) return `${b.length} items instead of ${a.length}`;
  for (let i = 0; i < a.length; i++) {
    if (a[i].emoji !== b[i].emoji) return `item ${i + 1} starts with "${b[i].emoji}" instead of "${a[i].emoji}"`;
    if ((a[i].details > 0) !== (b[i].details > 0)) return `item ${i + 1} ${a[i].details ? "lost" : "gained"} its details`;
  }
  return null;
}

/** The prompt that translates the English notes into one language. */
export function translationPrompt(code, notes, strings = {}) {
  const name = languageName(code);
  const words = glossary(notes, strings).map(([en, tr]) => `"${en}" → "${tr}"`).join("\n");
  return `Translate the release notes of SkitchCraft, a desktop image viewer and annotation app, from English into ${name} (${code}). Users read them in the app's update window and in its release notes.

Rules:
- Output only the translated notes, in exactly the same layout: the same "- " lines, each with the same emoji first, and the same indented detail lines below them (two spaces). Nothing before or after them, no heading, no comment.
- Natural, plain, friendly ${name}, as a native speaker writes for the app's users. The same meaning: add nothing, leave nothing out.
- Translate "Fixed:" at the start of a title too.
- Keep the emojis, the keys and shortcuts (⌘, ⇧, ⌥, letters), numbers, file formats and the name SkitchCraft as they are.
- Name menus, buttons and settings with the app's own words in ${name}${words ? ". Where the notes name one of these, use the app's word (English → " + name + "):\n" + words : "."}

English notes:
${notes.trim()}
`;
}

/** The translation of each language file found in `dir` (<code>.md), in the order of `codes`. */
export function readTranslations(dir, codes) {
  const i18n = {};
  for (const code of codes) {
    const file = join(dir, `${code}.md`);
    if (existsSync(file)) {
      const text = readFileSync(file, "utf8").trim();
      if (text) i18n[code] = text;
    }
  }
  return i18n;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, a, b] = process.argv.slice(2);
  const english = () => splitNotes(readFileSync(a === undefined ? "" : command === "prompt" ? b : a, "utf8")).notes;
  switch (command) {
    case "languages":
      console.log(languages().join("\n"));
      break;
    case "prompt": {
      const file = join(LOCALES, `${a}.ts`);
      process.stdout.write(translationPrompt(a, english(), existsSync(file) ? readStrings(readFileSync(file, "utf8")) : {}));
      break;
    }
    case "check": {
      const why = checkTranslation(english(), readFileSync(b, "utf8"));
      if (why) { console.error(why); process.exit(1); }
      break;
    }
    case "json":
      process.stdout.write(JSON.stringify(notesJson(readFileSync(a, "utf8"), b), null, 2) + "\n");
      break;
    case "join":
      process.stdout.write(joinNotes(english(), readTranslations(b, languages())));
      break;
    default:
      console.error("usage: notes-i18n.mjs languages | prompt <code> <english> | check <english> <file> | join <english> <dir> | json <file> <version>");
      process.exit(2);
  }
}
