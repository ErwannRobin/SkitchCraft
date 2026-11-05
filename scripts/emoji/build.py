#!/usr/bin/env python3
"""Builds assets/emoji (curated Fluent Emoji Flat subset) from a fluentui-emoji checkout."""
import json, os, re, shutil, sys, glob
from collections import defaultdict

# Usage: python3 scripts/emoji/build.py <path to a fluentui-emoji checkout>
# Checkout (sparse, small):
#   git clone --depth 1 --filter=blob:none --sparse https://github.com/microsoft/fluentui-emoji.git fe
#   cd fe && git sparse-checkout set --no-cone '/assets/*/metadata.json' '/assets/*/Flat/*' '/assets/*/Default/Flat/*' '/LICENSE'
if len(sys.argv) != 2:
    sys.exit("usage: build.py <fluentui-emoji checkout>")
FE = os.path.abspath(sys.argv[1])
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "assets", "emoji")

groups = [
 ("smileys", "1f600 1f603 1f604 1f601 1f606 1f605 1f923 1f602 1f642 1f609 1f60a 1f60d 1f929 1f618 1f60e 1f914 1f928 1f610 1f644 1f60f 1f62c 1f62e 1f632 1f633 1f97a 1f622 1f62d 1f631 1f624 1f621 1f92f 1f973 1f634 1f922 1f92e 1f921 1f4a9 1f47b 1f480 1f916 1f440 1fae3 1fae0 1f648"),
 ("gestures", "1f44d 1f44e 1f44c 270c 1f91e 1f919 1f44f 1f64c 1f64f 1f4aa 1f44b 270b 1f449 1f448 1f446 1f447 261d 1faf5 1f91d 270d"),
 ("symbols", "2764 1f9e1 1f49b 1f49a 1f499 1f49c 1f5a4 1f494 1f4af 2705 2611 2714 274c 274e 2b55 1f6ab 26d4 26a0 2757 2753 203c 2049 2795 2796 2b50 1f31f 2728 1f4a5 1f525 1f4a1 1f514 1f195 1f197 1f192 1f534 1f7e0 1f7e1 1f7e2 1f535 1f7e3"),
 ("arrows", "2b06 2b07 2b05 27a1 2197 2198 2199 2196 1f504 1f501 21a9 1f51d"),
 ("objects", "1f4cc 1f4cd 1f50d 1f512 1f513 1f511 1f41b 1f41e 1f680 1f389 1f3af 1f3c6 1f947 1f4dd 270f 1f4ce 1f4c5 23f0 23f3 1f4ac 1f4ad 1f4e3 1f4f7 1f4bb 1f4f1 1f5b1 2699 1f6e0 1f9ea 1f4e6 1f4b0 1f381 1f3c1 1f6a7"),
 ("nature", "2600 1f308 26a1 2744 1f331 1f340 1f431 1f436 1f984 2615 1f355 1f37a"),
]

def norm(u):
    return "-".join(t for t in u.lower().split() if t != "fe0f")

# index metadata by normalized unicode
index = defaultdict(list)
for mp in glob.glob(os.path.join(FE, "assets", "*", "metadata.json")):
    folder = os.path.dirname(mp)
    with open(mp, encoding="utf-8") as f:
        md = json.load(f)
    index[norm(md["unicode"])].append((folder, md))

def find_svg(folder):
    flat = glob.glob(os.path.join(folder, "Flat", "*_flat.svg"))
    if flat:
        return flat[0]
    dflt = glob.glob(os.path.join(folder, "Default", "Flat", "*_flat_default.svg"))
    if dflt:
        return dflt[0]
    return None

if os.path.isdir(OUT):
    shutil.rmtree(OUT)
os.makedirs(OUT)

manifest, missing, dupes = [], [], []
for cat, ids in groups:
    for eid in ids.split():
        cands = [(f, m) for f, m in index.get(eid, []) if find_svg(f)]
        if not cands:
            missing.append(eid); continue
        if len(cands) > 1:
            dupes.append((eid, [os.path.basename(f) for f, _ in cands]))
        folder, md = cands[0]
        src = find_svg(folder)
        shutil.copyfile(src, os.path.join(OUT, eid + ".svg"))
        kw = []
        for k in md.get("keywords", []):
            k = k.strip().lower()
            if k and k not in kw:
                kw.append(k)
        manifest.append({
            "id": eid,
            "char": md["glyph"],
            "name": md["cldr"].strip().lower(),
            "keywords": kw[:8],
            "category": cat,
        })

with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)
    f.write("\n")
shutil.copyfile(os.path.join(FE, "LICENSE"), os.path.join(OUT, "LICENSE"))
print("found", len(manifest), "missing", missing)
print("dupes", dupes)
