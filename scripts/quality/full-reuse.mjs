/**
 * Reuse an earlier accepted full Preview result (the browser lanes of LANES) for a commit whose inspected content and
 * inspection conditions are shown to be identical, instead of running the browser lanes again.
 *
 * A source is the latest attempt of an earlier Quality run of this repository whose `preview-full` job succeeded with
 * `decision: "raw-pass"` (every test of the browser lanes passed; no failure, no review). The source's verdict artifact is
 * authenticated by its GitHub artifact ID and the SHA-256 of the downloaded ZIP, and each of its lane artifacts must be
 * listed in the source run with the ID and digest that the verdict records. A main push reuses only a main push source,
 * whose tested commit GitHub records as the run's head; a pull request run also reuses a pull request source. Reuse is
 * accepted only when:
 *
 * - same-tree: the source's tested tree is the candidate's tree (one Git tree object ID; this covers the product code,
 *   the tests, the lockfile, the Playwright config, the ledger and every CI script and workflow), or
 * - release-metadata: the trees differ only in release metadata (`registry/releases/manifest.json` and
 *   `registry/releases/v<version>-release-notes.md`), and
 *   - the source tree is rebuilt locally from the candidate tree and the source's blobs of those paths, and the rebuilt
 *     tree object ID equals the source's tree (which bytes differ is proved, not assumed),
 *   - no file the lanes read (PREVIEW_INPUT_PATHSPECS) mentions a release path (RELEASE_REFERENCE_PATTERN), and
 *   - the Preview production build of the candidate and of the rebuilt source tree are byte-identical; and
 * - every lane of the source ran on the GitHub runner image version of this run's reuse job.
 *
 * Reuse is attempted only on attempt 1 of a run, so "Re-run all jobs" always executes the browser lanes. The decision, the
 * candidates inspected and the identity evidence are written to proof.json, uploaded as the artifact
 * preview-reuse-<run>-<attempt>-proof, and checked again by the preview-full judge (command judge), which writes the
 * run's verdict.json with decision "reused-full".
 */
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { githubRequest, RequestDeadlineError, verifiedArtifact } from "./github-artifact.mjs"
import { LANES } from "./parallel-selection.mjs"
import { checkoutIdentity } from "./preview-full-ci.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
export const REPOSITORY = "ISSEI51/flow-design"
export const WORKFLOW_PATH = ".github/workflows/quality.yml"
export const REUSE_SCHEMA = 1
export const PROOF_PREFIX = "preview-reuse"
export const PROOF_SUFFIX = "proof"
// Quality's artifacts are kept 7 days (retention-days: 7); an older source cannot be authenticated.
export const SOURCE_WINDOW_DAYS = 7
// GitHub accepts a re-run of a workflow run up to 30 days after the run was created, and lists runs only by their creation
// time. A run created before the retention window can report a new result inside it (a re-run keeps its created_at), so
// the list covers this many days, and the search keeps the runs whose latest activity (updated_at) is inside the window.
export const RERUN_WINDOW_DAYS = 30
export const MAX_SOURCE_RUNS = 30
// The search accepts a source only if its verdict artifact is kept at least this long after the search, so that the
// preview-full judge (minutes later) and a "Re-run failed jobs" attempt of preview-full can still download it.
export const SEARCH_EXPIRY_MARGIN_MS = 6 * 3_600_000
// GITHUB_TOKEN may make 1,000 REST requests an hour per repository, shared with the judges of every running Quality run
// (parallel-full-ci.mjs). A search sends at most MAX_SEARCH_REQUESTS requests (a repeated GET is answered from a cache and
// not counted; each retry of a GET or a download after HTTP 5xx or a network error counts as one more request), and it is
// skipped when fewer than MIN_RATE_REMAINING requests remain before it starts.
export const MAX_SEARCH_REQUESTS = 150
// Every GitHub request of a search ends within this time after the search starts (githubRequest's deadline), so that the
// search step (timeout-minutes: 6) ends with search.json, and the decide and upload steps keep the proof, when a request
// hangs. The other work of the step (checkout state, tree listing, rebuild and scan) is local. A search usually takes 25-53 s.
export const SEARCH_TIME_LIMIT_MS = 240_000
// The run list of the retention window is read in pages of 100 up to this many pages; a longer list ends the search.
export const MAX_LIST_PAGES = 10
export const MIN_RATE_REMAINING = 300
// Only these paths may differ in a release-metadata reuse. They are written for a release (its date and notes) and read
// by the Registry build, the site and the release checks, which run again in every Quality run (static, site-browser,
// registry-install). No other path is release metadata, including the archived release folders.
export const RELEASE_METADATA = Object.freeze([
  /^registry\/releases\/manifest\.json$/,
  /^registry\/releases\/v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-release-notes\.md$/,
])
export const isReleaseMetadata = (path) => RELEASE_METADATA.some((pattern) => pattern.test(path))
// The files the browser lanes execute or read: the Preview app, tests and config, the Registry sources it imports, the
// vendored package, package.json, and the lane and judge scripts. A release path mentioned in any of them could make a
// lane depend on release metadata, so reuse across release metadata is refused.
export const PREVIEW_INPUT_PATHSPECS = Object.freeze(["preview", "registry", ":(exclude)registry/releases", "vendor",
  "package.json", "scripts/verify/*", "scripts/quality/parallel-*.mjs", "scripts/quality/preview-*.mjs",
  "scripts/quality/github-artifact.mjs"])
// The recovery after a failed reuse judgement, which ends its failure reason. A re-run attempt never reuses (searchCommand),
// so "Re-run all jobs" runs the browser lanes. "Re-run failed jobs" runs preview-full again with the same reuse proof.
export const REUSE_RECOVERY = "To run the browser lanes, use \"Re-run all jobs\": a re-run attempt does not reuse. \"Re-run failed jobs\" " +
  "repeats this reuse judgement with the same proof and passes only if the cause is gone."
export const RELEASE_REFERENCE_PATTERN = "registry/releases|releases/|release-notes|manifest\\.json|[\"'`]releases[\"'`]"
export const NOT_COMPARED = Object.freeze([
  "apt package versions that `playwright install --with-deps` installs (they also differ between lanes of one run)",
  "the date and time of the run",
  "runner hardware: CPU model, memory and region (they also differ between lanes of one run)",
  "code that only the Vite dev server runs, and files that lane code reads through a computed path or a directory listing: " +
    "the lanes test the Vite dev server, the build comparison covers the production build, and only the reference scan " +
    "(a text search of the lane inputs) covers these (release-metadata reuse only)",
])

const fullSha = /^[0-9a-f]{40}$/
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
const positive = (value) => Number.isSafeInteger(value) && value > 0
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const gitEnv = { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" }
const git = (repo, args, options = {}) => execFileSync("git", args, { cwd: repo, encoding: "utf8", env: { ...gitEnv, ...options.env },
  input: options.input, maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] })

/** `git ls-tree -r -z --full-tree` output as path -> { mode, type, sha }. */
export function parseLsTree(output) {
  const entries = new Map()
  for (const record of String(output).split("\0").filter(Boolean)) {
    const match = /^(\d{6}) (blob|commit) ([0-9a-f]{40})\t(.+)$/s.exec(record)
    if (!match) throw new Error(`unexpected git ls-tree record: ${record.slice(0, 120)}`)
    entries.set(match[4], { mode: match[1], type: match[2], sha: match[3] })
  }
  return entries
}

export const localTreeEntries = (repo, tree) => parseLsTree(git(repo, ["ls-tree", "-r", "-z", "--full-tree", tree]))

/** A complete recursive GitHub tree as path -> { mode, type, sha }; directories are left out as in git ls-tree -r. */
export function apiTreeEntries(response, tree) {
  if (!object(response) || response.sha !== tree || response.truncated !== false || !Array.isArray(response.tree))
    throw new Error(`GitHub tree ${tree} is missing, truncated or for another tree`)
  const entries = new Map()
  for (const entry of response.tree) {
    if (entry?.type === "tree") continue
    if (!/^\d{6}$/.test(entry?.mode ?? "") || !["blob", "commit"].includes(entry?.type) || !fullSha.test(entry?.sha ?? "") ||
        typeof entry?.path !== "string" || !entry.path || entries.has(entry.path)) throw new Error(`GitHub tree ${tree} has an invalid entry`)
    entries.set(entry.path, { mode: entry.mode, type: entry.type, sha: entry.sha })
  }
  return entries
}

/** Paths whose entry differs between two trees (added, removed, or another mode, type or object). */
export function treeDifferences(source, candidate) {
  const paths = [...new Set([...source.keys(), ...candidate.keys()])].sort()
  const same = (a, b) => a && b && a.mode === b.mode && a.type === b.type && a.sha === b.sha
  return paths.filter((path) => !same(source.get(path), candidate.get(path)))
    .map((path) => ({ path, source: source.get(path) ?? null, candidate: candidate.get(path) ?? null }))
}

