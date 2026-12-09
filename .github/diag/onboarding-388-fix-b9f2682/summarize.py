# 一時的な診断（非出荷）。task_ea4c4f561c05。run.sh の PHASES の phase の report.json を集計する。
#   FB: F1〜F3（修正後）と B1〜B3（修正前）。H: 保留の方式の回帰テスト（case ごと）。S: 応答の時間の sweep（variant と応答の時間ごと）。
# 使い方: python3 -I summarize.py <evidence-dir> <shard> [--check]
#   --check: 証拠の欠落（report.json、exit-code、phase ごとの結果の数）だけを確かめ、欠落があれば exit 1。
import json
import os
import re
import sys

out, shard = sys.argv[1], sys.argv[2]
check = "--check" in sys.argv[3:]
here = os.path.dirname(os.path.abspath(__file__))
run_sh = open(os.path.join(here, "run.sh"), encoding="utf-8").read()
PHASES = re.search(r'^PHASES="([^"]*)"', run_sh, re.M).group(1).split()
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
                                 "startTime": res.get("startTime"), "error": err.split("\n")[0][:300],
                                 "errorLines": [l for l in err.split("\n") if "waiting for" in l][:2],
                                 "stdout": "".join(x.get("text", "") for x in res.get("stdout", []))})
        for c in s.get("suites", []):
            walk(c)

    for s in r.get("suites", []):
        walk(s)
    return rows


def load(name):
    d = os.path.join(out, name)
    rows = results(os.path.join(d, "report.json"))
    code = open(os.path.join(d, "exit-code")).read().strip() if os.path.exists(os.path.join(d, "exit-code")) else None
    if code is None:
        problems.append(f"missing {name}/exit-code")
    return rows, code


def counts(rs):
    c = {}
    for r in rs:
        c[r["status"]] = c.get(r["status"], 0) + 1
    return c


summary = {"shard": shard, "phases": PHASES, "exitCodes": {}}
md = [f"## shard {shard}", ""]
if "FB" in PHASES:
    rows = []
    for name in ["F1", "B1", "B2", "F2", "F3", "B3"]:
        rs, summary["exitCodes"][name] = load(name)
        for r in rs:
            r["phase"] = name
        rows += rs
    summary["FB"] = {}
    for f, label in [("system-account-onboarding.spec.ts", "fixed (5b309ff)"), ("zz-base-onboarding.spec.ts", "before (b9f2682)")]:
        rs = [r for r in rows if r["file"] == f]
        if len(rs) != 300:
            problems.append(f"{f} has {len(rs)} results, expected 300")
        ds = sorted(r["duration"] for r in rs if r["status"] == "passed")
        summary["FB"][f] = {"label": label, "results": len(rs), "counts": counts(rs),
                            "passedDurationMs": {"p50": ds[len(ds) // 2], "p90": ds[int(len(ds) * 0.9)]} if ds else None,
                            "failures": [{k: r[k] for k in ("phase", "repeatEachIndex", "status", "duration", "error", "errorLines")} for r in rs if r["status"] not in ("passed", "skipped")]}
        md.append(f"- {label} {f}:388: results={len(rs)} counts={json.dumps(counts(rs))}")
if "H" in PHASES:
    rs, summary["exitCodes"]["H"] = load("H")
    if len(rs) != 60:
        problems.append(f"H has {len(rs)} results, expected 60")
    by = {}
    for r in rs:
        b = by.setdefault(r["title"], {"counts": {}, "errors": {}, "stalePresses": {}})
        b["counts"][r["status"]] = b["counts"].get(r["status"], 0) + 1
        if r["status"] != "passed":
            key = (r["error"] + " " + " ".join(r["errorLines"]))[:200]
            b["errors"][key] = b["errors"].get(key, 0) + 1
        for line in r["stdout"].splitlines():
            if line.startswith("DIAG-PRESS "):
                p = json.loads(line[len("DIAG-PRESS "):])
                if p["released"]:
                    k = f"{p['label']} hit={p['hit']} pointerdown={re.sub(r'^[0-9.]+ ', '', p['pointerdown'] or 'null')}"
                    b["stalePresses"][k] = b["stalePresses"].get(k, 0) + 1
    summary["H"] = by
    for t, b in sorted(by.items()):
        md.append(f"- H {t}: {json.dumps(b['counts'])} stale={json.dumps(b['stalePresses'], ensure_ascii=False)}")
if "S" in PHASES:
    rs, summary["exitCodes"]["S"] = load("S")
    if len(rs) != 210:
        problems.append(f"S has {len(rs)} results, expected 210")
    by = {}
    pds = {}
    for r in rs:
        m = re.match(r"sweep (\w+) latency (\d+) ms", r["title"])
        v, lat = m.group(1), m.group(2)
        b = by.setdefault(v, {}).setdefault(lat, {})
        b[r["status"]] = b.get(r["status"], 0) + 1
        for line in r["stdout"].splitlines():
            if line.startswith("DIAG-SWEEP "):
                nav = re.search(r"navigated=(\w+)", line).group(1)
                pd = line.split("pointerdown=", 1)[1]
                pd = re.sub(r'\(([0-9]+)(\.[0-9]+)?,([0-9]+\.[0-9]{2})[0-9]*\)', r'(\1,\3)', pd)
                k = f"{v} navigated={nav} {pd}"
                pds[k] = pds.get(k, 0) + 1
    summary["S"] = {"byVariantLatency": by, "pointerdown": pds}
    for v in ("before", "after"):
        tot = counts([r for r in rs if r["title"].startswith(f"sweep {v} ")])
        md.append(f"- S {v}: {json.dumps(tot)}")
    for k, n in sorted(pds.items()):
        md.append(f"  - {n} x {k}")
summary["problems"] = problems
json.dump(summary, open(os.path.join(out, "summary.json"), "w"), ensure_ascii=False, indent=2)
md.insert(2, f"- exit codes: {json.dumps(summary['exitCodes'])}")
md.append(f"- problems: {problems}")
open(os.path.join(out, "summary.md"), "w").write("\n".join(md) + "\n")
print("\n".join(md))
if check and problems:
    sys.exit(1)
