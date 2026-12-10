#!/usr/bin/env python3
# 一時的な診断（非出荷）。run.sh の results.jsonl を集計する（base = c42bca7、p1 = Select の案、p2 = 比較の画面の案）。1 つ以上の evidence のディレクトリを受け取る。
# 出力: 最初のディレクトリ（または --out）に summary.json と summary.md。
# --check: 記録の数と条件が想定どおりでなければ終了コード 1（test の失敗そのものでは失敗にしない）。
# round 0（依存の最適化を済ませるための 1 回）は集計から外す。
import argparse
import json
import math
import os
import sys

RO = "ResizeObserver loop completed with undelivered notifications."
ANCHORED = {"select-content", "combobox-content", "listbox"}
OUTER = {"dialog-content", "alert-dialog-content", "confirm-action-dialog", "popover-content", "sheet-content", "drawer-popup"}
SIDES = ("base", "p1", "p2")
PROPOSALS = ("p1", "p2")
PROJECTS = ("webkit", "webkit-mobile")


def fisher_greater(a, n1, b, n2):
    """片側の Fisher の正確検定。a / n1 の割合が b / n2 より大きい確率の p 値。"""
    N, K = n1 + n2, a + b
    if K == 0:
        return 1.0
    total = math.comb(N, n1)
    return sum(math.comb(K, x) * math.comb(N - K, n1 - x) for x in range(a, min(K, n1) + 1)) / total


