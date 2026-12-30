#!/usr/bin/env python3
"""Builds the emoji search data: assets/emoji/shortcodes.json and assets/emoji/i18n/<lang>.json.

Usage:
  npm install --prefix <dir> cldr-annotations-full@49 cldr-annotations-derived-full@49 emojibase-data@18
  python3 scripts/emoji/search.py <dir>

- shortcodes.json: {id: [shortcode, ...]}, the GitHub (gemoji) and Slack (iamcal) shortcodes from emojibase-data (MIT).
- i18n/<lang>.json: {id: [name, keyword, ...]} for English and every interface language, from Unicode CLDR annotations
  and derived annotations (Unicode License v3). The first entry is the CLDR short name (text-to-speech name).
Only the emoji of unicode.json are kept, keyed by the app's emoji id (code points without U+FE0F).
"""
import json, os, sys

if len(sys.argv) != 2:
    sys.exit("usage: search.py <dir with node_modules>")
NM = os.path.join(os.path.abspath(sys.argv[1]), "node_modules")
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = os.path.join(ROOT, "assets", "emoji")
LOCALES = os.path.join(ROOT, "app", "src", "i18n", "locales")

def emoji_id(char):
    return "-".join(format(ord(c), "x") for c in char if ord(c) != 0xFE0F)

with open(os.path.join(OUT, "unicode.json"), encoding="utf-8") as f:
    ids = [emoji_id(e[0]) for e in json.load(f)["emoji"]]
known = set(ids)

def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")

# Shortcodes: GitHub first, then the Slack ones it lacks.
codes = {}
for src in ("github", "iamcal"):
    with open(os.path.join(NM, "emojibase-data", "en", "shortcodes", src + ".json"), encoding="utf-8") as f:
        for hexcode, v in json.load(f).items():
            eid = "-".join(p for p in hexcode.lower().split("-") if p != "fe0f")
            if eid not in known:
                continue
            lst = codes.setdefault(eid, [])
            for c in [v] if isinstance(v, str) else v:
                if c not in lst:
                    lst.append(c)
write(os.path.join(OUT, "shortcodes.json"), {i: codes[i] for i in ids if i in codes})

# Localized names and keywords.
def annotations(pkg, kind, lang):
    path = os.path.join(NM, pkg, kind, lang, "annotations.json")
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as f:
        return json.load(f)[kind]["annotations"]

langs = ["en"] + sorted(f[:-3] for f in os.listdir(LOCALES) if f.endswith(".ts") and f != "index.ts")
def names(lang):
    merged = {}
    for pkg, kind in (("cldr-annotations-full", "annotations"), ("cldr-annotations-derived-full", "annotationsDerived")):
        for char, a in annotations(pkg, kind, lang).items():
            eid = emoji_id(char)
            if eid not in known:
                continue
            words = merged.setdefault(eid, [])
            for w in a.get("tts", []) + a.get("default", []):
                w = w.strip()
                if w and w not in words:
                    words.append(w)
    return merged

for lang in langs:
    merged = names(lang)
    # A regional language (pt-PT) only lists what differs from its base in some CLDR files: the base fills the rest.
    if "-" in lang:
        merged = {**names(lang.split("-")[0]), **merged}
    if not merged:
        sys.exit(f"no CLDR annotations for {lang}")
    write(os.path.join(OUT, "i18n", lang + ".json"), {i: merged[i] for i in ids if i in merged})
    print(lang, len(merged), "of", len(ids))
print("shortcodes", len(codes))
