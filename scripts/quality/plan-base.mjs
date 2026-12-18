// The base of a push to main for scripts/quality/plan.mjs: the head SHA of the newest earlier main push Quality run whose
// selected jobs ran to a conclusion (success or failure).
//
// Why not github.event.before: the Quality concurrency group keeps at most one pending run for main, and a newer push
// cancels the pending one before any of its jobs start (run 50083051873 for 8aa77592 was cancelled when run 50089008835
// for ec5ee0d2 was queued). A plan from before..head then checks only the newest push, and the cancelled push's range is
// never checked. With this base, a run that did not check its range adds it to the next run's range.
//
// Which earlier runs count (newest first, by run number, same workflow, event push, branch main):
//   - a run that is not completed (queued, waiting, in progress; also a re-run attempt in progress) does not count;
//   - a completed run counts only if its quality-summary artifact for its latest attempt (quality-summary-<run>-<attempt>,
//     scripts/verify/quality-summary.mjs) records selectedJobsConcluded: true, i.e. every job its plan selected ended in
//     success or failure. A run without that artifact (cancelled before its jobs ran, or stopped before quality-summary)
//     and a run whose selected jobs did not all conclude (a job skipped after a failed job it needs, a cancelled job) do
//     not count;
//   - the first run that counts gives the base. plan.mjs then requires the base to be in the clone and an ancestor of
//     the pushed head.
// GitHub requests (githubRequest in github-artifact.mjs) are retried twice on HTTP 5xx and network errors, and each
// attempt ends after REQUEST_TIMEOUT_MS.
// When the base cannot be determined, the result has base null and a reason, and plan.mjs selects every check: the token
// or the run identity is missing, a GitHub request fails (4xx, or 5xx or a network error after the retries) or returns
// invalid data, the current run does not match the
// pushed head, the summary artifact of a completed run has expired, is duplicated or fails verification, its verdict
// does not match the run or does not record selectedJobsConcluded (summaries made before this rule), or no earlier
// run among the newest 100 earlier main push runs counts.
import { githubRequest, verifiedArtifact } from "./github-artifact.mjs"

export const REPOSITORY = "ISSEI51/flow-design"
// The token is sent only to GitHub's REST API, or to a stub on the loopback address in tests.
const API_ROOT = /^(?:https:\/\/api\.github\.com|http:\/\/127\.0\.0\.1:[0-9]{1,5})$/
const SHA = /^[a-f0-9]{40}$/
const positive = (value) => Number.isSafeInteger(value) && value > 0
// The limit of each attempt of a GitHub request, including the body (the run list and the summary ZIP are small).
export const REQUEST_TIMEOUT_MS = 30_000