/** same-tree (no difference), release-metadata (only release metadata differs) or different. */
export function classifyDifferences(differences) {
  if (differences.length === 0) return { kind: "same-tree", outside: [] }
  const outside = differences.filter(({ path }) => !isReleaseMetadata(path)).map(({ path }) => path)
  return { kind: outside.length ? "different" : "release-metadata", outside }
}

/** Problems of a source's preview-full verdict.json; an empty list means an accepted raw pass of the browser lanes. */
export function sourceVerdictProblems(verdict, { runId, attempt }) {
  const problems = []
  if (!object(verdict)) return ["verdict.json is not an object"]
  if (verdict.schemaVersion !== 2) problems.push("verdict schemaVersion is not 2")
  if (verdict.verdict !== "pass" || verdict.decision !== "raw-pass") problems.push(`verdict is ${verdict.verdict}/${verdict.decision}, not pass/raw-pass`)
  if (verdict.runId !== String(runId) || verdict.attempt !== String(attempt)) problems.push("verdict run or attempt differs from its artifact")
  if (verdict.repository !== REPOSITORY || typeof verdict.workflow !== "string" ||
      !verdict.workflow.startsWith(`${REPOSITORY}/${WORKFLOW_PATH}@`)) problems.push("verdict repository or workflow differs")
  if (!fullSha.test(verdict.sha ?? "") || !fullSha.test(verdict.tree ?? "")) problems.push("verdict sha or tree is invalid")
  if (verdict.rawOutcome !== "success") problems.push("verdict raw outcome is not success")
  for (const name of ["reasons", "rawReasons", "failedTests"])
    if (!Array.isArray(verdict[name]) || verdict[name].length) problems.push(`verdict ${name} is not an empty list`)
  const lanes = Array.isArray(verdict.lanes) ? verdict.lanes : []
  if (JSON.stringify(lanes.map((lane) => lane?.lane)) !== JSON.stringify(Object.keys(LANES))) problems.push("verdict lanes are not the lanes of LANES")
  for (const lane of lanes) {
    if (lane?.failures !== 0 || lane?.exitCode !== 0 || !positive(lane?.tests) || !Number.isSafeInteger(lane.skipped) ||
        lane.skipped < 0 || lane.tests !== lane.expected + lane.skipped ||
        !positive(lane?.artifact?.id) || !/^sha256:[0-9a-f]{64}$/.test(lane?.artifact?.digest ?? ""))
      problems.push(`verdict lane ${lane?.lane} is not a complete pass`)
  }
  const environments = verdict.runnerEnvironments?.lanes
  if (!Array.isArray(environments) || JSON.stringify(environments.map((lane) => lane?.lane)) !== JSON.stringify(Object.keys(LANES)) ||
      environments.some((lane) => typeof lane?.imageVersion !== "string" || !lane.imageVersion))
    problems.push("verdict runner image of each lane is not recorded")
  // The judges record pullRequestMerge (null for a main push) from the judge fix for superseded merge commits on;
  // earlier verdicts have no such field. Its merge commit and tree are the verdict's own sha and tree.
  const merge = verdict.pullRequestMerge
  if (merge !== undefined && merge !== null && (!object(merge) || typeof merge.superseded !== "boolean" ||
      merge.mergeCommit !== verdict.sha || merge.tree !== verdict.tree)) problems.push("verdict pullRequestMerge is invalid")
  return problems
}

/** The per-lane record of a source verdict that the proof keeps for a reviewer. */
export function sourceLanes(verdict) {
  const images = new Map((verdict.runnerEnvironments?.lanes ?? []).map((lane) => [lane.lane, lane.imageVersion]))
  return verdict.lanes.map((lane) => ({ lane: lane.lane, tests: lane.tests, expected: lane.expected, skipped: lane.skipped,
    failures: lane.failures, exitCode: lane.exitCode, artifact: { id: lane.artifact.id, digest: lane.artifact.digest },
    runtimeVersions: { packages: lane.runtimeVersions?.packages ?? null, browserVersions: lane.runtimeVersions?.browserVersions ?? null },
    imageVersion: images.get(lane.lane) ?? null }))
}

const reject = (reason, details = {}) => ({ ok: false, reason, ...details })

/**
 * The checks of a run that need no API request. Returns the reason the run cannot be a source, or null. With
 * completed: false, a run that has not completed passes: the search still reads it for failed tests of this run's inputs.
 */
export function runIdentityProblem(run, candidate, { completed = true } = {}) {
  if (!object(run) || !positive(run.id) || !positive(run.run_attempt)) return "run identity is invalid"
  if (run.id === Number(candidate.runId)) return "this run"
  if (run.repository?.full_name !== REPOSITORY || run.head_repository?.full_name !== REPOSITORY || run.path !== WORKFLOW_PATH)
    return "run is not a Quality run of this repository (fork or other workflow)"
  if (!["push", "pull_request"].includes(run.event) || (run.event === "push" && run.head_branch !== "main"))
    return `event ${run.event} on ${run.head_branch} is not a main push or a pull request`
  if (!fullSha.test(run.head_sha ?? "")) return "run head SHA is invalid"
  if (completed && run.status !== "completed") return "run is not completed"
  return null
}

/**
 * Problems of the source verdict's lane artifacts against the source run's artifact list: each lane's artifact
 * preview-full-<run>-<attempt>-<lane> is listed once, unexpired, with the ID and digest that the verdict records.
 */
export function laneArtifactProblems(listing, runId, attempt, lanes) {
  const problems = []
  for (const lane of lanes) {
    const name = `preview-full-${runId}-${attempt}-${lane.lane}`
    const items = listing.artifacts.filter((item) => item?.name === name)
    if (items.length !== 1) problems.push(`lane artifact ${name} is listed ${items.length} times`)
    else if (items[0].id !== lane.artifact.id || items[0].digest !== lane.artifact.digest)
      problems.push(`lane artifact ${name} is ${items[0].id} ${items[0].digest ?? "without a digest"}, not ${lane.artifact.id} ${lane.artifact.digest} as the verdict records`)
    else if (items[0].expired !== false) problems.push(`lane artifact ${name} is expired or has no expiry state`)
  }
  return problems
}

/**
 * Check one earlier Quality run as a source for the candidate. get is the GitHub REST reader of this repository and
 * fetchVerdict downloads and authenticates one verdict artifact. Returns { ok: true, source, comparison } or
 * { ok: false, reason }.
 */
