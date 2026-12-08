/** Fail closed before packaging a manual Pages publication. */
import { readFile } from "node:fs/promises"
import { isDeepStrictEqual } from "node:util"
import { execFileSync } from "node:child_process"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const repository = "ISSEI51/flow-design"
const supportedVersions = new Set(["v0.1.0", "v0.1.1"])
// Published v0.1.0 identity, read from the canonical repository before this extension.
const previousRelease = { id: 473146679, commit: "48d9cdaaa0dd567de38aa4855a76e673c882f67d" }
// v0.1.0 publication is gated by the short, independently completed jobs.
// The formal Linux preview run and its original artifacts continue in Quality.
const requiredJobs = ["plan", "static", "registry-install", "site-browser"]
const shaPattern = /^[0-9a-f]{40}$/

function requireCondition(value, reason) {
  if (!value) throw new Error(reason)
}

async function peeledCommit(get, version) {
  const ref = await get(`/git/ref/tags/${version}`)
  requireCondition(ref.ref === `refs/tags/${version}`, `${version} tag ref is missing`)
  let object = ref.object
  for (let depth = 0; object?.type === "tag" && depth < 5; depth++) object = (await get(`/git/tags/${object.sha}`)).object
  requireCondition(object?.type === "commit" && shaPattern.test(object.sha), `${version} tag does not resolve to a commit`)
  return object.sha
}

async function publishedRelease(get, version) {
  const release = await get(`/releases/tags/${version}`)
  requireCondition(release.tag_name === version && release.draft === false && release.prerelease === false && Boolean(release.published_at), `${version} GitHub Release must be published`)
  return release
}

async function verifyPreviousVersion({ get, manifest, approvedTree }) {
  const previous = "v0.1.0"
  requireCondition(manifest.versions?.[previous]?.status === "released", `${previous} must remain released in the manifest`)
  const release = await publishedRelease(get, previous)
  requireCondition(release.id === previousRelease.id && release.target_commitish === previousRelease.commit,
    `${previous} GitHub Release identity changed`)
  const previousCommit = await peeledCommit(get, previous)
  requireCondition(previousCommit === previousRelease.commit, `${previous} official tag moved`)
  const taggedCommit = await get(`/git/commits/${previousCommit}`)
  requireCondition(shaPattern.test(taggedCommit.tree?.sha ?? ""), "Previous release commit tree is missing")
  const [oldTree, newTree, oldManifestFile] = await Promise.all([
    get(`/git/trees/${taggedCommit.tree.sha}?recursive=1`),
    get(`/git/trees/${approvedTree}?recursive=1`),
    get(`/contents/registry/releases/manifest.json?ref=${previousCommit}`),
  ])
  const archive = (tree) => {
    requireCondition(tree.truncated === false && Array.isArray(tree.tree), "Complete Git tree is required for previous archive comparison")
    const entries = tree.tree.filter((entry) => entry.path?.startsWith(`registry/releases/${previous}/`))
      .map(({ path, mode, type, sha }) => [path, mode, type, sha]).sort((a, b) => a[0].localeCompare(b[0]))
    requireCondition(entries.length > 0 && entries.every((entry) => entry[2] === "blob" && shaPattern.test(entry[3])), "Previous release archive is absent or invalid")
    return entries
  }
  requireCondition(JSON.stringify(archive(oldTree)) === JSON.stringify(archive(newTree)), `${previous} archive differs from official tag`)
  requireCondition(oldManifestFile.encoding === "base64" && typeof oldManifestFile.content === "string", "Official previous manifest is unavailable")
  const oldManifest = JSON.parse(Buffer.from(oldManifestFile.content, "base64").toString("utf8"))
  requireCondition(isDeepStrictEqual(oldManifest.versions?.[previous], manifest.versions?.[previous]), `${previous} manifest record differs from official tag`)
}

