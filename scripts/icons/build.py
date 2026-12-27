#!/usr/bin/env python3
"""Builds assets/icons/fluent-filled-24.json (every Fluent UI System Icon, Filled, 24 px) from an upstream checkout.

Usage: python3 -I scripts/icons/build.py <path to a fluentui-system-icons checkout>
Checkout (sparse, small; clone it outside this repository, the script only reads SVG and JSON from it):
  git clone --depth 1 --filter=blob:none --sparse https://github.com/microsoft/fluentui-system-icons.git fsi
  cd fsi && git sparse-checkout set --no-cone '/LICENSE' '/assets/*/metadata.json' \
      '/assets/*/SVG/*_24_filled.svg' '/assets/*/*/SVG/*_24_filled.svg'

One icon = one row `[id, name, keywords, path]`:
- `id`: the upstream file name without `ic_fluent_` and `_24_filled.svg` (what a stamp's `icon` field holds);
- `name`: the upstream readable name (the folder's name);
- `keywords`: upstream `metaphor` words (metadata.json), space separated, without the words of the name;
- `path`: SVG path data on the 24 x 24 grid, filled with the non-zero rule. Only absolute M, L, H, V, C and Z, plain
  decimals with at most 3 digits after the point. An icon made of several upstream paths keeps them as parts separated
  by `|`: each part is filled on its own (as upstream draws them), never merged into one winding.

Anything this format cannot hold exactly (colours, even-odd fills, opacity, transforms, other elements or commands) is
left out and counted in the output, never approximated.
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from collections import Counter

if len(sys.argv) != 2:
    sys.exit("usage: build.py <fluentui-system-icons checkout>")
SRC = os.path.abspath(sys.argv[1])
OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "assets", "icons"))
FILE = "fluent-filled-24.json"
SVG_NS = "{http://www.w3.org/2000/svg}"
# upstream draws every monochrome icon in one of these (the app draws them white)
INKS = {"#212121", "#242424"}
NUMBER = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")
ARITY = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "Z": 0}
# which arguments are x (True) or y (False), to map another view box onto the 24 x 24 grid
IS_X = {"M": (True, False), "L": (True, False), "H": (True,), "V": (False,), "C": (True, False) * 3}


class Skip(Exception):
    """An icon this format cannot hold exactly; the message is the reason counted in the output."""


def num(v):
    s = f"{v:.3f}".rstrip("0").rstrip(".")
    if s in ("-0", ""):
        s = "0"
    if s.startswith("0."):
        s = s[1:]
    elif s.startswith("-0."):
        s = "-" + s[2:]
    return s


def normalise(d, sx, sy, tx, ty):
    """Canonical path data of `d` mapped by x -> x * sx + tx, y -> y * sy + ty; raises Skip for what we do not draw."""
    out, pos, cmd, last = [], 0, None, None
    d = d.strip()
    while pos < len(d):
        c = d[pos]
        if c in " ,\t\r\n":
            pos += 1
            continue
        if c.isalpha():
            if c not in "MLHVCZz":
                raise Skip(f"path command {c}")
            cmd = c.upper()
            pos += 1
            if cmd == "Z":
                out.append("Z")
                last = "Z"
                continue
        elif cmd is None or cmd == "Z":
            raise Skip("path data without a command")
        args = []
        for _ in range(ARITY[cmd]):
            while pos < len(d) and d[pos] in " ,\t\r\n":
                pos += 1
            m = NUMBER.match(d, pos)
            if not m:
                raise Skip("bad number in path data")
            args.append(float(m.group()))
            pos = m.end()
        mapped = [a * sx + tx if is_x else a * sy + ty for a, is_x in zip(args, IS_X[cmd])]
        if any(not (-1.0 <= v <= 25.0) for v in mapped):
            raise Skip("outside the 24 px grid")
        text = ""
        for v in map(num, mapped):
            text += ("" if not text or v.startswith("-") else " ") + v
        # a repeated command drops its letter (after M, the implicit command is L)
        implicit = last == cmd and cmd != "M" or last == "M" and cmd == "L"
        if implicit and not text.startswith("-"):
            text = " " + text
        out.append(text if implicit else cmd + text)
        last = cmd
        # further coordinate pairs after M are implicit L
        if cmd == "M":
            cmd = "L"
    if not out or not out[0].startswith("M"):
        raise Skip("path does not start with M")
    return "".join(out)


def convert(svg_path):
    root = ET.parse(svg_path).getroot()
    if root.tag != SVG_NS + "svg":
        raise Skip("not an svg")
    extra = set(root.attrib) - {"width", "height", "viewBox", "fill"}
    if extra:
        raise Skip("svg attribute " + sorted(extra)[0])
    box = [float(v) for v in root.get("viewBox", "").replace(",", " ").split()]
    if len(box) != 4 or box[2] <= 0 or box[3] <= 0:
        raise Skip("no view box")
    # as an SVG viewer fits a view box in a 24 x 24 area: one scale, centred
    s = min(24.0 / box[2], 24.0 / box[3])
    tx = (24.0 - box[2] * s) / 2 - box[0] * s
    ty = (24.0 - box[3] * s) / 2 - box[1] * s
    parts = []
    for el in root:
        if el.tag != SVG_NS + "path":
            raise Skip("colour artwork" if el.get("fill") not in INKS | {None} else "element " + el.tag.replace(SVG_NS, ""))
        extra = set(el.attrib) - {"d", "fill"}
        if extra:
            raise Skip("path attribute " + sorted(extra)[0])
        if el.get("fill") not in INKS:
            raise Skip("colour artwork")
        if len(el):
            raise Skip("nested element")
        parts.append(normalise(el.get("d", ""), s, s, tx, ty))
    if not parts:
        raise Skip("no path")
    return "|".join(parts), (box[2], box[3]) != (24.0, 24.0)


def words(text):
    return re.findall(r"[a-z0-9]+", text.lower())


icons, skipped, refit, multi = [], Counter(), [], 0
for folder in sorted(os.listdir(os.path.join(SRC, "assets"))):
    base = os.path.join(SRC, "assets", folder)
    # localised and direction-specific drawings of an icon live in sub-folders: only the default drawing is taken
    for sub in glob.glob(os.path.join(base, "*", "SVG", "*_24_filled.svg")):
        skipped["localised variant (sub-folder)"] += 1
    for svg in sorted(glob.glob(os.path.join(base, "SVG", "*_24_filled.svg"))):
        m = re.fullmatch(r"ic_fluent_([a-z0-9_]+)_24_filled\.svg", os.path.basename(svg))
        if not m:
            skipped["unexpected file name"] += 1
            continue
        icon_id = m.group(1)
        if "rtl" in icon_id.split("_"):
            skipped["right-to-left variant"] += 1
            continue
        try:
            path, fitted = convert(svg)
        except Skip as why:
            skipped[str(why)] += 1
            print("skipped", icon_id, "-", why)
            continue
        if fitted:
            refit.append(icon_id)
        multi += "|" in path
        keywords = []
        meta = os.path.join(base, "metadata.json")
        if os.path.exists(meta):
            with open(meta, encoding="utf-8") as f:
                data = json.load(f)
            own = set(words(folder)) | set(icon_id.split("_"))
            for k in data.get("metaphor") or []:
                for w in words(str(k)):
                    if w not in own and w not in keywords:
                        keywords.append(w)
        icons.append([icon_id, folder, " ".join(keywords[:12]), path])

icons.sort(key=lambda row: row[0])
ids = [row[0] for row in icons]
if len(set(ids)) != len(ids):
    sys.exit("duplicate icon ids: " + ", ".join(i for i, n in Counter(ids).items() if n > 1))
commit = subprocess.run(["git", "-C", SRC, "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()

os.makedirs(OUT, exist_ok=True)
with open(os.path.join(OUT, FILE), "w", encoding="utf-8") as f:
    f.write('{"source":"https://github.com/microsoft/fluentui-system-icons","commit":' + json.dumps(commit)
            + ',"style":"filled","size":24,"icons":[\n')
    f.write(",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in icons))
    f.write("\n]}\n")
shutil.copyfile(os.path.join(SRC, "LICENSE"), os.path.join(OUT, "LICENSE"))

print("upstream commit", commit)
print("bundled", len(icons), "icons;", multi, "in several parts;", len(refit), "fitted from another view box:", refit)
print("skipped", sum(skipped.values()), dict(skipped))
print("without keywords", sum(1 for row in icons if not row[2]))
print("size", os.path.getsize(os.path.join(OUT, FILE)), "bytes")