export async function verifySourceRun({ run, get, fetchVerdict, candidate, candidateEntries, now = new Date(), minRemainingMs = 0 }) {
  const identity = runIdentityProblem(run, candidate)
  if (identity) return reject(identity)
  // GitHub's record of a push run holds the tested commit (head_sha). The record of a pull_request run holds only the PR
  // head; the merge commit it tested is named only by its own verdict artifact, which a workflow changed on a branch of
  // this repository could write. Only a pull request candidate reuses a pull request source.
  if (run.event !== "push" && candidate.event !== "pull_request")
    return reject(`a ${candidate.event ?? "unknown"} run reuses only a main push source, not a ${run.event} run`)
  // A push run's tested commit is its head; compare its tree before reading jobs and artifacts.
  if (run.event === "push" && fullSha.test(run.head_commit?.tree_id ?? "") && run.head_commit.tree_id !== candidate.tree) {
    const entries = apiTreeEntries(await get(`/git/trees/${run.head_commit.tree_id}?recursive=1`), run.head_commit.tree_id)
    const early = classifyDifferences(treeDifferences(entries, candidateEntries))
    if (early.kind === "different") return reject(`tree differs outside release metadata in ${early.outside.length} path(s), first ${early.outside.slice(0, 3).join(", ")}`)
  }
  const jobs = await get(`/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`)
  if (!Array.isArray(jobs?.jobs) || jobs.total_count !== jobs.jobs.length) return reject("job list of the latest attempt is incomplete")
  const judges = jobs.jobs.filter((job) => job?.name === "preview-full")
  if (judges.length !== 1) return reject(`latest attempt ${run.run_attempt} has ${judges.length} preview-full job(s)`)
  if (judges[0].status !== "completed" || judges[0].conclusion !== "success")
    return reject(`preview-full of latest attempt ${run.run_attempt} is ${judges[0].status}/${judges[0].conclusion}`)
  const listing = await get(`/actions/runs/${run.id}/artifacts?per_page=100`)
  if (!Array.isArray(listing?.artifacts) || listing.total_count !== listing.artifacts.length) return reject("artifact list is incomplete")
  const pattern = new RegExp(`^preview-full-${run.id}-([1-9][0-9]*)-verdict$`)
  const attempts = listing.artifacts.map((item) => Number(pattern.exec(item?.name ?? "")?.[1])).filter((n) => positive(n) && n <= run.run_attempt)
  if (!attempts.length) return reject("no preview-full verdict artifact")
  // The verdict of the latest attempt that ran preview-full: a "Re-run failed jobs" attempt keeps an earlier attempt's
  // successful preview-full job and its artifact; its judge required the lanes of its own attempt.
  const verdictAttempt = Math.max(...attempts)
  // An attempt that ran the browser lanes or the raw aggregate also ran preview-full, which uploads a verdict whether it passes
  // or fails. A later attempt with lane or raw-verdict artifacts and no verdict artifact therefore lost its verdict (it was
  // deleted), and an earlier attempt's pass would hide that attempt's result.
  const laterPattern = new RegExp(`^preview-full-${run.id}-([1-9][0-9]*)-(?:raw-verdict|${Object.keys(LANES).join("|")})$`)
  const later = listing.artifacts.map((item) => Number(laterPattern.exec(item?.name ?? "")?.[1]))
    .filter((n) => positive(n) && n > verdictAttempt && n <= run.run_attempt)
  if (later.length) return reject(`attempt ${Math.max(...later)} has lane or raw-verdict artifacts but no verdict artifact`)
  const verdictItems = listing.artifacts.filter((item) => item?.name === `preview-full-${run.id}-${verdictAttempt}-verdict`)
  const expiresAt = verdictItems.length === 1 ? Date.parse(verdictItems[0].expires_at ?? "") : NaN
  // The upload time of the verdict: findSource checks every run whose latest activity is after it (findSource).
  if (verdictItems.length === 1 && !Number.isFinite(Date.parse(verdictItems[0].created_at ?? "")))
    return reject(`verdict artifact of attempt ${verdictAttempt} has no creation time`)
  if (!Number.isFinite(expiresAt) || verdictItems[0].expired === true || expiresAt - now.getTime() < minRemainingMs)
    return reject(`verdict artifact of attempt ${verdictAttempt} expires at ${verdictItems[0]?.expires_at ?? "an unknown time"}, ` +
      `less than ${Math.round(minRemainingMs / 3_600_000)} h after ${now.toISOString()}`)
  const artifact = await fetchVerdict({ runId: run.id, attempt: verdictAttempt, metadataSha: run.head_sha })
  let verdict
  try { verdict = JSON.parse(artifact.content) } catch { return reject("verdict.json is not JSON") }
  // Each later rejection keeps the verdict, so that failureOnSameInputs does not download it again.
  const refuse = (reason) => reject(reason, { verdict, verdictAttempt })
  const problems = sourceVerdictProblems(verdict, { runId: run.id, attempt: verdictAttempt })
  if (problems.length) return refuse(problems.join("; "))
  // A pull request run's judge records its merge commit (an object); null is the record of a main push. Verdicts written
  // before the judges recorded pullRequestMerge have no such field.
  if (run.event === "pull_request" ? verdict.pullRequestMerge === null : object(verdict.pullRequestMerge))
    return refuse(`verdict pullRequestMerge ${verdict.pullRequestMerge === null ? "is null" : "is a merge record"} in a ${run.event} run`)
  const laneProblems = laneArtifactProblems(listing, run.id, verdictAttempt, verdict.lanes)
  if (laneProblems.length) return refuse(laneProblems.join("; "))
  // The tree is compared before the commit is read, so that a run of other inputs costs one request less.
  let differences = []
  if (verdict.tree !== candidate.tree)
    differences = treeDifferences(apiTreeEntries(await get(`/git/trees/${verdict.tree}?recursive=1`), verdict.tree), candidateEntries)
  const { kind, outside } = classifyDifferences(differences)
  if (kind === "different") return refuse(`tree differs outside release metadata in ${outside.length} path(s), first ${outside.slice(0, 3).join(", ")}`)
  // A judge accepts a pull request run whose merge commit GitHub replaced after the run started, and records that
  // merge commit as superseded. Its result is reused only for the same tree.
  if (verdict.pullRequestMerge?.superseded === true && kind !== "same-tree")
    return refuse(`verdict tested a superseded merge commit (the PR's merge commit is now ${verdict.pullRequestMerge.currentMergeCommit ?? "none"}); ` +
      "its result is reused only for the same tree")
  const commit = await get(`/commits/${verdict.sha}`)
  const parents = Array.isArray(commit?.parents) ? commit.parents.map((parent) => parent?.sha) : []
  if (commit?.sha !== verdict.sha || commit.commit?.tree?.sha !== verdict.tree) return refuse("verdict commit or tree differs from GitHub")
  if (run.event === "push" ? verdict.sha !== run.head_sha : parents.length !== 2 || parents[1] !== run.head_sha)
    return refuse("verdict commit is not the run's tested commit")
  const lanes = sourceLanes(verdict)
  const images = [...new Set(lanes.map((lane) => lane.imageVersion))]
  if (images.length !== 1 || images[0] !== candidate.image.version)
    return refuse(`runner image ${images.join(", ")} differs from this run's ${candidate.image.version}`)
  return { ok: true, comparison: { kind, differences }, source: {
    runId: run.id, runAttempt: run.run_attempt, event: run.event, headSha: run.head_sha, createdAt: run.created_at ?? null,
    previewFullJob: { id: judges[0].id, conclusion: judges[0].conclusion },
    verdictArtifact: { id: artifact.id, name: artifact.name, digest: artifact.digest, attempt: verdictAttempt, createdAt: verdictItems[0].created_at },
    verdict: { decision: verdict.decision, runId: verdict.runId, attempt: verdict.attempt, workflow: verdict.workflow,
      sha: verdict.sha, tree: verdict.tree },
    imageVersion: images[0], lanes } }
}

/**
 * The highest attempt (at most the run's attempt) that has an unexpired artifact <prefix>-<run>-<attempt>-<suffix>. An
 * expired artifact counts as no record. Quality keeps every verdict artifact for the same number of days
 * (retention-days: 7), so an expired record was uploaded before any verdict the search can still use as a source
 * (verifySourceRun refuses an expired verdict): its result was reported before the source's pass.
 */
function artifactAttempt(listing, run, prefix, suffix) {
  const pattern = new RegExp(`^${prefix}-${run.id}-([1-9][0-9]*)-${suffix}$`)
  const attempts = (Array.isArray(listing?.artifacts) ? listing.artifacts : []).filter((item) => item?.expired !== true)
    .map((item) => Number(pattern.exec(item?.name ?? "")?.[1])).filter((n) => positive(n) && n <= run.run_attempt)
  return attempts.length ? Math.max(...attempts) : null
}

/**
 * Thrown when a search would send more than MAX_SEARCH_REQUESTS requests, or when one of its requests reaches the time
 * limit (SEARCH_TIME_LIMIT_MS); the search then ends without a source.
 */
export class SearchBudgetError extends Error {}

/**
 * Whether a run that is not the source reported a result other than a pass for the lane inputs of this run (the same
 * tree, or a tree that differs only in release metadata). The search reads runs by their latest activity (updated_at),
 * newest first, so such a run reported its result after any source the search would find; the older pass of the same
 * inputs is then not reused, and the browser lanes run again. The run need not have completed: a run whose raw failure
 * waits for review, and a run whose re-run is in progress, have already reported their result.
 *
 * A result is a pass when its verdict is "pass" and it lists no failed test and no reason (raw-pass, reused-full and a
 * passing raw aggregate). Anything else blocks: failed tests (including evaluated-failures), raw-invalid without a failed
 * test (a lane that exited non-zero), and error (for example a lane that timed out, whose record has no tree). A verdict of
 * a reuse judge that did not pass (decision reused-full, for example after an HTTP error of the GitHub API) is no result:
 * no lane ran in that attempt, so no test of these inputs ran; it is read as no verdict. The
 * verdict of the latest preview-full is read; the raw verdict of the latest aggregate (preview-full-run1) is read too
 * when the verdict is missing or cannot be read, when it is not a pass and has no tree, or when it is older than the raw
 * verdict. The verdict of the latest scoped judge (preview-scoped) is read too: a scoped run tests the lanes of its
 * planned groups, and a result other than a pass there is a result for tests of the same inputs. An expired artifact
 * counts as no record (artifactAttempt). The tree is that of a record (a judge's error records its tested tree too,
 * parallel-full-ci.mjs errorInputs), or else the head tree of a push run. A run whose tree is unknown blocks, unless it
 * was cancelled and superseded: a newer run of the same event and branch exists, and a pull request run cancelled by a
 * newer push tested an older head (its records written before errorInputs have no tree). A run with no record (a run
 * cancelled before its aggregate) does not block. A record that is listed but cannot be downloaded or parsed blocks,
 * unless the run's tree is known to differ outside release metadata or is unknown in a cancelled, superseded run. Any
 * other error is thrown, and the search treats the run as blocking. Returns null or a description of the result.
 */
