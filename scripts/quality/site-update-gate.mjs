/** Fail closed before a website-only Pages build or deployment. */
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
export const repository = "ISSEI51/flow-design"
export const releaseVersion = "v0.1.0"
export const releaseCommit = "48d9cdaaa0dd567de38aa4855a76e673c882f67d"
export const releaseId = 473146679
export const publishedPages = Object.freeze({
  deploymentId: 8378975166,
  sha: "a9840ca6cff4664fdc66c4ebcb2f57eaaffca176",
  previewTree: "a2fa693fcc0c78728cfc1bb0b32c1cfb5930b78a",
  runId: 48065642288,
  attempt: 1,
  artifactId: 16169587069,
  artifactDigest: "sha256:43d2535f38112c0db99d431c4bb3135c28a931e80efe56259a91dbf3565ace2e",
})
const sha = /^[a-f0-9]{40}$/
const allowedScriptDifferences = new Set(["quality:plan:test", "test:components", "test:ssr", "test:patterns", "test:pages"])
const requiredJobs = ["plan", "static", "site-browser"]
export const buildInputPaths = Object.freeze([
  "package.json", "package-lock.json", ".node-version",
  "scripts/registry/publish-artifacts.mjs", "scripts/quality/prepare-pages.mjs",
  "scripts/quality/check-artifact.mjs", "site/vite.config.ts",
  "site/scripts/build-preview-bundle.mjs", "site/scripts/postbuild.mjs",
])
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const requireValue = (value, reason) => { if (!value) throw new Error(reason) }

export function packageDifferences(currentText, releasedText) {
  const current = JSON.parse(currentText)
  const released = JSON.parse(releasedText)
  const currentRest = { ...current }; delete currentRest.scripts
  const releasedRest = { ...released }; delete releasedRest.scripts
  assert.deepEqual(currentRest, releasedRest, "Package metadata or dependencies differ from v0.1.0")
  const currentScripts = current.scripts ?? {}
  const releasedScripts = released.scripts ?? {}
  const names = new Set([...Object.keys(currentScripts), ...Object.keys(releasedScripts)])
  const changed = [...names].filter((name) => currentScripts[name] !== releasedScripts[name]).sort()
  requireValue(changed.every((name) => allowedScriptDifferences.has(name) && typeof currentScripts[name] === "string"),
    `Build or unsupported package script differs: ${changed.join(", ")}`)
  return changed.map((name) => ({ name, released: releasedScripts[name], current: currentScripts[name] }))
}

export function localCheckout(repo = root) {
  const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim()
  const show = (spec) => execFileSync("git", ["show", spec], { cwd: repo })
  const head = git("rev-parse", "HEAD")
  requireValue(sha.test(head) && git("status", "--porcelain") === "", "Site gate requires a clean checkout")
  requireValue(git("rev-parse", `${releaseVersion}^{commit}`) === releaseCommit, "Local release tag moved")
  requireValue(git("rev-parse", `${publishedPages.sha}:preview`) === publishedPages.previewTree, "Published Preview tree moved")
  requireValue(git("rev-parse", "HEAD:vendor") === git("rev-parse", `${releaseCommit}:vendor`), "Vendored dependency differs from v0.1.0")
  requireValue(git("rev-parse", "HEAD:scripts/registry/publish-artifacts.mjs") ===
    git("rev-parse", `${releaseCommit}:scripts/registry/publish-artifacts.mjs`), "Registry publication script differs from v0.1.0")
  const lock = show("HEAD:package-lock.json")
  const releasedLock = show(`${releaseCommit}:package-lock.json`)
  requireValue(lock.equals(releasedLock), "Lockfile differs from v0.1.0")
  requireValue(show("HEAD:.node-version").equals(show(`${releaseCommit}:.node-version`)), "Node version differs from v0.1.0")
  const scripts = packageDifferences(show("HEAD:package.json").toString(), show(`${releaseCommit}:package.json`).toString())
  const buildInputs = Object.fromEntries(buildInputPaths.map((path) => [path, hash(show(`HEAD:${path}`))]))
  return { head, releaseCommit, publishedPreviewSha: publishedPages.sha, lockSha256: hash(lock),
    packageScriptDifferences: scripts, buildInputs }
}

