/** Fail closed before packaging a manual Pages publication. */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const repository = "ISSEI51/flow-design"
const version = "v0.1.0"
const requiredJobs = ["plan", "static", "registry-install", "site-browser", "preview-full"]
const shaPattern = /^[0-9a-f]{40}$/

function requireCondition(value, reason) {
  if (!value) throw new Error(reason)
}

export async function verifyPublication({ env, head, manifest, get, readVerdict }) {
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
    const jobs = await get(`/actions/runs/${run.id}/jobs?per_page=100`)
    if (!Array.isArray(jobs.jobs) || jobs.total_count !== jobs.jobs.length || new Set(jobs.jobs.map((job) => job.name)).size !== jobs.jobs.length) continue
    if (!requiredJobs.every((name) => jobs.jobs.some((job) => job.name === name && job.status === "completed" && job.conclusion === "success"))) continue
    const rawJob = jobs.jobs.find((job) => job.name === "preview-full-run1")
    const reviewJob = jobs.jobs.find((job) => job.name === "preview-full-review")
    if (!rawJob || !jobs.jobs.every((job) => job.status === "completed" &&
        (requiredJobs.includes(job.name) || job.name === rawJob.name || job.name === reviewJob.name) &&
        (job.conclusion === "success" || (job.name === rawJob.name && job.conclusion === "failure") ||
          (job.name === reviewJob.name && job.conclusion === "skipped")))) continue
    if (!Number.isInteger(run.run_attempt) || run.run_attempt < 1) continue
    const verdict = await readVerdict(run)
    if (verdict?.verdict !== "pass" || verdict.sha !== approved || verdict.tree !== approvedCommit.tree.sha ||
        verdict.runId !== String(run.id) || verdict.runAttempt !== String(run.run_attempt)) continue
    const raw = run.conclusion === "success" && rawJob.conclusion === "success" && (!reviewJob || reviewJob.conclusion === "skipped") &&
      verdict.decision === "raw-pass" && (!verdict.rawVerdict || verdict.rawVerdict === "pass")
    const evaluated = run.conclusion === "failure" && rawJob.conclusion === "failure" && reviewJob?.conclusion === "success" &&
      verdict.decision === "evaluated-failures" && verdict.rawVerdict === "fail" && Array.isArray(verdict.failedTests) &&
      verdict.failedTests.length > 0 && typeof verdict.reviewer === "string" && Boolean(verdict.reviewer)
    if (raw || evaluated) { qualityRun = run; qualityDecision = verdict.decision; break }
  }
  requireCondition(qualityRun, "No complete main Quality run has a valid raw or reviewed full-verification decision")
  return { approved, version, qualityRunId: qualityRun.id, qualityDecision, cli: manifest.cli }
}

export async function readRunVerdict({ run, approved, get, token }) {
  const listing = await get(`/actions/runs/${run.id}/artifacts?per_page=100`)
  const name = `preview-full-${run.id}-${run.run_attempt}-verdict`
  const matches = (listing.artifacts ?? []).filter((artifact) => artifact.name === name && !artifact.expired &&
    artifact.workflow_run?.id === run.id && artifact.workflow_run?.head_sha === approved)
  requireCondition(matches.length === 1, "Exactly one current-attempt Quality verdict artifact is required")
  const response = await fetch(`https://api.github.com/repos/${repository}/actions/artifacts/${matches[0].id}/zip`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
  })
  requireCondition(response.ok, `Quality verdict artifact download failed: HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  requireCondition(bytes.length > 0 && bytes.length < 1_000_000, "Quality verdict artifact size is invalid")
  const dir = await mkdtemp(join(tmpdir(), "flow-quality-verdict-"))
  try {
    const archive = join(dir, "verdict.zip")
    await writeFile(archive, bytes)
    return JSON.parse(execFileSync("unzip", ["-p", archive, "verdict.json"], { encoding: "utf8", maxBuffer: 1_000_000 }))
  } finally { await rm(dir, { recursive: true, force: true }) }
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
    readVerdict: (run) => readRunVerdict({ run, approved: head, get, token }) })
  console.log(`Publication gate passed: ${result.approved}, ${result.version}, Quality run ${result.qualityRunId}, decision ${result.qualityDecision}, shadcn ${result.cli}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
