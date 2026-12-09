// 一時的な診断（task_8e6d618e85b2、非出荷）。Playwright の reporter。test と step（pw:api、expect、hook、fixture、test.step）の
// 開始時刻と所要時間を、1 行 1 件の JSON で書く。trace の有無（off、retain-on-failure で合格して捨てられた場合）によらず、
// 同じ形式で段階ごとの時間を比べるために使う。
// step の通知は、reporter の有無によらず worker から本体のプロセスへ送られる（Playwright 1.65.1 の workerProcessEntry.js）。
// この reporter は本体のプロセスで受け取って書くだけで、worker の処理は増やさない。
// 出力先: 環境変数 DIAG_STEPS_FILE（必須）。
import { appendFileSync } from "node:fs"

const strip = (t) => (t ?? "").replace(/\x1b\[[0-9;]*m/g, "")
const firstLine = (t) => strip(t).split("\n").find((l) => l.trim()) ?? null

export default class StepReporter {
  constructor() {
    this.file = process.env.DIAG_STEPS_FILE
    if (!this.file) throw new Error("DIAG_STEPS_FILE が未指定")
    this.lines = []
  }

  printsToStdio() {
    return false
  }

  key(test, result) {
    return {
      testId: test.id,
      project: test.parent.project()?.name ?? null,
      file: test.location.file.split("/tests/").pop(),
      line: test.location.line,
      title: test.titlePath().slice(3).join(" › "),
      repeatEachIndex: test.repeatEachIndex,
      retry: result.retry,
      workerIndex: result.workerIndex,
      parallelIndex: result.parallelIndex,
    }
  }

  write(obj) {
    this.lines.push(JSON.stringify(obj))
    if (this.lines.length >= 500) this.flush()
  }

  flush() {
    if (!this.lines.length) return
    appendFileSync(this.file, this.lines.join("\n") + "\n")
    this.lines = []
  }

  onTestBegin(test, result) {
    this.write({ type: "test-begin", ...this.key(test, result), startTime: result.startTime.toISOString() })
  }

  onStepEnd(test, result, step) {
    let depth = 0
    for (let p = step.parent; p; p = p.parent) depth++
    this.write({
      type: "step",
      testId: test.id,
      parallelIndex: result.parallelIndex,
      repeatEachIndex: test.repeatEachIndex,
      category: step.category,
      title: step.title,
      parent: step.parent?.title ?? null,
      parentCategory: step.parent?.category ?? null,
      depth,
      file: step.location?.file?.split("/").pop() ?? null,
      line: step.location?.line ?? null,
      startTime: step.startTime.toISOString(),
      startMs: step.startTime.getTime() - result.startTime.getTime(),
      durationMs: step.duration,
      error: step.error ? firstLine(step.error.message) : null,
    })
  }

  onTestEnd(test, result) {
    this.write({
      type: "test-end",
      ...this.key(test, result),
      startTime: result.startTime.toISOString(),
      status: result.status,
      expectedStatus: test.expectedStatus,
      durationMs: result.duration,
      errors: (result.errors ?? []).map((e) => firstLine(e.message)),
      attachments: (result.attachments ?? []).map((a) => ({ name: a.name, path: a.path ?? null })),
    })
  }

  onEnd(result) {
    this.write({ type: "run-end", status: result.status, startTime: result.startTime.toISOString(), durationMs: result.duration })
    this.flush()
  }
}
