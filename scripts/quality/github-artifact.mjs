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
// A network error: no response (connection refused or reset), a body cut off before its end, or the request timeout.
// fetch reports the first two as TypeError "fetch failed" and "terminated" with a system or undici error code in
// cause.code. An invalid URL or a port that fetch blocks has no code and is not retried.
const transient = (error) => error?.name === "TimeoutError" ||
  (error instanceof TypeError && (error.message === "fetch failed" || error.message === "terminated") && typeof error.cause?.code === "string")

/**
 * One GitHub REST request with a bounded retry on HTTP 5xx and on network errors. Any other status, including 4xx,
 * returns at once. read(response) reads the body of a 2xx response inside the retry, so a body cut off is retried too;
 * an error that read throws for a complete body (invalid JSON) is not. Returns { ok, status, body } (body null unless
 * ok); after the last attempt, a 5xx is returned and a network error is thrown. The caller checks the status and
 * verifies the body as before: a retry repeats the same request and does not change what is verified. Each retry is
 * written to stderr (log). timeoutMs, if set, limits each attempt, including the body.
 */
export async function githubRequest(url, { headers, read, label = url, fetchImpl = fetch, timeoutMs, delaysMs = RETRY_DELAYS_MS,
  log = (line) => console.error(line), sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  for (let attempt = 1; ; attempt++) {
    let problem
    try {
      const response = await fetchImpl(url, { headers, ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}) })
      if (response.status < 500 || response.status > 599) {
        return { ok: response.ok, status: response.status, body: response.ok ? await read(response) : null }
      }
      await response.body?.cancel().catch(() => {})
      if (attempt > delaysMs.length) return { ok: false, status: response.status, body: null }
      problem = `HTTP ${response.status}`
    } catch (error) {
      if (!transient(error)) throw error
      const what = error.name === "TimeoutError" ? `no response within ${timeoutMs} ms` : `${error.message} (${error.cause.code})`
      if (attempt > delaysMs.length) throw new Error(`GitHub request ${label} failed after ${attempt} attempts: ${what}`, { cause: error })
      problem = what
    }
    log(`GitHub request ${label} failed with ${problem}; retry ${attempt} of ${delaysMs.length} in ${delaysMs[attempt - 1]} ms`)
    await sleep(delaysMs[attempt - 1])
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
// uses (GITHUB_API_URL in a workflow; a local stub in tests). The download goes through githubRequest; retry passes its
// options (timeoutMs, delaysMs, log, sleep).
export async function verifiedArtifact({ repository, token, get, fetchImpl = fetch, api = "https://api.github.com", runId, attempt, sha, metadataSha = sha, prefix = "preview-full", suffix, extractTo, file, retry = {} }) {
  requireValue(repository === "ISSEI51/flow-design" && integer(Number(runId)) && integer(Number(attempt)) &&
    /^[a-f0-9]{40}$/.test(sha ?? "") && /^[a-f0-9]{40}$/.test(metadataSha ?? "") && token &&
    (prefix === "preview-full" || prefix === "preview-scoped" || prefix === "preview-reuse" || (prefix === "quality-summary" && suffix === undefined)),
  "artifact request identity or token is missing")
  const name = prefix === "quality-summary" ? `${prefix}-${runId}-${attempt}` : `${prefix}-${runId}-${attempt}-${suffix}`
  const item = selectArtifact(await get(`/actions/runs/${runId}/artifacts?per_page=100`), { name, runId, sha, metadataSha })
  const download = await githubRequest(`${api}/repos/${repository}/actions/artifacts/${item.id}/zip`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    read: (response) => response.arrayBuffer(), label: `artifact ${item.id} download`, fetchImpl, ...retry,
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
