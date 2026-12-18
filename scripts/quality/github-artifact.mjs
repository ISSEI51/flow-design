/**
 * Read a GitHub-issued artifact for one run/attempt and verify the downloaded ZIP bytes. githubRequest is the bounded
 * retry of GitHub REST requests that the artifact download and the JSON readers of the quality scripts share.
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const digestPattern = /^sha256:([a-f0-9]{64})$/
const integer = (value) => Number.isSafeInteger(value) && value > 0
const requireValue = (value, message) => { if (!value) throw new Error(message) }

// Waits before the 2nd and 3rd attempt of a GitHub request (3 attempts in all).
export const RETRY_DELAYS_MS = [2000, 8000]
// The default limit of each attempt of a GitHub request, from sending it to the end of the body. GitHub ends a REST API
// request that takes it more than 10 s to process (docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api
// #timeouts), so an attempt without a complete response after 30 s gets none. A request that gets no response fails after
// 3 × 30 s and the delays (100 s).
export const REQUEST_TIMEOUT_MS = 30_000
// The limit of each attempt of an artifact download (the API answers with a redirect to storage, and the ZIP comes from
// there): 90 s, and 1 ms more per 1,000 bytes of the listed size (1 s per MB). A download that gets no response fails after
// 3 attempts and the delays: 280 s and 3 ms per 1,000 bytes, about the 300 s of undici's own headers timeout, which ended
// the one attempt before the retry.
export const DOWNLOAD_TIMEOUT_MS = 90_000
export const downloadTimeoutMs = (bytes) => DOWNLOAD_TIMEOUT_MS + Math.ceil(bytes / 1000)
// A network error: no response (connection refused or reset, DNS or TLS failure), a body cut off before its end, undici's
// own headers or body timeout, or the request timeout. fetch reports all but the last as TypeError "fetch failed" or
// "terminated" with a system or undici error code in cause.code. An invalid URL or a port that fetch blocks has no code
// and is not retried.
const transient = (error) => error?.name === "TimeoutError" ||
  (error instanceof TypeError && (error.message === "fetch failed" || error.message === "terminated") && typeof error.cause?.code === "string")

/** Thrown by githubRequest when its deadline ends the request: no attempt starts or retry waits past it. */
export class RequestDeadlineError extends Error {}

/**
 * One GitHub REST request with a bounded retry on HTTP 5xx and on network errors. Any other status, including 4xx,
 * returns at once. read(response) reads the body of a 2xx response inside the retry, so a body cut off is retried too;
 * an error that read throws for a complete body (invalid JSON) is not. Returns { ok, status, body } (body null unless
 * ok); after the last attempt, a 5xx is returned and a network error is thrown. The caller checks the status and
 * verifies the body as before: a retry repeats the same request and does not change what is verified. Each retry is
 * written to stderr (log).
 *
 * timeoutMs limits each attempt, including the body. deadline (a time in ms, as now() returns) limits the whole request:
 * an attempt ends at the deadline, and a request that reaches it (an attempt cut off by it, or a retry that would start
 * at or after it) throws RequestDeadlineError. onRetry(attempt) runs before each retry; an error it throws ends the
 * request (the reuse search counts each retry against its request budget). redirect is fetch's redirect option.
 */
