# 一時的な診断（非出荷）。task_ea4c4f561c05。run.sh の phase F1〜F3（修正後）と B1〜B3（修正前）の report.json を集計する。
# 使い方: python3 -I summarize.py <evidence-dir> <shard> [--check]
#   --check: 証拠の欠落（report.json、exit-code、spec ごとの結果の数）だけを確かめ、欠落があれば exit 1。
import json
import os
import sys

out, shard = sys.argv[1], sys.argv[2]
check = "--check" in sys.argv[3:]
EXPECTED = {"system-account-onboarding.spec.ts": 300, "zz-base-onboarding.spec.ts": 300}
LABEL = {"system-account-onboarding.spec.ts": "fixed (5b309ff)", "zz-base-onboarding.spec.ts": "before (b9f2682)"}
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
                    rows.append({"file": os.path.basename(sp["file"]), "line": sp["line"], "title": sp["title"], "project": t["projectName"],
                                 "repeatEachIndex": t.get("repeatEachIndex"), "status": res["status"], "duration": res["duration"],
                                 "startTime": res.get("startTime"), "workerIndex": res.get("workerIndex"),
                                 "error": err.split("\n")[0][:300], "errorLines": [l for l in err.split("\n") if "waiting for" in l][:2]})
        for c in s.get("suites", []):
            walk(c)

    for s in r.get("suites", []):
        walk(s)
    return rows


PHASES = ["F1", "B1", "B2", "F2", "F3", "B3"]
rows = []
codes = {}
for name in PHASES:
    d = os.path.join(out, name)
    for r in results(os.path.join(d, "report.json")):
        r["phase"] = name
        rows.append(r)
    codes[name] = open(os.path.join(d, "exit-code")).read().strip() if os.path.exists(os.path.join(d, "exit-code")) else None
    if codes[name] is None:
        problems.append(f"missing {name}/exit-code")
code = codes
summary = {"shard": shard, "exitCodes": codes, "specs": {}}
for f, n in EXPECTED.items():
    rs = [r for r in rows if r["file"] == f]
    if len(rs) != n:
        problems.append(f"{f} has {len(rs)} results, expected {n}")
    counts = {}
    for r in rs:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    ds = sorted(r["duration"] for r in rs if r["status"] == "passed")
    sp = {"label": LABEL[f], "results": len(rs), "counts": counts, "failures": [r for r in rs if r["status"] not in ("passed", "skipped")]}
    if ds:
        sp["passedDurationMs"] = {"min": ds[0], "p50": ds[len(ds) // 2], "p90": ds[int(len(ds) * 0.9)], "max": ds[-1]}
    summary["specs"][f] = sp
# 実行の順序（phase ごとの開始と終了の時刻）
summary["phaseTimes"] = {name: {"firstStart": min((r["startTime"] for r in rows if r["phase"] == name and r["startTime"]), default=None),
                                "lastStart": max((r["startTime"] for r in rows if r["phase"] == name and r["startTime"]), default=None),
                                "counts": {st: sum(1 for r in rows if r["phase"] == name and r["status"] == st) for st in sorted({r["status"] for r in rows if r["phase"] == name})}}
                         for name in PHASES}
summary["problems"] = problems
json.dump(summary, open(os.path.join(out, "summary.json"), "w"), ensure_ascii=False, indent=2)
md = [f"## shard {shard}", "", f"- exit codes: {json.dumps(codes)}"]
for f, sp in summary["specs"].items():
    md.append(f"- {sp['label']} {f}:388: results={sp['results']} counts={json.dumps(sp['counts'])} passed p50/p90={sp.get('passedDurationMs', {}).get('p50')}/{sp.get('passedDurationMs', {}).get('p90')} ms")
    for r in sp["failures"]:
        md.append(f"  - {r['phase']} repeat{r['repeatEachIndex']} {r['status']} {r['duration']} ms: {r['error']} {r['errorLines']}")
md.append(f"- problems: {problems}")
open(os.path.join(out, "summary.md"), "w").write("\n".join(md) + "\n")
print("\n".join(md))
if check and problems:
    sys.exit(1)
