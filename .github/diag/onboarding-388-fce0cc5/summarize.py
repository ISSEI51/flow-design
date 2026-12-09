# 一時的な診断（非出荷）。task_23e4e1212343。run.sh の 3 つの phase（G、O、S）の report.json と DIAG 行を集計する。
# 使い方: python3 -I summarize.py <evidence-dir> <shard> [--check]
#   --check: 証拠の欠落（report.json、exit-code、G の DIAG 行の数）だけを確かめ、欠落があれば exit 1。
import json
import os
import sys

out, shard = sys.argv[1], sys.argv[2]
check = "--check" in sys.argv[3:]
EXPECTED_G = 5
problems = []


def results(path):
    rows = []
    if not os.path.exists(path):
        problems.append(f"missing {path}")
        return rows
    r = json.load(open(path))

    def walk(s):
        for sp in s.get("specs", []):
            for t in sp["tests"]:
                for res in t["results"]:
                    err = (res.get("error") or {}).get("message", "")
                    rows.append({"file": sp["file"], "line": sp["line"], "title": sp["title"], "project": t["projectName"],
                                 "status": res["status"], "duration": res["duration"], "error": err.split("\n")[0][:300]})
        for c in s.get("suites", []):
            walk(c)

    for s in r.get("suites", []):
        walk(s)
    return rows


summary = {"shard": shard, "phases": {}}
for name in ["G", "O", "S"]:
    d = os.path.join(out, name)
    rows = results(os.path.join(d, "report.json"))
    code = open(os.path.join(d, "exit-code")).read().strip() if os.path.exists(os.path.join(d, "exit-code")) else None
    if code is None:
        problems.append(f"missing {name}/exit-code")
    counts = {}
    for r in rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    ph = {"exitCode": code, "counts": counts, "failures": [r for r in rows if r["status"] not in ("passed", "skipped")]}
    if name == "O":
        ds = sorted(r["duration"] for r in rows if r["status"] == "passed")
        if ds:
            ph["passedDurationMs"] = {"min": ds[0], "p50": ds[len(ds) // 2], "p90": ds[int(len(ds) * 0.9)], "max": ds[-1]}
    if name == "S":
        by = {}
        for r in rows:
            lat = r["title"].split("latency ")[1].split(" ms")[0] if "latency " in r["title"] else "?"
            b = by.setdefault(lat, {})
            b[r["status"]] = b.get(r["status"], 0) + 1
        ph["byLatency"] = by
    lines_path = os.path.join(d, "diag-lines.txt")
    lines = open(lines_path).read().splitlines() if os.path.exists(lines_path) else []
    if name == "G":
        geo = []
        for l in lines:
            if not l.startswith("DIAG-GEOMETRY"):
                continue
            g = json.loads(l.split(" ", 2)[2])
            geo.append({
                "beforeButtonY": g["before"]["button"]["y"], "afterButtonY": g["after"]["button"]["y"],
                "beforeImportRowH": g["before"]["importRow"]["height"], "afterImportRowH": g["after"]["importRow"]["height"],
                "oldCenter": g["old"], "afterBottom": g["bottom"], "hitAfter": g["hitAfter"],
                "screenAfterMouseClickAtOldCenter": g["screenAfterMouseClickAtOldCenter"],
                "probes": [{"y": p["y"], "jsInside": p["js"]["insideButton"], "click": p["clickTarget"], "mousedown": p["mousedownTarget"]} for p in g["probes"]],
            })
        ph["geometry"] = geo
        if len(geo) != EXPECTED_G:
            problems.append(f"G has {len(geo)} DIAG-GEOMETRY lines, expected {EXPECTED_G}")
    if name == "S":
        ph["sweepLines"] = len([l for l in lines if l.startswith("DIAG-SWEEP")])
        ph["notNavigated"] = [l[:600] for l in lines if l.startswith("DIAG-SWEEP") and "navigated=false" in l]
    summary["phases"][name] = ph

summary["problems"] = problems
json.dump(summary, open(os.path.join(out, "summary.json"), "w"), ensure_ascii=False, indent=2)
md = [f"## shard {shard}", ""]
for name, ph in summary["phases"].items():
    md.append(f"- {name}: exit={ph['exitCode']} counts={json.dumps(ph['counts'])}")
    if name == "G":
        for g in ph.get("geometry", []):
            md.append(f"  - before y={g['beforeButtonY']} after y={g['afterButtonY']} old={g['oldCenter']} hitAfter={g['hitAfter']} screen={g['screenAfterMouseClickAtOldCenter']}")
    if name == "S":
        md.append(f"  - byLatency={json.dumps(ph['byLatency'], ensure_ascii=False)}")
md.append(f"- problems: {problems}")
open(os.path.join(out, "summary.md"), "w").write("\n".join(md) + "\n")
print("\n".join(md))
if check and problems:
    sys.exit(1)