export async function failureOnSameInputs({ run, rejection = {}, get, fetchVerdict, candidate, candidateEntries, superseded = false }) {
  if (runIdentityProblem(run, candidate, { completed: false })) return null
  const differs = async (tree) => tree !== candidate.tree &&
    classifyDifferences(treeDifferences(apiTreeEntries(await get(`/git/trees/${tree}?recursive=1`), tree), candidateEntries)).kind === "different"
  // A push run tests its head commit; a head tree that differs outside release metadata is other inputs (no download).
  const headTree = run.event === "push" && fullSha.test(run.head_commit?.tree_id ?? "") ? run.head_commit.tree_id : null
  if (headTree && await differs(headTree)) return null
  const listing = await get(`/actions/runs/${run.id}/artifacts?per_page=100`)
  if (!Array.isArray(listing?.artifacts) || listing.total_count !== listing.artifacts.length) throw new Error("artifact list is incomplete")
  const unreadable = []
  // record: "verdict" and "raw-verdict" (preview-full-<run>-<attempt>-<suffix>), "scoped-verdict" (preview-scoped-…-verdict).
  const read = async (prefix, suffix, attempt) => {
    const record = prefix === "preview-scoped" ? "scoped-verdict" : suffix
    if (record === "verdict" && object(rejection.verdict) && rejection.verdictAttempt === attempt) return { suffix: record, attempt, value: rejection.verdict }
    try {
      const content = (await fetchVerdict({ runId: run.id, attempt, metadataSha: run.head_sha, prefix, suffix, file: `${suffix}.json` })).content
      const value = JSON.parse(content)
      if (!object(value)) throw new Error(`${suffix}.json is not an object`)
      return { suffix: record, attempt, value }
    } catch (error) {
      if (error instanceof SearchBudgetError) throw error
      unreadable.push(`${record} of attempt ${attempt}: ${String(error?.message ?? error).slice(0, 200)}`)
      return null
    }
  }
  const empty = (list) => list === undefined || (Array.isArray(list) && list.length === 0)
  const passed = (value) => value.verdict === "pass" && empty(value.failedTests) && empty(value.reasons) && empty(value.rawReasons)
  const treeOf = (value) => fullSha.test(value.tree ?? "") ? value.tree : null
  const verdictAttempt = artifactAttempt(listing, run, "preview-full", "verdict")
  const rawAttempt = artifactAttempt(listing, run, "preview-full", "raw-verdict")
  const scopedAttempt = artifactAttempt(listing, run, "preview-scoped", "verdict")
  const records = []
  // A failed reuse judge ran no lane: its verdict is no result for these inputs (a reuse judge that passed is a pass).
  const laneResult = (record) => !(record && record.value.decision === "reused-full" && !passed(record.value))
  if (verdictAttempt) {
    const record = await read("preview-full", "verdict", verdictAttempt)
    if (laneResult(record)) records.push(record)
  }
  const verdict = records[0]?.value
  if (rawAttempt && (!verdict || (!passed(verdict) && !treeOf(verdict)) || rawAttempt > verdictAttempt)) records.push(await read("preview-full", "raw-verdict", rawAttempt))
  if (scopedAttempt) records.push(await read("preview-scoped", "verdict", scopedAttempt))
  const readable = records.filter(Boolean)
  const notPassed = readable.filter((record) => !passed(record.value))
  if (!notPassed.length && !unreadable.length) return null
  const tree = [...notPassed, ...readable].map((record) => treeOf(record.value)).find(Boolean) ?? headTree
  if (tree && await differs(tree)) return null
  if (tree === null && superseded && run.conclusion === "cancelled") return null
  const kind = tree === null ? "unknown tree" : tree === candidate.tree ? "same-tree" : "release-metadata"
  const record = notPassed.find((item) => Array.isArray(item.value.failedTests) && item.value.failedTests.length > 0) ?? notPassed[0]
  if (record) return { runId: run.id, attempt: record.attempt, record: record.suffix, verdict: record.value.verdict ?? null,
    decision: record.value.decision ?? null, tree, kind, failedTests: Array.isArray(record.value.failedTests) ? record.value.failedTests.length : null }
  return { runId: run.id, attempt: null, record: null, verdict: null, decision: null, tree, kind, unreadable }
}

