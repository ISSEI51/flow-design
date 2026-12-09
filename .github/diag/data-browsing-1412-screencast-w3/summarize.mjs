#!/usr/bin/env node
// 一時的な診断（task_a7f9c7da846a、非出荷）。run.sh の証跡（events、samples、各実行の evidence.json）を集計し、summary.json と summary.md を書く。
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

// 比較の基準（同じ候補 f31518d。VM と CPU の型は run ごとに違う）
const baselines = [
  { source: "run 48251645987（Intel Xeon Platinum 8573C）w3-off ×2", condition: "3 worker 同時 3 反復、trace off、PNG の設定なし", result: "passed 28.42–29.04 s（6 件）" },
  { source: "run 48251645987（同上）w3-rof ×2", condition: "3 worker 同時 3 反復、CLI の --trace=retain-on-failure（完全）、PNG の設定なし", result: "timedOut 31.02–31.30 s（6 件）。幅 1024 は 19.29–22.07 s、幅 1100 の途中で期限" },
  { source: "run 48255405963（AMD EPYC 7763）trace-full ×2", condition: "1 worker、完全な trace、PNG only-on-failure", result: "timedOut 31.63 s、passed 28.94 s" },
  { source: "run 48255405963（同上）trace-noscreencast ×2", condition: "1 worker、screencast なし、PNG only-on-failure", result: "passed 18.91 s、19.11 s" },
  { source: "run 48242269197 attempt 1（新 lane、CPU の型の記録なし）", condition: "3 worker（他の 2 worker は別の test）、CLI の --trace=retain-on-failure", result: "timedOut 31.177 s。幅 1024 は 13.74 s、幅 1100 は 12.99 s" },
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
  const pick = (t) => {
    const shot = t.screenshots?.find((s) => s.exists)
    const tr = t.traces?.find((x) => x.exists)
    return {
      status: t.status,
      durationS: t.durationS,
      parallelIndex: t.parallelIndex,
      error: t.error,
      attachments: t.attachments,
      evidenceComplete: t.evidenceComplete ?? null,
      evidenceProblems: t.evidenceProblems ?? [],
      discarded: t.discarded ?? null,
      screenshot: shot ? { bytes: shot.bytes, size: `${shot.width}x${shot.height}`, signature: shot.signature } : null,
      errorContextPageSnapshot: t.errorContexts?.some((c) => c.pageSnapshot) ?? false,
      trace: tr ? { bytes: tr.bytes, actions: tr.actions, frameSnapshots: tr.frameSnapshots, screencastFrames: tr.screencastFrames, srcFiles: tr.srcFiles, testTrace: tr.testTrace, widths: tr.widths } : null,
    }
  }
  runs.push({
    run: start.run,
    order: start.order,
    cond: start.cond,
    screencast: start.screencast,
    workers: start.workers,
    repeat: start.repeat,
    frameDelayMs: start.frameDelayMs,
    expect: start.expect,
    start: start.time,
    wallS: t1 ? Math.round((t1 - t0) / 10) / 100 : null,
    exit: end?.exit ?? null,
    listeningBefore: start.listeningBefore,
    listeningAfter: end?.listeningAfter ?? null,
    evidenceOk: evidence?.evidenceOk ?? null,
    problems: evidence?.problems ?? ["evidence.json がない"],
    metadata: evidence?.metadata ?? null,
    tests: (evidence?.tests ?? []).map(pick),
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

const system = json(join(out, "system.json"))
const runtime = json(join(out, "runtime-versions.json"))
const summary = { schemaVersion: 1, generatedAt: new Date().toISOString(), system, runtime, baselines, runs }
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1) + "\n")

const md = []
md.push("# data-browsing.spec.ts:1412 [webkit]: 3 worker での screencast の有無と、screencast なしの意図的な失敗（一時的な診断）", "")
md.push("w3-full は既定の完全な trace、w3-noscreencast は screencast だけを外した trace で、どちらも同じ対象の同時 3 反復（1 回だけ）。fail-noscreencast は 1 worker の意図的な失敗（PREVIEW_TEST_FRAME_DELAY_MS）。どの実行も失敗時の PNG（only-on-failure）の設定は同じ。正式な設定ではない。", "")
if (system) md.push(`- 実行機: ${system.platform} ${system.release}、vCPU ${system.cpus}、${system.cpuModels.join(", ")}、メモリ ${system.totalMemMiB} MiB、${system.node}`)
if (runtime) md.push(`- 版: WebKit ${runtime.browserVersions?.webkit}、Vite ${runtime.packages?.vite}、@playwright/test ${runtime.packages?.["@playwright/test"]}`)
md.push("", "## 実行", "", "| 順 | 実行 | screencast | workers × 反復 | frame delay（ms） | 秒 | 生の exit | 証跡の確認 | 機械の CPU（%）最小 / 中央 / 最大 | load1 中央 / 最大 | MemAvailable 最小（MiB） | WebKit のプロセス数 最大 | WebKit の CPU 中央（%） / RSS 中央（MiB） |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
for (const r of runs) {
  const x = r.resources
  md.push(`| ${r.order} | ${r.run} | ${r.screencast} | ${r.workers} × ${r.repeat} | ${r.frameDelayMs} | ${r.wallS} | ${r.exit} | ${r.evidenceOk} | ${fmt(x.cpuBusyPercent)} | ${x.load1.median} / ${x.load1.max} | ${x.memAvailableMiB.min} | ${x.webkit.procs.max} | ${x.webkit.cpuPercent.median} / ${x.webkit.rssMiB.median} |`)
}
md.push("", "## test ごと", "", "| 実行 | parallelIndex | 状態 | 秒 | 証跡 | PNG | Page snapshot | trace（bytes、操作、DOM、画面、src） | 幅（s。* は打ち切り） | 合格時の破棄 |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
for (const r of runs) {
  for (const t of r.tests) {
    const tr = t.trace
    const widths = tr?.widths?.map((w) => `${w.width}:${w.durationS}${w.complete ? "" : "*"}`).join(" ") || "-"
    md.push(`| ${r.run} | ${t.parallelIndex} | ${t.status} | ${t.durationS} | ${t.evidenceComplete ?? "-"} | ${t.screenshot ? `${t.screenshot.size} ${t.screenshot.bytes} B` : "-"} | ${t.errorContextPageSnapshot ? "あり" : "-"} | ${tr ? `${tr.bytes}、${tr.actions}、${tr.frameSnapshots}、${tr.screencastFrames}、${tr.srcFiles}` : "-"} | ${widths} | ${t.discarded ? `trace ${t.discarded.trace}、PNG ${t.discarded.screenshot}` : "-"} |`)
  }
}
const problems = runs.flatMap((r) => r.problems.map((p) => `- ${r.run}: ${p}`))
md.push("", "## 証跡の不足", "", ...(problems.length ? problems : ["- なし"]))
md.push("", "## 比較の基準（同じ候補、別の VM）", "", "| 原票 | 条件 | 結果 |", "| --- | --- | --- |")
for (const b of baselines) md.push(`| ${b.source} | ${b.condition} | ${b.result} |`)
writeFileSync(join(out, "summary.md"), md.join("\n") + "\n")
process.stdout.write(md.join("\n") + "\n")
