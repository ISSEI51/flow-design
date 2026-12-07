/** Fail closed before packaging a manual Pages publication. */
import { readFile } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { verifiedArtifact } from "./github-artifact.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const repository = "ISSEI51/flow-design"
const version = "v0.1.0"
const requiredJobs = ["plan", "static", "registry-install", "site-browser", "preview-full"]
const allJobs = [...requiredJobs, "preview-full-run1", "preview-full-review", "preview-scoped"]
const shaPattern = /^[0-9a-f]{40}$/
const digestPattern = /^sha256:[0-9a-f]{64}$/

function requireCondition(value, reason) {
  if (!value) throw new Error(reason)
}

export function validDateOnlyDecision(verdict, { approved, tree, date }) {
  const base = verdict?.base
  const projection = verdict?.projection
  return verdict?.decision === "date-only-inherited" && verdict.verdict === "pass" &&
    Array.isArray(verdict.reasons) && verdict.reasons.length === 0 && verdict.rawVerdict === null &&
    shaPattern.test(base?.sha ?? "") && shaPattern.test(base?.tree ?? "") && base.sha !== approved &&
    Number.isSafeInteger(base?.runId) && base.runId > 0 &&
    Number.isSafeInteger(base?.attempt) && base.attempt > 0 &&
    ["raw-pass", "evaluated-failures"].includes(base?.decision) &&
    Number.isSafeInteger(base?.rawArtifact?.id) && base.rawArtifact.id > 0 &&
    digestPattern.test(base?.rawArtifact?.digest ?? "") &&
    Number.isSafeInteger(base?.verdictArtifact?.id) && base.verdictArtifact.id > 0 &&
    digestPattern.test(base?.verdictArtifact?.digest ?? "") &&
    projection?.dateOnlyProjectionVerified === true &&
    projection.baseSha === base.sha && projection.baseTree === base.tree &&
    projection.finalSha === approved && projection.finalTree === tree &&
    projection.date?.after === date && projection.date?.before !== date &&
    projection.artifacts?.immutableJson === 113 && projection.artifacts?.immutableTarballs === 1 &&
    Array.isArray(projection.artifacts?.changed) &&
    JSON.stringify([...projection.artifacts.changed].sort()) === JSON.stringify(["r/changelog.json", "ja/changelog/index.html", "en/changelog/index.html"].sort()) &&
    projection.http?.base?.version === version && projection.http?.final?.version === version
}

