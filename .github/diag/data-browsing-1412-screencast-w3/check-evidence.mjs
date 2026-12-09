#!/usr/bin/env node
// 一時的な診断（task_a7f9c7da846a、非出荷。task_bca0184ce868 の check-evidence.mjs に、意図的な失敗の判定を加えた）。1 回の実行（runs/NN-条件/）の失敗の証跡がそろっているかを確かめ、evidence.json に書く。
// 使い方: node check-evidence.mjs <run-dir> <screencast: on|off> [expect: any|failure]
//   expect=failure … 意図的な失敗の実行。失敗した test が 1 件もなければ、不足として記録する
// 確かめる項目（失敗した test ごと）:
//   - 生の exit（exit-code のファイル）と report.json の状態・時間・エラー
//   - 独立したスクリーンショット（attachment "screenshot"。PNG の署名と大きさ）
//   - DOM の記録（error-context.md の "# Page snapshot"、trace の DOM スナップショット）
//   - trace.zip（操作、DOM スナップショット、ソース、screencast のフレームの数。screencast の数は条件と一致すること）
//   - 幅ごとの所要時間（trace の Page.setViewportSize の境界。最後の幅は打ち切りまで）
// 合格した test では、失敗の証跡がないこと（retain-on-failure と only-on-failure が破棄すること）を記録する。
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const [dir, screencast, expect = "any"] = process.argv.slice(2)
if (!dir || (screencast !== "on" && screencast !== "off") || (expect !== "any" && expect !== "failure")) {
  process.stderr.write("usage: node check-evidence.mjs <run-dir> <screencast: on|off> [expect: any|failure]\n")
  process.exit(2)
}
const strip = (t) => (t ?? "").replace(/\x1b\[[0-9;]*m/g, "")
const round = (x) => Math.round(x * 100) / 100

const png = (path) => {
  const b = readFileSync(path)
  const signature = b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  return { bytes: b.length, signature, width: signature ? b.readUInt32BE(16) : null, height: signature ? b.readUInt32BE(20) : null }
}

const traceInfo = (zip) => {
  const entries = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8", maxBuffer: 64 * 2 ** 20 }).trim().split("\n")
  const info = { bytes: statSync(zip).size, entries: entries.length, srcFiles: entries.filter((e) => e.startsWith("src/")).length, screencastFiles: entries.filter((e) => e.startsWith("screencast/")).length, testTrace: entries.includes("test.trace"), contexts: [] }
  for (const name of entries.filter((e) => /^\d+-trace\.trace$/.test(e))) {
    const lines = execFileSync("unzip", ["-p", zip, name], { encoding: "utf8", maxBuffer: 512 * 2 ** 20 }).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
    const ctx = lines.find((e) => e.type === "context-options")
    const befores = lines.filter((e) => e.type === "before")
    const count = (type) => lines.filter((e) => e.type === type).length
    const c = { name, actions: befores.length, frameSnapshots: count("frame-snapshot"), screencastFrames: count("screencast-frame"), widths: [] }
    const vps = befores.filter((e) => e.method === "setViewportSize")
    if (ctx && vps.length) {
      const t0 = ctx.monotonicTime
      let last = 0
      for (const e of lines) for (const k of ["endTime", "startTime", "timestamp"]) if (typeof e[k] === "number" && e[k] > last) last = e[k]
      c.firstViewportS = round((vps[0].startTime - t0) / 1000)
      c.lastEventS = round((last - t0) / 1000)
      c.widths = vps.map((v, i) => ({
        width: v.params?.viewportSize?.width ?? null,
        durationS: round(((i + 1 < vps.length ? vps[i + 1].startTime : last) - v.startTime) / 1000),
        complete: i + 1 < vps.length,
      }))
    }
    info.contexts.push(c)
  }
  const sum = (k) => info.contexts.reduce((s, c) => s + c[k], 0)
  info.actions = sum("actions")
  info.frameSnapshots = sum("frameSnapshots")
  info.screencastFrames = sum("screencastFrames")
  info.widths = info.contexts.find((c) => c.widths.length)?.widths ?? []
  return info
}

const exitFile = join(dir, "exit-code")
const rawExit = existsSync(exitFile) ? Number(readFileSync(exitFile, "utf8").trim()) : null
const reportPath = join(dir, "report.json")
const out = { dir, screencast, expect, rawExit, report: existsSync(reportPath), metadata: null, tests: [], problems: [] }
if (!out.report) out.problems.push("report.json がない")
else {
  const report = JSON.parse(readFileSync(reportPath, "utf8"))
  out.metadata = report.config?.metadata?.diag ?? null
  if (out.metadata?.screencast !== screencast) out.problems.push(`report.json の metadata の screencast（${out.metadata?.screencast}）が条件（${screencast}）と違う`)
  const walk = (suite) => {
    for (const spec of suite.specs ?? [])
      for (const t of spec.tests)
        for (const r of t.results) {
          const att = (name) => (r.attachments ?? []).filter((a) => a.name === name)
          const failed = r.status !== "passed" && r.status !== "skipped"
          const test = { file: spec.file, line: spec.line, project: t.projectName, status: r.status, durationS: round(r.duration / 1000), parallelIndex: r.parallelIndex, error: strip(r.errors?.[0]?.message).split("\n").find((l) => l.trim()) ?? null, attachments: (r.attachments ?? []).map((a) => a.name) }
          const screenshots = att("screenshot").map((a) => ({ path: a.path, exists: !!a.path && existsSync(a.path), ...(a.path && existsSync(a.path) ? png(a.path) : {}) }))
          const contexts = att("error-context").map((a) => {
            const exists = !!a.path && existsSync(a.path)
            const text = exists ? readFileSync(a.path, "utf8") : ""
            return { path: a.path, exists, bytes: text.length, pageSnapshot: text.includes("# Page snapshot"), errorDetails: text.includes("# Error details") }
          })
          const traces = att("trace").map((a) => ({ path: a.path, exists: !!a.path && existsSync(a.path), ...(a.path && existsSync(a.path) ? traceInfo(a.path) : {}) }))
          Object.assign(test, { screenshots, errorContexts: contexts, traces })
          if (failed) {
            const p = []
            if (!screenshots.some((s) => s.exists && s.signature && s.width > 0)) p.push("独立したスクリーンショット（PNG）がない")
            if (!contexts.some((c) => c.exists && c.pageSnapshot)) p.push("error-context.md の Page snapshot がない")
            const tr = traces.find((x) => x.exists)
            if (!tr) p.push("trace.zip がない")
            else {
              if (!(tr.actions > 0)) p.push("trace に操作がない")
              if (!(tr.frameSnapshots > 0)) p.push("trace に DOM スナップショットがない")
              if (!(tr.srcFiles > 0)) p.push("trace にソースがない")
              if (!tr.testTrace) p.push("trace に test.trace がない")
              if (screencast === "off" && tr.screencastFrames !== 0) p.push(`screencast off なのに画面のフレームが ${tr.screencastFrames} 件ある`)
              if (screencast === "on" && !(tr.screencastFrames > 0)) p.push("screencast on なのに画面のフレームがない")
            }
            if (rawExit !== 1) p.push(`失敗があるのに生の exit が ${rawExit}`)
            test.evidenceComplete = p.length === 0
            test.evidenceProblems = p
            out.problems.push(...p.map((x) => `${t.projectName} ${spec.file}:${spec.line}: ${x}`))
          } else {
            test.discarded = { trace: traces.length === 0, screenshot: screenshots.length === 0 }
          }
          out.tests.push(test)
        }
    for (const s of suite.suites ?? []) walk(s)
  }
  for (const s of report.suites ?? []) walk(s)
  const anyFailed = out.tests.some((t) => t.status !== "passed" && t.status !== "skipped")
  if (!anyFailed && rawExit !== 0) out.problems.push(`失敗がないのに生の exit が ${rawExit}`)
  if (expect === "failure" && !anyFailed) out.problems.push("意図的な失敗の実行なのに、失敗した test がない")
}
out.evidenceOk = out.problems.length === 0
writeFileSync(join(dir, "evidence.json"), JSON.stringify(out, null, 1) + "\n")
const short = out.tests.map((t) => `${t.status} ${t.durationS}s${t.evidenceComplete === undefined ? "" : ` evidence=${t.evidenceComplete ? "complete" : "INCOMPLETE"}`}`).join("; ")
process.stdout.write(`EVIDENCE ${dir.split("/").pop()} exit=${rawExit} ${short} ok=${out.evidenceOk}${out.problems.length ? " problems=" + JSON.stringify(out.problems) : ""}\n`)