const windowStart = (now, days) => new Date(now.getTime() - days * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z")
// The latest activity of a run: the last change of its state, which a re-run also updates.
const activity = (run) => Date.parse(run?.updated_at ?? run?.created_at ?? "") || 0
const newestFirst = (a, b) => activity(b) - activity(a) || b.id - a.id

/** Whether a run is superseded: a newer run of the same event and branch is in the list. */
function supersededIn(runs) {
  const key = (run) => `${run?.event}\u0000${run?.head_repository?.full_name}\u0000${run?.head_branch}`
  const newest = new Map()
  for (const run of runs) if (!newest.has(key(run)) || run.id > newest.get(key(run))) newest.set(key(run), run.id)
  return (run) => newest.get(key(run)) !== run?.id
}

/**
 * The Quality runs created within RERUN_WINDOW_DAYS before now: every page of GitHub's list, which is read so that a run
 * created before the retention window and re-run inside it is not left out. GitHub pages the list by offset, so a run
 * created between two page reads moves one run onto the next page and leaves the newest run on none. A list that is not
 * complete is therefore read once more from the first page (with { fresh: true }, past the cache of searchRequests).
 * Returns { runs, total, pages, readings, listedSince }, with stopped (and no runs) when the second reading is not
 * complete either.
 */
export async function listQualityRuns({ get, now = new Date() }) {
  const listedSince = windowStart(now, RERUN_WINDOW_DAYS)
  const query = `/actions/workflows/quality.yml/runs?per_page=100&created=${encodeURIComponent(`>=${listedSince}`)}`
  let last = null
  for (let readings = 1; readings <= 2; readings += 1) {
    const byId = new Map()
    let total = null
    let pages = 0
    while (pages < MAX_LIST_PAGES) {
      pages += 1
      const listing = await get(pages === 1 ? query : `${query}&page=${pages}`, { fresh: readings > 1 })
      if (!Array.isArray(listing?.workflow_runs)) throw new Error("Quality run list is missing")
      total = Number.isInteger(listing.total_count) ? listing.total_count : null
      for (const run of listing.workflow_runs) if (positive(run?.id)) byId.set(run.id, run)
      if (total === null || byId.size >= total || listing.workflow_runs.length === 0) break
    }
    last = { listedSince, total, pages, readings, listed: byId.size }
    if (total !== null && byId.size >= total) return { ...last, runs: [...byId.values()] }
  }
  return { ...last, stopped: `the Quality run list is incomplete: ${last.listed} of ${last.total ?? "an unknown number of"} runs listed in ` +
    `${last.pages} page(s), read ${last.readings} times` }
}

/**
 * The reuse judge's repeat of the search's check after the source (findSource, afterSource): a run whose latest activity
 * is at or after the upload of the source's verdict and that reported a result other than a pass for these lane inputs
 * (failureOnSameInputs) stops the reuse. The search checks these runs only up to its own time, and preview-full runs
 * later: minutes later in the same attempt, or days later after "Re-run failed jobs". The source run is checked too (a
 * later attempt of it can have failed); this run is left out (runIdentityProblem), since an earlier attempt's judgement
 * of it is not another result. A list that is not complete throws. Returns { checked, failure }.
 */
export async function failureAfterSource({ get, fetchVerdict, candidate, candidateEntries, source, now = new Date() }) {
  const uploaded = Date.parse(source?.verdictArtifact?.createdAt ?? "")
  if (!Number.isFinite(uploaded)) throw new Error("the source's verdict artifact has no creation time")
  const list = await listQualityRuns({ get, now })
  if (list.stopped) throw new Error(`runs active after the source's verdict cannot be checked: ${list.stopped}`)
  const supersededRun = supersededIn(list.runs)
  const runs = list.runs.filter((run) => activity(run) >= uploaded && runIdentityProblem(run, candidate, { completed: false }) === null)
    .sort(newestFirst)
  for (const run of runs) {
    const failure = await failureOnSameInputs({ run, get, fetchVerdict, candidate, candidateEntries, superseded: supersededRun(run) })
    if (failure) return { checked: runs.length, failure }
  }
  return { checked: runs.length, failure: null }
}

/**
 * Search the Quality runs active in the artifact retention window (latest activity, updated_at, within SOURCE_WINDOW_DAYS;
 * created within RERUN_WINDOW_DAYS) for a source, by their latest activity (the last change of the run's state, which a
 * re-run also updates), newest first. Runs that have not completed are read
 * too, for failed tests of this run's inputs (failureOnSameInputs), but are never a source. The runs that fail the checks
 * without an API request (runIdentityProblem: this run, a fork, another workflow, an event other than a main push or a
 * pull request) are left out before the limit of MAX_SOURCE_RUNS, so that they do not use it up; their number is
 * recorded in window.skipped. A scoped or cancelled run still counts, because only its jobs and artifacts show that.
 */
export async function findSource({ get, fetchVerdict, candidate, candidateEntries, now = new Date(), log = () => {} }) {
  const since = windowStart(now, SOURCE_WINDOW_DAYS)
  const list = await listQualityRuns({ get, now })
  const { listedSince, total, pages, readings } = list
  if (list.stopped) {
    const window = { since, listedSince, days: SOURCE_WINDOW_DAYS, rerunDays: RERUN_WINDOW_DAYS, maxRuns: MAX_SOURCE_RUNS, total, pages, readings,
      listed: list.listed, outsideWindow: 0, skipped: 0, inspected: 0 }
    return { found: null, inspected: [], window, stopped: list.stopped }
  }
  const all = list.runs
  // A run whose latest activity is before the retention window has no record that can still be read or authenticated.
  const listed = all.filter((run) => activity(run) >= Date.parse(since)).sort(newestFirst)
  const supersededRun = supersededIn(all)
  const eligible = listed.filter((run) => runIdentityProblem(run, candidate, { completed: false }) === null)
  const runs = eligible.slice(0, MAX_SOURCE_RUNS)
  const window = { since, listedSince, days: SOURCE_WINDOW_DAYS, rerunDays: RERUN_WINDOW_DAYS, maxRuns: MAX_SOURCE_RUNS, total, pages, readings,
    listed: all.length, outsideWindow: all.length - listed.length, skipped: listed.length - eligible.length, inspected: runs.length }
  const inspected = []
  for (const [index, run] of runs.entries()) {
    let result
    try { result = await verifySourceRun({ run, get, fetchVerdict, candidate, candidateEntries, now, minRemainingMs: SEARCH_EXPIRY_MARGIN_MS }) }
    catch (error) {
      if (error instanceof SearchBudgetError) return { found: null, inspected, window, stopped: error.message }
      result = reject(`error: ${String(error?.message ?? error).slice(0, 300)}`)
    }
    const entry = { runId: run?.id ?? null, attempt: run?.run_attempt ?? null, event: run?.event ?? null,
      headSha: run?.head_sha ?? null, result: result.ok ? `source (${result.comparison.kind})` : "not used", reason: result.ok ? null : result.reason }
    inspected.push(entry)
    if (!result.ok) {
      // A newer run of the same lane inputs that reported failed tests stops the search, and so does an error of this check.
      let failure = null
      try { failure = await failureOnSameInputs({ run, rejection: result, get, fetchVerdict, candidate, candidateEntries, superseded: supersededRun(run) }) }
      catch (error) {
        if (error instanceof SearchBudgetError) return { found: null, inspected, window, stopped: error.message }
        failure = { runId: run?.id ?? null, error: String(error?.message ?? error).slice(0, 300) }
      }
      if (failure) {
        entry.result = "blocks reuse"
        entry.failure = failure
        log(`source candidate run ${entry.runId} attempt ${entry.attempt} (${entry.event}): blocks reuse: ${JSON.stringify(failure)}`)
        return { found: null, blocked: failure, inspected, window }
      }
    }
    log(`source candidate run ${entry.runId} attempt ${entry.attempt} (${entry.event}): ${entry.result}${entry.reason ? `: ${entry.reason}` : ""}`)
    if (result.ok) return afterSource({ found: result, later: eligible.slice(index + 1), inspected, window })
  }
  return { found: null, inspected, window }

  // The order is the latest activity of the whole run, which can change after the source's verdict (a job that finished
  // later, such as quality-summary, or a re-run of another job). A run whose latest activity is after the source's verdict
  // was uploaded may have reported a result after it, although it comes after the source in the order: every such run is
  // checked for a result other than a pass for these lane inputs before the source is used (no limit of MAX_SOURCE_RUNS;
  // the request budget applies).
  async function afterSource({ found, later, inspected, window }) {
    const uploaded = Date.parse(found.source.verdictArtifact.createdAt)
    const checked = later.filter((run) => activity(run) >= uploaded)
    window.afterSource = checked.length
    for (const run of checked) {
      let failure = null
      try { failure = await failureOnSameInputs({ run, get, fetchVerdict, candidate, candidateEntries, superseded: supersededRun(run) }) }
      catch (error) {
        if (error instanceof SearchBudgetError) return { found: null, inspected, window, stopped: error.message }
        failure = { runId: run?.id ?? null, error: String(error?.message ?? error).slice(0, 300) }
      }
      const entry = { runId: run?.id ?? null, attempt: run?.run_attempt ?? null, event: run?.event ?? null, headSha: run?.head_sha ?? null,
        result: failure ? "blocks reuse" : "no other result after the source", reason: `active after the verdict of source run ${found.source.runId}` }
      inspected.push(entry)
      if (failure) {
        entry.failure = { ...failure, afterSource: found.source.runId }
        log(`run ${entry.runId} attempt ${entry.attempt} (${entry.event}), active after the source's verdict: blocks reuse: ${JSON.stringify(failure)}`)
        return { found: null, blocked: entry.failure, inspected, window }
      }
    }
    return { found, inspected, window }
  }
}

/**
 * Rebuild the source tree from the candidate tree and the source's blobs of the differing paths, in a temporary index.
 * Each blob is written with git hash-object, so its object ID is checked against its bytes. The source files are also
 * written under filesDir for the build comparison.
 */
export async function rebuildSourceTree({ repo, candidateTree, differences, get, dir }) {
  const files = []
  mkdirSync(dir, { recursive: true })
  const index = join(dir, "source.index")
  rmSync(index, { force: true })
  git(repo, ["read-tree", candidateTree], { env: { GIT_INDEX_FILE: index } })
  for (const { path, source, candidate } of differences) {
    if (!isReleaseMetadata(path)) throw new Error(`${path} is not release metadata`)
    if (!source) {
      git(repo, ["update-index", "--force-remove", "--", path], { env: { GIT_INDEX_FILE: index } })
      files.push({ path, sha: null, size: null, inCandidate: Boolean(candidate) })
      continue
    }
    if (source.type !== "blob" || !/^100(644|755)$/.test(source.mode)) throw new Error(`${path} is not a regular file in the source`)
    const blob = await get(`/git/blobs/${source.sha}`)
    if (blob?.sha !== source.sha || blob.encoding !== "base64" || typeof blob.content !== "string") throw new Error(`blob of ${path} is missing`)
    const bytes = Buffer.from(blob.content, "base64")
    const written = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: repo, input: bytes, env: gitEnv, encoding: "utf8" }).trim()
    if (written !== source.sha) throw new Error(`blob of ${path} hashes to ${written}, not ${source.sha}`)
    git(repo, ["update-index", "--add", "--cacheinfo", `${source.mode},${source.sha},${path}`], { env: { GIT_INDEX_FILE: index } })
    const target = join(dir, "source-files", path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
    files.push({ path, sha: source.sha, size: bytes.length, inCandidate: Boolean(candidate) })
  }
  const tree = git(repo, ["write-tree"], { env: { GIT_INDEX_FILE: index } }).trim()
  rmSync(index, { force: true })
  return { tree, files }
}

/** Search the lane inputs of the checkout for a mention of a release path. */
export function scanReleaseReferences(repo) {
  const files = git(repo, ["ls-files", "-z", "--", ...PREVIEW_INPUT_PATHSPECS]).split("\0").filter(Boolean).length
  const result = spawnSync("git", ["grep", "-n", "-I", "-E", "-e", RELEASE_REFERENCE_PATTERN, "--", ...PREVIEW_INPUT_PATHSPECS],
    { cwd: repo, encoding: "utf8", env: gitEnv, maxBuffer: 16 * 1024 * 1024 })
  if (result.status !== 0 && result.status !== 1) throw new Error(`git grep failed with exit ${result.status}: ${result.stderr}`)
  const matches = result.status === 0 ? result.stdout.split("\n").filter(Boolean).map((line) => line.slice(0, 300)) : []
  return { pattern: RELEASE_REFERENCE_PATTERN, pathspecs: [...PREVIEW_INPUT_PATHSPECS], files, matches }
}

/** SHA-256 of each file of a build directory and of the sorted list. */
export function buildDigest(dir) {
  const files = []
  const walk = (current) => {
    for (const name of readdirSync(current).sort()) {
      const path = join(current, name)
      if (statSync(path).isDirectory()) walk(path)
      else {
        const bytes = readFileSync(path)
        files.push({ path: relative(dir, path), size: bytes.length, sha256: sha256(bytes) })
      }
    }
  }
  walk(dir)
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { files: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0), sha256: sha256(JSON.stringify(files)), list: files }
}

/**
 * Build the Preview of the candidate checkout, then of the rebuilt source (the source files written over the differing
 * paths), and restore the checkout. The checkout must be clean before and after.
 */
