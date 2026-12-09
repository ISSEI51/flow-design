// 一時的な診断（task_a7f9c7da846a、非出荷。main に入れない。正式な設定ではない）。
// task_bca0184ce868（c5ef65a）の playwright.diag.config.ts と同じ内容で、記録の task の名前だけが違う。
// preview/playwright.config.ts をそのまま読み込み、trace と失敗時のスクリーンショットの設定だけを上書きする。
// - DIAG_TRACE_SCREENCAST=on  … 既定の完全な trace（retain-on-failure。画面のフレーム、DOM のスナップショット、操作、ソース）
// - DIAG_TRACE_SCREENCAST=off … 画面のフレーム（screencast）だけを外す。DOM のスナップショット、操作、ソース、添付は残す
// どちらの条件も、失敗時の独立したスクリーンショット（screenshot: only-on-failure）を加える。2 つの条件の差は screencast だけである。
// test、期限（既定の 30 s）、期待値、retries（既定の 0）、projects、webServer は元の設定のまま。
// CLI の --trace を渡すと、この上書きが文字列の mode に置き換わる。この設定では --trace を渡さない。
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig } from "@playwright/test"
import base from "../../../preview/playwright.config"

const screencast = process.env.DIAG_TRACE_SCREENCAST
if (screencast !== "on" && screencast !== "off") {
  throw new Error(`DIAG_TRACE_SCREENCAST は on か off で指定する（指定された値：${screencast ?? "未指定"}）`)
}
// 元の設定の相対パス（testDir、tsconfig、webServer の作業ディレクトリ）は、元の設定の場所（preview/）を基準にする
const previewDir = fileURLToPath(new URL("../../../preview/", import.meta.url))
const trace = { mode: "retain-on-failure" as const, screenshots: screencast === "on", snapshots: true, sources: true, attachments: true }
const screenshot = "only-on-failure" as const
if (!base.webServer || Array.isArray(base.webServer)) throw new Error("元の設定の webServer が 1 つではない")

export default defineConfig({
  ...base,
  testDir: join(previewDir, "tests"),
  outputDir: join(previewDir, "test-results"),
  tsconfig: join(previewDir, "tsconfig.json"),
  use: { ...base.use, trace, screenshot },
  webServer: { ...base.webServer, cwd: previewDir },
  // report.json の config.metadata に、実際に使った値を残す
  metadata: { ...base.metadata, diag: { task: "task_a7f9c7da846a", screencast, trace, screenshot } },
})
