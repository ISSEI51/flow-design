import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { checkDateOnlyJobContext, checkDateOnlyPreflightContext, checkDateOnlyProof, dateOnlyProof, dateOnlyVerdict } from "./date-only-ci.mjs"

const sha = "a".repeat(40)
const base = "b".repeat(40)
const tree = "c".repeat(40)
const baseTree = "d".repeat(40)
const env = { GITHUB_REPOSITORY: "ISSEI51/flow-design", GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: sha, BASE_SHA: base, GITHUB_RUN_ID: "87", GITHUB_RUN_ATTEMPT: "1", GITHUB_TOKEN: "fixture" }
const needs = { plan: { result: "success", outputs: { date_only: "true", base_sha: base, full: "true" } },
  static: { result: "success" }, "preview-full-run1": { result: "skipped" }, "preview-full-review": { result: "skipped" } }
const result = { scopedEvidenceReady: true,
  baseline: { sha: base, tree: baseTree, runId: 5, attempt: 1, decision: "raw-pass",
    rawArtifact: { id: 10, digest: `sha256:${"1".repeat(64)}` }, verdictArtifact: { id: 11, digest: `sha256:${"2".repeat(64)}` } },
  audit: { runId: 5, attempt: 1, inventorySha256: "3".repeat(64), files: 20 },
  projection: { dateOnlyProjectionVerified: true, baseSha: base, baseTree, finalSha: sha, finalTree: tree,
    date: { before: "2026-12-06", after: "2026-12-07" },
    artifacts: { files: 820, immutableJson: 113, immutableTarballs: 1,
      changed: ["r/changelog.json", "ja/changelog/index.html", "en/changelog/index.html"] },
    http: { base: { version: "v0.1.0" }, final: { version: "v0.1.0" } } } }

test("date-only judge accepts only the current main attempt with skipped raw/review jobs", () => {
  checkDateOnlyJobContext({ env, needs, head: sha })
  for (const changed of [
    { env: { GITHUB_RUN_ATTEMPT: "2" } },
    { env: { GITHUB_EVENT_NAME: "pull_request" } },
    { env: { BASE_SHA: "f".repeat(40) } },
    { needs: { ...needs, "preview-full-run1": { result: "success" } } },
    { needs: { ...needs, static: { result: "failure" } } },
  ]) assert.throws(() => checkDateOnlyJobContext({ env: { ...env, ...changed.env }, needs: changed.needs ?? needs, head: sha }))
})

test("preflight can select the first attempt only; a failed preflight cannot emit the skip output", () => {
  const preflight = { ...env, DATE_CANDIDATE: "true", RUNNER_TEMP: "/tmp" }
  checkDateOnlyPreflightContext({ env: preflight, head: sha })
  for (const changed of [{ DATE_CANDIDATE: "false" }, { GITHUB_RUN_ATTEMPT: "2" }, { RUNNER_TEMP: "" }]) {
    assert.throws(() => checkDateOnlyPreflightContext({ env: { ...preflight, ...changed }, head: sha }))
  }
})

test("date-only verdict binds final SHA/tree and authenticated baseline without a Mac pass claim", () => {
  const verdict = dateOnlyVerdict({ result, env })
  assert.equal(verdict.decision, "date-only-inherited")
  assert.equal(verdict.rawVerdict, null)
  assert.equal(verdict.macInventoryAudit.authentication, "unverified-commit-message")
  for (const wrong of [
    { ...result, scopedEvidenceReady: false },
    { ...result, baseline: { ...result.baseline, tree: "f".repeat(40) } },
    { ...result, projection: { ...result.projection, finalSha: "f".repeat(40) } },
    { ...result, audit: { ...result.audit, attempt: 2 } },
  ]) assert.throws(() => dateOnlyVerdict({ result: wrong, env }))
})