export function compareBuilds({ repo, dir, files, build }) {
  const status = () => git(repo, ["status", "--porcelain", "--untracked-files=all"]).trim()
  if (status()) throw new Error("checkout is not clean before the build comparison")
  const candidate = build(join(dir, "build-candidate"))
  let source
  try {
    for (const file of files) {
      const target = join(repo, file.path)
      if (file.sha === null) rmSync(target, { force: true })
      else {
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, readFileSync(join(dir, "source-files", file.path)))
      }
    }
    source = build(join(dir, "build-source"))
  } finally {
    const tracked = files.filter((file) => file.inCandidate).map((file) => file.path)
    if (tracked.length) git(repo, ["checkout", "HEAD", "--", ...tracked])
    for (const file of files) if (!file.inCandidate) rmSync(join(repo, file.path), { force: true })
  }
  if (status()) throw new Error("checkout is not clean after the build comparison")
  return { candidate: { files: candidate.files, bytes: candidate.bytes, sha256: candidate.sha256 },
    source: { files: source.files, bytes: source.bytes, sha256: source.sha256 }, equal: candidate.sha256 === source.sha256 }
}

function viteBuild(repo) {
  return (outDir) => {
    execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--config", "preview/vite.config.ts", "--outDir", outDir,
      "--emptyOutDir", "--logLevel", "warn"], { cwd: repo, stdio: ["ignore", "inherit", "inherit"] })
    return buildDigest(outDir)
  }
}

const API = "https://api.github.com"
const apiHeaders = (token) => ({ Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" })

/**
 * GET of the REST API below /repos/<REPOSITORY>, through githubRequest: a bounded retry on HTTP 5xx and network errors,
 * 3 attempts of at most 30 s each (REQUEST_TIMEOUT_MS). request: githubRequest's options for every GET (the search's
 * deadline; fetchImpl, delaysMs, log and sleep in tests). onRetry: see searchRequests.
 */
export const getJson = (token, { api = API, request = {} } = {}) => async (path, { onRetry } = {}) => {
  const result = await githubRequest(`${api}/repos/${REPOSITORY}${path}`, { headers: apiHeaders(token),
    read: (response) => response.json(), label: `GET ${path}`, ...request, onRetry })
  if (!result.ok) throw new Error(`GitHub API ${path} returned HTTP ${result.status}`)
  return result.body
}

// The artifact list that verifiedArtifact reads goes through get: pass the counted get of searchRequests, so that the list
// counts against the request limit and is answered from its cache when failureOnSameInputs read it already. The download
// goes through githubRequest with request's options; onRetry: see searchRequests.
const verdictFetcher = ({ token, get, api = API, request = {} }) =>
  ({ runId, attempt, metadataSha, prefix = "preview-full", suffix = "verdict", file = `${suffix}.json`, onRetry }) =>
    verifiedArtifact({ repository: REPOSITORY, token, get, api, runId, attempt, sha: metadataSha, metadataSha, prefix, suffix, file,
      retry: { ...request, onRetry } })

/** The core REST limit of the token (GET /rate_limit does not count against it), or null if it cannot be read. */
const rateLimitOf = (token, { api = API, request = {} } = {}) => async () => {
  try {
    const result = await githubRequest(`${api}/rate_limit`, { headers: apiHeaders(token), read: (response) => response.json(),
      label: "GET /rate_limit", ...request })
    const core = result.ok ? result.body?.resources?.core : null
    return Number.isSafeInteger(core?.remaining) ? { limit: core.limit ?? null, remaining: core.remaining, reset: core.reset ?? null } : null
  } catch { return null }
}

/**
 * The GitHub requests of one search. A repeated GET is answered from a cache. Each GET sent, each artifact download and
 * each retry of either counts against the budget; a request past it throws SearchBudgetError. get(path, { onRetry }) and
 * fetchArtifact({ ...args, onRetry }) call onRetry before each retry (githubRequest), which counts it. A request that
 * reaches the search's deadline (RequestDeadlineError) also throws SearchBudgetError, so the search ends without a source.
 */
export function searchRequests(get, limit = MAX_SEARCH_REQUESTS) {
  const budget = { limit, used: 0 }
  const spend = () => {
    if (budget.used >= budget.limit) throw new SearchBudgetError(`request budget of ${budget.limit} GitHub API requests reached`)
    budget.used += 1
  }
  const timeLimit = (error) => {
    throw error instanceof RequestDeadlineError ? new SearchBudgetError(`time limit of the search reached: ${error.message}`, { cause: error }) : error
  }
  const cache = new Map()
  return {
    budget,
    // { fresh: true } sends the GET again although it is cached (the second reading of the run list).
    get: async (path, { fresh = false } = {}) => {
      if (fresh || !cache.has(path)) { spend(); cache.set(path, (async () => get(path, { onRetry: spend }))().catch(timeLimit)) }
      return structuredClone(await cache.get(path))
    },
    counted: (fetchArtifact) => async (args) => { spend(); return (async () => fetchArtifact({ ...args, onRetry: spend }))().catch(timeLimit) },
  }
}

function checkoutState(repo) {
  return { head: git(repo, ["rev-parse", "HEAD"]).trim(), tree: git(repo, ["rev-parse", "HEAD^{tree}"]).trim(),
    dirty: git(repo, ["status", "--porcelain"]).trim().split("\n").filter(Boolean).length }
}

export function candidateOf(env, checkout) {
  if (env.GITHUB_REPOSITORY !== REPOSITORY || !fullSha.test(env.GITHUB_SHA ?? "") || checkout.head !== env.GITHUB_SHA ||
      checkout.dirty !== 0 || !fullSha.test(checkout.tree ?? "") || !/^[1-9]\d*$/.test(env.GITHUB_RUN_ID ?? "") ||
      !/^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT ?? "")) throw new Error("reuse checkout or run identity is invalid")
  return { repository: env.GITHUB_REPOSITORY, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, event: env.GITHUB_EVENT_NAME ?? null,
    ref: env.GITHUB_REF ?? null, sha: checkout.head, tree: checkout.tree,
    image: { os: env.ImageOS || null, version: env.ImageVersion || null } }
}

const writeJson = (path, value) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(value, null, 2) + "\n") }
const output = (env, values) => { if (env.GITHUB_OUTPUT) for (const [key, value] of Object.entries(values)) appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`) }
const summary = (env, text) => { try { if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text) } catch {} }

/** One line of job-summary text: a reason from a caught error can hold line breaks, which would end a table row early. */
export const summaryText = (text) => String(text ?? "").replace(/[\r\n]+/g, " ")

export function proofMarkdown(proof) {
  const lines = ["## Full Preview result reuse", ""]
  if (proof.reuse) {
    const s = proof.source
    lines.push(`Reused: run ${s.runId} attempt ${s.verdictArtifact.attempt} (${s.event}), decision ${s.verdict.decision}, ` +
      `tree ${s.verdict.tree}; this run's tree ${proof.candidate.tree}; comparison ${proof.comparison.kind}.`, "")
    lines.push("| check | source | this run |", "| --- | --- | --- |",
      `| tested commit | ${s.verdict.sha} | ${proof.candidate.sha} |`, `| tree | ${s.verdict.tree} | ${proof.candidate.tree} |`,
      `| runner image | ${s.imageVersion} | ${proof.candidate.image.version} |`,
      `| verdict artifact | ${s.verdictArtifact.id} ${s.verdictArtifact.digest} | |`)
    for (const difference of proof.comparison.differences)
      lines.push(`| ${difference.path} | ${difference.source?.sha ?? "absent"} | ${difference.candidate?.sha ?? "absent"} |`)
    if (proof.comparison.kind === "release-metadata") {
      lines.push(`| rebuilt source tree | ${proof.comparison.rebuiltTree} | |`,
        `| release references in ${proof.comparison.scan.files} lane input files | ${proof.comparison.scan.matches.length} | |`,
        `| Preview build SHA-256 | ${proof.comparison.builds.source.sha256} | ${proof.comparison.builds.candidate.sha256} |`)
    }
  } else lines.push(`Not reused: ${summaryText(proof.reasons.join("; "))}. The browser lanes run in this attempt.`)
  lines.push("", `Candidates inspected: ${proof.inspected.length} (active since ${proof.window?.since ?? "-"}, created since ${proof.window?.listedSince ?? "-"}).`, "")
  if (proof.inspected.length) {
    lines.push("| run | attempt | event | result | reason |", "| --- | --- | --- | --- | --- |")
    for (const entry of proof.inspected) lines.push(`| ${entry.runId} | ${entry.attempt} | ${entry.event} | ${entry.result} | ${summaryText(entry.reason).replaceAll("|", "/")} |`)
  }
  return lines.join("\n") + "\n"
}

