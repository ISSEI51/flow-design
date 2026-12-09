/** Guard a pre-release website update against the latest real Pages publication. */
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
export const legacyPages = Object.freeze({
  deploymentId: 8378975166,
  sha: "a9840ca6cff4664fdc66c4ebcb2f57eaaffca176",
  previewTree: "a2fa693fcc0c78728cfc1bb0b32c1cfb5930b78a",
  runId: 48065642288,
  attempt: 1,
  artifactId: 16169587069,
  artifactDigest: "sha256:43d2535f38112c0db99d431c4bb3135c28a931e80efe56259a91dbf3565ace2e",
})
export const previewPatch = Object.freeze({
  commit: "c945171463c17acf40330353c46b01072cee523a",
  path: "preview/src/pages/system-account/settings-notifications.tsx",
  originalSha256: "88f21adf4b2f57ef18d334337e9e3c5c8f5accd5f37b764c62d94067f28742fe",
  patchedSha256: "e0e01795065d92b2bc00fe808578ae7c16d8284f0b10f1e88dd1c6d172494451",
  publishedFrameSha256: "c09db95dc88ee07fcc8e7e2e079638e86cbaceefe9ee3b78762620797a89fb5f",
  patchedFrameSha256: "811421b2cbdf1b70e880953fe1c7b26faf371ab04b3eb50bab963ad1cf5f083e",
})
export const buildInputPaths = Object.freeze([
  "package.json", "package-lock.json", ".node-version",
  "scripts/registry/publish-artifacts.mjs", "scripts/quality/prepare-pages.mjs",
  "scripts/quality/check-artifact.mjs", "site/vite.config.ts",
  "site/scripts/build-preview-bundle.mjs", "site/scripts/postbuild.mjs",
])
const sha = /^[a-f0-9]{40}$/
const digest = /^[a-f0-9]{64}$/
const requiredJobs = ["plan", "static", "site-browser"]
const allowedScriptDifferences = new Set(["quality:plan:test", "test:components", "test:ssr", "test:patterns", "test:pages"])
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
  const changed = [...new Set([...Object.keys(currentScripts), ...Object.keys(releasedScripts)])]
    .filter((name) => currentScripts[name] !== releasedScripts[name]).sort()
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
  requireValue(git("rev-parse", `${legacyPages.sha}:preview`) === legacyPages.previewTree, "Published Preview tree moved")
  requireValue(hash(show(`${legacyPages.sha}:${previewPatch.path}`)) === previewPatch.originalSha256 &&
    hash(show(`${previewPatch.commit}:${previewPatch.path}`)) === previewPatch.patchedSha256,
  "Approved single-line Preview source differs")
  requireValue(git("rev-parse", "HEAD:vendor") === git("rev-parse", `${releaseCommit}:vendor`),
    "Vendored dependency differs from v0.1.0")
  requireValue(git("rev-parse", "HEAD:scripts/registry/publish-artifacts.mjs") ===
    git("rev-parse", `${releaseCommit}:scripts/registry/publish-artifacts.mjs`),
  "Registry publication script differs from v0.1.0")
  const lock = show("HEAD:package-lock.json")
  requireValue(lock.equals(show(`${releaseCommit}:package-lock.json`)), "Lockfile differs from v0.1.0")
  requireValue(show("HEAD:.node-version").equals(show(`${releaseCommit}:.node-version`)),
    "Node version differs from v0.1.0")
  const scripts = packageDifferences(show("HEAD:package.json").toString(), show(`${releaseCommit}:package.json`).toString())
  const buildInputs = Object.fromEntries(buildInputPaths.map((path) => [path, hash(show(`HEAD:${path}`))]))
  return { head, releaseCommit, previewSourceSha: legacyPages.sha, previewTree: legacyPages.previewTree,
    lockSha256: hash(lock), packageScriptDifferences: scripts, buildInputs }
}

async function githubJson(path, token) {
  const response = await fetch(`https://api.github.com/repos/${repository}${path}`, { headers: {
    Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  } })
  requireValue(response.ok, `GitHub API ${path}: HTTP ${response.status}`)
  return response.json()
}

