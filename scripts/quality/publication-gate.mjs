/** Fail closed before packaging a manual Pages publication. */
import { readFile } from "node:fs/promises"
import { execFileSync } from "node:child_process"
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

export async function verifyPublication({ env, head, manifest, get }) {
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
  const release = await get(`/releases/tags/${version}`)
  requireCondition(release.tag_name === version && release.draft === false && release.prerelease === false && Boolean(release.published_at), `${version} GitHub Release must be published`)

  const ref = await get(`/git/ref/tags/${version}`)
  requireCondition(ref.ref === `refs/tags/${version}`, `${version} tag ref is missing`)
  let object = ref.object
  for (let depth = 0; object?.type === "tag" && depth < 5; depth++) object = (await get(`/git/tags/${object.sha}`)).object
  requireCondition(object?.type === "commit" && object.sha === approved, `${version} tag does not resolve to approved commit`)

  const runs = await get(`/actions/workflows/quality.yml/runs?head_sha=${approved}&event=push&status=completed&per_page=100`)
  const successful = (runs.workflow_runs ?? []).filter((run) => run.head_sha === approved && run.head_branch === "main" && run.event === "push" && run.status === "completed" && run.conclusion === "success")
  let qualityRun = null
  for (const run of successful) {
    const jobs = await get(`/actions/runs/${run.id}/jobs?per_page=100`)
    if (requiredJobs.every((name) => jobs.jobs?.some((job) => job.name === name && job.status === "completed" && job.conclusion === "success"))) {
      qualityRun = run
      break
    }
  }
  requireCondition(qualityRun, "No successful main Quality run with every required job at approved commit")
  return { approved, version, qualityRunId: qualityRun.id, cli: manifest.cli }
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
  console.log(`Publication gate passed: ${result.approved}, ${result.version}, Quality run ${result.qualityRunId}, shadcn ${result.cli}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