// retry: githubRequest's options (delaysMs, log, sleep, timeoutMs), for tests.
export function githubGet({ api, token, fetchImpl = fetch, retry = {} }) {
  return async (path) => {
    const result = await githubRequest(`${api}/repos/${REPOSITORY}${path}`, { headers: {
      Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    read: (response) => response.json(), label: `GET ${path}`, fetchImpl, timeoutMs: REQUEST_TIMEOUT_MS, ...retry })
    if (!result.ok) throw new Error(`GitHub API ${path} returned HTTP ${result.status}`)
    return result.body
  }
}

/**
 * Finds the base. get(path) reads the REST API below /repos/<owner>/<repo>; fetchSummary({ run, listing }) returns the
 * verified verdict.json text of the run's quality-summary artifact. Returns { base, baseRun, passedOver, reason }, with
 * base null and a reason when the base cannot be determined. passedOver lists the newer runs that did not count.
 */
export async function previousRunBase({ get, fetchSummary, runId, head }) {
  const passedOver = []
  const undetermined = (reason) => ({ base: null, baseRun: null, passedOver, reason })
  const entry = (run) => ({ id: run.id, number: run.run_number, attempt: run.run_attempt, headSha: run.head_sha,
    status: run.status, conclusion: run.conclusion ?? null })
  let current
  try {
    current = await get(`/actions/runs/${runId}`)
  } catch (error) { return undetermined(`the current run could not be read: ${error.message}`) }
  if (current?.id !== Number(runId) || current.head_sha !== head || current.event !== "push" || current.head_branch !== "main" ||
      !positive(current.workflow_id) || !positive(current.run_number)) {
    return undetermined(`the current run ${runId} is not a main push run of ${head} with a workflow and a run number`)
  }
  let listing
  try {
    listing = await get(`/actions/workflows/${current.workflow_id}/runs?branch=main&event=push&per_page=100`)
  } catch (error) { return undetermined(`the earlier runs could not be listed: ${error.message}`) }
  if (!Array.isArray(listing?.workflow_runs)) return undetermined("the run list has no workflow_runs")
  const earlier = listing.workflow_runs
    .filter((run) => run?.event === "push" && run.head_branch === "main" && Number.isSafeInteger(run.run_number) &&
      run.run_number < current.run_number)
    .sort((a, b) => b.run_number - a.run_number)
  for (const run of earlier) {
    if (!positive(run.id) || !positive(run.run_attempt) || !SHA.test(run.head_sha ?? "") || typeof run.status !== "string") {
      return undetermined(`run #${run.run_number} has an invalid ID, attempt, head SHA or status`)
    }
    if (run.status !== "completed") {
      passedOver.push({ ...entry(run), reason: "not completed" })
      continue
    }
    const name = `quality-summary-${run.id}-${run.run_attempt}`
    let artifacts
    try {
      artifacts = await get(`/actions/runs/${run.id}/artifacts?per_page=100`)
    } catch (error) { return undetermined(`the artifacts of run ${run.id} could not be listed: ${error.message}`) }
    if (!Array.isArray(artifacts?.artifacts) || artifacts.total_count !== artifacts.artifacts.length) {
      return undetermined(`the artifact list of run ${run.id} is incomplete`)
    }
    const matches = artifacts.artifacts.filter((item) => item?.name === name)
    if (matches.length === 0) {
      passedOver.push({ ...entry(run), reason: `no ${name} artifact: the run ended before its quality-summary job` })
      continue
    }
    if (matches.length > 1) return undetermined(`run ${run.id} has ${matches.length} artifacts named ${name}`)
    if (matches[0].expired !== false) {
      return undetermined(`${name} of run ${run.id} has expired, so whether its selected jobs concluded cannot be determined`)
    }
    let verdict
    try {
      verdict = JSON.parse(await fetchSummary({ run, listing: artifacts }))
    } catch (error) { return undetermined(`${name} of run ${run.id} could not be read: ${error.message}`) }
    if (verdict?.runId !== String(run.id) || verdict.runAttempt !== String(run.run_attempt) || verdict.sha !== run.head_sha) {
      return undetermined(`${name} of run ${run.id} does not belong to run ${run.id} attempt ${run.run_attempt} at ${run.head_sha}`)
    }
    if (typeof verdict.selectedJobsConcluded !== "boolean") {
      return undetermined(`${name} of run ${run.id} does not record selectedJobsConcluded (a summary made before the rule)`)
    }
    if (!verdict.selectedJobsConcluded) {
      passedOver.push({ ...entry(run), reason: "not every selected job ended in success or failure" })
      continue
    }
    return { base: run.head_sha, baseRun: entry(run), passedOver, reason: null }
  }
  return undetermined(`no earlier main push Quality run whose selected jobs ran to a conclusion among the ${earlier.length} ` +
    `listed earlier run(s)`)
}

/** previousRunBase with the workflow environment: GITHUB_TOKEN, GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID. */
export async function previousRunBaseFromEnv({ env, head, fetchImpl = fetch, retry = {} }) {
  const fail = (reason) => ({ base: null, baseRun: null, passedOver: [], reason })
  const api = env.GITHUB_API_URL || "https://api.github.com"
  if (!env.GITHUB_TOKEN) return fail("GITHUB_TOKEN is not set, so the earlier runs cannot be read")
  if (!API_ROOT.test(api)) return fail(`GITHUB_API_URL ${JSON.stringify(api)} is not the GitHub REST API`)
  if (env.GITHUB_REPOSITORY !== REPOSITORY) return fail(`GITHUB_REPOSITORY ${JSON.stringify(env.GITHUB_REPOSITORY ?? null)} is not ${REPOSITORY}`)
  if (!/^[1-9][0-9]*$/.test(env.GITHUB_RUN_ID ?? "")) return fail(`GITHUB_RUN_ID ${JSON.stringify(env.GITHUB_RUN_ID ?? null)} is not a run ID`)
  const get = githubGet({ api, token: env.GITHUB_TOKEN, fetchImpl, retry })
  const fetchSummary = async ({ run, listing }) => (await verifiedArtifact({ repository: REPOSITORY, token: env.GITHUB_TOKEN,
    get: async () => listing, fetchImpl, api, runId: run.id, attempt: run.run_attempt, sha: run.head_sha,
    prefix: "quality-summary", file: "verdict.json", retry: { timeoutMs: REQUEST_TIMEOUT_MS, ...retry } })).content
  try {
    return await previousRunBase({ get, fetchSummary, runId: env.GITHUB_RUN_ID, head })
  } catch (error) { return fail(`the earlier runs could not be searched: ${error.message}`) }
}