export async function verifyPublication({ env, head, manifest, get, readVerdict, readDateProof }) {
  const approved = env.APPROVED_SHA
  requireCondition(env.GITHUB_EVENT_NAME === "workflow_dispatch", "Pages requires a manual dispatch")
  requireCondition(env.GITHUB_REPOSITORY === repository, `Pages requires ${repository}`)
  requireCondition(env.GITHUB_REF === "refs/heads/main", "Pages requires the main branch ref")
  requireCondition(shaPattern.test(approved ?? ""), "A full approved commit SHA is required")
  requireCondition(env.GITHUB_SHA === approved && head === approved, "Dispatch, checkout, and approved commit differ")
  requireCondition(manifest.latest === version, `Registry latest must be ${version}`)
  requireCondition(manifest.versions?.[version]?.status === "released", `${version} must be released in the manifest`)
  requireCondition(/^\d+\.\d+\.\d+$/.test(manifest.cli ?? ""), "A verified shadcn CLI version is required")

  const main = await get(`/git/ref/heads/main`)
  requireCondition(main.ref === "refs/heads/main" && main.object?.sha === approved, "Remote main differs from approved commit")
  const approvedCommit = await get(`/git/commits/${approved}`)
  requireCondition(shaPattern.test(approvedCommit.tree?.sha ?? ""), "Approved commit tree is missing")
  const release = await get(`/releases/tags/${version}`)
  requireCondition(release.tag_name === version && release.draft === false && release.prerelease === false && Boolean(release.published_at), `${version} GitHub Release must be published`)

  const ref = await get(`/git/ref/tags/${version}`)
  requireCondition(ref.ref === `refs/tags/${version}`, `${version} tag ref is missing`)
  let object = ref.object
  for (let depth = 0; object?.type === "tag" && depth < 5; depth++) object = (await get(`/git/tags/${object.sha}`)).object
  requireCondition(object?.type === "commit" && object.sha === approved, `${version} tag does not resolve to approved commit`)

  const runs = await get(`/actions/workflows/quality.yml/runs?head_sha=${approved}&event=push&status=completed&per_page=100`)
  const completed = (runs.workflow_runs ?? []).filter((run) => run.head_sha === approved && run.head_branch === "main" && run.event === "push" && run.status === "completed" && ["success", "failure"].includes(run.conclusion))
  let qualityRun = null
  let qualityDecision = null
  for (const run of completed) {
    if (!Number.isInteger(run.run_attempt) || run.run_attempt < 1) continue
    const jobs = await get(`/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`)
    if (!Array.isArray(jobs.jobs) || jobs.total_count !== allJobs.length || jobs.jobs.length !== allJobs.length ||
        new Set(jobs.jobs.map((job) => job.name)).size !== allJobs.length ||
        new Set(jobs.jobs.map((job) => job.id)).size !== allJobs.length ||
        !jobs.jobs.every((job) => allJobs.includes(job.name) && Number.isSafeInteger(job.id) && job.id > 0 &&
          job.run_id === run.id && job.head_sha === approved && job.status === "completed")) continue
    if (!requiredJobs.every((name) => jobs.jobs.some((job) => job.name === name && job.status === "completed" && job.conclusion === "success"))) continue
    const rawJob = jobs.jobs.find((job) => job.name === "preview-full-run1")
    const reviewJob = jobs.jobs.find((job) => job.name === "preview-full-review")
    const scopedJob = jobs.jobs.find((job) => job.name === "preview-scoped")
    if (!rawJob || !reviewJob || scopedJob?.conclusion !== "skipped" ||
        !["success", "failure", "skipped"].includes(rawJob.conclusion) || !["success", "skipped"].includes(reviewJob.conclusion)) continue
    const verdict = await readVerdict(run)
    if (verdict?.verdict !== "pass" || verdict.sha !== approved || verdict.tree !== approvedCommit.tree.sha ||
        verdict.runId !== String(run.id) || verdict.runAttempt !== String(run.run_attempt)) continue
    const raw = run.conclusion === "success" && rawJob.conclusion === "success" && reviewJob.conclusion === "skipped" &&
      verdict.decision === "raw-pass" && (!verdict.rawVerdict || verdict.rawVerdict === "pass")
    const evaluated = run.conclusion === "failure" && rawJob.conclusion === "failure" && reviewJob?.conclusion === "success" &&
      verdict.decision === "evaluated-failures" && verdict.rawVerdict === "fail" && Array.isArray(verdict.failedTests) &&
      verdict.failedTests.length > 0 && typeof verdict.reviewer === "string" && Boolean(verdict.reviewer)
    let dateOnly = run.conclusion === "success" && rawJob.conclusion === "skipped" && reviewJob.conclusion === "skipped" &&
      validDateOnlyDecision(verdict, { approved, tree: approvedCommit.tree.sha, date: manifest.versions[version].release?.date })
    if (dateOnly) {
      requireCondition(typeof readDateProof === "function", "Date-only proof reader is required")
      const { proof, artifact } = await readDateProof(run)
      dateOnly = Number.isSafeInteger(verdict.proofArtifact?.id) && verdict.proofArtifact.id === artifact.id &&
        verdict.proofArtifact.digest === artifact.digest &&
        proof?.runId === String(run.id) && proof.attempt === String(run.run_attempt) && proof.sha === approved &&
        proof.baseSha === verdict.base.sha &&
        JSON.stringify(proof.result?.baseline) === JSON.stringify(verdict.base) &&
        proof.result?.projection?.dateOnlyProjectionVerified === true &&
        JSON.stringify(proof.result.projection) === JSON.stringify(verdict.projection)
    }
    if (raw || evaluated || dateOnly) { qualityRun = run; qualityDecision = verdict.decision; break }
  }
  requireCondition(qualityRun, "No complete main Quality run has a valid raw, reviewed, or date-only inherited decision")
  return { approved, version, qualityRunId: qualityRun.id, qualityDecision, cli: manifest.cli }
}

export async function readRunVerdict({ run, approved, get, token }) {
  const artifact = await verifiedArtifact({ repository, token, get, runId: run.id,
    attempt: run.run_attempt, sha: approved, suffix: "verdict", file: "verdict.json" })
  return JSON.parse(artifact.content)
}

export async function readRunDateProof({ run, approved, get, token }) {
  const artifact = await verifiedArtifact({ repository, token, get, runId: run.id,
    attempt: run.run_attempt, sha: approved, suffix: "date-proof", file: "proof.json" })
  return { proof: JSON.parse(artifact.content), artifact: { id: artifact.id, digest: artifact.digest } }
}

async function run() {
  const token = process.env.GITHUB_TOKEN
  requireCondition(token, "GITHUB_TOKEN is required")
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim()
  const manifest = JSON.parse(await readFile(resolve(root, "registry/releases/manifest.json"), "utf8"))
  const get = async (path) => {
    const response = await fetch(`https://api.github.com/repos/${repository}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    })
    if (!response.ok) throw new Error(`GitHub API ${path} returned HTTP ${response.status}`)
    return response.json()
  }
  const result = await verifyPublication({ env: process.env, head, manifest, get,
    readVerdict: (run) => readRunVerdict({ run, approved: head, get, token }),
    readDateProof: (run) => readRunDateProof({ run, approved: head, get, token }) })
  console.log(`Publication gate passed: ${result.approved}, ${result.version}, Quality run ${result.qualityRunId}, decision ${result.qualityDecision}, shadcn ${result.cli}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
