/** The raw full-run artifact is immutable. This module inventories its individual failed tests. */
import { createHash } from "node:crypto"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const sha = /^[a-f0-9]{40}$/
const hex = (value) => createHash("sha256").update(value).digest("hex")
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
const repositoryLink = (value, repo) => {
  try {
    const url = new URL(value)
    return url.protocol === "https:" && url.hostname === "github.com" && url.pathname.startsWith(`/${repo}/`) && !url.username && !url.password
  } catch { return false }
}

export function failureInventory(summary, artifact) {
  const failures = []
  for (const row of summary) {
    const counts = row.detail?.counts ?? {}
    if (counts.flaky || counts.interrupted || counts.didNotRun || row.detail?.pageErrors?.unexplained ||
        row.detail?.pageErrors?.consoleProduct || Object.values(row.detail?.vite ?? {}).some(Boolean) ||
        Object.values(row.detail?.anomalies ?? {}).some(Boolean)) throw new Error(`unreviewable result in ${row.step}`)
    const count = counts.failed ?? 0
    if (count) {
      if (!row.step.startsWith("test:") || row.step === "test:tokens" || row.exit !== 1) throw new Error(`invalid failed step ${row.step}`)
      const log = readFileSync(join(artifact, `out/run1-${row.step.replace(/:/g, "_")}.log`), "utf8")
      const matches = [...log.matchAll(/^\s+\d+\) (\[[^\]\n]+\] › [^\n]+)$/gm)].map((match) => match[1].trim())
      if (matches.length !== count || new Set(matches).size !== matches.length) throw new Error(`failed test inventory differs from ${row.step} count ${count}`)
      for (const name of matches) failures.push({ id: hex(`${row.step}\0${name}`), step: row.step, name })
    } else if (row.exit !== 0) throw new Error(`unreviewable exit in ${row.step}`)
  }
  if (!failures.length) throw new Error("no individual failed tests to evaluate")
  if (new Set(failures.map((failure) => failure.id)).size !== failures.length) throw new Error("duplicate failure ID")
  return failures
}

export function currentApprovals(approvals, environment, artifact) {
  if (!Array.isArray(approvals)) return []
  return approvals.filter((approval) => {
    if (approval?.state !== "approved" || !approval.environments?.some((item) =>
      item.id === environment?.id && item.name === environment?.name)) return false
    try {
      const comment = JSON.parse(approval.comment)
      return comment.rawArtifactId === artifact?.id && comment.rawArtifactDigest === artifact?.digest
    } catch { return false }
  })
}

