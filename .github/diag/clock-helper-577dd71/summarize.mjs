// 一時的な診断の集計（非出荷）。runs/NN-条件/{exit,list-tests.txt,report.json} から、条件ごとの合否と所要時間、失敗の内容を並べる。
// 使い方: node summarize.mjs <evidence-dir> [--check]
//   --check: 証拠の欠け・不整合（exit や report.json がない、選んだ件数が想定と違う、timeout で止めた）だけで exit 1。
//            テストの合否では失敗させない（合否は報告する）。
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
const [out, flag] = process.argv.slice(2)
const EXPECTED = {
  "00-warmup": { listed: 15 },
  "01-orig-w1": { listed: 42, outcome: "40 passed, 2 skipped" },
  "02-cand-w1": { listed: 42, outcome: "40 passed, 2 skipped" },
  "03-cand-w3": { listed: 42, outcome: "40 passed, 2 skipped" },
  "04-orig-w3": { listed: 42, outcome: "40 passed, 2 skipped" },
  "05-orig-delay1500": { listed: 15, outcome: "failures with Cannot fast-forward to the past (local Mac: 6 failed, 9 passed)" },
  "06-cand-delay1500": { listed: 15, outcome: "15 passed" },
}
const strip = (s) => String(s ?? "").replace(/\x1b\[[0-9;]*m/g, "")
const problems = []
const lines = ["# clock helper 577dd71 diagnostic (Ubuntu)", ""]
lines.push("| run | exit | wall ms | listed | passed | failed | timedOut | skipped | flaky | past errors | expected |", "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |")
const failures = []
const durations = {}
for (const run of Object.keys(EXPECTED)) {
  const dir = join(out, "runs", run)
  if (!existsSync(join(dir, "exit"))) { problems.push(`${run}: exit is missing`); lines.push(`| ${run} | missing | | | | | | | | | ${EXPECTED[run].outcome ?? "(warmup)"} |`); continue }
  const [code, wall] = readFileSync(join(dir, "exit"), "utf8").trim().split(" ")
  if (code === "124" || code === "137") problems.push(`${run}: stopped by timeout (exit ${code})`)
  const listedMatch = existsSync(join(dir, "list-tests.txt")) ? readFileSync(join(dir, "list-tests.txt"), "utf8").match(/^Total: (\d+) tests?/m) : null
  const listed = listedMatch ? Number(listedMatch[1]) : null
  if (listed !== EXPECTED[run].listed) problems.push(`${run}: listed ${listed}, expected ${EXPECTED[run].listed}`)
  const counts = { passed: 0, failed: 0, timedOut: 0, skipped: 0, interrupted: 0 }
  let flaky = 0, past = 0
  if (!existsSync(join(dir, "report.json"))) problems.push(`${run}: report.json is missing`)
  else {
    const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"))
    flaky = report.stats?.flaky ?? 0
    const walk = (s) => {
      for (const c of s.suites ?? []) walk(c)
      for (const spec of s.specs ?? []) for (const t of spec.tests) {
        const r = t.results.at(-1) ?? { status: "not-run" }
        counts[r.status] = (counts[r.status] ?? 0) + 1
        const key = `${spec.title.slice(0, 70)} [${t.projectName}]`
        ;(durations[key] ??= {})[run] = `${r.duration ?? ""}${r.status === "passed" ? "" : ` ${r.status}`}`
        for (const e of r.errors ?? []) if (strip(e.message).includes("Cannot fast-forward to the past")) past++
        if (r.status !== "passed" && r.status !== "skipped") {
          const e = (r.errors ?? [])[0] ?? {}
          const loc = e.location ? `${e.location.file.split("/").pop()}:${e.location.line}` : ""
          failures.push(`| ${run} | ${spec.file}:${spec.line} | ${t.projectName} | ${r.status} | ${r.duration} | ${loc} | ${strip(e.message).split("\n")[0].replace(/\|/g, "\\|").slice(0, 200)} |`)
        }
      }
    }
    for (const s of report.suites) walk(s)
  }
  lines.push(`| ${run} | ${code} | ${wall} | ${listed ?? "?"} | ${counts.passed} | ${counts.failed} | ${counts.timedOut} | ${counts.skipped} | ${flaky} | ${past} | ${EXPECTED[run].outcome ?? "(warmup, excluded)"} |`)
}
lines.push("", "## failures", "", "| run | test | project | status | ms | error location | first line |", "| --- | --- | --- | --- | ---: | --- | --- |", ...failures)
const runs = Object.keys(EXPECTED).filter((r) => r !== "00-warmup")
lines.push("", "## durations (ms)", "", `| test [project] | ${runs.join(" | ")} |`, `| --- | ${runs.map(() => "---:").join(" | ")} |`)
for (const [key, v] of Object.entries(durations).sort()) lines.push(`| ${key.replace(/\|/g, "\\|")} | ${runs.map((r) => v[r] ?? "").join(" | ")} |`)
lines.push("", "## evidence problems", "", ...(problems.length ? problems.map((p) => `- ${p}`) : ["- none"]))
console.log(lines.join("\n"))
if (flag === "--check" && problems.length) process.exit(1)