/** search: find a source and, for release metadata, rebuild the source tree and scan the lane inputs. */
export async function searchCommand({ dir, env, repo = root, deps = {} }) {
  // Filled step by step, so that an error after a source was found still records the runs inspected and the source.
  const search = { schema: REUSE_SCHEMA, kind: "none", candidate: null, inspected: [], window: null, reasons: [] }
  try {
    const checkout = (deps.checkoutState ?? checkoutState)(repo)
    const candidate = candidateOf(env, checkout)
    search.candidate = candidate
    if (candidate.attempt !== "1") {
      search.reasons.push(`attempt ${candidate.attempt}: reuse is attempted only on attempt 1, so a re-run executes the browser lanes`)
    } else if (!candidate.image.version) {
      search.reasons.push("runner image version is not known")
    } else {
      if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN is missing")
      // Every request of the search, the rate limit reads included, ends by this deadline (SEARCH_TIME_LIMIT_MS).
      // deps.api and deps.request (githubRequest's options) are for tests.
      const request = { deadline: Date.now() + (deps.timeLimitMs ?? SEARCH_TIME_LIMIT_MS), ...deps.request }
      const github = { api: deps.api, request }
      // A test that replaces get also replaces the rate limit read (none: unknown), so that no test calls GitHub.
      const rateLimit = deps.rateLimit ?? (deps.get ? async () => null : rateLimitOf(env.GITHUB_TOKEN, github))
      search.rateLimit = { before: await rateLimit(), after: null }
      const requests = searchRequests(deps.get ?? getJson(env.GITHUB_TOKEN, github), deps.maxRequests)
      search.requests = requests.budget
      const get = requests.get
      const fetchVerdict = requests.counted(deps.fetchVerdict ?? verdictFetcher({ token: env.GITHUB_TOKEN, get, ...github }))
      if (search.rateLimit.before && search.rateLimit.before.remaining < MIN_RATE_REMAINING) {
        search.reasons.push(`GitHub API requests remaining ${search.rateLimit.before.remaining} is below ${MIN_RATE_REMAINING}; ` +
          "the search is skipped so that the judges of running Quality runs keep their requests")
      } else await searchSource({ search, repo, dir, candidate, get, fetchVerdict, now: deps.now, budget: requests.budget })
      search.rateLimit.after = await rateLimit()
    }
  } catch (error) {
    search.kind = "none"
    // The request budget or the time limit can also end the search outside findSource (the run list, the rebuild): it is
    // recorded as a stop, as findSource records it, and not as an error.
    search.reasons.push(`${error instanceof SearchBudgetError ? "search stopped" : "search error"}: ${String(error?.message ?? error)}`)
  }
  writeJson(join(dir, "search.json"), search)
  output(env, { kind: search.kind })
  console.log(`Full result reuse search: ${search.kind}${search.reasons.length ? `: ${search.reasons.join("; ")}` : ""}`)
  return search
}

/** The part of search that reads GitHub: find a source and, for release metadata, rebuild the source tree and scan. */
async function searchSource({ search, repo, dir, candidate, get, fetchVerdict, now, budget }) {
  const candidateEntries = localTreeEntries(repo, candidate.tree)
  const { found, inspected, window, blocked, stopped } = await findSource({ get, fetchVerdict, candidate, candidateEntries, now,
    log: (line) => console.log(line) })
  search.inspected = inspected
  search.window = window
  if (stopped) search.reasons.push(`search stopped: ${stopped}`)
  else if (blocked) search.reasons.push(`run ${blocked.runId} ${blocked.afterSource ? `was active after the verdict of source run ${blocked.afterSource}`
    : "is newer than any source"} and ` + (blocked.error
    ? `could not be checked for failed tests of these lane inputs (${blocked.error})`
    : blocked.unreadable ? `has a verdict or raw verdict that could not be read (${blocked.unreadable.join("; ")})`
      : `reported a result other than a pass for these lane inputs (${blocked.record} of attempt ${blocked.attempt}: ${blocked.verdict}/${blocked.decision}, ` +
        `${blocked.failedTests ?? "no"} failed test(s), ${blocked.kind})`) + "; the browser lanes run again")
  else if (!found) search.reasons.push(`no accepted raw-pass full result for this tree or one differing only in release metadata among ${inspected.length} Quality run(s)`)
  else {
    search.source = found.source
    search.comparison = { kind: found.comparison.kind, differences: found.comparison.differences }
    if (found.comparison.kind === "release-metadata") {
      // The rebuild sends one request per differing path (a blob). They are added to the budget, so that a search that used
      // the budget to find the source does not lose it at the rebuild.
      if (budget) budget.limit = Math.max(budget.limit, budget.used + found.comparison.differences.length)
      const rebuilt = await rebuildSourceTree({ repo, candidateTree: candidate.tree, differences: found.comparison.differences, get, dir })
      search.comparison.rebuiltTree = rebuilt.tree
      search.comparison.sourceFiles = rebuilt.files
      search.comparison.scan = scanReleaseReferences(repo)
      if (rebuilt.tree !== found.source.verdict.tree) search.reasons.push(`rebuilt source tree ${rebuilt.tree} differs from ${found.source.verdict.tree}`)
      if (search.comparison.scan.matches.length) search.reasons.push(`${search.comparison.scan.matches.length} lane input line(s) mention a release path`)
    }
    if (!search.reasons.length) search.kind = found.comparison.kind
  }
}

/** builds: compare the Preview build of the candidate and of the rebuilt source (release metadata only). */
export function buildsCommand({ dir, repo = root, deps = {} }) {
  let builds
  try {
    const search = JSON.parse(readFileSync(join(dir, "search.json"), "utf8"))
    if (search.kind !== "release-metadata") throw new Error(`search kind is ${search.kind}`)
    builds = compareBuilds({ repo, dir, files: search.comparison.sourceFiles, build: deps.build ?? viteBuild(repo) })
  } catch (error) {
    builds = { equal: false, error: String(error?.message ?? error) }
  }
  writeJson(join(dir, "builds.json"), builds)
  console.log(`Preview build comparison: ${builds.equal ? `equal ${builds.candidate.sha256}` : `not equal${builds.error ? `: ${builds.error}` : ""}`}`)
  return builds
}

/** decide: combine search.json and builds.json into proof.json and the step output reuse. */
export function decideCommand({ dir, env }) {
  let proof
  try {
    const search = JSON.parse(readFileSync(join(dir, "search.json"), "utf8"))
    const reasons = [...(search.reasons ?? [])]
    let builds = null
    if (search.kind === "release-metadata") {
      builds = existsSync(join(dir, "builds.json")) ? JSON.parse(readFileSync(join(dir, "builds.json"), "utf8")) : null
      if (!builds?.equal) reasons.push(`Preview builds are not shown equal${builds?.error ? `: ${builds.error}` : ""}`)
    }
    const reuse = ["same-tree", "release-metadata"].includes(search.kind) && reasons.length === 0
    proof = { schema: REUSE_SCHEMA, reuse, kind: reuse ? search.kind : "none", reasons, candidate: search.candidate ?? null,
      source: search.source ?? null, comparison: search.comparison ? { ...search.comparison, builds } : null,
      conditions: search.source ? { imageVersion: { source: search.source.imageVersion, candidate: search.candidate.image.version },
        notCompared: [...NOT_COMPARED] } : null,
      inspected: search.inspected ?? [], window: search.window ?? null }
    if (proof.comparison) delete proof.comparison.sourceFiles
  } catch (error) {
    proof = { schema: REUSE_SCHEMA, reuse: false, kind: "none", reasons: [`decide error: ${String(error?.message ?? error)}`], inspected: [] }
  }
  writeJson(join(dir, "proof.json"), proof)
  // The source run and the attempt of its accepted verdict, for quality-summary's record of what this run reused.
  output(env, proof.reuse ? { reuse: "true", source_run: proof.source.runId, source_attempt: proof.source.verdictArtifact.attempt } : { reuse: "false" })
  summary(env, proofMarkdown(proof))
  console.log(`Full result reuse decision: ${proof.reuse ? `reuse run ${proof.source.runId} (${proof.kind})` : `run the browser lanes: ${proof.reasons.join("; ")}`}`)
  return proof
}

/** Problems of the needs of the preview-full job when it judges a reuse. */
export function reuseNeedsProblems(needs) {
  const problems = []
  if (needs?.plan?.result !== "success" || needs.plan.outputs?.full !== "true" || needs.plan.outputs?.date_only === "true")
    problems.push("plan did not select an ordinary full run")
  if (needs?.static?.result !== "success") problems.push("static did not succeed")
  const reuse = needs?.["preview-full-reuse"]
  if (reuse?.result !== "success" || reuse.outputs?.reuse !== "true" || !/^[1-9]\d*$/.test(reuse.outputs?.proof_attempt ?? ""))
    problems.push("preview-full-reuse did not decide a reuse")
  for (const name of ["preview-full-run1", "preview-full-review"])
    if (needs?.[name]?.result !== "skipped") problems.push(`${name} is ${needs?.[name]?.result}, not skipped`)
  return problems
}

/**
 * judge: the preview-full verdict of a reuse. It authenticates this attempt's proof artifact, checks the source run
 * again (job, verdict artifact ID and digest, verdict, commit, image, tree comparison), rebuilds the source tree and
 * scans the lane inputs again for release metadata, and takes the build comparison from the authenticated proof.
 */
