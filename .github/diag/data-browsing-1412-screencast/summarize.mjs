#!/usr/bin/env node
// 一時的な診断（task_bca0184ce868、非出荷）。run.sh の証跡（events、samples、各実行の evidence.json）を集計し、summary.json と summary.md を書く。
// 使い方: node summarize.mjs <evidence-dir>
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const out = process.argv[2]
if (!out) {
  process.stderr.write("usage: node summarize.mjs <evidence-dir>\n")
  process.exit(2)
}
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [])
const json = (f) => {
  try { return JSON.parse(readFileSync(f, "utf8")) } catch { return null }
}
const events = lines(join(out, "events.jsonl"))
const samples = lines(join(out, "samples.jsonl"))
const quant = (a, p) => {
  const s = a.filter((x) => typeof x === "number").sort((x, y) => x - y)
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null
}
const stats = (a) => ({ min: quant(a, 0), median: quant(a, 0.5), max: quant(a, 1), n: a.filter((x) => typeof x === "number").length })
const fmt = (s) => (s?.n ? `${s.min} / ${s.median} / ${s.max}` : "-")

// 比較の基準（run 48251645987。同じ候補 f31518d、Azure 4 vCPU、1 worker、CLI の --trace）
const baselines = [
  { source: "run 48251645987 01-w1-off / 08-w1-off", trace: "off", result: "passed 14.87 s、14.95 s" },
  { source: "run 48251645987 02-w1-rof / 07-w1-rof", trace: "retain-on-failure（完全）", result: "timedOut 31.01 s、31.02 s。幅 1024 8.63 / 8.24 s、1100 7.78 / 7.37 s、1280 7.62 / 7.69 s、1440 は途中" },
]

const runs = []
for (const start of events.filter((e) => e.phase === "start")) {
  const end = events.find((e) => e.phase === "end" && e.run === start.run)
  const evidence = json(join(out, "runs", start.run, "evidence.json"))
  const t0 = Date.parse(start.time)
  const t1 = end ? Date.parse(end.time) : null
  const inRun = samples.filter((s) => {
    const t = Date.parse(s.at)
    return t >= t0 && (t1 === null || t <= t1)
  })
  const g = (cls, key) => inRun.map((s) => s.groups?.[cls]?.[key] ?? 0)
  runs.push({
    run: start.run,
    order: start.order,
    cond: start.cond,
    screencast: start.screencast,
    frameDelayMs: start.frameDelayMs,
    start: start.time,
    wallS: t1 ? Math.round((t1 - t0) / 10) / 100 : null,
    exit: end?.exit ?? null,
    listeningBefore: start.listeningBefore,
    listeningAfter: end?.listeningAfter ?? null,
    evidenceOk: evidence?.evidenceOk ?? null,
    problems: evidence?.problems ?? ["evidence.json がない"],
    metadata: evidence?.metadata ?? null,
    tests: (evidence?.tests ?? []).map((t) => ({
      status: t.status,
      durationS: t.durationS,
      error: t.error,
      attachments: t.attachments,
      evidenceComplete: t.evidenceComplete ?? null,
      discarded: t.discarded ?? null,
      screenshot: t.screenshots?.find((s) => s.exists) ? { bytes: t.screenshots.find((s) => s.exists).bytes, size: `${t.screenshots.find((s) => s.exists).width}x${t.screenshots.find((s) => s.exists).height}` } : null,
      errorContextPageSnapshot: t.errorContexts?.some((c) => c.pageSnapshot) ?? false,
      trace: t.traces?.find((x) => x.exists) ? (({ bytes, actions, frameSnapshots, screencastFrames, srcFiles, widths }) => ({ bytes, actions, frameSnapshots, screencastFrames, srcFiles, widths }))(t.traces.find((x) => x.exists)) : null,
    })),
    resources: {
      samples: inRun.length,
      cpuBusyPercent: stats(inRun.map((s) => s.cpuBusyPercent)),
      memAvailableMiB: stats(inRun.map((s) => s.memAvailableMiB)),
      webkit: { cpuPercent: stats(g("webkit", "cpu")), rssMiB: stats(g("webkit", "rssMiB")) },
      vite: { cpuPercent: stats(g("vite", "cpu")), rssMiB: stats(g("vite", "rssMiB")) },
      pwRunner: { cpuPercent: stats(g("pwRunner", "cpu")), rssMiB: stats(g("pwRunner", "rssMiB")) },
    },
  })
}