def load(dirs):
    rows = []
    for d in dirs:
        p = os.path.join(d, "results.jsonl")
        if not os.path.exists(p):
            continue
        with open(p, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    r = json.loads(line)
                    r["_dir"] = d
                    rows.append(r)
    return rows


def ro_events(r):
    out = []
    steps = [s for s in r.get("steps", []) if s.get("category") in ("pw:api", "expect")]
    navs = [s for s in steps if s["category"] == "pw:api" and s["title"].startswith("Navigate")]
    nav_start = navs[0]["start"] if navs else None
    for rep in r.get("pageErrors", []):
        for e in rep.get("errors", []) or []:
            if e.get("message") != RO:
                continue
            ov = e.get("overlays") or []
            ev = {
                "kind": e.get("kind"),
                "pageTime": e.get("time"),
                "overlays": ov,
                "anchoredMenu": any(o in ANCHORED for o in ov),
                "outerOverlay": any(o in OUTER for o in ov),
                "hash": e.get("hash"),
                "navigations": len(navs),
            }
            if e.get("kind") == "window-error" and nav_start is not None and isinstance(e.get("time"), (int, float)):
                est = nav_start + e["time"]
                ev["estimatedOffset"] = round(est)
                running = [s for s in steps if s["start"] <= est <= s["start"] + s["duration"]]
                started = [s for s in steps if s["start"] <= est]
                nxt = [s for s in steps if s["start"] > est]
                ev["runningStep"] = running[-1]["title"] if running else None
                ev["lastStartedStep"] = started[-1]["title"] if started else None
                ev["lastStartedStepEndedBefore"] = (started[-1]["start"] + started[-1]["duration"] <= est) if started else None
                ev["nextStep"] = nxt[0]["title"] if nxt else None
            out.append(ev)
    return out


def summarize(rows):
    stats = {}
    events = []
    failures = []
    for r in rows:
        if r.get("round", 0) < 1:
            continue
        key = (r["side"], r["project"])
        s = stats.setdefault(key, {"runs": 0, "passed": 0, "failed": 0, "otherStatus": 0, "runsWithRO": 0, "runsWithUnexplained": 0,
                                    "runsWithROOutsideOuterOverlay": 0, "roEvents": 0})
        s["runs"] += 1
        if r["status"] == "passed":
            s["passed"] += 1
        elif r["status"] in ("failed", "timedOut"):
            s["failed"] += 1
        else:
            s["otherStatus"] += 1
        evs = ro_events(r)
        unexplained = sum(rep.get("unexplained", 0) or 0 for rep in r.get("pageErrors", []))
        if evs:
            s["runsWithRO"] += 1
            s["roEvents"] += len(evs)
        if any(e["kind"] == "window-error" and not e["outerOverlay"] for e in evs):
            s["runsWithROOutsideOuterOverlay"] += 1
        if unexplained:
            s["runsWithUnexplained"] += 1
        for e in evs:
            events.append({"dir": os.path.basename(os.path.dirname(r["_dir"])) or r["_dir"], "shard": r["shard"], "side": r["side"], "round": r["round"],
                           "project": r["project"], "status": r["status"], "startTime": r["startTime"], **e})
        if r["status"] != "passed":
            failures.append({"shard": r["shard"], "side": r["side"], "round": r["round"], "project": r["project"], "status": r["status"],
                             "error": r.get("error", ""), "roEvents": len(evs), "unexplained": unexplained})
    tests = {}
    for metric in ("failed", "runsWithRO", "runsWithROOutsideOuterOverlay", "runsWithUnexplained"):
        for proj in PROJECTS + ("all",):
            def get(side):
                if proj == "all":
                    return sum(stats.get((side, p), {}).get(metric, 0) for p in PROJECTS), sum(stats.get((side, p), {}).get("runs", 0) for p in PROJECTS)
                st = stats.get((side, proj), {})
                return st.get(metric, 0), st.get("runs", 0)
            b, n2 = get("base")
            for prop in PROPOSALS:
                a, n1 = get(prop)
                tests[f"{metric}/{proj}/{prop}"] = {"base": [b, n2], prop: [a, n1], "pBaseGreater": fisher_greater(b, n2, a, n1) if n1 and n2 else None}
    return stats, events, failures, tests


def check(rows, dirs, rounds, repeat):
    problems = []
    for d in dirs:
        rs = [r for r in rows if r["_dir"] == d]
        for side in SIDES:
            for proj in PROJECTS:
                n = sum(1 for r in rs if r["side"] == side and r["project"] == proj and r["round"] >= 1)
                n0 = sum(1 for r in rs if r["side"] == side and r["project"] == proj and r["round"] == 0)
                if n != rounds * repeat:
                    problems.append(f"{d}: {side}/{proj}: {n} runs, expected {rounds * repeat}")
                if n0 != 1:
                    problems.append(f"{d}: {side}/{proj}: {n0} warm-up runs, expected 1")
        for r in rs:
            if r.get("retry") != 0:
                problems.append(f"{d}: retry {r.get('retry')}")
            if r.get("side") not in SIDES or r.get("project") not in PROJECTS:
                problems.append(f"{d}: unexpected side/project {r.get('side')}/{r.get('project')}")
        shards = {r["shard"] for r in rs}
        if len(shards) > 1:
            problems.append(f"{d}: several shards {sorted(shards)}")
    return problems


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dirs", nargs="+")
    ap.add_argument("--out")
    ap.add_argument("--expect-rounds", type=int, default=4)
    ap.add_argument("--expect-repeat", type=int, default=25)
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    rows = load(a.dirs)
    out = a.out or a.dirs[0]
    stats, events, failures, tests = summarize(rows)
    problems = check(rows, a.dirs, a.expect_rounds, a.expect_repeat)
    summary = {
        "dirs": a.dirs,
        "rows": len(rows),
        "stats": {f"{k[0]}/{k[1]}": v for k, v in sorted(stats.items())},
        "tests": tests,
        "roEvents": events,
        "failures": failures,
        "problems": problems,
    }
    with open(os.path.join(out, "summary.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=1)
    md = ["# diag analytics-ro proposals on c42bca7", "", f"rows {len(rows)} (round 0 excluded from the tables)", "",
          "| side | project | runs | passed | failed | other | runs with RO | RO outside an outer overlay | unexplained | RO events |",
          "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"]
    for (side, proj), s in sorted(stats.items()):
        md.append(f"| {side} | {proj} | {s['runs']} | {s['passed']} | {s['failed']} | {s['otherStatus']} | {s['runsWithRO']} | {s['runsWithROOutsideOuterOverlay']} | {s['runsWithUnexplained']} | {s['roEvents']} |")
    md += ["", "| metric / project / proposal | base (c42bca7) | proposal | one-sided Fisher p (base > proposal) |", "| --- | --- | --- | ---: |"]
    for k, t in tests.items():
        prop = k.rsplit("/", 1)[1]
        p = "-" if t["pBaseGreater"] is None else f"{t['pBaseGreater']:.4g}"
        md.append(f"| {k} | {t['base'][0]}/{t['base'][1]} | {t[prop][0]}/{t[prop][1]} | {p} |")
    md += ["", f"## ResizeObserver events ({len(events)})", ""]
    for e in events[:200]:
        md.append(f"- shard {e['shard']} {e['side']} r{e['round']} {e['project']} {e['status']} {e['kind']} t={e.get('pageTime')} overlays={'+'.join(e['overlays'])} "
                  f"running={e.get('runningStep')!r} lastStarted={e.get('lastStartedStep')!r} next={e.get('nextStep')!r}")
    md += ["", f"## failures ({len(failures)})", ""]
    for x in failures[:200]:
        md.append(f"- shard {x['shard']} {x['side']} r{x['round']} {x['project']} {x['status']} ro={x['roEvents']} unexplained={x['unexplained']} {x['error']}")
    if problems:
        md += ["", "## problems", ""] + [f"- {p}" for p in problems]
    with open(os.path.join(out, "summary.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(md) + "\n")
    print("\n".join(md[:40]))
    if a.check and problems:
        print("evidence problems:", *problems, sep="\n  ", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
