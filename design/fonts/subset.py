"""Cuts the web fonts from their originals, as sources.json describes them. Run by hand, not by the build:

    pip install fonttools==4.* brotli
    python3 design/fonts/subset.py <folder with the original .ttf files> [--check]

The originals come from github.com/google/fonts at the commit in sources.json; each must have the hash given
there. The same originals and fontTools version give the same bytes. --check writes nothing and compares.
"""
import hashlib
import io
import json
import pathlib
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = pathlib.Path(__file__).parent
# What the pages use (design/tests/design.test.mjs holds the fonts to it): ASCII with $, the letters of Latin-1, those of
# Yoruba, Igbo and Hausa with the two tone marks, ₦ and €, and the punctuation of the pages and the chat. A seller's name
# may hold anything else: the browser then takes that character from a system font.
LETTERS = "ẸẹỌọṢṣỊịỤụṄṅƁɓƊɗƘƙƳƴ" + "\u0300\u0301"
LATIN_1 = {*range(0xC0, 0x100)} - {0xD7, 0xF7}
KEEP = {*range(0x20, 0x7F), 0xA0, *LATIN_1, *map(ord, "₦€·×–—‘’“”•…←→↗" + LETTERS)}


def cut(source, spec):
    font = TTFont(source, recalcTimestamp=False)
    options = subset.Options()
    options.layout_features = spec["features"]
    options.hinting = False
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]  # keeps the copyright and licence lines
    options.notdef_outline = True
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=KEEP)
    cutter.subset(font)
    between = io.BytesIO()
    font.save(between)
    between.seek(0)
    font = instancer.instantiateVariableFont(
        TTFont(between, recalcTimestamp=False),
        {axis: tuple(v) if isinstance(v, list) else v for axis, v in spec["axes"].items()},
    )
    font.flavor = "woff2"
    out = io.BytesIO()
    font.save(out)
    return out.getvalue()


def main():
    folder, check = pathlib.Path(sys.argv[1]), "--check" in sys.argv
    path = HERE / "sources.json"
    sources = json.loads(path.read_text())
    bad = 0
    for name, spec in sources["fonts"].items():
        original = folder / f"{name}.ttf"
        digest = hashlib.sha256(original.read_bytes()).hexdigest()
        if digest != spec["source_sha256"]:
            sys.exit(f"{original} is not {spec['source']} at {sources['commit']}")
        data = cut(original, spec)
        digest = hashlib.sha256(data).hexdigest()
        same = digest == spec.get("sha256") and (HERE / f"{name}.woff2").exists() and (HERE / f"{name}.woff2").read_bytes() == data
        print(name, f"{len(data) / 1024:.1f} KB", "unchanged" if same else "differs" if check else "written")
        if check:
            bad += not same
            continue
        (HERE / f"{name}.woff2").write_bytes(data)
        spec["sha256"] = digest
    if not check:
        path.write_text(json.dumps(sources, indent=2, ensure_ascii=False) + "\n")
    sys.exit(1 if bad else 0)


main()