export async function verifyPublication({ env, head, manifest, get }) {
  const version = env.RELEASE_VERSION ?? "v0.1.0"
  const approved = env.APPROVED_SHA
  requireCondition(supportedVersions.has(version), "Only v0.1.0 and v0.1.1 are supported")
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
  await publishedRelease(get, version)
  requireCondition(await peeledCommit(get, version) === approved, `${version} tag does not resolve to approved commit`)
  if (version === "v0.1.1") await verifyPreviousVersion({ get, manifest, approvedTree: approvedCommit.tree.sha })

  // Do not filter by completed status: the Linux full job may still be running.
  const runs = await get(`/actions/workflows/quality.yml/runs?head_sha=${approved}&event=push&branch=main&per_page=100`)
  requireCondition(Array.isArray(runs.workflow_runs) && Number.isSafeInteger(runs.total_count) &&
    runs.total_count > 0 && runs.total_count === runs.workflow_runs.length,
  "The complete Quality run list is required")
  requireCondition(runs.workflow_runs.every((run) =>
    Number.isSafeInteger(run.id) && run.id > 0 && Number.isSafeInteger(run.run_number) && run.run_number > 0 &&
    Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0), "A valid main Quality run is required")
  // A previous successful attempt cannot replace the newest run or attempt.
  runs.workflow_runs.sort((a, b) => b.run_number - a.run_number || b.id - a.id)
  const qualityRun = runs.workflow_runs[0]
  requireCondition(qualityRun.head_sha === approved && qualityRun.head_branch === "main" &&
    qualityRun.event === "push" && qualityRun.repository?.full_name === repository &&
    qualityRun.head_repository?.full_name === repository, "The newest main Quality run has foreign metadata")
  const runDetail = await get(`/actions/runs/${qualityRun.id}`)
  requireCondition(runDetail.id === qualityRun.id && runDetail.run_number === qualityRun.run_number &&
    runDetail.run_attempt === qualityRun.run_attempt && runDetail.head_sha === approved &&
    runDetail.head_branch === "main" && runDetail.event === "push" &&
    runDetail.repository?.full_name === repository && runDetail.head_repository?.full_name === repository,
  "The newest Quality run or attempt changed")
  const jobs = await get(`/actions/runs/${qualityRun.id}/attempts/${qualityRun.run_attempt}/jobs?per_page=100`)
  requireCondition(Array.isArray(jobs.jobs) && Number.isSafeInteger(jobs.total_count) &&
    jobs.total_count === jobs.jobs.length && new Set(jobs.jobs.map((job) => job.id)).size === jobs.jobs.length,
  "The latest Quality attempt jobs are incomplete or duplicated")
  const successfulJob = (name) => {
    const matches = jobs.jobs.filter((job) => job.name === name)
    requireCondition(matches.length === 1 && Number.isSafeInteger(matches[0].id) && matches[0].id > 0 &&
      matches[0].run_id === qualityRun.id && matches[0].run_attempt === qualityRun.run_attempt && matches[0].head_sha === approved &&
      matches[0].status === "completed" && matches[0].conclusion === "success",
    `The latest Quality attempt requires successful ${name}`)
  }
  for (const name of requiredJobs) successfulJob(name)
  let qualityDecision = "v0.1.0-short-checks"
  if (version === "v0.1.1") {
    successfulJob("preview-full")
    const run1 = jobs.jobs.filter((job) => job.name === "preview-full-run1")
    requireCondition(run1.length === 1 && Number.isSafeInteger(run1[0].id) && run1[0].id > 0 &&
      run1[0].run_id === qualityRun.id && run1[0].run_attempt === qualityRun.run_attempt &&
      run1[0].head_sha === approved && run1[0].status === "completed" &&
      ["success", "failure"].includes(run1[0].conclusion), "v0.1.1 requires a completed full raw run")
    if (run1[0].conclusion === "failure") successfulJob("preview-full-review")
    qualityDecision = run1[0].conclusion === "success" ? "full-run-raw-pass" : "full-run-evaluated-failures"
  }
  return { approved, version, qualityRunId: qualityRun.id, qualityAttempt: qualityRun.run_attempt,
    qualityDecision, cli: manifest.cli }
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
  const result = await verifyPublication({ env: process.env, head, manifest, get })
  console.log(`Publication gate passed: ${result.approved}, ${result.version}, Quality run ${result.qualityRunId} attempt ${result.qualityAttempt}, decision ${result.qualityDecision}, shadcn ${result.cli}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
