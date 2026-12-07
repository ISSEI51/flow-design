/** Quality's alternate preview-full judge for a proven release-date-only commit. */
import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { verifyDateOnlyCiCandidate } from "./release-date-integration-fixture.mjs"

const sha = /^[a-f0-9]{40}$/
const positive = (value) => /^[1-9]\d*$/.test(String(value ?? ""))
const fail = (reason) => { throw new Error(reason) }

export function checkDateOnlyJobContext({ env, needs, head }) {
  if (env.GITHUB_REPOSITORY !== "ISSEI51/flow-design" || env.GITHUB_EVENT_NAME !== "push" ||
      env.GITHUB_REF !== "refs/heads/main" || !sha.test(env.GITHUB_SHA ?? "") ||
      !sha.test(env.BASE_SHA ?? "") || head !== env.GITHUB_SHA ||
      !positive(env.GITHUB_RUN_ID) || !positive(env.GITHUB_RUN_ATTEMPT) ||
      Number(env.GITHUB_RUN_ATTEMPT) !== 1 || !env.GITHUB_TOKEN) fail("date-only Quality identity differs")
  if (needs?.plan?.result !== "success" || needs.plan.outputs?.date_only !== "true" ||
      needs.plan.outputs?.base_sha !== env.BASE_SHA || needs.plan.outputs?.full !== "true" ||
      needs?.static?.result !== "success" || needs?.["preview-full-run1"]?.result !== "skipped" ||
      needs?.["preview-full-review"]?.result !== "skipped") fail("date-only Quality jobs differ")
}

export function dateOnlyVerdict({ result, env }) {
  const { baseline, audit, projection } = result
  if (result.scopedEvidenceReady !== true || projection?.dateOnlyProjectionVerified !== true ||
      baseline?.sha !== env.BASE_SHA || projection.baseSha !== env.BASE_SHA ||
      projection.finalSha !== env.GITHUB_SHA || baseline.tree !== projection.baseTree ||
      audit.runId !== baseline.runId || audit.attempt !== baseline.attempt) fail("date-only evidence is incomplete")
  return { verdict: "pass", reasons: [], decision: "date-only-inherited", rawVerdict: null,
    runId: String(env.GITHUB_RUN_ID), runAttempt: String(env.GITHUB_RUN_ATTEMPT),
    sha: env.GITHUB_SHA, tree: projection.finalTree,
    base: { sha: baseline.sha, tree: baseline.tree, runId: baseline.runId,
      attempt: baseline.attempt, decision: baseline.decision,
      rawArtifact: baseline.rawArtifact, verdictArtifact: baseline.verdictArtifact },
    projection: { dateOnlyProjectionVerified: true, baseSha: projection.baseSha,
      baseTree: projection.baseTree, finalSha: projection.finalSha,
      finalTree: projection.finalTree, date: projection.date,
      artifacts: projection.artifacts, http: projection.http },
    macInventoryAudit: { sha256: audit.inventorySha256, files: audit.files,
      authentication: "unverified-commit-message" },
    verification: "baseline Linux seven stages authenticated; final SHA paired date-only builds; final static/site/registry jobs required separately" }
}

async function main() {
  const output = resolve(process.argv[2] ?? "")
  if (!process.argv[2]) fail("usage: date-only-ci.mjs <existing verdict directory>")
  await mkdir(output, { recursive: true })
  const env = process.env
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
    const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim()
    if (dirty) fail("date-only judge checkout is dirty")
    checkDateOnlyJobContext({ env, needs: JSON.parse(env.NEEDS_JSON ?? "null"), head })
    const result = await verifyDateOnlyCiCandidate({ repo: process.cwd(), baseSha: env.BASE_SHA,
      finalSha: head, stage: resolve(env.RUNNER_TEMP, `date-only-pair-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`),
      token: env.GITHUB_TOKEN })
    const verdict = dateOnlyVerdict({ result, env })
    await writeFile(resolve(output, "verdict.json"), JSON.stringify(verdict, null, 2) + "\n")
    console.log(`Date-only Quality verdict: pass; final ${verdict.sha}; base ${verdict.base.sha}; Linux ${verdict.base.runId}/${verdict.base.attempt}`)
  } catch (error) {
    await writeFile(resolve(output, "verdict.json"), JSON.stringify({ verdict: "fail", decision: "date-only-inherited",
      sha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT,
      reasons: [String(error.message)] }, null, 2) + "\n")
    throw error
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