async function githubJson(path, token) {
  const response = await fetch(`https://api.github.com/repos/${repository}${path}`, { headers: {
    Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
  } })
  requireValue(response.ok, `GitHub API ${path}: HTTP ${response.status}`)
  return response.json()
}

export async function verifySiteUpdate({ env, checkout, get, request = fetch, allowCurrentDeployment = false }) {
  const approved = env.APPROVED_SHA
  requireValue(env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_REF === "refs/heads/main", "Site update requires a manual main dispatch in the canonical repository")
  requireValue(sha.test(approved ?? "") && env.GITHUB_SHA === approved && checkout.head === approved,
    "Dispatch, approval, and checkout SHA differ")
  requireValue(Number.isSafeInteger(Number(env.GITHUB_RUN_ID)) && Number(env.GITHUB_RUN_ID) > 0 &&
    Number.isSafeInteger(Number(env.GITHUB_RUN_ATTEMPT)) && Number(env.GITHUB_RUN_ATTEMPT) > 0,
  "Workflow run ID and attempt are required")
  requireValue(checkout.releaseCommit === releaseCommit && checkout.publishedPreviewSha === publishedPages.sha &&
    /^[a-f0-9]{64}$/.test(checkout.lockSha256 ?? "") && Array.isArray(checkout.packageScriptDifferences),
  "Local source identity is incomplete")
  requireValue(buildInputPaths.every((path) => /^[a-f0-9]{64}$/.test(checkout.buildInputs?.[path] ?? "")) &&
    Object.keys(checkout.buildInputs).length === buildInputPaths.length, "Build input digest list is incomplete")

  const [main, latestRelease, release, tag, deployments, pagesRun, pagesArtifacts] = await Promise.all([
    get("/git/ref/heads/main"), get("/releases/latest"), get(`/releases/tags/${releaseVersion}`),
    get(`/git/ref/tags/${releaseVersion}`), get("/deployments?environment=github-pages&per_page=100"),
    get(`/actions/runs/${publishedPages.runId}`), get(`/actions/runs/${publishedPages.runId}/artifacts?per_page=100`),
  ])
  requireValue(main?.ref === "refs/heads/main" && main.object?.sha === approved, "Remote main changed")
  requireValue(latestRelease?.id === releaseId && latestRelease.tag_name === releaseVersion &&
    release?.id === releaseId && release.tag_name === releaseVersion && release.target_commitish === releaseCommit &&
    release.draft === false && release.prerelease === false && Boolean(release.published_at),
  "Published release changed; refusing an older-site deployment")
  requireValue(tag?.ref === `refs/tags/${releaseVersion}` && tag.object?.type === "commit" &&
    tag.object.sha === releaseCommit, "Published release tag moved")
  requireValue(Array.isArray(deployments) && deployments.length > 0, "Pages deployment listing is missing")
  let previous = deployments[0]
  if (allowCurrentDeployment && previous.id !== publishedPages.deploymentId) {
    requireValue(deployments.length > 1 && previous.sha === approved && previous.environment === "github-pages" &&
      previous.ref === "main", "A foreign Pages deployment appeared before deployment")
    const currentStatuses = await get(`/deployments/${previous.id}/statuses?per_page=100`)
    requireValue(Array.isArray(currentStatuses) && currentStatuses.length > 0 &&
      ["pending", "waiting", "queued", "in_progress"].includes(currentStatuses[0].state) &&
      currentStatuses[0].log_url?.includes(`/actions/runs/${env.GITHUB_RUN_ID}/`),
    "Current Pages deployment is not a pending job from this run")
    previous = deployments[1]
  }
  requireValue(previous?.id === publishedPages.deploymentId && previous.sha === publishedPages.sha &&
    previous.environment === "github-pages" && previous.ref === "main",
  "Latest successful Pages deployment changed; refusing rollback")
  const statuses = await get(`/deployments/${publishedPages.deploymentId}/statuses?per_page=100`)
  requireValue(Array.isArray(statuses) && statuses.length > 0 && statuses[0].state === "success" &&
    statuses[0].log_url?.includes(`/actions/runs/${publishedPages.runId}/`), "Published Pages deployment is not proven successful")
  requireValue(pagesRun?.id === publishedPages.runId && pagesRun.head_sha === publishedPages.sha &&
    pagesRun.run_attempt === publishedPages.attempt && pagesRun.event === "workflow_dispatch" &&
    pagesRun.status === "completed" && pagesRun.conclusion === "success" &&
    pagesRun.path === ".github/workflows/pages-site-update.yml" && pagesRun.repository?.full_name === repository,
  "Published Pages workflow run differs")
  requireValue(pagesArtifacts?.total_count === 1 && pagesArtifacts.artifacts?.length === 1 &&
    pagesArtifacts.artifacts[0].id === publishedPages.artifactId &&
    pagesArtifacts.artifacts[0].name === "github-pages" &&
    pagesArtifacts.artifacts[0].digest === publishedPages.artifactDigest &&
    pagesArtifacts.artifacts[0].expired === false, "Published Pages artifact identity differs")

  const catalogUrl = "https://issei51.github.io/flow-design/r/catalog.json"
  const changelogUrl = "https://issei51.github.io/flow-design/r/changelog.json"
  const publicJson = async (url) => {
    const response = await request(url, { redirect: "error" })
    requireValue(response.status === 200 && response.url === url, `Public release response changed: ${url}`)
    return response.json()
  }
  const [catalog, changelog] = await Promise.all([publicJson(catalogUrl), publicJson(changelogUrl)])
  requireValue(catalog?.version === releaseVersion && Array.isArray(changelog?.releases) &&
    changelog.releases.length === 1 && changelog.releases[0].version === releaseVersion,
  "Public latest or Changelog changed; refusing rollback")

  const runsPath = `/actions/workflows/quality.yml/runs?head_sha=${approved}&event=push&branch=main&per_page=100`
  const runs = await get(runsPath)
  requireValue(Array.isArray(runs?.workflow_runs) && runs.total_count === runs.workflow_runs.length && runs.total_count > 0,
    "Complete main Quality run listing is required")
  const selected = [...runs.workflow_runs].sort((a, b) => b.run_number - a.run_number || b.id - a.id)[0]
  requireValue(selected?.head_sha === approved && selected.event === "push" && selected.head_branch === "main" &&
    selected.repository?.full_name === repository && selected.head_repository?.full_name === repository &&
    Number.isSafeInteger(selected.run_attempt) && selected.run_attempt > 0, "Latest main Quality run differs")
  const [quality, jobs] = await Promise.all([
    get(`/actions/runs/${selected.id}`), get(`/actions/runs/${selected.id}/attempts/${selected.run_attempt}/jobs?per_page=100`),
  ])
  requireValue(quality?.id === selected.id && quality.run_attempt === selected.run_attempt &&
    quality.head_sha === approved && quality.event === "push" && quality.head_branch === "main",
  "Latest main Quality attempt changed")
  requireValue(Array.isArray(jobs?.jobs) && jobs.total_count === jobs.jobs.length &&
    new Set(jobs.jobs.map((job) => job.id)).size === jobs.jobs.length,
  "Latest main Quality jobs are incomplete or duplicated")
  for (const name of requiredJobs) {
    const matches = jobs.jobs.filter((job) => job.name === name)
    requireValue(matches.length === 1 && matches[0].run_id === selected.id &&
      matches[0].run_attempt === selected.run_attempt && matches[0].head_sha === approved &&
      matches[0].status === "completed" && matches[0].conclusion === "success",
    `Latest main Quality requires successful ${name}`)
  }
  return { schema: 1, repository, approvedSha: approved, runId: Number(env.GITHUB_RUN_ID),
    attempt: Number(env.GITHUB_RUN_ATTEMPT), releaseVersion, releaseCommit,
    releaseId, publishedPages, qualityRunId: selected.id, qualityAttempt: selected.run_attempt,
    lockSha256: checkout.lockSha256, packageScriptDifferences: checkout.packageScriptDifferences,
    buildInputs: checkout.buildInputs }
}

