"""Export translated draw.io diagrams while preserving the Japanese URLs.

Translation files are labels-en-*.json with {diagram: {Japanese cell: English cell}}.
Every Japanese cell must have an explicit translation. Coordinates and drawing styles
come from the canonical .drawio source; the English .drawio remains editable.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
DIAGRAMS = ROOT / "docs" / "diagrams"
DATA = Path(__file__).resolve().parent
JAPANESE = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")
DRAWIO = os.environ.get("DRAWIO", "/Applications/draw.io.app/Contents/MacOS/draw.io")


def translations():
    result = {}
    for path in sorted(DATA.glob("labels-en-*.json")):
        chunk = json.loads(path.read_text())
        for name, labels in chunk.items():
            if name in result:
                raise ValueError(f"Duplicate diagram translation: {name} ({path})")
            result[name] = labels
    return result


def source_labels(path):
    return {cell.get("value", "") for cell in ET.parse(path).iter("mxCell")
            if JAPANESE.search(cell.get("value", ""))}


def normalize_english_punctuation(value):
    return (value.replace("、", ", ").replace("／", "/").replace("〜", "–")
            .replace("（", " (").replace("）", ")").replace("・", " · ")
            .replace("：", ":").replace("，", ",").replace("－", "–"))


def render(name, labels, check):
    source = DIAGRAMS / f"{name}.drawio"
    if not source.is_file():
        raise ValueError(f"Missing source diagram: {source}")
    tree = ET.parse(source)
    found = source_labels(source)
    missing = found - labels.keys()
    extra = labels.keys() - found
    if missing or extra:
        raise ValueError(f"{name}: {len(missing)} missing, {len(extra)} stale translations; missing: {sorted(missing)[:4]}")
    for original, english in labels.items():
        if not isinstance(english, str) or not english.strip() or JAPANESE.search(english):
            raise ValueError(f"{name}: invalid English translation for {original!r}")
    for cell in tree.iter("mxCell"):
        value = cell.get("value", "")
        if name == "journey" and value in {"Purpose", "Understanding", "Decision", "Action", "Goal"}:
            # These are English glosses under the Japanese headings in the source.
            # The translated headings already carry the same words.
            cell.set("value", "")
        elif name == "process" and value in {"Purpose", "User", "Structure", "Flow", "Interaction", "Visual", "Implementation", "Review"}:
            # English glosses under the eight Japanese headings repeat their
            # translated headings, or use a competing term.
            cell.set("value", "")
        elif name == "visual-language" and value in {"Quiet Elegance", "Soft Geometry", "Intentional Color", "Rhythm & Balance", "Natural Motion"}:
            cell.set("value", "")
        elif value in labels:
            cell.set("value", labels[value])
        if cell.get("value") is not None:
            cell.set("value", normalize_english_punctuation(cell.get("value", "")))
        if name == "process" and cell.get("value", "") in {
            "Purpose", "People", "Structure", "Sequence", "Interaction",
            "Visual design", "Implementation", "Verification",
        } and "fontSize=20;" in cell.get("style", ""):
            cell.set("style", cell.get("style", "").replace("fontSize=20;", "fontSize=16;"))
        if name == "button-anatomy" and cell.get("value") == "Add customer":
            cell.set("style", cell.get("style", "").replace("fontSize=28;", "fontSize=23;"))
    target = DIAGRAMS / f"{name}-en.drawio"
    ET.indent(tree, space="  ")
    data = ET.tostring(tree.getroot(), encoding="unicode") + "\n"
    if check:
        if not target.exists() or target.read_text() != data:
            raise ValueError(f"Stale English draw.io: {target}")
        with tempfile.TemporaryDirectory(prefix="flow-diagram-check-") as directory:
            for theme in ("light", "dark"):
                svg = DIAGRAMS / f"{name}-en-{theme}.svg"
                fresh = Path(directory) / svg.name
                subprocess.run([DRAWIO, "-x", "-f", "svg", "--svg-theme", theme,
                                "-b", "16", "-o", str(fresh), str(target)], check=True,
                               stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
                if not svg.exists() or svg.read_bytes() != fresh.read_bytes() or JAPANESE.search(svg.read_text()):
                    raise ValueError(f"Missing, stale, or untranslated SVG: {svg}")
        return
    target.write_text(data)
    for theme in ("light", "dark"):
        svg = DIAGRAMS / f"{name}-en-{theme}.svg"
        subprocess.run([DRAWIO, "-x", "-f", "svg", "--svg-theme", theme,
                        "-b", "16", "-o", str(svg), str(target)], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if JAPANESE.search(svg.read_text()):
            raise ValueError(f"Japanese text remains in {svg}")
    print(f"{name}: en light/dark")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("diagrams", nargs="*")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    data = translations()
    names = args.diagrams or sorted(path.stem for path in DIAGRAMS.glob("*.drawio")
                                    if not path.stem.endswith("-en"))
    missing = set(names) - data.keys()
    if missing:
        raise ValueError(f"Missing English translation files for {len(missing)} diagrams: {sorted(missing)[:8]}")
    for name in names:
        render(name, data[name], args.check)
    print(f"Checked {len(names)} bilingual diagrams" if args.check else f"Rendered {len(names)} English diagrams")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, subprocess.CalledProcessError) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
