import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTranslation, glossary, joinNotes, languages, notesJson, readStrings, splitNotes, translationPrompt } from "./notes-i18n.mjs";

const english = "- ✨ Blur faces in one click\n  Select a face and press B.\n- 🐛 Fixed: arrows on dark pictures";
const french = "- ✨ Flouter les visages en un clic\n  Sélectionnez un visage et appuyez sur B.\n- 🐛 Corrigé : flèches sur les images sombres";

test("splits the English notes from the sections of each language, and joins them back", () => {
  const text = joinNotes(english, { fr: french, de: "- ✨ A\n  b\n- 🐛 C" });
  assert.match(text, /^- ✨ Blur[\s\S]*\n\n--- fr\n- ✨ Flouter[\s\S]*\n\n--- de\n- ✨ A/);
  assert.deepEqual(splitNotes(text), { notes: english, i18n: { fr: french, de: "- ✨ A\n  b\n- 🐛 C" } });
  // notes without sections, and empty sections
  assert.deepEqual(splitNotes(english), { notes: english, i18n: {} });
  assert.deepEqual(splitNotes("- a\n--- fr\n\n"), { notes: "- a", i18n: {} });
  assert.deepEqual(splitNotes(""), { notes: "", i18n: {} });
});

test("a translation keeps the items, their emojis and their details", () => {
  assert.equal(checkTranslation(english, french), null);
  assert.equal(checkTranslation("- ⚡️ Faster", "- ⚡ Plus rapide"), null);
  assert.equal(checkTranslation(english, ""), "empty");
  assert.equal(checkTranslation(english, "- ✨ Flouter"), "1 items instead of 2");
  assert.equal(checkTranslation(english, french.replace("🐛", "🔧")), 'item 2 starts with "🔧" instead of "🐛"');
  assert.equal(checkTranslation(english, french.replace("\n  Sélectionnez un visage et appuyez sur B.", "")), "item 1 lost its details");
  assert.equal(checkTranslation(english, `${french}\n--- de`), "holds a section line");
});

test("the glossary holds the app's words that the notes use, whole words only", () => {
  const strings = readStrings('const s = {\n  "Release notes": "Notes de version",\n  "Settings…": "Réglages…",\n  "Set": "Régler",\n  "Note": "Note",\n  "Closed “{name}”": "x",\n};');
  assert.deepEqual(Object.keys(strings), ["Release notes", "Settings…", "Set", "Note", "Closed “{name}”"]);
  assert.deepEqual(glossary("Open Settings, then Release notes.", strings), [["Release notes", "Notes de version"], ["Settings…", "Réglages…"]]);
  // a single word at the start of a sentence or a line is a plain word, not the app's name for something
  assert.deepEqual(glossary("- ✨ Settings are kept\n  Settings stay. Note: it works", strings), []);
  assert.deepEqual(glossary("Release notes", strings), [["Release notes", "Notes de version"]]);
  assert.match(translationPrompt("fr", "- ✨ Open Settings", strings), /into French \(fr\)[\s\S]*"Settings…" → "Réglages…"[\s\S]*- ✨ Open Settings/);
});

test("the languages are the app's locales but English", () => {
  const codes = languages();
  assert.ok(codes.includes("fr") && codes.includes("zh") && codes.includes("zh-Hant") && codes.includes("pt-PT") && !codes.includes("en") && !codes.includes("index"));
  assert.equal(codes.length, 21);
});

test("the published notes hold the English first, then each translation", () => {
  assert.deepEqual(notesJson(joinNotes(english, { fr: french }), "0.1.5"), { version: "0.1.5", notes: { en: english, fr: french } });
  assert.deepEqual(notesJson(joinNotes(english, { "zh-Hant": french, "pt-PT": french }), "0.1.5").notes, { en: english, "zh-Hant": french, "pt-PT": french });
  assert.deepEqual(notesJson("", "0.1.5"), { version: "0.1.5", notes: {} });
});
