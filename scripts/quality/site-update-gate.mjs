/** Guard a website-only Pages update against the selected published distribution. */
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const repository = "ISSEI51/flow-design"
const initialVersion = "v0.1.0"
const supportedVersions = [initialVersion, "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4", "v0.2.5"]
export const releaseCommit = "48d9cdaaa0dd567de38aa4855a76e673c882f67d"
export const releaseId = 473146679
// Published identities after v0.1.0. Each is required once a later version is the published selection.
export const previousReleases = {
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
const requiredJobs = ["plan", "static", "site-browser"]
const shaPattern = /^[0-9a-f]{40}$/

function requireCondition(value, reason) {
  if (!value) throw new Error(reason)
}

export async function verifySiteUpdate({ env, head, tagCommit, initialTagCommit,
  historicalUnchanged, previous, registryUnchanged, lockUnchanged, manifest, taggedManifest, get }) {
  const approved = env.APPROVED_SHA
  requireCondition(env.GITHUB_EVENT_NAME === "workflow_dispatch", "Site update requires a manual dispatch")
  requireCondition(env.GITHUB_REPOSITORY === repository, `Site update requires ${repository}`)
  requireCondition(env.GITHUB_REF === "refs/heads/main", "Site update requires the main branch ref")
  requireCondition(shaPattern.test(approved ?? ""), "A full approved commit SHA is required")
  requireCondition(env.GITHUB_SHA === approved && head === approved, "Dispatch, checkout, and approved commit differ")
  const release = JSON.parse(manifest)
  const version = release.latest
  // The manifest must contain exactly the selected version and every version published before it, all released.
  const publishedVersions = supportedVersions.slice(0, supportedVersions.indexOf(version) + 1)
  requireCondition(publishedVersions.length > 0 && release.cli === "4.23.1" &&
    Object.keys(release.versions ?? {}).length === publishedVersions.length &&
    publishedVersions.every((name) => release.versions[name]?.status === "released"),
  "Site update requires the published v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, v0.2.1, v0.2.2, v0.2.3, v0.2.4, or v0.2.5 selection")
  // The versions between v0.1.0 (checked on its own) and the selected version.
  const previousVersions = publishedVersions.slice(1, -1)
  requireCondition(initialTagCommit === releaseCommit, "Local v0.1.0 tag does not resolve to the published commit")
  requireCondition(version === initialVersion ? tagCommit === releaseCommit : shaPattern.test(tagCommit ?? ""),
    `Local ${version} tag does not resolve to a commit`)
  requireCondition(historicalUnchanged, "Published v0.1.0 archive or release record changed")
  for (const name of previousVersions) {
    requireCondition(previous?.[name]?.tagCommit === previousReleases[name].commit, `Local ${name} tag does not resolve to the published commit`)
    requireCondition(previous[name].unchanged, `Published ${name} archive or release record changed`)
  }
  requireCondition(registryUnchanged, `Registry differs from published ${version}; a site-only update cannot change Registry`)
  requireCondition(lockUnchanged, `package-lock.json differs from published ${version}`)
  requireCondition(manifest === taggedManifest, `Release manifest differs from published ${version}`)

  const main = await get("/git/ref/heads/main")
  requireCondition(main.ref === "refs/heads/main" && main.object?.sha === approved, "Remote main differs from approved commit")
  const initialPublished = await get(`/releases/tags/${initialVersion}`)
  requireCondition(initialPublished?.id === releaseId && initialPublished.tag_name === initialVersion && initialPublished.draft === false &&
    initialPublished.prerelease === false && Boolean(initialPublished.published_at), "Published v0.1.0 GitHub Release changed or is unavailable")
  for (const name of previousVersions) {
    const previousPublished = await get(`/releases/tags/${name}`)
    requireCondition(previousPublished?.id === previousReleases[name].id && previousPublished.tag_name === name &&
      previousPublished.draft === false && previousPublished.prerelease === false && Boolean(previousPublished.published_at),
    `Published ${name} GitHub Release changed or is unavailable`)
  }
  const published = version === initialVersion ? initialPublished : await get(`/releases/tags/${version}`)
  requireCondition((version === initialVersion ? published?.id === releaseId : Number.isSafeInteger(published?.id) && published.id > 0) &&
    published.tag_name === version && published.draft === false &&
    published.prerelease === false && Boolean(published.published_at), `Published ${version} GitHub Release changed or is unavailable`)
  for (const [name, commit] of [[initialVersion, releaseCommit],
    ...previousVersions.map((name) => [name, previousReleases[name].commit]),
    ...(version === initialVersion ? [] : [[version, tagCommit]])]) {
    const ref = await get(`/git/ref/tags/${name}`)
    requireCondition(ref.ref === `refs/tags/${name}`, `${name} tag ref is missing`)
    let object = ref.object
    for (let depth = 0; object?.type === "tag" && depth < 5; depth++) object = (await get(`/git/tags/${object.sha}`)).object
    requireCondition(object?.type === "commit" && object.sha === commit, `Remote ${name} tag moved`)
  }

  const runs = await get(`/actions/workflows/quality.yml/runs?head_sha=${approved}&event=push&branch=main&per_page=100`)
  requireCondition(Array.isArray(runs.workflow_runs) && Number.isSafeInteger(runs.total_count) &&
    runs.total_count > 0 && runs.total_count === runs.workflow_runs.length,
  "The complete Quality run list is required")
  requireCondition(runs.workflow_runs.every((run) => Number.isSafeInteger(run.id) && run.id > 0 &&
    Number.isSafeInteger(run.run_number) && run.run_number > 0 && Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0),
  "A valid main Quality run is required")
  runs.workflow_runs.sort((a, b) => b.run_number - a.run_number || b.id - a.id)
  const qualityRun = runs.workflow_runs[0]
  requireCondition(qualityRun.head_sha === approved && qualityRun.head_branch === "main" && qualityRun.event === "push" &&
    qualityRun.repository?.full_name === repository && qualityRun.head_repository?.full_name === repository,
  "The newest main Quality run has foreign metadata")
  const detail = await get(`/actions/runs/${qualityRun.id}`)
  requireCondition(detail.id === qualityRun.id && detail.run_number === qualityRun.run_number &&
    detail.run_attempt === qualityRun.run_attempt && detail.head_sha === approved && detail.head_branch === "main" &&
    detail.event === "push" && detail.repository?.full_name === repository && detail.head_repository?.full_name === repository,
  "The newest Quality run or attempt changed")
  const jobs = await get(`/actions/runs/${qualityRun.id}/attempts/${qualityRun.run_attempt}/jobs?per_page=100`)
  requireCondition(Array.isArray(jobs.jobs) && Number.isSafeInteger(jobs.total_count) && jobs.total_count === jobs.jobs.length &&
    new Set(jobs.jobs.map((job) => job.id)).size === jobs.jobs.length,
  "The latest Quality attempt jobs are incomplete or duplicated")
  for (const name of requiredJobs) {
    const matches = jobs.jobs.filter((job) => job.name === name)
    requireCondition(matches.length === 1 && Number.isSafeInteger(matches[0].id) && matches[0].id > 0 &&
      matches[0].run_id === qualityRun.id && matches[0].run_attempt === qualityRun.run_attempt &&
      matches[0].head_sha === approved &&
      matches[0].status === "completed" && matches[0].conclusion === "success",
    `The latest Quality attempt requires successful ${name}`)
  }
  return { approved, releaseCommit: tagCommit, releaseId: published.id, qualityRunId: qualityRun.id, qualityAttempt: qualityRun.run_attempt }
}

async function run() {
  const token = process.env.GITHUB_TOKEN
  requireCondition(token, "GITHUB_TOKEN is required")
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  const unchanged = (base, path) => {
    try { execFileSync("git", ["diff", "--quiet", base, "HEAD", "--", path], { cwd: root }); return true }
    catch (error) { if (error.status === 1) return false; throw error }
  }
  const get = async (path) => {
    const response = await fetch(`https://api.github.com/repos/${repository}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    })
    if (!response.ok) throw new Error(`GitHub API ${path} returned HTTP ${response.status}`)
    return response.json()
  }
  const manifest = await readFile(resolve(root, "registry/releases/manifest.json"), "utf8")
  const version = JSON.parse(manifest).latest
  requireCondition(supportedVersions.includes(version), "Unsupported site update release")
  const tagCommit = git("rev-parse", `${version}^{commit}`)
  // The archive directory at HEAD and the manifest record are those of the version's published commit.
  const versionUnchanged = (name, commit) => unchanged(commit, `registry/releases/${name}`) &&
    JSON.stringify(JSON.parse(manifest).versions[name]) ===
      JSON.stringify(JSON.parse(git("show", `${commit}:registry/releases/manifest.json`)).versions[name])
  const previousVersions = supportedVersions.slice(1, supportedVersions.indexOf(version))
  const result = await verifySiteUpdate({
    env: process.env, head: git("rev-parse", "HEAD"), tagCommit,
    initialTagCommit: git("rev-parse", `${initialVersion}^{commit}`),
    historicalUnchanged: versionUnchanged(initialVersion, releaseCommit),
    previous: Object.fromEntries(previousVersions.map((name) => [name, { tagCommit: git("rev-parse", `${name}^{commit}`),
      unchanged: versionUnchanged(name, previousReleases[name].commit) }])),
    registryUnchanged: unchanged(tagCommit, "registry"), lockUnchanged: unchanged(tagCommit, "package-lock.json"),
    manifest,
    taggedManifest: execFileSync("git", ["show", `${tagCommit}:registry/releases/manifest.json`], { cwd: root, encoding: "utf8" }),
    get,
  })
  console.log(`Site update gate passed: ${JSON.stringify(result)}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
