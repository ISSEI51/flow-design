#!/usr/bin/env node
// 一時的な診断（非出荷）。run.sh の証跡を集計し、summary.json と summary.md を書く。
// 使い方: node summarize.mjs <evidence-dir>
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const out = process.argv[2]
if (!out) {
  process.stderr.write("usage: node summarize.mjs <evidence-dir>\n")
  process.exit(2)
}
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [])
const events = lines(join(out, "events.jsonl"))
const samples = lines(join(out, "samples.jsonl"))
const quant = (a, p) => {
  const s = a.filter((x) => typeof x === "number").sort((x, y) => x - y)
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null
}
const stats = (a) => ({ min: quant(a, 0), median: quant(a, 0.5), max: quant(a, 1), n: a.filter((x) => typeof x === "number").length })
const strip = (t) => (t ?? "").replace(/\x1b\[[0-9;]*m/g, "")

// 比較の基準（初回の旧証拠）。値は各 run の原票（list reporter と report.json）から転記した。
const baselines = [
  { source: "run 48242269197 attempt 1, preview-full-run1 (patterns-webkit)", provider: "Azure（apt mirror azure.archive.ubuntu.com）", trace: "retain-on-failure", workers: "3（他の 2 worker は app-structure と forms-workflows-checks の [webkit]）", result: "timedOut 31.177 s（幅 1024: 13.74 s、幅 1100: 12.99 s、幅 1280 の途中で期限）" },
  { source: "run 48197048958 preview-full-run1", provider: "Azure（kernel 7.0.0-1020-azure、4 vCPU）", trace: "off", workers: "3（同時期は [webkit]）", result: "passed 24.9 s" },
  { source: "run 48156495531 preview-full-run1", provider: "AWS（kernel 7.0.0-1018-aws、4 vCPU）", trace: "off", workers: "3（同時期は [webkit]）", result: "passed 18.3 s" },
  { source: "run 48066685549 preview-full-run1（main）", provider: "AWS（kernel 7.0.0-1018-aws、4 vCPU）", trace: "off", workers: "3（同時期は [webkit]）", result: "passed 18.2 s" },
]

const runs = []
for (const start of events.filter((e) => e.phase === "start")) {
  const end = events.find((e) => e.phase === "end" && e.run === start.run)
  const dir = join(out, "runs", start.run)
  const tests = []
  const reportPath = join(dir, "report.json")
  let reportError = null
  if (existsSync(reportPath)) {
    try {
      const report = JSON.parse(readFileSync(reportPath, "utf8"))
      const walk = (suite) => {
        for (const spec of suite.specs ?? [])
          for (const t of spec.tests)
            for (const r of t.results)
              tests.push({
                file: spec.file,
                line: spec.line,
                project: t.projectName,
                status: r.status,
                durationS: Math.round(r.duration / 10) / 100,
                startTime: r.startTime,
                parallelIndex: r.parallelIndex,
                workerIndex: r.workerIndex,
                error: strip(r.errors?.[0]?.message).split("\n").find((l) => l.trim()) ?? null,
                attachments: (r.attachments ?? []).map((a) => a.name),
              })
        for (const s of suite.suites ?? []) walk(s)
      }
      for (const s of report.suites ?? []) walk(s)
    } catch (e) {
      reportError = String(e)
    }
  } else reportError = "report.json がない"
  const t0 = Date.parse(start.time)
  const t1 = end ? Date.parse(end.time) : null
  const inRun = samples.filter((s) => {
    const t = Date.parse(s.at)
    return t >= t0 && (t1 === null || t <= t1)
  })
  const g = (cls, key) => inRun.map((s) => s.groups?.[cls]?.[key] ?? 0)
  const starts = tests.map((t) => Date.parse(t.startTime)).filter(Number.isFinite)
  runs.push({
    run: start.run,
    order: start.order,
    cond: start.cond,
    workers: start.workers,
    repeat: start.repeat,
    trace: start.trace,
    target: start.target,
    threeWorkerMode: start.workers === 3 ? "同じ対象の同時 3 反復" : null,
    start: start.time,
    end: end?.time ?? null,
    wallS: t1 ? Math.round((t1 - t0) / 10) / 100 : null,
    exit: end?.exit ?? null,
    listeningBefore: start.listeningBefore,
    listeningAfter: end?.listeningAfter ?? null,
    reportError,
    startSpreadS: starts.length ? Math.round((Math.max(...starts) - Math.min(...starts)) / 10) / 100 : null,
    tests,
    resources: {
      samples: inRun.length,
      cpuBusyPercent: stats(inRun.map((s) => s.cpuBusyPercent)),
      load1: stats(inRun.map((s) => s.load1)),
      memAvailableMiB: stats(inRun.map((s) => s.memAvailableMiB)),
      webkit: { procs: stats(g("webkit", "n")), cpuPercent: stats(g("webkit", "cpu")), rssMiB: stats(g("webkit", "rssMiB")) },
      vite: { cpuPercent: stats(g("vite", "cpu")), rssMiB: stats(g("vite", "rssMiB")) },
      pwRunner: { cpuPercent: stats(g("pwRunner", "cpu")), rssMiB: stats(g("pwRunner", "rssMiB")) },
    },
  })
}

// 条件ごとの集計。warmup は除く。1 worker と 3 worker（同時 3 反復）は別の行にする
const conds = ["w1-off", "w1-rof", "w3-off", "w3-rof"]
const byCond = Object.fromEntries(conds.map((c) => {
  const rs = runs.filter((r) => r.cond === c)
  const target = rs.flatMap((r) => r.tests.filter((t) => t.file === "data-browsing.spec.ts" && t.line === 1412 && t.project === "webkit"))
  const count = (st) => target.filter((t) => t.status === st).length
  return [c, {
    runs: rs.map((r) => r.run),
    exits: rs.map((r) => r.exit),
    executions: target.length,
    passed: count("passed"),
    failed: count("failed"),
    timedOut: count("timedOut"),
    durationS: stats(target.map((t) => t.durationS)),
    durationsS: target.map((t) => t.durationS),
    perRunMaxS: rs.map((r) => Math.max(...r.tests.map((t) => t.durationS))),
    cpuBusyMedian: rs.map((r) => r.resources.cpuBusyPercent.median),
  }]
}))

let system = null
try { system = JSON.parse(readFileSync(join(out, "system.json"), "utf8")) } catch {}
let runtime = null
try { runtime = JSON.parse(readFileSync(join(out, "runtime-versions.json"), "utf8")) } catch {}
const summary = { schemaVersion: 1, generatedAt: new Date().toISOString(), system, runtime, baselines, conditions: byCond, runs }
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1) + "\n")

