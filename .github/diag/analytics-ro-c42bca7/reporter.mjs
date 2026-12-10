// 一時的な診断（非出荷）。Playwright の reporter。1 回の test の結果を 1 行の JSON で DIAG_OUT に追記する。
// 記録：条件（side、round、shard）、project、状態、最初の error の 1 行目、手順（pw:api、expect、hook の step の開始の時刻
// （result の開始からの ms）と長さ）、stdout の PAGE-ERRORS の記録（preview/tests/page-errors.ts が afterEach で出す JSON）。
// run2.sh では、ro-diag.ts が出す RO-DIAG の記録も roDiag に入れる。製品のコードと検品のコードは変えない。
import fs from "node:fs"

const CATEGORIES = new Set(["pw:api", "expect", "hook", "test.step"])

export default class DiagReporter {
  constructor() {
    this.out = process.env.DIAG_OUT
    if (!this.out) throw new Error("DIAG_OUT is not set")
    this.steps = new Map()
  }

  printsToStdio() {
    return false
  }

  onStepEnd(test, result, step) {
    if (!CATEGORIES.has(step.category)) return
    const list = this.steps.get(result) ?? []
    list.push({
      title: step.title.slice(0, 200),
      category: step.category,
      start: step.startTime.getTime() - result.startTime.getTime(),
      duration: step.duration,
      line: step.location?.line ?? null,
      parent: step.parent ? step.parent.title.slice(0, 80) : null,
    })
    this.steps.set(result, list)
  }

  onTestEnd(test, result) {
    const pageErrors = []
    const roDiag = []
    for (const chunk of result.stdout) {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8")
      for (const line of text.split("\n")) {
        for (const [prefix, list] of [["PAGE-ERRORS ", pageErrors], ["RO-DIAG ", roDiag]]) {
          if (!line.startsWith(prefix)) continue
          try {
            list.push(JSON.parse(line.slice(prefix.length)))
          } catch {
            list.push({ unparsed: line.slice(0, 500) })
          }
        }
      }
    }
    const row = {
      side: process.env.DIAG_SIDE,
      round: Number(process.env.DIAG_ROUND),
      shard: Number(process.env.DIAG_SHARD),
      project: test.parent.project()?.name ?? null,
      title: test.title,
      line: test.location.line,
      repeatEachIndex: test.repeatEachIndex,
      retry: result.retry,
      workerIndex: result.workerIndex,
      status: result.status,
      expectedStatus: test.expectedStatus,
      duration: result.duration,
      startTime: result.startTime.toISOString(),
      error: (result.error?.message ?? "").replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0].slice(0, 300),
      steps: (this.steps.get(result) ?? []).sort((a, b) => a.start - b.start),
      pageErrors,
      roDiag,
    }
    this.steps.delete(result)
    fs.appendFileSync(this.out, JSON.stringify(row) + "\n")
  }
}
