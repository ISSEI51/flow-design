// 全件の検品の判定。full-pair.sh（ローカル）と full-run-ci.sh（CI の 1 回分）が full-common.sh の finish_verdict から呼び、
// CI の最後の job（scripts/quality/preview-full-ci.mjs）も同じ条件（verdictReasons）で 1 回分の記録を判定する。
//
// 使い方: node scripts/verify/verdict.mjs <出力先> <期待する行数>
//   <出力先>/summary.jsonl と <出力先>/runs.jsonl を読み、<出力先>/verdict.json を書いて、標準出力にも同じ 1 行を出す。
//   fail の場合は終了コード 1。
//
// 判定: summary.jsonl の行数が <期待する行数> と同じで、すべての行が exit 0 で、counts に failed、flaky、interrupted、didNotRun がなく、
//       Playwright の段階は passed が 1 件以上、pageErrors の unexplained と consoleProduct が 0、vite（HMR の更新、再読み込み、
//       依存の再最適化）と anomalies がすべて 0、各回の終了で same-head=yes かつ dirty=0 であること。
import fs from "node:fs"
import { fileURLToPath } from "node:url"

/** summary.jsonl の行と runs.jsonl の行から、不合格の理由を返す（空なら合格） */
export function verdictReasons(lines, runs, expected) {
  const reasons = []
  if (lines.length !== expected) reasons.push(`steps: ${lines.length} (expected ${expected})`)
  for (const l of lines) {
    const d = l.detail ?? {}
    const c = d.counts ?? {}
    const where = `run ${l.run} ${l.step}`
    if (l.exit !== 0) reasons.push(`${where}: exit ${l.exit}`)
    for (const k of ["failed", "flaky", "interrupted", "didNotRun"]) if (c[k]) reasons.push(`${where}: ${k} ${c[k]}`)
    // Playwright の段階は、集計の行があり、成功が 1 件以上あること
    if (l.step.startsWith("test:") && l.step !== "test:tokens" && !(c.passed > 0)) reasons.push(`${where}: no passed tests in the summary`)
    // 検品中の HMR の更新、再読み込み、依存の再最適化（作業ツリーの変更や、キャッシュの共有の兆候）
    for (const [k, v] of Object.entries(d.vite ?? {})) if (v) reasons.push(`${where}: vite ${k} ${v}`)
    if (d.pageErrors?.unexplained) reasons.push(`${where}: unexplained page errors ${d.pageErrors.unexplained}`)
    if (d.pageErrors?.consoleProduct) reasons.push(`${where}: product console errors ${d.pageErrors.consoleProduct}`)
    for (const [k, v] of Object.entries(d.anomalies ?? {})) if (v) reasons.push(`${where}: ${k} ${v}`)
  }
  for (const r of runs) {
    if (!r.sameHead) reasons.push(`run ${r.run}: HEAD changed during the run`)
    if (r.dirty) reasons.push(`run ${r.run}: working tree changed (${r.dirty} entries)`)
  }
  return reasons
}

/** JSON Lines のファイルを読む（空のファイルや読めない行は例外になる） */
export function readJsonl(file) {
  return fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l))
}

// 直接実行の判定は実体のパスで比べる（/tmp が /private/tmp への symlink である macOS で、pwd の論理パスから呼ばれても判定する）
if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const out = process.argv[2]
  const expected = Number(process.argv[3])
  const lines = readJsonl(out + "/summary.jsonl")
  const runs = readJsonl(out + "/runs.jsonl")
  const reasons = verdictReasons(lines, runs, expected)
  const verdict = { verdict: reasons.length ? "fail" : "pass", reasons }
  fs.writeFileSync(out + "/verdict.json", JSON.stringify(verdict) + "\n")
  process.stdout.write(JSON.stringify(verdict) + "\n")
  process.exit(reasons.length ? 1 : 0)
}
