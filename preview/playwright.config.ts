import { fileURLToPath } from "node:url"
import { defineConfig, devices } from "@playwright/test"

const port = Number(process.env.PREVIEW_TEST_PORT ?? 5174)

// lane patterns-chromium-desktop、patterns-webkit、pages-webkit-1〜-3 だけで使う trace の設定。全件の matrix（preview-full-lane）と
// 変更範囲限定の matrix（preview-scoped-lane）は同じ parallel-lane.sh を使うため、同じ名前の lane では同じ値になる。
// scripts/verify/parallel-lane.sh がこの 3 lane に限って PREVIEW_TRACE_PROFILE を設定し、CLI の --trace を渡さない。
// 値は lane ごとに 1 つで、値ごとに対象の project が 1 つだけ決まる。
// - 未設定（ローカル、他の lane と job）: 従来どおり。この設定は trace と screenshot を持たず、呼び出し側の CLI の
//   --trace=retain-on-failure（完全な trace）に従う。
// - webkit-desktop-noscreencast（patterns-webkit、pages-webkit-1〜-3）: webkit project（desktop WebKit）だけ、
//   trace の画面フレーム（screencast）を外す。
// - chromium-desktop-noscreencast（patterns-chromium-desktop）: desktop project（desktop Chromium）だけ、
//   trace の画面フレーム（screencast）を外す。
// 対象の project では retain-on-failure、操作、DOM のスナップショット、ソース、添付を残し、失敗時の独立した PNG
// （only-on-failure）を保存する。対象以外の project（webkit-mobile を含む）は従来と同じ完全な trace（retain-on-failure）で、
// PNG の設定は加えない。
// - それ以外の値（空文字を含む）: 設定の読み込みを失敗させる。
// CLI の --trace は project ごとの trace を文字列の mode で置き換えるため、この値と併用しない。
// scripts/quality/parallel-full-ci.mjs が lane の argv と report.json の metadata.previewTraceProfile を照合する。
// 根拠は限定実験だけである。fce0cc5 の時点の data-browsing.spec.ts:1412 [webkit]（幅ごとに分割する前の 1 test。
// run 48255405963、48257265630）、Ubuntu の 3 worker で同じ test を同時 3 反復した run 48279724570 の
// fce0cc5 の時点の data-browsing.spec.ts:1412 [desktop]（幅ごとに分割する前の 1 test）、
// pages-administration-screenshots.spec.ts:37 [webkit]、pages-authentication-layout.spec.ts:53 [webkit]（各条件 1 回）。
// 30 秒の期限までの残りは、完全な trace で 2.7–4.4 秒、画面フレームなしで 6.2–12.2 秒だった。採用後の全件の実測はしていない。
const traceProfileProjects = new Map([
  ["webkit-desktop-noscreencast", "webkit"],
  ["chromium-desktop-noscreencast", "desktop"],
] as const)
const traceProfileName = process.env.PREVIEW_TRACE_PROFILE
const traceProfileProject = traceProfileName === undefined ? undefined
  : traceProfileProjects.get(traceProfileName as "webkit-desktop-noscreencast" | "chromium-desktop-noscreencast")
if (traceProfileName !== undefined && traceProfileProject === undefined) {
  throw new Error(`PREVIEW_TRACE_PROFILE は ${[...traceProfileProjects.keys()].join(" または ")} だけを受け付ける（指定された値：${JSON.stringify(traceProfileName)}）`)
}
// 対象の project の use に加える設定
const profiledUse = {
  trace: { mode: "retain-on-failure" as const, screenshots: false, snapshots: true, sources: true, attachments: true },
  screenshot: "only-on-failure" as const,
}
const traceProfile = traceProfileProject === undefined ? undefined : {
  name: traceProfileName,
  // 対象以外の project（webkit-mobile を含む）の trace。CLI の --trace=retain-on-failure と同じ完全な trace
  trace: "retain-on-failure" as const,
  [traceProfileProject]: profiledUse,
}
const traceUse = (project: "desktop" | "webkit") => traceProfileProject === project ? profiledUse : {}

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
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 }, ...traceUse("desktop") } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    // WebKit の基本的な互換性の検品。@webkit を付けたテストだけを実行する。
    // Playwright の WebKit であり、実機の iOS Safari による確認ではない。
    { name: "webkit", grep: /@webkit/, use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 900 }, ...traceUse("webkit") } },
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