export async function verifyDeploymentApproval({ env, proof, get }) {
  const [environment, approvals, run, artifacts] = await Promise.all([
    get("/environments/github-pages"), get(`/actions/runs/${proof.runId}/approvals`),
    get(`/actions/runs/${proof.runId}/attempts/${proof.attempt}`),
    get(`/actions/runs/${proof.runId}/artifacts?per_page=100`),
  ])
  const required = environment?.protection_rules?.filter((rule) => rule.type === "required_reviewers") ?? []
  requireValue(environment?.name === "github-pages" && environment.can_admins_bypass === false &&
    required.length === 1 && required[0].prevent_self_review === true &&
    required[0].reviewers?.some((reviewer) => reviewer.type === "User"),
  "github-pages Environment lacks an independent required User reviewer or allows bypass")
  requireValue(run?.id === proof.runId && run.run_attempt === proof.attempt && run.head_sha === proof.approvedSha &&
    run.repository?.full_name === repository, "Current deployment run identity differs")
  requireValue(Array.isArray(artifacts?.artifacts) && artifacts.total_count === artifacts.artifacts.length,
    "Current workflow artifact inventory is incomplete")
  const pagesArtifacts = artifacts.artifacts.filter((item) => item.name === "github-pages")
  requireValue(pagesArtifacts.length === 1 && Number.isSafeInteger(pagesArtifacts[0].id) &&
    pagesArtifacts[0].expired === false && /^sha256:[a-f0-9]{64}$/.test(pagesArtifacts[0].digest ?? "") &&
    pagesArtifacts[0].workflow_run?.id === proof.runId &&
    pagesArtifacts[0].workflow_run?.head_sha === proof.approvedSha &&
    Number.isSafeInteger(pagesArtifacts[0].size_in_bytes) && pagesArtifacts[0].size_in_bytes > 0,
  "Current Pages artifact identity or digest differs")
  const matching = Array.isArray(approvals) ? approvals.filter((approval) => approval.state === "approved" &&
    approval.environments?.some((item) => item.id === environment.id && item.name === "github-pages")) : []
  requireValue(matching.length === 1, "Exactly one protected Pages approval is required")
  const approval = matching[0]
  const registered = required[0].reviewers.filter((item) => item.type === "User" && item.reviewer?.id === approval.user?.id)
  requireValue(registered.length === 1 && approval.user?.id !== run.actor?.id &&
    approval.user?.id !== run.triggering_actor?.id, "Pages reviewer is not independent")
  const access = await get(`/collaborators/${encodeURIComponent(approval.user.login)}/permission`)
  requireValue(access?.user?.id === approval.user.id && ["read", "write", "admin"].includes(access.permission),
    "Pages reviewer lacks repository access")
  let comment
  try { comment = JSON.parse(approval.comment) } catch { throw new Error("Pages approval comment must be JSON") }
  requireValue(comment.schema === 1 && comment.repository === repository &&
    comment.runId === proof.runId && comment.attempt === proof.attempt &&
    comment.approvedSha === proof.approvedSha && comment.artifactSha256 === proof.artifactSha256 &&
    comment.publishedDeploymentId === publishedPages.deploymentId &&
    comment.knownPreviewFailure === "site/tests/preview-i18n.spec.ts: English Pattern previews explain required setup and blocked push delivery" &&
    typeof comment.impact === "string" && comment.impact.trim().length >= 20,
  "Pages approval does not bind the candidate and known Preview failure")
}

async function main() {
  const mode = process.argv[2]
  const file = process.argv[3]
  requireValue(["prepare", "recheck"].includes(mode) && file, "usage: site-update-gate.mjs <prepare|recheck> <proof.json>")
  const token = process.env.GITHUB_TOKEN
  requireValue(token, "GITHUB_TOKEN is required")
  const get = (path) => githubJson(path, token)
  const result = await verifySiteUpdate({ env: process.env, checkout: localCheckout(), get,
    allowCurrentDeployment: mode === "recheck" })
  if (mode === "prepare") {
    await writeFile(file, JSON.stringify(result, null, 2) + "\n", { flag: "wx" })
  } else {
    const proof = JSON.parse(await readFile(file, "utf8"))
    for (const key of Object.keys(result)) assert.deepEqual(proof[key], result[key], `Publication proof changed: ${key}`)
    requireValue(/^[a-f0-9]{64}$/.test(proof.artifactSha256 ?? ""), "Candidate artifact digest is missing")
    await verifyDeploymentApproval({ env: process.env, proof, get })
  }
  console.log(`Site update ${mode} gate passed: ${result.approvedSha}, baseline ${publishedPages.deploymentId}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
