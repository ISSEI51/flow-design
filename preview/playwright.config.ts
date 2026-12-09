import { fileURLToPath } from "node:url"
import { defineConfig, devices } from "@playwright/test"

const port = Number(process.env.PREVIEW_TEST_PORT ?? 5174)

// 正式 lane patterns-webkit だけで使う trace の設定。scripts/verify/parallel-lane.sh がこの lane に限って
// PREVIEW_TRACE_PROFILE=webkit-desktop-noscreencast を設定し、CLI の --trace を渡さない。
// - 未設定（ローカル、他の lane と job）: 従来どおり。この設定は trace と screenshot を持たず、呼び出し側の CLI の
//   --trace=retain-on-failure（完全な trace）に従う。
// - webkit-desktop-noscreencast: webkit project（desktop WebKit）だけ、trace の画面フレーム（screencast）を外す。
//   retain-on-failure、操作、DOM のスナップショット、ソース、添付は残し、失敗時の独立した PNG（only-on-failure）を保存する。
//   webkit-mobile と他の project は従来と同じ完全な trace（retain-on-failure）で、PNG の設定は加えない。
// - それ以外の値（空文字を含む）: 設定の読み込みを失敗させる。
// CLI の --trace は project ごとの trace を文字列の mode で置き換えるため、この値と併用しない。
// scripts/quality/parallel-full-ci.mjs が lane の argv と report.json の metadata.previewTraceProfile を照合する。
// 根拠は data-browsing.spec.ts:1412 [webkit] の Ubuntu での限定実験だけである（run 48255405963 は 1 worker で各条件 2 回、
// run 48257265630 は 3 worker の同時 3 反復を各条件 1 回）。画面フレームなしの合格は 28.02–28.59 秒で、30 秒の期限までの
// 余裕は 2 秒未満（1.41–1.98 秒）だった。採用後の全件の実測はしていない。
const traceProfileName = process.env.PREVIEW_TRACE_PROFILE
if (traceProfileName !== undefined && traceProfileName !== "webkit-desktop-noscreencast") {
  throw new Error(`PREVIEW_TRACE_PROFILE は webkit-desktop-noscreencast だけを受け付ける（指定された値：${JSON.stringify(traceProfileName)}）`)
}
const traceProfile = traceProfileName === undefined ? undefined : {
  name: traceProfileName,
  // webkit 以外の project（webkit-mobile を含む）の trace。CLI の --trace=retain-on-failure と同じ完全な trace
  trace: "retain-on-failure" as const,
  webkit: {
    trace: { mode: "retain-on-failure" as const, screenshots: false, snapshots: true, sources: true, attachments: true },
    screenshot: "only-on-failure" as const,
  },
}

export default defineConfig({
  testDir: "tests",
  outputDir: "test-results",
  // registry/ のファイル（"@/..." の別名で読み込み合う）を Node.js の単体の検品で読み込めるよう、
  // すべてのファイルに preview/tsconfig.json の paths を適用する（既定ではファイルごとに最も近い tsconfig を探す）。
  tsconfig: "./tsconfig.json",
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}`, ...(traceProfile ? { trace: traceProfile.trace } : {}) },
  // report.json の config.metadata に、実際に使った trace の設定を残す（未設定のときは何も加えない）
  ...(traceProfile ? { metadata: { previewTraceProfile: traceProfile } } : {}),
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    // WebKit の基本的な互換性の検品。@webkit を付けたテストだけを実行する。
    // Playwright の WebKit であり、実機の iOS Safari による確認ではない。
    { name: "webkit", grep: /@webkit/, use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 900 }, ...traceProfile?.webkit } },
    { name: "webkit-mobile", grep: /@webkit/, use: { ...devices["iPhone 15"] } },
  ],
  webServer: {
    command: "npx vite --config vite.config.ts",
    // キャッシュは手動の preview:dev（node_modules/.vite）と分ける。SSR の検品のキャッシュは tests/ssr-server.ts で分ける。
    env: { PREVIEW_PORT: String(port), PREVIEW_CACHE_DIR: fileURLToPath(new URL("../node_modules/.vite-test", import.meta.url)) },
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    // Vite の標準出力（依存の最適化 "new dependencies optimized"、再読み込み "page reload"、"hmr update"）も記録に残す。
    // 既定（"ignore"）では標準エラー出力だけが残り、検品中の再読み込みや再最適化の有無を後から確かめられない。
    stdout: "pipe",
  },
})
