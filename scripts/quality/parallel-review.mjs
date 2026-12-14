/** Protected GitHub Environment review for one exact parallel raw run. */
import { isDeepStrictEqual } from "node:util"
import { LANES } from "./parallel-selection.mjs"
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v)
const sha = /^[a-f0-9]{40}$/
const digest = /^sha256:[a-f0-9]{64}$/
const same = isDeepStrictEqual
const repositoryLink = (value, repo) => {
  try {
    const url = new URL(value)
    return url.protocol === "https:" && url.hostname === "github.com" && url.pathname.startsWith(`/${repo}/`) && !url.username && !url.password
  } catch { return false }
}

/** The artifact IDs and digests and the job IDs of all lanes in LANES, and all failure IDs, are review-bound. */
export function parallelReviewProblems({ env, checkout, environment, approvals, run, pull, jobs, reviewerAccess,
  artifacts, laneJobs, aggregateJob, reviewJob, failures, reviewNeed }) {
  const reasons = []
  const requiredLanes = Object.keys(LANES).sort()
  if (!same(artifacts.map((item) => item.lane).sort(), requiredLanes) ||
      !same(laneJobs.map((item) => item.lane).sort(), requiredLanes))
    reasons.push(`review does not contain exactly the ${requiredLanes.length} expected lanes`)
  const required = environment?.protection_rules?.filter((rule) => rule.type === "required_reviewers") ?? []
  if (environment?.name !== "linux-full-failure-review" || environment?.can_admins_bypass !== false || required.length !== 1 ||
      required[0].prevent_self_review !== true || !required[0].reviewers?.length) reasons.push("protected review Environment is not configured")
  if (reviewNeed !== "success" || reviewJob?.status !== "completed" || reviewJob?.conclusion !== "success") reasons.push("review job did not succeed")
  if (run?.id !== Number(env.GITHUB_RUN_ID) || run?.run_attempt !== Number(env.GITHUB_RUN_ATTEMPT) ||
      run?.repository?.full_name !== env.GITHUB_REPOSITORY || run?.event !== env.GITHUB_EVENT_NAME ||
      run?.head_sha !== artifacts[0]?.metadataSha) reasons.push("GitHub review run differs from raw attempt")
  if (env.GITHUB_EVENT_NAME === "pull_request" && (pull?.state !== "open" || pull?.head?.sha !== run?.head_sha ||
      pull?.merge_commit_sha !== checkout.head || pull?.base?.repo?.full_name !== env.GITHUB_REPOSITORY ||
      pull?.head?.repo?.full_name !== env.GITHUB_REPOSITORY)) reasons.push("reviewed PR identity differs")
  if (env.GITHUB_EVENT_NAME === "push" && env.GITHUB_REF !== "refs/heads/main") reasons.push("reviewed push ref differs")
  if (!Array.isArray(approvals)) return [...reasons, "approval history is missing"]
  const artifactSet = artifacts.map((a) => ({ lane: a.lane, id: a.id, digest: a.digest })).sort((a, b) => a.lane.localeCompare(b.lane, "en"))
  const matching = approvals.filter((approval) => {
    if (approval?.state !== "approved" || !approval.environments?.some((item) => item.id === environment?.id && item.name === environment?.name)) return false
    try { return same(JSON.parse(approval.comment).rawArtifacts, artifactSet) } catch { return false }
  })
  if (matching.length !== 1) return [...reasons, `expected exactly one approved review, got ${matching.length}`]
  const approval = matching[0]
  const registered = required[0]?.reviewers?.filter((item) => item.type === "User" &&
    item.reviewer?.id === approval.user?.id && item.reviewer?.login === approval.user?.login) ?? []
  if (registered.length !== 1) reasons.push("reviewer is not an explicitly required User")
  if (!Number.isInteger(approval.user?.id) || !Number.isInteger(run?.actor?.id) || !Number.isInteger(run?.triggering_actor?.id) ||
      approval.user.id === run.actor.id || approval.user.id === run.triggering_actor.id || approval.user.id === pull?.user?.id ||
      !["read", "write", "admin"].includes(reviewerAccess?.permission) ||
      reviewerAccess?.user?.id !== approval.user.id || reviewerAccess?.user?.login !== approval.user.login) reasons.push("reviewer identity or permission is invalid")
  let evidence
  try { evidence = JSON.parse(approval.comment) } catch { reasons.push("approval comment is not JSON") }
  if (!object(evidence) || Object.keys(evidence).sort().join() !==
      "aggregateJobId,attempt,failures,laneJobIds,rawArtifacts,repository,reviewJobId,runId,schema,sha,tree,workflow") return [...reasons, "approval comment schema is invalid"]
  if (evidence.schema !== 2 || evidence.repository !== env.GITHUB_REPOSITORY || evidence.workflow !== env.GITHUB_WORKFLOW_REF ||
      evidence.runId !== Number(env.GITHUB_RUN_ID) || evidence.attempt !== Number(env.GITHUB_RUN_ATTEMPT) ||
      evidence.sha !== checkout.head || evidence.tree !== checkout.tree || !sha.test(evidence.sha) || !sha.test(evidence.tree)) reasons.push("approval identifies a different checkout or attempt")
  const laneJobIds = Object.fromEntries(laneJobs.map((job) => [job.lane, job.id]).sort(([a], [b]) => a.localeCompare(b, "en")))
  if (!same(evidence.rawArtifacts, artifactSet) || !same(evidence.laneJobIds, laneJobIds) ||
      evidence.aggregateJobId !== aggregateJob?.id || evidence.reviewJobId !== reviewJob?.id ||
      artifacts.some((artifact) => !digest.test(artifact.digest) || artifact.digest !== `sha256:${artifact.zipSha256}`)) reasons.push("approval identifies different artifacts or jobs")
  if (!Array.isArray(evidence.failures) || evidence.failures.length !== failures.length) return [...reasons, "approval failure count differs from raw inventory"]
  const expected = new Set(failures.map((failure) => failure.id))
  const seen = new Set()
  for (const item of evidence.failures) {
    if (!object(item) || Object.keys(item).sort().join() !== "cause,classification,evidence,id,impact,knownIssue,productProof") { reasons.push("failure review schema is invalid"); continue }
    if (!expected.has(item.id) || seen.has(item.id)) reasons.push(`unknown or repeated failure ID ${item.id}`)
    seen.add(item.id)
    if (!["ci-environment", "test-definition", "minor-product"].includes(item.classification)) reasons.push(`unreviewable classification ${item.classification}`)
    if (typeof item.cause !== "string" || item.cause.trim().length < 20 || typeof item.impact !== "string" || item.impact.trim().length < 20) reasons.push(`cause or impact is unevaluated for ${item.id}`)
    if (!repositoryLink(item.evidence, env.GITHUB_REPOSITORY)) reasons.push(`repository evidence is missing for ${item.id}`)
    if (item.classification === "test-definition" ? !repositoryLink(item.productProof, env.GITHUB_REPOSITORY) || item.productProof === item.evidence : item.productProof !== null) reasons.push(`independent product proof is missing for ${item.id}`)
    if (item.classification === "minor-product" ? !repositoryLink(item.knownIssue, env.GITHUB_REPOSITORY) || !new URL(item.knownIssue).pathname.match(/\/issues\/[1-9][0-9]*$/) : item.knownIssue !== null) reasons.push(`known issue classification differs for ${item.id}`)
  }
  return reasons
}
