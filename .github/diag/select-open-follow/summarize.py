#!/usr/bin/env python3
# 一時的な診断（非出荷）。run.sh の Playwright の JSON の報告（<label>.json）と log の PAGE-ERRORS の行を集計する。
# 1 つ以上の evidence のディレクトリを受け取る。出力: 最初のディレクトリ（または --out）に summary.json と summary.md。
# --check: 報告がない、結果の数が想定（label ごとに 100 = test 2 と 3 × 50）と違う、interrupted がある場合に終了コード 1
# （test の失敗そのものでは失敗にしない）。
import argparse
import collections
import glob
import json
import os
import re
import sys

ANSI = re.compile(r"\x1b\[[0-9;]*m")
RO = "ResizeObserver loop completed with undelivered notifications."
LABELS = ["old-r1", "new-r1", "new-r2", "old-r2"]
EXPECTED = 100
ANNOTATIONS = ("select-open", "select-reopened")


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
            errors = [ANSI.sub("", (e or {}).get("message", "") or "") for e in (r.get("errors") or [])]
            if not errors and r.get("error"):
                errors = [ANSI.sub("", r["error"].get("message", "") or "")]
            ann = {}
            for a in (t.get("annotations") or []) + (r.get("annotations") or []):
                if a.get("type") in ANNOTATIONS:
                    try:
                        ann = json.loads(a.get("description") or "{}")
                    except ValueError:
                        ann = {"raw": a.get("description")}
            rows.append({
                "label": label, "project": t.get("projectName"), "line": sp.get("line"), "title": sp.get("title"),
                "status": r.get("status"), "error": (errors[0].split("\n")[0][:200] if errors else ""),
                "ro": sum(e.count(RO) for e in errors), "follow": ann,
            })
    page_errors = []
    log = os.path.join(d, "logs", label + ".log")
    if os.path.exists(log):
        with open(log, encoding="utf-8", errors="replace") as f:
            for line in f:
                if line.startswith("PAGE-ERRORS "):
                    try:
                        page_errors.append(json.loads(line[len("PAGE-ERRORS "):]))
                    except ValueError:
                        page_errors.append({"raw": line[:300]})
    return rows, page_errors, j.get("stats", {})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dirs", nargs="+")
    ap.add_argument("--out")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    problems, rows, labels, pe_all = [], [], {}, []
    for d in a.dirs:
        for p in sorted(glob.glob(os.path.join(d, "*.json"))):
            label = os.path.basename(p)[:-5]
            if label == "summary":
                continue
            rs, pe, stats = load(d, label)
            labels[label] = {"dir": d, "count": len(rs), "stats": stats, "pageErrorLines": len(pe)}
            rows += rs
            pe_all += [dict(x, _label=label) for x in pe]
    if not labels:
        problems.append("no report")
    for label in LABELS:
        if label not in labels:
            problems.append(f"{label}: no report")
        elif labels[label]["count"] != EXPECTED:
            problems.append(f"{label}: {labels[label]['count']} results (expected {EXPECTED})")
    for r in rows:
        if r["status"] == "interrupted":
            problems.append(f"{r['label']} {r['project']} {r['title']}: interrupted")
    md = ["# diag select-open-follow: test 2 and 3 of select-closing-anchor.spec.ts, before (old, 393x659) and after (new, height 800)", ""]
    md += ["| label | project | test | n | passed | failed | other | RO in errors | notices > 0 (annotation) | height changed (annotation) | PAGE-ERRORS lines with unexplained > 0 |",
           "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"]
    groups = collections.defaultdict(list)
    for r in rows:
        groups[(r["label"], r["project"], r["title"])].append(r)
    def pe_count(label, project, title):
        return sum(1 for x in pe_all if x.get("_label") == label and x.get("project") == project and title in (x.get("test") or "") and x.get("unexplained"))
    totals = collections.defaultdict(lambda: collections.Counter())
    for (label, proj, title), rs in sorted(groups.items(), key=lambda k: (LABELS.index(k[0][0]) if k[0][0] in LABELS else 9, k[0][1], k[0][2])):
        c = collections.Counter(r["status"] for r in rs)
        other = sum(v for k, v in c.items() if k not in ("passed", "failed"))
        ro = sum(r["ro"] for r in rs)
        nz = sum(1 for r in rs if r["follow"].get("notices"))
        hc = sum(1 for r in rs if "before" in r["follow"] and "after" in r["follow"] and r["follow"]["after"]["height"] != r["follow"]["before"]["height"])
        pe = pe_count(label, proj, title)
        md.append(f"| {label} | {proj} | {title[:48]} | {len(rs)} | {c['passed']} | {c['failed']} | {other} | {ro} | {nz} | {hc} | {pe} |")
        t = totals[(label.split("-")[0], proj, title)]
        t.update({"n": len(rs), "passed": c["passed"], "failed": c["failed"], "other": other, "ro": ro, "notices": nz, "height": hc, "pe": pe})
    md += ["", "## totals (both rounds)", "", "| variant | project | test | n | passed | failed | other | RO in errors | notices > 0 | height changed | PAGE-ERRORS unexplained |",
           "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"]
    for (v, proj, title), t in sorted(totals.items()):
        md.append(f"| {v} | {proj} | {title[:48]} | {t['n']} | {t['passed']} | {t['failed']} | {t['other']} | {t['ro']} | {t['notices']} | {t['height']} | {t['pe']} |")
    ex = {}
    for r in rows:
        if r["follow"]:
            ex.setdefault((r["label"].split("-")[0], r["project"], r["title"][:30]), r["follow"])
    md += ["", "examples:"] + [f"- {k}: {json.dumps(v, ensure_ascii=False)}" for k, v in sorted(ex.items())]
    fails = [r for r in rows if r["status"] not in ("passed", "skipped")]
    md += ["", f"## failures ({len(fails)})", ""]
    agg = collections.Counter((r["label"], r["project"], r["line"], r["title"][:60], r["error"][:160]) for r in fails)
    for k, v in sorted(agg.items(), key=lambda kv: str(kv[0])):
        md.append(f"- {v} x {k[0]} [{k[1]}] :{k[2]} {k[3]} - {k[4]}")
    if problems:
        md += ["", "## problems", ""] + [f"- {p}" for p in problems]
    out = a.out or a.dirs[0]
    with open(os.path.join(out, "summary.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(md) + "\n")
    with open(os.path.join(out, "summary.json"), "w", encoding="utf-8") as f:
        json.dump({"labels": labels, "rows": rows, "pageErrors": pe_all, "problems": problems}, f, ensure_ascii=False, indent=1)
    print("\n".join(md))
    if a.check and problems:
        print("check failed: " + "; ".join(problems), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