test("same-run proof artifact is bound to checkout, source date and immutable build result", () => {
  const proof = dateOnlyProof({ result, env })
  const source = { baseTree, finalTree: tree, before: "2026-12-06", after: "2026-12-07" }
  assert.equal(checkDateOnlyProof({ proof, env, source, releaseDate: "2026-12-07" }).decision, "date-only-inherited")
  for (const wrong of [
    { ...proof, attempt: "2" },
    { ...proof, sha: "e".repeat(40) },
    { ...proof, result: { ...proof.result, projection: { ...proof.result.projection, finalTree: "e".repeat(40) } } },
  ]) assert.throws(() => checkDateOnlyProof({ proof: wrong, env, source, releaseDate: "2026-12-07" }))
  assert.throws(() => checkDateOnlyProof({ proof, env, source, releaseDate: "2026-12-08" }))
})

test("Quality skips raw only after preflight and proof upload both succeed", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/quality.yml", import.meta.url), "utf8")
  assert.match(workflow, /date_only: \$\{\{ steps\.date_ready\.outputs\.date_only \}\}/)
  assert.match(workflow, /id: date_proof[\s\S]*?continue-on-error: true/)
  assert.match(workflow, /id: date_node[\s\S]*?continue-on-error: true\s+timeout-minutes: 5/)
  assert.match(workflow, /id: date_install[\s\S]*?continue-on-error: true\s+timeout-minutes: 12\s+run: timeout -s TERM -k 15s 10m npm ci --ignore-scripts/)
  assert.match(workflow, /id: date_proof[\s\S]*?timeout-minutes: 32[\s\S]*?run: timeout -s TERM -k 30s 30m node scripts\/quality\/date-only-ci\.mjs preflight/)
  assert.match(workflow, /id: date_proof\s+if: steps\.date_install\.outcome == 'success'/)
  assert.match(workflow, /id: date_upload[\s\S]*?continue-on-error: true/)
  assert.match(workflow, /id: date_ready\s+if: steps\.date_proof\.outcome == 'success' && steps\.date_upload\.outcome == 'success'/)
  assert.match(workflow, /preview-full-run1:[\s\S]*?needs\.plan\.outputs\.date_only != 'true'/)
})

test("a timed-out candidate command follows the failure outcome and cannot activate raw skip", () => {
  const timedOut = spawnSync(process.execPath, ["-e", "setTimeout(() => {}, 1000)"], { timeout: 20 })
  assert.equal(timedOut.error?.code, "ETIMEDOUT")
  const workflow = readFileSync(new URL("../../.github/workflows/quality.yml", import.meta.url), "utf8")
  assert.match(workflow, /id: date_install\s+if: steps\.date_node\.outcome == 'success'/)
  assert.match(workflow, /id: date_proof\s+if: steps\.date_install\.outcome == 'success'/)
  assert.match(workflow, /id: date_ready\s+if: steps\.date_proof\.outcome == 'success' && steps\.date_upload\.outcome == 'success'/)
  assert.match(workflow, /preview-full-run1:[\s\S]*?needs\.plan\.outputs\.date_only != 'true'/)
})

test("import with a matching argv cannot write a date-only verdict, direct CLI still runs", () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-date-only-entry-"))
  const script = new URL("./date-only-ci.mjs", import.meta.url).pathname
  try {
    writeFileSync(join(dir, "verdict.json"), "sentinel")
    const imported = spawnSync(process.execPath, ["--input-type=module", "-e",
      `process.argv[1] = ${JSON.stringify(script)}; await import(${JSON.stringify(script)})`, script, "judge", dir], { encoding: "utf8" })
    assert.equal(imported.status, 0, imported.stderr)
    assert.equal(readFileSync(join(dir, "verdict.json"), "utf8"), "sentinel")
    const direct = spawnSync(process.execPath, [script, "judge", dir], { encoding: "utf8", env: { ...process.env,
      GITHUB_REPOSITORY: "", GITHUB_EVENT_NAME: "" } })
    assert.equal(direct.status, 1)
    assert.equal(JSON.parse(readFileSync(join(dir, "verdict.json"), "utf8")).verdict, "fail")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
