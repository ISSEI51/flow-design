// 一時的な診断の集計。runs/NN-条件/report.json から、画面 × project の所要時間を修正前（old）と修正後（new）で並べる。
// 使い方: node summarize.mjs <evidence-dir>
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
const out = process.argv[2]
const runs = readdirSync(join(out, "runs")).filter(d => /^\d\d-(old|new)-w\d-(on|off)$/.test(d)).sort()
const rows = {}
const lines = ["# calendar names diagnostic", "", "| run | exit | wall ms | passed | failed | timedOut |", "| --- | --- | ---: | ---: | ---: | ---: |"]
for (const run of runs) {
  const dir = join(out, "runs", run)
  const [code, wall] = readFileSync(join(dir, "exit"), "utf8").trim().split(" ")
  const counts = { passed: 0, failed: 0, timedOut: 0 }
  if (existsSync(join(dir, "report.json"))) {
    const walk = s => {
      for (const c of s.suites ?? []) walk(c)
      for (const spec of s.specs ?? []) for (const t of spec.tests) {
        const r = t.results.at(-1) ?? {}
        counts[r.status] = (counts[r.status] ?? 0) + 1
        const cond = run.slice(3).replace(/^(old|new)-/, "")
        const key = `${cond} ${t.projectName} ${spec.title.split(":")[0]}`
        ;(rows[key] ??= { old: [], new: [] })[run.slice(3, 6)].push(`${r.duration}${r.status === "passed" ? "" : ` ${r.status}`}`)
      }
    }
    for (const s of JSON.parse(readFileSync(join(dir, "report.json"), "utf8")).suites) walk(s)
  }
  lines.push(`| ${run} | ${code} | ${wall} | ${counts.passed} | ${counts.failed} | ${counts.timedOut} |`)
}
lines.push("", "| condition project page | old ms | new ms |", "| --- | --- | --- |")
for (const [key, v] of Object.entries(rows).sort()) lines.push(`| ${key} | ${v.old.join(", ")} | ${v.new.join(", ")} |`)
console.log(lines.join("\n"))
