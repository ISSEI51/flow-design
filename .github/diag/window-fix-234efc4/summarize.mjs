// 一時的な診断の集計（非出荷）。
//   node summarize.mjs summary <evidence-dir>  … runs/*/report.json から条件ごとと test ごとの結果を Markdown で出し、summary.json を書く
//   node summarize.mjs check <evidence-dir>    … 証跡の欠落・不整合だけを判定する（test の合否では失敗にしない）
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const [mode, out] = process.argv.slice(2)
// 条件ごとの test の数（--list と同じ数が report.json にあること）
const EXPECTED = {
  "00-warmup": 1,
  "01-old-w1-on": 8, "02-new-w1-on": 8, "03-new-w1-on": 8, "04-old-w1-on": 8,
  "05-old-w3-on": 8, "06-new-w3-on": 8, "07-new-w3-on": 8, "08-old-w3-on": 8,
  "09-old-webkit-w3-on-r5": 10, "10-new-webkit-w3-on-r5": 10,
  "11-new-desktop-w1-on-lag500": 2, "12-old-desktop-w1-on-lag500": 2,
}
const strip = (s) => (s ?? "").replace(/\x1b\[[0-9;]*m/g, "")

function load(run) {
  const dir = join(out, "runs", run)
  const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8").trim() : null)
  const exit = read("exit")
  const [code, wall] = exit ? exit.split(" ") : [null, null]
  const tests = []
  let report = null
  try { report = JSON.parse(read("report.json")) } catch { report = null }
  const walk = (s) => {
    for (const c of s.suites ?? []) walk(c)
    for (const spec of s.specs ?? []) for (const t of spec.tests) {
      t.results.forEach((r) => {
        const e = (r.errors ?? [])[0]
        tests.push({
          file: spec.file.split("/").pop(), line: spec.line, test: spec.title.startsWith("server search") ? "advanced" : "data-display",
          project: t.projectName, status: r.status, durationMs: r.duration, workerIndex: r.workerIndex, parallelIndex: r.parallelIndex,
          startTime: r.startTime, errorLocation: e?.location ? `${e.location.file.split("/").pop()}:${e.location.line}` : null,
          error: strip(e?.message).split("\n").filter(Boolean).slice(0, 8).join(" | ").slice(0, 700),
        })
      })
    }
  }
  if (report) for (const s of report.suites) walk(s)
  return { run, code, wallMs: wall === null ? null : Number(wall), condition: read("condition.txt"), lag: read("lag.txt"), stats: report?.stats ?? null, playwright: report?.config?.version ?? null, tests }
}

const runs = existsSync(join(out, "runs")) ? readdirSync(join(out, "runs")).sort() : []
const data = runs.map(load)

if (mode === "summary") {
  writeFileSync(join(out, "summary.json"), JSON.stringify(data, null, 1) + "\n")
  const L = ["# window-fix 234efc4 Ubuntu diagnostic", "", "| run | exit | wall ms | passed | failed | timedOut | other |", "| --- | --- | ---: | ---: | ---: | ---: | ---: |"]
  for (const d of data) {
    const c = {}
    for (const t of d.tests) c[t.status] = (c[t.status] ?? 0) + 1
    const other = Object.entries(c).filter(([k]) => !["passed", "failed", "timedOut"].includes(k)).map(([k, v]) => `${k}:${v}`).join(" ")
    L.push(`| ${d.run} | ${d.code} | ${d.wallMs} | ${c.passed ?? 0} | ${c.failed ?? 0} | ${c.timedOut ?? 0} | ${other} |`)
  }
  L.push("", "| run | test | project | status | ms | worker | error location | error |", "| --- | --- | --- | --- | ---: | ---: | --- | --- |")
  for (const d of data) for (const t of d.tests)
    L.push(`| ${d.run} | ${t.test} (${t.file}:${t.line}) | ${t.project} | ${t.status} | ${t.durationMs} | ${t.parallelIndex} | ${t.errorLocation ?? ""} | ${t.status === "passed" ? "" : t.error.replace(/\|/g, "\\|").slice(0, 300)} |`)
  console.log(L.join("\n"))
} else if (mode === "check") {
  const problems = []
  for (const [run, n] of Object.entries(EXPECTED)) {
    const d = data.find((x) => x.run === run)
    if (!d) { problems.push(`${run}: missing`); continue }
    if (d.code === null) problems.push(`${run}: no exit file`)
    if (!d.stats) problems.push(`${run}: no readable report.json`)
    if (d.tests.length !== n) problems.push(`${run}: ${d.tests.length} test results, expected ${n}`)
    if (d.code === "124" || d.code === "137") problems.push(`${run}: stopped by timeout (exit ${d.code})`)
  }
  for (const f of ["source.txt", "system.txt", "versions.json", "summary.md", "summary.json"]) if (!existsSync(join(out, f))) problems.push(`${f} missing`)
  console.log(JSON.stringify({ runs: data.length, problems }))
  if (problems.length) process.exit(1)
} else {
  console.error("usage: summarize.mjs <summary|check> <evidence-dir>")
  process.exit(2)
}
