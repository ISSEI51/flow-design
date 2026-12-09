// 一時的な診断（task_8e6d618e85b2、非出荷。main に入れない。正式な設定ではない）。
// run 48263142177 の期限超過 8 件の限定対照（C1〜C4）で使う。
// preview/playwright.config.ts をそのまま読み込み、trace の設定だけを DIAG_TRACE で切り替える。
// - DIAG_TRACE=cli              … この設定は trace を加えない。run.sh が CLI の --trace=off か --trace=retain-on-failure を渡す
//                                 （DIAG_TRACE_CLI に同じ値を入れ、本体のプロセスで argv と照合する）
// - DIAG_TRACE=on-full          … { mode: "on" } の完全な trace（画面のフレーム、DOM のスナップショット、操作、ソース）。合格でも残す
// - DIAG_TRACE=on-nosnap        … { mode: "on", snapshots: false, screenshots: false }。操作とソースだけ。合格でも残す
// - DIAG_TRACE=rof-noscreencast … { mode: "retain-on-failure", screenshots: false }。patterns-webkit の profile の trace と同じ形
//                                 （失敗時の PNG の設定は加えない。3 条件の差を trace だけにするため）
// trace は top-level と、すべての project の use に同じ値を入れる（project の use が top-level を上書きしないように）。
// test、期限（既定の 30 s）、期待値、projects の device と grep、webServer、失敗時の screenshot（既定の off）は元の設定のまま。
// retries は run.sh が CLI の --retries=0 で渡す。PREVIEW_TRACE_PROFILE は受け付けない（正式 lane の profile と混ぜないため）。
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig } from "@playwright/test"
import base from "../../../preview/playwright.config"

if (process.env.PREVIEW_TRACE_PROFILE !== undefined) {
  throw new Error("診断の設定では PREVIEW_TRACE_PROFILE を設定しない")
}
const mode = process.env.DIAG_TRACE
const objects = {
  "on-full": { mode: "on", screenshots: true, snapshots: true, sources: true, attachments: true },
  "on-nosnap": { mode: "on", screenshots: false, snapshots: false, sources: true, attachments: true },
  "rof-noscreencast": { mode: "retain-on-failure", screenshots: false, snapshots: true, sources: true, attachments: true },
} as const
let trace: (typeof objects)[keyof typeof objects] | undefined
let cli: string | undefined
if (mode === "cli") {
  cli = process.env.DIAG_TRACE_CLI
  if (cli !== "off" && cli !== "retain-on-failure") {
    throw new Error(`DIAG_TRACE=cli では DIAG_TRACE_CLI を off か retain-on-failure で指定する（指定された値：${cli ?? "未指定"}）`)
  }
  // 本体のプロセス（worker ではない）だけ、CLI の引数を照合する。worker の argv は Playwright の内部の entry である
  if (process.env.TEST_WORKER_INDEX === undefined && !process.argv.includes(`--trace=${cli}`)) {
    throw new Error(`DIAG_TRACE_CLI=${cli} なのに CLI の引数に --trace=${cli} がない`)
  }
} else if (mode === "on-full" || mode === "on-nosnap" || mode === "rof-noscreencast") {
  trace = objects[mode]
  if (process.env.TEST_WORKER_INDEX === undefined && process.argv.some((a) => a.startsWith("--trace"))) {
    throw new Error(`DIAG_TRACE=${mode} では CLI の --trace を渡さない（渡すと trace のオブジェクトが文字列の mode に置き換わる）`)
  }
} else {
  throw new Error(`DIAG_TRACE は cli、on-full、on-nosnap、rof-noscreencast のどれかで指定する（指定された値：${mode ?? "未指定"}）`)
}

// 元の設定の相対パス（testDir、tsconfig、webServer の作業ディレクトリ）は、元の設定の場所（preview/）を基準にする
const previewDir = fileURLToPath(new URL("../../../preview/", import.meta.url))
if (!base.webServer || Array.isArray(base.webServer)) throw new Error("元の設定の webServer が 1 つではない")
if (!base.projects?.length) throw new Error("元の設定に projects がない")

export default defineConfig({
  ...base,
  testDir: join(previewDir, "tests"),
  outputDir: join(previewDir, "test-results"),
  tsconfig: join(previewDir, "tsconfig.json"),
  use: { ...base.use, ...(trace ? { trace } : {}) },
  projects: base.projects.map((p) => ({ ...p, use: { ...p.use, ...(trace ? { trace } : {}) } })),
  webServer: { ...base.webServer, cwd: previewDir },
  // report.json の config.metadata に、実際に使った値を残す
  metadata: {
    ...base.metadata,
    diag: {
      task: "task_8e6d618e85b2",
      candidate: "09aac784ab4cb730ae498ad5e07e4f557ec480bb",
      control: process.env.DIAG_CONTROL ?? null,
      condition: process.env.DIAG_CONDITION ?? null,
      traceMode: mode,
      traceCli: cli ?? null,
      trace: trace ?? null,
    },
  },
})
