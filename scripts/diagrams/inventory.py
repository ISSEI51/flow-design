"""Inventory diagram sources, published Markdown references, and site aliases.

Run from the repository root. The generated JSON is also the site's figure data.
"""
import json
import re
from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
DIAGRAMS = ROOT / "docs" / "diagrams"
JAPANESE = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")
IMAGE = re.compile(r'<img\b[^>]*\bsrc="(?:[^"/]+/)*([\w-]+)-(?:light|dark)\.svg"[^>]*>', re.S)
ALT = re.compile(r'\balt="([^"]*)"')
SVG = re.compile(r'([\w-]+)-(?:light|dark)\.svg')
CAPTION_JA_OVERRIDES = {
    ("docs/web/stack.md", "web-architecture"): "Web の技術構成と実装の4層",
    ("docs/web/patterns/app-structure.md", "app-structure"): "アプリの構造を作る5つのパターンの関係",
    ("docs/web/patterns/data-analysis.md", "data-analysis"): "データ分析を構成する5つのパターンの関係",
    ("docs/web/patterns/data-browsing.md", "data-browsing"): "データ閲覧を構成する5つのパターンの関係",
    ("docs/web/patterns/forms-and-workflows.md", "forms-workflows"): "フォームと作業の流れを構成する6つのパターンの関係",
    ("docs/web/patterns/system-and-account.md", "system-and-account"): "システムとアカウントを構成する6つのパターンの関係",
    ("docs/web/tokens.md", "tokens"): "デザイントークンの3層",
}


def svg_size(name):
    svg = ET.parse(DIAGRAMS / f"{name}-light.svg").getroot()
    return int(svg.get("width", "").removesuffix("px")), int(svg.get("height", "").removesuffix("px"))


def main():
    pages = json.loads((ROOT / "site" / "content" / "pages.json").read_text())
    source_pages = defaultdict(list)
    for page in pages:
        source_pages[page["source"]].append(page["id"])
    records = {}
    accessibility = json.loads((ROOT / "scripts" / "diagrams" / "alt-en.json").read_text())
    for path in sorted(DIAGRAMS.glob("*.drawio")):
        if path.stem.endswith("-en"):
            continue
        values = [cell.get("value", "") for cell in ET.parse(path).iter("mxCell")]
        # The English labels make some figures wider. The heights are equal.
        width, height = svg_size(path.stem)
        width_en, height_en = svg_size(f"{path.stem}-en")
        if height_en != height:
            raise ValueError(f"Different height of the English figure: {path.stem}")
        accessible = accessibility.get(path.stem)
        if (not accessible or not accessible.get("titleEn") or not accessible.get("altEn")
                or JAPANESE.search(accessible["titleEn"] + accessible["altEn"])):
            raise ValueError(f"Missing or untranslated English alternative text: {path.stem}")
        records[path.stem] = {"name": path.stem, **accessible, "width": width, "widthEn": width_en, "height": height,
                              "textCellsJa": sum(bool(JAPANESE.search(v)) for v in values),
                              "sources": [], "sitePages": []}
    if set(accessibility) != set(records):
        raise ValueError("English alternative text inventory differs from diagram sources")
    for path in [ROOT / "README.md", *sorted((ROOT / "docs").rglob("*.md"))]:
        source = str(path.relative_to(ROOT))
        content = path.read_text(errors="replace")
        names = set(SVG.findall(content))
        images = {}
        for match in IMAGE.finditer(content):
            alt = ALT.search(match.group(0))
            preceding = content[:match.start()]
            headings = list(re.finditer(r"^#{2,4} (.+)$", preceding, re.M))
            images[match.group(1)] = {
                "altJa": alt.group(1) if alt else "",
                "captionJa": CAPTION_JA_OVERRIDES.get(
                    (source, match.group(1)), headings[-1].group(1).strip() if headings else "図"
                ),
            }
        for name in sorted(names):
            if name not in records:
                # A separate Registry/Gallery drawing has no Japanese text and
                # lives beside its own document, outside docs/diagrams.
                if name == "information-architecture" and source == "docs/web/registry-gallery/foundation.md":
                    continue
                raise ValueError(f"Unknown diagram {name} in {source}")
            records[name]["sources"].append({"path": source, **images.get(name, {"altJa": "", "captionJa": "図"})})
            records[name]["sitePages"].extend(source_pages[source])
    for name, record in records.items():
        if not record["sources"]:
            raise ValueError(f"Unreferenced diagram: {name}")
        record["sitePages"] = sorted(set(record["sitePages"]))
        record["group"] = ("pages" if name.startswith("pages-") else
                           "components" if any("/components/" in source["path"] for source in record["sources"]) else
                           "patterns" if any("/patterns/" in source["path"] for source in record["sources"]) else
                           "foundation")
        direct = (any(page_id.startswith("docs-component-") or page_id.startswith("docs-pattern-")
                      or page_id.startswith("docs-page-") for page_id in record["sitePages"])
                  or name in {"journey", "principles", "wording", "layout", "visual-language", "process",
                              "tokens", "web-architecture", "web-site"})
        record["sitePlacement"] = "direct" if direct else "library"
    output = {"version": 1, "diagrams": list(records.values())}
    target = ROOT / "site" / "content" / "diagrams.json"
    target.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n")
    foundation = ROOT / "site" / "content" / "diagrams-foundation.json"
    foundation.write_text(json.dumps([record for record in records.values()
                                      if any(source["path"] == "README.md" for source in record["sources"])],
                                     ensure_ascii=False, indent=2) + "\n")
    print(f"{len(records)} diagrams, {sum(bool(r['sitePages']) for r in records.values())} with direct site pages, "
          f"{sum(len(r['sources']) for r in records.values())} source references")


if __name__ == "__main__":
    main()