const fmt = (s) => (s.n ? `${s.min} / ${s.median} / ${s.max}` : "-")
const md = []
md.push("# data-browsing.spec.ts:1412 [webkit]: trace × worker の比較（一時的な診断）", "")
md.push("trace off は診断のための対照だけである。3 worker は同じ対象の同時 3 反復で、1 worker とは別に集計する。", "")
if (system) md.push(`- 実行機: ${system.platform} ${system.release}、vCPU ${system.cpus}、${system.cpuModels.join(", ")}、メモリ ${system.totalMemMiB} MiB、${system.node}`)
if (runtime) md.push(`- 版: WebKit ${runtime.browserVersions?.webkit}、Vite ${runtime.packages?.vite}、@playwright/test ${runtime.packages?.["@playwright/test"]}`)
md.push("", "## 条件ごと（warmup を除く）", "", "| 条件 | 実行 | 生の exit | 件数 | passed / failed / timedOut | 所要時間（s）最小 / 中央 / 最大 | 個別（s） | 機械の CPU の中央（%） |", "| --- | --- | --- | --- | --- | --- | --- | --- |")
for (const c of conds) {
  const x = byCond[c]
  md.push(`| ${c} | ${x.runs.join(", ")} | ${x.exits.join(", ")} | ${x.executions} | ${x.passed} / ${x.failed} / ${x.timedOut} | ${fmt(x.durationS)} | ${x.durationsS.join(", ")} | ${x.cpuBusyMedian.join(", ")} |`)
}
md.push("", "## 実行順", "", "| 順 | 実行 | 開始 | 秒 | 生の exit | test（状態 秒 parallelIndex） | CPU（%）最小 / 中央 / 最大 | MemAvailable 最小（MiB） | WebKit の CPU 中央（%） / RSS 中央（MiB） | Vite の CPU 中央（%） / RSS 中央（MiB） |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
for (const r of runs) {
  const ts = r.tests.map((t) => `${t.status} ${t.durationS} p${t.parallelIndex}`).join("; ")
  const res = r.resources
  md.push(`| ${r.order} | ${r.run} | ${r.start} | ${r.wallS} | ${r.exit} | ${ts || r.reportError} | ${fmt(res.cpuBusyPercent)} | ${res.memAvailableMiB.min} | ${res.webkit.cpuPercent.median} / ${res.webkit.rssMiB.median} | ${res.vite.cpuPercent.median} / ${res.vite.rssMiB.median} |`)
}
const failures = runs.flatMap((r) => r.tests.filter((t) => t.status !== "passed" && t.status !== "skipped").map((t) => `- ${r.run} p${t.parallelIndex}: ${t.status} ${t.durationS} s — ${t.error ?? ""}（添付: ${t.attachments.join(", ") || "なし"}）`))
md.push("", "## 失敗", "", ...(failures.length ? failures : ["- なし"]))
md.push("", "## 初回の旧証拠（比較の基準）", "", "| 原票 | 実行機 | trace | workers | 結果 |", "| --- | --- | --- | --- | --- |")
for (const b of baselines) md.push(`| ${b.source} | ${b.provider} | ${b.trace} | ${b.workers} | ${b.result} |`)
writeFileSync(join(out, "summary.md"), md.join("\n") + "\n")
process.stdout.write(md.join("\n") + "\n")