/** GitHub's protected Environment approval, never a workflow input, is the authority. */
export function reviewProblems({ env, checkout, failures, environment, approvals, run, pull, jobs, artifact, reviewerAccess, reviewJob }) {
  const problems = []
  const required = environment?.protection_rules?.filter((rule) => rule.type === "required_reviewers") ?? []
  if (environment?.name !== "linux-full-failure-review" || environment?.can_admins_bypass !== false || required.length !== 1 ||
      required[0].prevent_self_review !== true || !required[0].reviewers?.length) problems.push("protected review Environment is not configured")
  if (run?.id !== Number(env.GITHUB_RUN_ID) || run?.run_attempt !== Number(env.GITHUB_RUN_ATTEMPT) ||
      run?.head_sha !== artifact?.metadataSha || run?.repository?.full_name !== env.GITHUB_REPOSITORY ||
      run?.event !== env.GITHUB_EVENT_NAME || !["pull_request", "push"].includes(run?.event)) problems.push("GitHub run attempt differs from the raw run")
  if (reviewJob !== "success") problems.push("review job did not complete successfully")
  const jobRows = jobs?.jobs
  const selectedJobs = (name) => Array.isArray(jobRows) ? jobRows.filter((job) => job.name === name) : []
  const rawJobs = selectedJobs("preview-full-run1")
  const reviewJobs = selectedJobs("preview-full-review")
  if (!Array.isArray(jobRows) || jobs.total_count !== jobRows.length || rawJobs.length !== 1 || reviewJobs.length !== 1 ||
      !Number.isSafeInteger(rawJobs[0]?.id) || rawJobs[0].id < 1 ||
      !Number.isSafeInteger(reviewJobs[0]?.id) || reviewJobs[0].id < 1 || rawJobs[0].id === reviewJobs[0].id ||
      ![[rawJobs[0], "failure"], [reviewJobs[0], "success"]].every(([job, conclusion]) =>
        job?.run_id === Number(env.GITHUB_RUN_ID) && job?.head_sha === artifact?.metadataSha &&
        job?.status === "completed" && job?.conclusion === conclusion)) problems.push("current-attempt raw or review job identity is invalid")
  if (env.GITHUB_EVENT_NAME === "pull_request" && (pull?.state !== "open" || pull?.base?.repo?.full_name !== env.GITHUB_REPOSITORY ||
      pull?.head?.repo?.full_name !== env.GITHUB_REPOSITORY || pull?.head?.sha !== artifact?.metadataSha ||
      pull?.merge_commit_sha !== env.GITHUB_SHA ||
      !Number.isInteger(pull?.user?.id))) problems.push("pull request does not identify the judged merge commit")
  if (env.GITHUB_EVENT_NAME === "push" && env.GITHUB_REF !== "refs/heads/main") problems.push("evaluated push is not on main")
  if (!Array.isArray(approvals)) return [...problems, "approval history is missing"]
  const matching = currentApprovals(approvals, environment, artifact)
  if (matching.length !== 1) return [...problems, `expected exactly one approved review, got ${matching.length}`]
  const approval = matching[0]
  // Only a User explicitly named by this Environment is supported. Team membership is not inferred.
  const registered = required[0]?.reviewers?.filter((item) => item.type === "User" &&
    item.reviewer?.id === approval.user?.id && item.reviewer?.login === approval.user?.login) ?? []
  if (registered.length !== 1) problems.push("reviewer is not an explicitly required User")
  if (!Number.isInteger(approval.user?.id) || !Number.isInteger(run?.actor?.id) || !Number.isInteger(run?.triggering_actor?.id) ||
      approval.user?.id === run.actor.id || approval.user?.id === run.triggering_actor.id || approval.user?.id === pull?.user?.id ||
      !["read", "write", "admin"].includes(reviewerAccess?.permission) ||
      reviewerAccess?.user?.id !== approval.user?.id || reviewerAccess?.user?.login !== approval.user?.login) {
    problems.push("reviewer identity or repository permission is invalid")
  }
  let evidence
  try { evidence = JSON.parse(approval.comment) } catch { problems.push("approval comment is not JSON") }
  if (!object(evidence) || Object.keys(evidence).sort().join() !== "attempt,failures,rawArtifactDigest,rawArtifactId,rawJobId,repository,reviewJobId,runId,schema,sha,tree,workflow") return [...problems, "approval comment schema is invalid"]
  if (evidence.schema !== 1 || evidence.repository !== env.GITHUB_REPOSITORY ||
      evidence.runId !== Number(env.GITHUB_RUN_ID) || evidence.attempt !== Number(env.GITHUB_RUN_ATTEMPT) ||
      evidence.sha !== env.GITHUB_SHA || evidence.tree !== checkout.tree ||
      evidence.workflow !== env.GITHUB_WORKFLOW_REF || !sha.test(evidence.sha) || !sha.test(evidence.tree)) problems.push("approval comment identifies a different checkout or attempt")
  if (evidence.rawArtifactId !== artifact?.id || evidence.rawArtifactDigest !== artifact?.digest ||
      artifact?.digest !== `sha256:${artifact?.zipSha256}` || evidence.rawJobId !== rawJobs[0]?.id ||
      evidence.reviewJobId !== reviewJobs[0]?.id) problems.push("approval comment identifies a different artifact or job")
  if (!Array.isArray(evidence.failures) || evidence.failures.length !== failures.length) return [...problems, "approval failure count differs from the raw inventory"]
  const expected = new Set(failures.map((failure) => failure.id))
  const seen = new Set()
  for (const item of evidence.failures) {
    if (!object(item) || Object.keys(item).sort().join() !== "cause,classification,evidence,id,impact,knownIssue,productProof") { problems.push("failure review schema is invalid"); continue }
    if (!expected.has(item.id) || seen.has(item.id)) problems.push(`unknown or repeated failure ID ${item.id}`)
    seen.add(item.id)
    if (!["ci-environment", "test-definition", "minor-product"].includes(item.classification)) problems.push(`unreviewable classification ${item.classification}`)
    if (typeof item.cause !== "string" || item.cause.trim().length < 20 || typeof item.impact !== "string" || item.impact.trim().length < 20) problems.push(`cause or impact is unevaluated for ${item.id}`)
    // Evidence is retained in the approved GitHub review. A same-repository issue records minor product impact.
    if (!repositoryLink(item.evidence, env.GITHUB_REPOSITORY)) problems.push(`repository evidence is missing for ${item.id}`)
    if (item.classification === "test-definition" ? !repositoryLink(item.productProof, env.GITHUB_REPOSITORY) || item.productProof === item.evidence : item.productProof !== null) problems.push(`independent product proof is missing for ${item.id}`)
    if (item.classification === "minor-product" ? !repositoryLink(item.knownIssue, env.GITHUB_REPOSITORY) || !new URL(item.knownIssue).pathname.match(/\/issues\/[1-9][0-9]*$/) : item.knownIssue !== null) problems.push(`known issue classification differs for ${item.id}`)
  }
  return problems
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  const artifact = process.argv[2]
  if (!artifact) throw new Error("usage: node scripts/quality/preview-failure-review.mjs <downloaded-run1-artifact>")
  const summary = readFileSync(join(artifact, "out/summary.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line))
  process.stdout.write(JSON.stringify(failureInventory(summary, artifact), null, 2) + "\n")
}
