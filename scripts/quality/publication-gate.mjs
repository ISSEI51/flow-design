/** Fail closed before packaging a manual Pages publication. */
import { readFile } from "node:fs/promises"
import { isDeepStrictEqual } from "node:util"
import { execFileSync } from "node:child_process"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const repository = "ISSEI51/flow-design"
// The published versions that must stay unchanged when each supported version is published.
export const preservedVersions = new Map([["v0.1.0", []], ["v0.1.1", ["v0.1.0"]], ["v0.1.2", ["v0.1.0", "v0.1.1"]],
  ["v0.1.3", ["v0.1.0", "v0.1.1", "v0.1.2"]], ["v0.1.4", ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3"]],
  ["v0.1.5", ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4"]],
  ["v0.2.0", ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5"]],
  ["v0.2.1", ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0"]],
  ["v0.2.2", ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1"]],
  ["v0.2.3", ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2"]],
  ["v0.2.4", ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3"]],
  ["v0.2.5", ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4"]]])
// Published Release IDs and commits, read from the canonical repository after each publication.
const publishedIdentities = {
  "v0.1.0": { id: 473146679, commit: "48d9cdaaa0dd567de38aa4855a76e673c882f67d" },
  "v0.1.1": { id: 481067558, commit: "71450a721da79e70b43154c321a6428b0f9d9eb3" },
  "v0.1.2": { id: 493772690, commit: "825ce4427ea4ca5b928672f6bac0c7926ec516eb" },
  "v0.1.3": { id: 495598602, commit: "bdb3cdbd0049eb18463ef3a3ea85ffc29494975a" },
  "v0.1.4": { id: 496863675, commit: "e2f1ac2a8444e05842c8246bd1fed2e4ad3757f3" },
  "v0.1.5": { id: 497349740, commit: "d4b2204baf16601c15bd75fda65285a0206ec140" },
  "v0.2.0": { id: 497651489, commit: "388323b954509d230d79d00c21ff98424a1aade8" },
  "v0.2.1": { id: 499008217, commit: "e869385301ab3a981854129a12750012508796ea" },
  "v0.2.2": { id: 499376380, commit: "a00016e7ad8b8203fe9c4e08926bf2d0dc673e2b" },
  "v0.2.3": { id: 500134355, commit: "f588d5799dc94bd5ada2548277c581f35a59d764" },
  "v0.2.4": { id: 502255233, commit: "d2713604f67127946b650a4b70f4839995e3806e" },
}
// Every supported version is gated by the short, independently completed jobs.
// The formal Linux preview run and its original artifacts continue in Quality.
// Its result is not a publication condition; failures are disclosed in the Release supplement.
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

async function verifyPreviousVersion({ get, manifest, approvedTree, previous }) {
  const identity = publishedIdentities[previous]
  requireCondition(manifest.versions?.[previous]?.status === "released", `${previous} must remain released in the manifest`)
  const release = await publishedRelease(get, previous)
  requireCondition(release.id === identity.id && release.target_commitish === identity.commit,
    `${previous} GitHub Release identity changed`)
  const previousCommit = await peeledCommit(get, previous)
  requireCondition(previousCommit === identity.commit, `${previous} official tag moved`)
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
  requireCondition(preservedVersions.has(version), "Only v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, v0.2.1, v0.2.2, v0.2.3, v0.2.4, and v0.2.5 are supported")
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
  for (const previous of preservedVersions.get(version)) {
    await verifyPreviousVersion({ get, manifest, approvedTree: approvedCommit.tree.sha, previous })
  }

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
  // Every version uses the v0.1.0 short-check condition (owner decisions of 2026-12-11 for v0.1.1 and 2026-12-21 for v0.1.2).
  // preview-full-run1, preview-full-review, and preview-full are not read here.
  return { approved, version, qualityRunId: qualityRun.id, qualityAttempt: qualityRun.run_attempt,
    qualityDecision: "v0.1.0-short-checks", cli: manifest.cli }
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