async function publicJson(path, request) {
  const url = `https://issei51.github.io/flow-design/${path}`
  const response = await request(url, { redirect: "error" })
  requireValue(response.status === 200 && response.url === url, `Public ${path} changed: HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  return { value: JSON.parse(bytes.toString("utf8")), sha256: hash(bytes) }
}

function successfulStep(job, name) {
  return job?.steps?.filter((step) => step.name === name && step.conclusion === "success").length === 1
}

export async function verifySiteAhead({ env, checkout, get, request = fetch,
  baselineId = null, allowCurrentDeployment = false }) {
  const approved = env.APPROVED_SHA
  requireValue(env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_REF === "refs/heads/main", "Ahead publication requires manual main dispatch")
  requireValue(sha.test(approved ?? "") && env.GITHUB_SHA === approved && checkout.head === approved &&
    Number.isSafeInteger(Number(env.GITHUB_RUN_ID)) && Number(env.GITHUB_RUN_ID) > 0 &&
    Number.isSafeInteger(Number(env.GITHUB_RUN_ATTEMPT)) && Number(env.GITHUB_RUN_ATTEMPT) > 0,
  "Dispatch, approved SHA, run or checkout differs")
  requireValue(checkout.releaseCommit === releaseCommit && checkout.previewSourceSha === legacyPages.sha &&
    checkout.previewTree === legacyPages.previewTree && digest.test(checkout.lockSha256 ?? "") &&
    Array.isArray(checkout.packageScriptDifferences) &&
    buildInputPaths.every((path) => digest.test(checkout.buildInputs?.[path] ?? "")) &&
    Object.keys(checkout.buildInputs).length === buildInputPaths.length,
  "Reviewed source identity is incomplete")
  const [main, latestRelease, release, tag, deployments] = await Promise.all([
    get("/git/ref/heads/main"), get("/releases/latest"), get(`/releases/tags/${releaseVersion}`),
    get(`/git/ref/tags/${releaseVersion}`), get("/deployments?environment=github-pages&per_page=100"),
  ])
  requireValue(main?.ref === "refs/heads/main" && main.object?.sha === approved, "Remote main changed")
  requireValue(latestRelease?.id === releaseId && latestRelease.tag_name === releaseVersion &&
    release?.id === releaseId && release.tag_name === releaseVersion &&
    release.target_commitish === releaseCommit && release.draft === false &&
    release.prerelease === false && Boolean(release.published_at),
  "A different release is public; refusing v0.1.0 rollback")
  requireValue(tag?.ref === `refs/tags/${releaseVersion}` && tag.object?.type === "commit" &&
    tag.object.sha === releaseCommit, "Official release tag moved")
  requireValue(Array.isArray(deployments) && deployments.length > 0, "Pages deployment history is missing")
  let previous = deployments[0]
  if (allowCurrentDeployment && previous.id !== baselineId) {
    requireValue(deployments.length > 1 && previous.sha === approved &&
      previous.environment === "github-pages" && previous.ref === "main",
    "A foreign Pages deployment appeared")
    const statuses = await get(`/deployments/${previous.id}/statuses?per_page=100`)
    requireValue(Array.isArray(statuses) && statuses.length > 0 &&
      ["pending", "waiting", "queued", "in_progress"].includes(statuses[0].state) &&
      statuses[0].log_url?.includes(`/actions/runs/${env.GITHUB_RUN_ID}/`),
    "Current Pages deployment is not pending from this run")
    previous = deployments[1]
  }
  requireValue(previous?.environment === "github-pages" && previous.ref === "main" &&
    sha.test(previous.sha ?? "") && Number.isSafeInteger(previous.id) &&
    (baselineId === null || previous.id === baselineId), "Latest Pages baseline changed")
  const statuses = await get(`/deployments/${previous.id}/statuses?per_page=100`)
  const currentStatus = statuses?.[0]
  const runId = Number(currentStatus?.log_url?.match(/\/actions\/runs\/(\d+)\/job\//)?.[1])
  const deployJobId = Number(currentStatus?.log_url?.match(/\/job\/(\d+)/)?.[1])
  requireValue(Array.isArray(statuses) && currentStatus?.state === "success" &&
    Number.isSafeInteger(runId) && runId > 0 &&
    Number.isSafeInteger(deployJobId) && deployJobId > 0,
  "Latest Pages deployment has no successful run")
  const [run, artifacts] = await Promise.all([
    get(`/actions/runs/${runId}`),
    get(`/actions/runs/${runId}/artifacts?per_page=100`),
  ])
  requireValue(run?.id === runId && run.head_sha === previous.sha && run.head_branch === "main" &&
    run.repository?.full_name === repository && run.event === "workflow_dispatch" &&
    run.status === "completed" && run.conclusion === "success" &&
    Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0,
  "Latest successful Pages run identity differs")
  const jobs = await get(`/actions/runs/${runId}/attempts/${run.run_attempt}/jobs?per_page=100`)
  requireValue(Array.isArray(jobs?.jobs) &&
    jobs.total_count === jobs.jobs.length, "Latest Pages attempt history is incomplete")
  const build = jobs.jobs.filter((job) => job.name === "build")
  const deploy = jobs.jobs.filter((job) => job.name === "deploy")
  requireValue(build.length === 1 && deploy.length === 1 && deploy[0].id === deployJobId &&
    [build[0], deploy[0]].every((job) => job.status === "completed" &&
      job.conclusion === "success" && job.head_sha === previous.sha &&
      job.run_id === runId && job.run_attempt === run.run_attempt),
  "Latest Pages build or deploy was not successful")
  const legacy = previous.id === legacyPages.deploymentId
  let provenanceSha256 = null
  if (legacy) {
    requireValue(previous.sha === legacyPages.sha && runId === legacyPages.runId &&
      run.run_attempt === legacyPages.attempt &&
      run.path === ".github/workflows/pages-site-update.yml" &&
      successfulStep(build[0], "Verify main, unchanged release, and short site Quality jobs") &&
      successfulStep(build[0], "Run npm run quality:site") &&
      successfulStep(build[0], "Upload only the verified static site") &&
      successfulStep(deploy[0], "Deploy the verified artifact from this workflow run"),
    "Legacy Pages source or reviewed build evidence differs")
  } else {
    requireValue(run.path === ".github/workflows/pages-site-ahead.yml" &&
      successfulStep(build[0], "Verify main, published release, Pages deployment, and Quality jobs") &&
      successfulStep(build[0], "Upload only the verified static site") &&
      successfulStep(deploy[0], "Deploy the verified artifact from this workflow run"),
    "Latest Pages run lacks ahead-publication provenance")
    const publicProvenance = await publicJson("site-ahead-provenance.json", request)
    const value = publicProvenance.value
    requireValue(value?.schema === 1 && value.repository === repository &&
      value.runId === runId && value.attempt === run.run_attempt &&
      value.approvedSha === previous.sha && value.releaseCommit === releaseCommit &&
      value.previewSourceSha === legacyPages.sha && value.previewTree === legacyPages.previewTree &&
      value.patchCommit === previewPatch.commit && value.patchFileSha256 === previewPatch.patchedSha256 &&
      value.patchedFrameSha256 === previewPatch.patchedFrameSha256 &&
      Array.isArray(value.protectedAssets) && value.protectedAssets.length === 254 &&
      new Set(value.protectedAssets.map((item) => item.path)).size === 254 &&
      value.protectedAssets.every((item) => digest.test(item.sha256 ?? "")) &&
      value.protectedAssets.filter((item) => /^r\/v0\.1\.0\//.test(item.path)).length === 114 &&
      value.protectedAssets.filter((item) => /^r\/[^/]+$/.test(item.path)).length === 114 &&
      value.protectedAssets.filter((item) => !item.path.startsWith("r/")).length === 26 &&
      value.protectedAssets.find((item) => item.path === "preview-frame-app.js")?.sha256 ===
        previewPatch.patchedFrameSha256,
    "Public ahead-provenance does not identify the actual Preview inputs")
    provenanceSha256 = publicProvenance.sha256
  }
  requireValue(Array.isArray(artifacts?.artifacts) && artifacts.total_count === artifacts.artifacts.length,
    "Pages artifact inventory is incomplete")
  const pageArtifacts = artifacts.artifacts.filter((item) => item.name === "github-pages")
  requireValue(pageArtifacts.length <= 1, "Duplicate Pages artifacts")
  if (pageArtifacts.length === 1) {
    requireValue(/^sha256:[a-f0-9]{64}$/.test(pageArtifacts[0].digest ?? "") &&
      pageArtifacts[0].workflow_run?.id === runId &&
      pageArtifacts[0].workflow_run?.head_sha === previous.sha &&
      (!legacy || (pageArtifacts[0].id === legacyPages.artifactId &&
        pageArtifacts[0].digest === legacyPages.artifactDigest)),
    "Live Pages artifact metadata differs")
  }
  const [catalog, changelog] = await Promise.all([
    publicJson("r/catalog.json", request), publicJson("r/changelog.json", request),
  ])
  requireValue(catalog.value?.version === releaseVersion &&
    Array.isArray(changelog.value?.releases) && changelog.value.releases.length === 1 &&
    changelog.value.releases[0].version === releaseVersion,
  "Public latest or Changelog changed")
  const runs = await get(`/actions/workflows/quality.yml/runs?head_sha=${approved}&event=push&branch=main&per_page=100`)
  requireValue(Array.isArray(runs?.workflow_runs) && runs.total_count === runs.workflow_runs.length &&
    runs.total_count > 0, "Complete main Quality run listing is required")
  const selected = [...runs.workflow_runs].sort((a, b) => b.run_number - a.run_number || b.id - a.id)[0]
  requireValue(selected?.head_sha === approved && selected.event === "push" &&
    selected.head_branch === "main" && selected.repository?.full_name === repository &&
    selected.head_repository?.full_name === repository &&
    Number.isSafeInteger(selected.run_attempt), "Latest main Quality run differs")
  const [quality, qualityJobs] = await Promise.all([
    get(`/actions/runs/${selected.id}`),
    get(`/actions/runs/${selected.id}/attempts/${selected.run_attempt}/jobs?per_page=100`),
  ])
  requireValue(quality?.id === selected.id && quality.run_attempt === selected.run_attempt &&
    quality.head_sha === approved && Array.isArray(qualityJobs?.jobs) &&
    qualityJobs.total_count === qualityJobs.jobs.length &&
    new Set(qualityJobs.jobs.map((job) => job.id)).size === qualityJobs.jobs.length,
  "Latest Quality attempt is incomplete")
  for (const name of requiredJobs) {
    const matches = qualityJobs.jobs.filter((job) => job.name === name)
    requireValue(matches.length === 1 && matches[0].run_id === selected.id &&
      matches[0].run_attempt === selected.run_attempt && matches[0].head_sha === approved &&
      matches[0].status === "completed" && matches[0].conclusion === "success",
    `Latest Quality requires successful ${name}`)
  }
  return { schema: 1, repository, approvedSha: approved,
    runId: Number(env.GITHUB_RUN_ID), attempt: Number(env.GITHUB_RUN_ATTEMPT),
    releaseVersion, releaseCommit, releaseId,
    baseline: { deploymentId: previous.id, sha: previous.sha, runId,
      attempt: run.run_attempt, workflow: run.path, provenanceSha256 },
    previewSourceSha: legacyPages.sha, previewTree: legacyPages.previewTree,
    patchCommit: previewPatch.commit, patchFileSha256: previewPatch.patchedSha256,
    qualityRunId: selected.id, qualityAttempt: selected.run_attempt,
    lockSha256: checkout.lockSha256, packageScriptDifferences: checkout.packageScriptDifferences,
    buildInputs: checkout.buildInputs }
}

async function main() {
  const [mode, file] = process.argv.slice(2)
  requireValue(["prepare", "recheck"].includes(mode) && file,
    "usage: site-ahead-gate.mjs <prepare|recheck> <proof.json>")
  requireValue(process.env.GITHUB_TOKEN, "GITHUB_TOKEN is required")
  const get = (path) => githubJson(path, process.env.GITHUB_TOKEN)
  const proof = mode === "recheck" ? JSON.parse(await readFile(file, "utf8")) : null
  const result = await verifySiteAhead({ env: process.env, checkout: localCheckout(), get,
    baselineId: proof?.baseline?.deploymentId ?? null, allowCurrentDeployment: mode === "recheck" })
  if (mode === "prepare") {
    await writeFile(file, JSON.stringify(result, null, 2) + "\n", { flag: "wx" })
  } else {
    for (const key of Object.keys(result)) assert.deepEqual(proof[key], result[key], `Publication proof changed: ${key}`)
    requireValue(digest.test(proof.artifactSha256 ?? "") && proof.publicBytes?.length === 254,
      "Candidate artifact proof is missing")
    const listing = await get(`/actions/runs/${proof.runId}/artifacts?per_page=100`)
    const pagesArtifacts = listing?.artifacts?.filter((item) => item.name === "github-pages")
    requireValue(Array.isArray(listing?.artifacts) && listing.total_count === listing.artifacts.length &&
      pagesArtifacts.length === 1 && pagesArtifacts[0].expired === false &&
      /^sha256:[a-f0-9]{64}$/.test(pagesArtifacts[0].digest ?? "") &&
      pagesArtifacts[0].workflow_run?.id === proof.runId &&
      pagesArtifacts[0].workflow_run?.head_sha === proof.approvedSha,
    "Candidate Pages artifact is missing or duplicated")
  }
  console.log(`Site-ahead ${mode} passed: ${result.approvedSha}, baseline ${result.baseline.deploymentId}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