export async function judgeCommand({ dir, env, repo = root, deps = {} }) {
  mkdirSync(dir, { recursive: true })
  let verdict
  // The checkout's tree, read before anything that can fail: a failed judgement records it, so that a later search
  // (failureOnSameInputs) relates this run's result to its own lane inputs. A failed pull request run without a tree would
  // block the reuse for every candidate until a newer run of its branch superseded it.
  let known = null
  try {
    const checkout = (deps.checkoutState ?? checkoutState)(repo)
    if (checkout.head === env.GITHUB_SHA && checkout.dirty === 0 && fullSha.test(checkout.tree ?? "")) known = checkout
  } catch {}
  try {
    if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN is missing")
    const needs = JSON.parse(env.NEEDS_JSON ?? "null")
    const reasons = reuseNeedsProblems(needs)
    if (reasons.length) throw new Error(reasons.join("; "))
    const proofAttempt = needs["preview-full-reuse"].outputs.proof_attempt
    const checkout = (deps.checkoutState ?? checkoutState)(repo)
    const candidate = candidateOf(env, checkout)
    const get = deps.get ?? getJson(env.GITHUB_TOKEN)
    // The same identity check as the other judges; a superseded merge commit of this run is accepted and recorded
    // (pullRequestMerge), as in preview-full's verdict.
    const identity = await (deps.checkoutIdentity ?? checkoutIdentity)({ env, checkout, get })
    const metadataSha = identity.metadataSha
    const proofArtifact = await (deps.fetchProof ?? ((args) => verifiedArtifact(args)))({ repository: REPOSITORY, token: env.GITHUB_TOKEN, get,
      runId: env.GITHUB_RUN_ID, attempt: proofAttempt, sha: env.GITHUB_SHA, metadataSha, prefix: PROOF_PREFIX, suffix: PROOF_SUFFIX, file: "proof.json" })
    const proof = JSON.parse(proofArtifact.content)
    if (proof?.schema !== REUSE_SCHEMA || proof.reuse !== true || !["same-tree", "release-metadata"].includes(proof.kind) ||
        proof.candidate?.runId !== env.GITHUB_RUN_ID || proof.candidate?.attempt !== proofAttempt || proof.candidate?.sha !== candidate.sha ||
        proof.candidate?.tree !== candidate.tree || proof.candidate?.repository !== REPOSITORY || !positive(proof.source?.runId) ||
        !positive(proof.source?.runAttempt))
      throw new Error("reuse proof does not decide a reuse for this run, attempt and checkout")
    // The source attempt that the search accepted, not the run's latest attempt: a re-run of the source run after the
    // search starts a new attempt and leaves that attempt, its preview-full job and its verdict artifact unchanged.
    const run = await get(`/actions/runs/${proof.source.runId}/attempts/${proof.source.runAttempt}`)
    if (run?.id !== proof.source.runId || run?.run_attempt !== proof.source.runAttempt)
      throw new Error(`GitHub returned another run or attempt for source run ${proof.source.runId} attempt ${proof.source.runAttempt}`)
    // deps.verdictFetcher: a test's replacement of verdictFetcher ({ get } => fetchVerdict).
    const fetcherFor = (through) => deps.fetchVerdict ?? (deps.verdictFetcher ?? verdictFetcher)({ token: env.GITHUB_TOKEN, get: through })
    const fetchVerdict = fetcherFor(get)
    const candidateEntries = localTreeEntries(repo, candidate.tree)
    const checked = await verifySourceRun({ run, get, fetchVerdict, candidate: { ...candidate, image: proof.candidate.image }, candidateEntries,
      now: deps.now ?? new Date() })
    if (!checked.ok) throw new Error(`source run ${proof.source.runId} no longer qualifies: ${checked.reason}`)
    const source = checked.source
    if (source.verdictArtifact.id !== proof.source.verdictArtifact?.id || source.verdictArtifact.digest !== proof.source.verdictArtifact?.digest ||
        source.verdict.tree !== proof.source.verdict?.tree || source.verdict.sha !== proof.source.verdict?.sha || checked.comparison.kind !== proof.kind ||
        JSON.stringify(checked.comparison.differences) !== JSON.stringify(proof.comparison?.differences))
      throw new Error("source verdict, tree or differences differ from the proof")
    // The search's check of the runs active after the source's verdict, repeated now with its own request budget.
    const recheck = searchRequests(get)
    const after = await failureAfterSource({ get: recheck.get, fetchVerdict: recheck.counted(fetcherFor(recheck.get)), candidate, candidateEntries,
      source, now: deps.now ?? new Date() })
    if (after.failure) throw new Error(`run ${after.failure.runId} was active after the verdict of source run ${source.runId} and ` +
      (after.failure.unreadable ? `has a verdict or raw verdict that could not be read (${after.failure.unreadable.join("; ")})`
        : `reported a result other than a pass for these lane inputs (${after.failure.record} of attempt ${after.failure.attempt}: ` +
          `${after.failure.verdict}/${after.failure.decision}, ${after.failure.failedTests ?? "no"} failed test(s), ${after.failure.kind})`))
    const comparison = { kind: checked.comparison.kind, differences: checked.comparison.differences }
    if (comparison.kind === "release-metadata") {
      const rebuilt = await rebuildSourceTree({ repo, candidateTree: candidate.tree, differences: comparison.differences, get, dir })
      comparison.rebuiltTree = rebuilt.tree
      comparison.scan = scanReleaseReferences(repo)
      comparison.builds = proof.comparison?.builds ?? null
      if (rebuilt.tree !== source.verdict.tree) throw new Error(`rebuilt source tree ${rebuilt.tree} differs from ${source.verdict.tree}`)
      if (comparison.scan.matches.length) throw new Error(`${comparison.scan.matches.length} lane input line(s) mention a release path`)
      const builds = comparison.builds
      if (builds?.equal !== true || builds.candidate?.sha256 !== builds.source?.sha256 || !/^[0-9a-f]{64}$/.test(builds.candidate?.sha256 ?? ""))
        throw new Error("the proof does not show equal Preview builds")
    }
    verdict = { schemaVersion: 2, verdict: "pass", decision: "reused-full", reasons: [], runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT,
      repository: REPOSITORY, workflow: env.GITHUB_WORKFLOW_REF ?? null, sha: candidate.sha, tree: candidate.tree,
      pullRequestMerge: identity.pullRequestMerge,
      proofArtifact: { id: proofArtifact.id, name: proofArtifact.name, digest: proofArtifact.digest, attempt: Number(proofAttempt) },
      source, comparison, conditions: { imageVersion: { source: source.imageVersion, candidate: proof.candidate.image.version,
        judge: env.ImageVersion || null }, notCompared: [...NOT_COMPARED] },
      afterSource: { since: source.verdictArtifact.createdAt, runsChecked: after.checked, requests: recheck.budget.used },
      search: { inspected: Array.isArray(proof.inspected) ? proof.inspected : [], window: proof.window ?? null },
      verification: "the browser lanes did not run in this run; the source run's raw-pass verdict is reused for identical lane inputs" }
  } catch (error) {
    verdict = { schemaVersion: 2, verdict: "fail", decision: "reused-full", reasons: [`${String(error?.message ?? error).replace(/\.$/, "")}. ${REUSE_RECOVERY}`],
      runId: env.GITHUB_RUN_ID ?? null, attempt: env.GITHUB_RUN_ATTEMPT ?? null, repository: REPOSITORY, workflow: env.GITHUB_WORKFLOW_REF ?? null,
      sha: env.GITHUB_SHA ?? null, tree: known?.tree ?? null }
  }
  writeJson(join(dir, "verdict.json"), verdict)
  if (verdict.verdict === "pass") summary(env, proofMarkdown({ reuse: true, source: verdict.source, candidate: { sha: verdict.sha, tree: verdict.tree,
    image: { version: verdict.conditions.imageVersion.candidate } }, comparison: verdict.comparison, ...verdict.search }) +
    `\nThe judge checked again ${verdict.afterSource.runsChecked} run(s) active since the source's verdict (${verdict.afterSource.since}): ` +
    "none reported a result other than a pass for these lane inputs.\n")
  else summary(env, `## Full Preview result reuse\n\nThe reuse judge failed: ${summaryText(verdict.reasons.join("; "))}\n`)
  console.log(JSON.stringify(verdict, null, 2))
  return verdict
}

export async function commandMain(argv, env = process.env, deps = {}) {
  const [command, target] = argv
  if (!["search", "builds", "decide", "judge"].includes(command) || !target || argv.length !== 2)
    throw new Error("usage: full-reuse.mjs <search|builds|decide|judge> <directory>")
  const dir = resolve(target)
  mkdirSync(dir, { recursive: true })
  if (command === "search") { await searchCommand({ dir, env, deps }); return 0 }
  if (command === "builds") { buildsCommand({ dir, deps }); return 0 }
  if (command === "decide") { decideCommand({ dir, env }); return 0 }
  const verdict = await judgeCommand({ dir, env, deps })
  return verdict.verdict === "pass" ? 0 : 1
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)))
  process.exit(await commandMain(process.argv.slice(2)))