export async function githubRequest(url, { headers, read, label = url, fetchImpl = fetch, redirect, timeoutMs = REQUEST_TIMEOUT_MS,
  deadline, now = Date.now, onRetry, delaysMs = RETRY_DELAYS_MS, log = (line) => console.error(line),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  for (let attempt = 1; ; attempt++) {
    const remaining = deadline === undefined ? Infinity : Math.ceil(deadline - now())
    if (remaining <= 0) throw new RequestDeadlineError(`GitHub request ${label} was not sent: its deadline has passed`)
    const limit = Math.min(timeoutMs, remaining)
    let problem
    let responded = false
    try {
      const response = await fetchImpl(url, { headers, ...(redirect ? { redirect } : {}), signal: AbortSignal.timeout(limit) })
      responded = true
      if (response.status < 500 || response.status > 599) {
        return { ok: response.ok, status: response.status, body: response.ok ? await read(response) : null }
      }
      await response.body?.cancel().catch(() => {})
      if (attempt > delaysMs.length) return { ok: false, status: response.status, body: null }
      problem = `HTTP ${response.status}`
    } catch (error) {
      if (!transient(error)) throw error
      const what = error.name !== "TimeoutError" ? `${error.message} (${error.cause.code})`
        : responded ? `no complete response body within ${limit} ms (the headers arrived)` : `no response within ${limit} ms`
      if (error.name === "TimeoutError" && limit < timeoutMs) {
        throw new RequestDeadlineError(`GitHub request ${label} reached its deadline: ${what}`, { cause: error })
      }
      if (attempt > delaysMs.length) throw new Error(`GitHub request ${label} failed after ${attempt} attempts: ${what}`, { cause: error })
      problem = what
    }
    const wait = delaysMs[attempt - 1]
    if (deadline !== undefined && now() + wait >= deadline) {
      throw new RequestDeadlineError(`GitHub request ${label} failed with ${problem}; no retry, because a retry after the ${wait} ms wait would start at or after its deadline`)
    }
    onRetry?.(attempt)
    log(`GitHub request ${label} failed with ${problem}; retry ${attempt} of ${delaysMs.length} in ${wait} ms`)
    await sleep(wait)
  }
}

export function selectArtifact(listing, { name, runId, sha, metadataSha = sha }) {
  requireValue(Array.isArray(listing?.artifacts) && listing.total_count === listing.artifacts.length,
    "GitHub artifact list is incomplete")
  const matches = listing.artifacts.filter((item) => item.name === name)
  requireValue(matches.length === 1, `expected one GitHub artifact named ${name}`)
  const item = matches[0]
  requireValue(integer(item.id) && item.expired === false && digestPattern.test(item.digest ?? "") &&
    integer(item.size_in_bytes) && item.workflow_run?.id === Number(runId) && item.workflow_run?.head_sha === metadataSha,
  "GitHub artifact ID, digest, size, run or HEAD is invalid")
  return item
}

// The quality-summary artifact has no suffix (quality-summary-<run>-<attempt>). api is the REST API root that `get` also
// uses (GITHUB_API_URL in a workflow; a local stub in tests). The download goes through githubRequest, with
// downloadTimeoutMs of the listed size for each attempt; retry passes githubRequest's options (timeoutMs, deadline,
// onRetry, delaysMs, log, sleep).
export async function verifiedArtifact({ repository, token, get, fetchImpl = fetch, api = "https://api.github.com", runId, attempt, sha, metadataSha = sha, prefix = "preview-full", suffix, extractTo, file, retry = {} }) {
  requireValue(repository === "ISSEI51/flow-design" && integer(Number(runId)) && integer(Number(attempt)) &&
    /^[a-f0-9]{40}$/.test(sha ?? "") && /^[a-f0-9]{40}$/.test(metadataSha ?? "") && token &&
    (prefix === "preview-full" || prefix === "preview-scoped" || prefix === "preview-reuse" || (prefix === "quality-summary" && suffix === undefined)),
  "artifact request identity or token is missing")
  const name = prefix === "quality-summary" ? `${prefix}-${runId}-${attempt}` : `${prefix}-${runId}-${attempt}-${suffix}`
  const item = selectArtifact(await get(`/actions/runs/${runId}/artifacts?per_page=100`), { name, runId, sha, metadataSha })
  const download = await githubRequest(`${api}/repos/${repository}/actions/artifacts/${item.id}/zip`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    read: (response) => response.arrayBuffer(), label: `artifact ${item.id} download`, fetchImpl,
    timeoutMs: downloadTimeoutMs(item.size_in_bytes), ...retry,
  })
  requireValue(download.ok, `GitHub artifact ${item.id} download returned HTTP ${download.status}`)
  const bytes = Buffer.from(download.body)
  requireValue(bytes.length === item.size_in_bytes && bytes.length <= 512_000_000,
    `GitHub artifact ${item.id} downloaded size differs from metadata`)
  const zipSha256 = createHash("sha256").update(bytes).digest("hex")
  requireValue(item.digest === `sha256:${zipSha256}`, `GitHub artifact ${item.id} ZIP SHA-256 differs from metadata`)
  const temporary = mkdtempSync(join(tmpdir(), "flow-verified-artifact-"))
  try {
    const archive = join(temporary, "artifact.zip")
    writeFileSync(archive, bytes)
    const names = execFileSync("unzip", ["-Z1", archive], { encoding: "utf8", maxBuffer: 2_000_000 }).trim().split("\n")
    requireValue(names.length > 0 && new Set(names).size === names.length && names.every((entry) =>
      entry && !entry.startsWith("/") && !entry.includes("\\") && entry.replace(/\/$/, "").split("/").every((part) => part && part !== "." && part !== "..")),
    "GitHub artifact ZIP has invalid paths")
    let content = null
    if (extractTo) {
      requireValue(!existsSync(extractTo), "artifact extraction target already exists")
      mkdirSync(extractTo, { recursive: true })
      execFileSync("unzip", ["-q", archive, "-d", extractTo], { maxBuffer: 2_000_000 })
    }
    if (file) {
      requireValue(names.includes(file), `GitHub artifact has no ${file}`)
      content = execFileSync("unzip", ["-p", archive, file], { encoding: "utf8", maxBuffer: 2_000_000 })
    }
    return { id: item.id, name: item.name, digest: item.digest, zipSha256, runId: Number(runId), attempt: Number(attempt), sha, metadataSha, content }
  } finally { rmSync(temporary, { recursive: true, force: true }) }
}
