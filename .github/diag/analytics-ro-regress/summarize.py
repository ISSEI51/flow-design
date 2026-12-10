#!/usr/bin/env python3
# 一時的な診断（非出荷）。run.sh の Playwright の JSON の報告（<label>.json）を集計する。1 つ以上の evidence のディレクトリを受け取る。
# 出力: 最初のディレクトリ（または --out）に summary.json と summary.md。
# --check: 報告がない、test の数が想定と違う、interrupted がある場合に終了コード 1（test の失敗そのものでは失敗にしない）。
import argparse
import collections
import glob
import json
import os
import re
import sys

ANSI = re.compile(r"\x1b\[[0-9;]*m")
RO = "ResizeObserver loop completed with undelivered notifications."
REGRESS_LABELS = [f"{s}-{t}-r{r}" for r in (1, 2) for s, t in (("base", "p1test"), ("p1", "p1test"), ("base", "p2test"), ("p2", "p2test"))]


def walk(suite, file=None):
    file = suite.get("file") or file
    for sp in suite.get("specs", []):
        for t in sp.get("tests", []):
            for r in t.get("results", []):
                yield sp, t, r, sp.get("file") or file
    for c in suite.get("suites", []) or []:
        yield from walk(c, file)


def load(d, label):
    j = json.load(open(os.path.join(d, label + ".json"), encoding="utf-8"))
    rows = []
    for s in j.get("suites", []):
        for sp, t, r, f in walk(s):
            err = ANSI.sub("", (r.get("error") or {}).get("message", "") or "")
            ann = {}
            for a in (t.get("annotations") or []) + (r.get("annotations") or []):
                if a.get("type") == "select-closing":
                    try:
                        ann = json.loads(a.get("description") or "{}")
                    except ValueError:
                        ann = {"raw": a.get("description")}
            rows.append({
                "label": label, "project": t.get("projectName"), "file": f, "line": sp.get("line"), "title": sp.get("title"),
                "status": r.get("status"), "expected": t.get("expectedStatus"), "error": err.split("\n")[0][:200],
                "ro": err.count(RO), "selectClosing": ann,
            })
    log = os.path.join(d, "logs", label + ".log")
    page_errors = 0
    if os.path.exists(log):
        with open(log, encoding="utf-8", errors="replace") as f:
            page_errors = sum(1 for line in f if line.startswith("PAGE-ERRORS"))
    return rows, page_errors, j.get("stats", {})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dirs", nargs="+")
    ap.add_argument("--out")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    problems, all_rows, labels = [], [], {}
    for d in a.dirs:
        for p in sorted(glob.glob(os.path.join(d, "*.json"))):
            label = os.path.basename(p)[:-5]
            if label == "summary":
                continue
            rows, pe, stats = load(d, label)
            labels[label] = {"dir": d, "pageErrorLines": pe, "stats": stats, "count": len(rows)}
            all_rows += rows
    if not labels:
        problems.append("no report")
    for label, info in labels.items():
        if info["count"] == 0:
            problems.append(f"{label}: no test results")
        if label in REGRESS_LABELS and info["count"] != 20:
            problems.append(f"{label}: {info['count']} results (expected 20)")
    regress_seen = [l for l in labels if l in REGRESS_LABELS]
    if regress_seen and len(regress_seen) != len(REGRESS_LABELS):
        problems.append(f"regress labels {sorted(regress_seen)}")
    for r in all_rows:
        if r["status"] in ("interrupted",):
            problems.append(f"{r['label']} {r['project']} {r['title']}: {r['status']}")
    table = collections.Counter((r["label"], r["project"], r["status"]) for r in all_rows)
    out = a.out or a.dirs[0]
    md = ["# diag analytics-ro regression tests and existing specs on c42bca7 and the proposals", ""]
    md += ["| label | project | passed | failed | skipped | other | RO in error | PAGE-ERRORS lines (label) |", "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |"]
    for label in sorted(labels):
        for proj in ("desktop", "mobile", "webkit", "webkit-mobile"):
            rs = [r for r in all_rows if r["label"] == label and r["project"] == proj]
            if not rs:
                continue
            c = collections.Counter(r["status"] for r in rs)
            other = sum(v for k, v in c.items() if k not in ("passed", "failed", "skipped"))
            md.append(f"| {label} | {proj} | {c['passed']} | {c['failed']} | {c['skipped']} | {other} | {sum(r['ro'] for r in rs)} | {labels[label]['pageErrorLines']} |")
    sc = [r for r in all_rows if r["selectClosing"]]
    if sc:
        md += ["", "## select-closing (closing popup before and after the two moves)", "",
               "| label | project | n | height changed | transform changed | --available-height changed | notices > 0 | order |", "| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |"]
        groups = collections.defaultdict(list)
        for r in sc:
            groups[(r["label"], r["project"])].append(r["selectClosing"])
        for (label, proj), xs in sorted(groups.items()):
            ok = [x for x in xs if "closing" in x and "moved" in x]
            hc = sum(1 for x in ok if x["moved"]["height"] != x["closing"]["height"])
            tc = sum(1 for x in ok if x["moved"]["transform"] != x["closing"]["transform"])
            ac = sum(1 for x in ok if x["moved"]["availableHeight"] != x["closing"]["availableHeight"])
            nc = sum(1 for x in ok if x.get("notices"))
            orders = dict(collections.Counter(x.get("order") for x in ok))
            md.append(f"| {label} | {proj} | {len(xs)} | {hc} | {tc} | {ac} | {nc} | {orders} |")
        ex = {}
        for r in sc:
            ex.setdefault((r["label"].split("-r")[0], r["project"]), r["selectClosing"])
        md += ["", "examples:"] + [f"- {k[0]} {k[1]}: {json.dumps(v, ensure_ascii=False)}" for k, v in sorted(ex.items())]
    fails = [r for r in all_rows if r["status"] not in ("passed", "skipped")]
    md += ["", f"## failures ({len(fails)})", ""]
    agg = collections.Counter((r["label"], r["project"], f"{r['file']}:{r['line']}", r["title"][:80], r["error"][:160]) for r in fails)
    for k, v in sorted(agg.items()):
        md.append(f"- {v} × {k[0]} [{k[1]}] {k[2]} {k[3]} — {k[4]}")
    if problems:
        md += ["", "## problems", ""] + [f"- {p}" for p in problems]
    with open(os.path.join(out, "summary.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(md) + "\n")
    with open(os.path.join(out, "summary.json"), "w", encoding="utf-8") as f:
        json.dump({"labels": labels, "rows": all_rows, "problems": problems}, f, ensure_ascii=False, indent=1)
    print("\n".join(md))
    if a.check and problems:
        print("check failed: " + "; ".join(problems), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
