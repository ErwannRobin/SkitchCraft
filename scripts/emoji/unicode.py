#!/usr/bin/env python3
"""Builds assets/emoji/unicode.json (every standard emoji, grouped) from Unicode's emoji-test.txt.

Usage: python3 scripts/emoji/unicode.py [emoji-test.txt]
Without an argument the file is downloaded from https://unicode.org/Public/emoji/latest/emoji-test.txt.

Output: {"version": "18.0", "groups": [...], "emoji": [[char, name, group index], ...]} in Unicode order.
Only fully-qualified emoji are kept, without the skin-tone variants. The app shows the ones the
system's emoji font can draw, so a newer list never shows blank cells on an older system.
"""
import json, os, re, sys, urllib.request

URL = "https://unicode.org/Public/emoji/latest/emoji-test.txt"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "assets", "emoji", "unicode.json")
GROUPS = {
    "Smileys & Emotion": "smileys", "People & Body": "people", "Animals & Nature": "nature",
    "Food & Drink": "food", "Travel & Places": "travel", "Activities": "activities",
    "Objects": "objects", "Symbols": "symbols", "Flags": "flags",
}
SKIN_TONES = {"1F3FB", "1F3FC", "1F3FD", "1F3FE", "1F3FF"}
LINE = re.compile(r"^([0-9A-F ]+?)\s*;\s*fully-qualified\s*#\s*\S+\s+E\d+\.\d+\s+(.+)$")

if len(sys.argv) > 1:
    with open(sys.argv[1], encoding="utf-8") as f:
        text = f.read()
else:
    with urllib.request.urlopen(URL) as r:
        text = r.read().decode("utf-8")

version = re.search(r"^# Version: ([\d.]+)", text, re.M).group(1)
order = list(GROUPS.values())
group, out = None, []
for line in text.splitlines():
    if line.startswith("# group: "):
        group = GROUPS.get(line[len("# group: "):].strip())
        continue
    m = LINE.match(line)
    if not m or group is None:
        continue
    cps = m.group(1).split()
    if SKIN_TONES.intersection(cps):
        continue
    out.append(["".join(chr(int(c, 16)) for c in cps), m.group(2).strip(), order.index(group)])

with open(OUT, "w", encoding="utf-8") as f:
    json.dump({"version": version, "groups": order, "emoji": out}, f, ensure_ascii=False, separators=(",", ":"))
    f.write("\n")
print(f"{len(out)} emoji (Unicode {version}) -> {os.path.relpath(OUT)}")
