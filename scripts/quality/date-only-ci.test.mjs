import assert from "node:assert/strict"
import test from "node:test"
import { checkDateOnlyJobContext, dateOnlyVerdict } from "./date-only-ci.mjs"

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