const conds = [...new Set(runs.filter((r) => r.cond !== "warmup").map((r) => r.cond))]
const byCond = Object.fromEntries(conds.map((c) => {
  const rs = runs.filter((r) => r.cond === c)
  const ts = rs.flatMap((r) => r.tests)
  return [c, {
    runs: rs.map((r) => r.run),
    exits: rs.map((r) => r.exit),
    statuses: ts.map((t) => t.status),
    durationsS: ts.map((t) => t.durationS),
    evidenceOk: rs.map((r) => r.evidenceOk),
    cpuBusyMedian: rs.map((r) => r.resources.cpuBusyPercent.median),
    webkitCpuMedian: rs.map((r) => r.resources.webkit.cpuPercent.median),
  }]
}))

const system = json(join(out, "system.json"))
const runtime = json(join(out, "runtime-versions.json"))
const summary = { schemaVersion: 1, generatedAt: new Date().toISOString(), system, runtime, baselines, conditions: byCond, runs }
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1) + "\n")

const md = []
md.push("# data-browsing.spec.ts:1412 [webkit]: trace の画面のフレーム（screencast）の有無の比較（一時的な診断）", "")
md.push("1 worker。trace-full は既定の完全な trace（retain-on-failure）、trace-noscreencast は screencast だけを外した条件。どちらも失敗時の独立したスクリーンショットを加える。正式な設定ではない。", "")
if (system) md.push(`- 実行機: ${system.platform} ${system.release}、vCPU ${system.cpus}、${system.cpuModels.join(", ")}、メモリ ${system.totalMemMiB} MiB、${system.node}`)
if (runtime) md.push(`- 版: WebKit ${runtime.browserVersions?.webkit}、Vite ${runtime.packages?.vite}、@playwright/test ${runtime.packages?.["@playwright/test"]}`)
md.push("", "## 条件ごと（warmup を除く）", "", "| 条件 | 実行 | 生の exit | 状態 | 所要時間（s） | 証跡の確認 | 機械の CPU の中央（%） | WebKit の CPU の中央（%） |", "| --- | --- | --- | --- | --- | --- | --- | --- |")
for (const c of conds) {
  const x = byCond[c]
  md.push(`| ${c} | ${x.runs.join(", ")} | ${x.exits.join(", ")} | ${x.statuses.join(", ")} | ${x.durationsS.join(", ")} | ${x.evidenceOk.join(", ")} | ${x.cpuBusyMedian.join(", ")} | ${x.webkitCpuMedian.join(", ")} |`)
}
md.push("", "## 実行順", "", "| 順 | 実行 | screencast | frame delay（ms） | 秒 | 生の exit | test（状態 秒） | 証跡 | スクリーンショット | Page snapshot | trace（bytes、操作、DOM、画面、src） | 幅（s。* は打ち切り） | CPU（%）最小 / 中央 / 最大 | WebKit の CPU 中央（%） / RSS 中央（MiB） |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
for (const r of runs) {
  const t = r.tests[0] ?? {}
  const tr = t.trace
  const widths = tr?.widths?.map((w) => `${w.width}:${w.durationS}${w.complete ? "" : "*"}`).join(" ") || "-"
  md.push(`| ${r.order} | ${r.run} | ${r.screencast} | ${r.frameDelayMs} | ${r.wallS} | ${r.exit} | ${r.tests.map((x) => `${x.status} ${x.durationS}`).join("; ") || "-"} | ${r.evidenceOk} | ${t.screenshot ? `${t.screenshot.size} ${t.screenshot.bytes} B` : "-"} | ${t.errorContextPageSnapshot ? "あり" : "-"} | ${tr ? `${tr.bytes}、${tr.actions}、${tr.frameSnapshots}、${tr.screencastFrames}、${tr.srcFiles}` : "-"} | ${widths} | ${fmt(r.resources.cpuBusyPercent)} | ${r.resources.webkit.cpuPercent.median} / ${r.resources.webkit.rssMiB.median} |`)
}
const problems = runs.flatMap((r) => r.problems.map((p) => `- ${r.run}: ${p}`))
md.push("", "## 証跡の不足", "", ...(problems.length ? problems : ["- なし"]))
md.push("", "## 比較の基準（同じ候補、別の VM）", "", "| 原票 | trace | 結果 |", "| --- | --- | --- |")
for (const b of baselines) md.push(`| ${b.source} | ${b.trace} | ${b.result} |`)
writeFileSync(join(out, "summary.md"), md.join("\n") + "\n")
process.stdout.write(md.join("\n") + "\n")
