/** Quality's alternate preview-full judge for a proven release-date-only commit. */
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { verifiedArtifact } from "./github-artifact.mjs"
import { artifactFetchWithoutCredentialForward, githubGet, readMacInventoryAudit, verifyDateOnlyCiCandidate } from "./release-date-integration-fixture.mjs"
import { compareSource } from "./verify-release-date-only.mjs"

const sha = /^[a-f0-9]{40}$/
const positive = (value) => /^[1-9]\d*$/.test(String(value ?? ""))
const fail = (reason) => { throw new Error(reason) }

function checkIdentity(env, head) {
  if (env.GITHUB_REPOSITORY !== "ISSEI51/flow-design" || env.GITHUB_EVENT_NAME !== "push" ||
      env.GITHUB_REF !== "refs/heads/main" || !sha.test(env.GITHUB_SHA ?? "") ||
      !sha.test(env.BASE_SHA ?? "") || head !== env.GITHUB_SHA ||
      !positive(env.GITHUB_RUN_ID) || !positive(env.GITHUB_RUN_ATTEMPT) ||
      Number(env.GITHUB_RUN_ATTEMPT) !== 1 || !env.GITHUB_TOKEN) fail("date-only Quality identity differs")
}

export function checkDateOnlyPreflightContext({ env, head }) {
  checkIdentity(env, head)
  if (env.DATE_CANDIDATE !== "true" || !env.RUNNER_TEMP) fail("date-only preflight was not selected")
}

export function checkDateOnlyJobContext({ env, needs, head }) {
  checkIdentity(env, head)
  if (needs?.plan?.result !== "success" || needs.plan.outputs?.date_only !== "true" ||
      needs.plan.outputs?.base_sha !== env.BASE_SHA || needs.plan.outputs?.full !== "true" ||
      needs?.static?.result !== "success" || needs?.["preview-full-run1"]?.result !== "skipped" ||
      needs?.["preview-full-review"]?.result !== "skipped") fail("date-only Quality jobs differ")
}

export function dateOnlyProof({ result, env }) {
  dateOnlyVerdict({ result, env })
  const { baseline, audit, projection } = result
  return { runId: String(env.GITHUB_RUN_ID), attempt: String(env.GITHUB_RUN_ATTEMPT),
    sha: env.GITHUB_SHA, baseSha: env.BASE_SHA, result: {
      scopedEvidenceReady: true,
      baseline: { sha: baseline.sha, tree: baseline.tree, runId: baseline.runId,
        attempt: baseline.attempt, decision: baseline.decision,
        rawArtifact: baseline.rawArtifact, verdictArtifact: baseline.verdictArtifact },
      audit: { runId: audit.runId, attempt: audit.attempt,
        inventorySha256: audit.inventorySha256, files: audit.files,
        authentication: "unverified-commit-message" },
      projection: { dateOnlyProjectionVerified: true, baseSha: projection.baseSha,
        baseTree: projection.baseTree, finalSha: projection.finalSha,
        finalTree: projection.finalTree, date: projection.date,
        artifacts: projection.artifacts, http: projection.http },
    } }
}

export function checkDateOnlyProof({ proof, env, source, releaseDate, audit }) {
  if (proof?.runId !== String(env.GITHUB_RUN_ID) || proof?.attempt !== String(env.GITHUB_RUN_ATTEMPT) ||
      proof?.sha !== env.GITHUB_SHA || proof?.baseSha !== env.BASE_SHA ||
      proof.result?.projection?.baseTree !== source.baseTree ||
      proof.result?.projection?.finalTree !== source.finalTree ||
      proof.result?.projection?.date?.before !== source.before ||
      proof.result?.projection?.date?.after !== source.after ||
      source.after !== releaseDate ||
      (audit && (proof.result?.audit?.inventorySha256 !== audit.inventorySha256 ||
        proof.result?.audit?.files !== audit.files || proof.result?.audit?.runId !== audit.runId ||
        proof.result?.audit?.attempt !== audit.attempt))) fail("date-only preflight artifact differs from the current checkout")
  return dateOnlyVerdict({ result: proof.result, env })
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
  const mode = process.argv[2]
  if (!["preflight", "judge"].includes(mode) || !process.argv[3]) fail("usage: date-only-ci.mjs <preflight|judge> <output directory>")
  const output = resolve(process.argv[3])
  await mkdir(output, { recursive: true })
  const env = process.env
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
    const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim()
    if (dirty) fail("date-only judge checkout is dirty")
    if (mode === "preflight") {
      checkDateOnlyPreflightContext({ env, head })
      const result = await verifyDateOnlyCiCandidate({ repo: process.cwd(), baseSha: env.BASE_SHA,
        finalSha: head, stage: resolve(tmpdir(), `date-only-pair-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}-${randomUUID()}`),
        token: env.GITHUB_TOKEN })
      const proof = dateOnlyProof({ result, env })
      await writeFile(resolve(output, "proof.json"), JSON.stringify(proof, null, 2) + "\n")
      console.log(`Date-only preflight proved final ${head} from Linux base ${proof.result.baseline.sha}`)
      return
    }
    checkDateOnlyJobContext({ env, needs: JSON.parse(env.NEEDS_JSON ?? "null"), head })
    const artifact = await verifiedArtifact({ repository: "ISSEI51/flow-design", token: env.GITHUB_TOKEN,
      get: githubGet(env.GITHUB_TOKEN),
      fetchImpl: (url, options) => artifactFetchWithoutCredentialForward(fetch, url, options),
      runId: Number(env.GITHUB_RUN_ID), attempt: Number(env.GITHUB_RUN_ATTEMPT),
      sha: head, suffix: "date-proof", file: "proof.json" })
    const source = compareSource(process.cwd(), env.BASE_SHA, head)
    const audit = readMacInventoryAudit({ repo: process.cwd(), source, baseSha: env.BASE_SHA })
    const releaseDate = JSON.parse(await readFile("registry/releases/manifest.json", "utf8")).versions?.["v0.1.0"]?.release?.date
    const verdict = checkDateOnlyProof({ proof: JSON.parse(artifact.content), env, source, releaseDate, audit })
    verdict.proofArtifact = { id: artifact.id, digest: artifact.digest }
    await writeFile(resolve(output, "verdict.json"), JSON.stringify(verdict, null, 2) + "\n")
    console.log(`Date-only Quality verdict: pass; final ${verdict.sha}; base ${verdict.base.sha}; Linux ${verdict.base.runId}/${verdict.base.attempt}`)
  } catch (error) {
    if (mode === "preflight") throw error
    await writeFile(resolve(output, "verdict.json"), JSON.stringify({ verdict: "fail", decision: "date-only-inherited",
      sha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT,
      reasons: [String(error.message)] }, null, 2) + "\n")
    throw error
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
