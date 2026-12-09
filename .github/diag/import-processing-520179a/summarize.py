# 一時的な診断（非出荷）。report.json から、回数、失敗、所要時間を集計する。
# 使い方: python3 -I summarize.py <evidence-dir> <shard> [--check]
#   既定: summary.json と summary.md を書く。
#   --check: 証拠が欠けているか矛盾している場合だけ exit 1（test の失敗は判定しない）。
import json, os, statistics, sys

out, shard = sys.argv[1], sys.argv[2]
check = "--check" in sys.argv[3:]
EXPECTED_LINES = [205, 484, 499, 576, 603, 632, 660]
REPEAT = 72


def load(name):
    with open(os.path.join(out, name), encoding="utf-8") as f:
        return json.load(f)


def results(report):
    rows = []
    listed = [0]

    def walk(suite, titles):
        for spec in suite.get("specs", []):
            for test in spec["tests"]:
                listed[0] += 1
                for r in test["results"]:
                    rows.append({"line": spec["line"], "project": test["projectName"], "status": r.get("status"),
                                 "duration": r.get("duration", 0), "repeatEachIndex": test.get("repeatEachIndex", r.get("repeatEachIndex")),
                                 "workerIndex": r.get("workerIndex"), "startTime": r.get("startTime"),
                                 "error": ((r.get("error") or {}).get("message") or "").splitlines()[:3],
                                 "errorLocation": (r.get("error") or {}).get("location"), "title": spec["title"]})
        for child in suite.get("suites", []):
            walk(child, titles + [child.get("title")])

    for s in report.get("suites", []):
        walk(s, [])
    return rows, listed[0]


if check:
    problems = []
    for name in ("guard.txt", "machine.txt", "versions.txt", "command.txt", "report.json", "playwright-exit-code", "summary.json", "failed-console.txt"):
        if not os.path.isfile(os.path.join(out, name)):
            problems.append(f"missing {name}")
    if os.path.isfile(os.path.join(out, "guard.txt")):
        with open(os.path.join(out, "guard.txt"), encoding="utf-8") as f:
            if "problems 0" not in f.read().splitlines():
                problems.append("guard did not record problems 0")
    if os.path.isfile(os.path.join(out, "report.json")) and os.path.isfile(os.path.join(out, "summary.json")):
        s = load("summary.json")
        if s["listed"] != len(EXPECTED_LINES) * REPEAT:
            problems.append(f"listed tests {s['listed']} differ from {len(EXPECTED_LINES) * REPEAT}")
        if s["total"] > s["listed"]:
            problems.append(f"results {s['total']} exceed listed tests {s['listed']} (retries must be 0)")
        if sorted(s["byLine"]) != sorted(str(n) for n in EXPECTED_LINES):
            problems.append(f"lines {sorted(s['byLine'])} differ from {EXPECTED_LINES}")
        if s["projects"] != ["webkit"]:
            problems.append(f"projects {s['projects']}")
    print("\n".join(problems) if problems else "evidence complete")
    sys.exit(1 if problems else 0)

report = load("report.json")
rows, listed = results(report)
by_line = {}
for n in EXPECTED_LINES:
    rs = [r for r in rows if r["line"] == n]
    d = sorted(r["duration"] for r in rs)
    counts = {}
    for r in rs:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    by_line[str(n)] = {"results": len(rs), "statuses": counts,
                       "durationMs": {"median": round(statistics.median(d)) if d else None, "p99": d[max(0, int(len(d) * 0.99) - 1)] if d else None,
                                      "max": d[-1] if d else None}}
stats = report.get("stats", {})
failed = [r for r in rows if r["status"] not in ("passed", "skipped")]
summary = {"shard": shard, "listed": listed, "total": len(rows), "expected": len(EXPECTED_LINES) * REPEAT,
           "notRun": listed - len(rows),
           "statuses": {k: sum(1 for r in rows if r["status"] == k) for k in sorted({r["status"] for r in rows})},
           "projects": sorted({r["project"] for r in rows}), "stats": stats, "byLine": by_line, "failures": failed,
           "reportErrors": [((e.get("message") or "").splitlines() or [""])[0] for e in report.get("errors", [])],
           "workers": report.get("config", {}).get("workers"),
           "previewTraceProfile": (report.get("config", {}).get("metadata") or {}).get("previewTraceProfile")}
with open(os.path.join(out, "summary.json"), "w", encoding="utf-8") as f:
    json.dump(summary, f, ensure_ascii=False, indent=1)
lines = [f"## diag import processing 520179a: shard {shard}", "",
         f"listed {summary['listed']} / expected {summary['expected']}; results {summary['total']} (not run {summary['notRun']}); statuses {summary['statuses']}; "
         f"duration {round(stats.get('duration', 0) / 1000)} s; workers {summary['workers']}", "",
         "| line | results | statuses | median ms | p99 ms | max ms |", "| --- | --- | --- | --- | --- | --- |"]
for n, v in by_line.items():
    lines.append(f"| {n} | {v['results']} | {v['statuses']} | {v['durationMs']['median']} | {v['durationMs']['p99']} | {v['durationMs']['max']} |")
for r in failed:
    lines.append(f"- failed :{r['line']} repeat {r['repeatEachIndex']} worker {r['workerIndex']} {r['status']} {r['duration']} ms: {' / '.join(r['error'])[:300]}")
with open(os.path.join(out, "summary.md"), "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n")
print("\n".join(lines))
