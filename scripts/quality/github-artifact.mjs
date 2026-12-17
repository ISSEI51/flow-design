/** Read a GitHub-issued artifact for one run/attempt and verify the downloaded ZIP bytes. */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const digestPattern = /^sha256:([a-f0-9]{64})$/
const integer = (value) => Number.isSafeInteger(value) && value > 0
const requireValue = (value, message) => { if (!value) throw new Error(message) }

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
// uses (GITHUB_API_URL in a workflow; a local stub in tests).
export async function verifiedArtifact({ repository, token, get, fetchImpl = fetch, api = "https://api.github.com", runId, attempt, sha, metadataSha = sha, prefix = "preview-full", suffix, extractTo, file }) {
  requireValue(repository === "ISSEI51/flow-design" && integer(Number(runId)) && integer(Number(attempt)) &&
    /^[a-f0-9]{40}$/.test(sha ?? "") && /^[a-f0-9]{40}$/.test(metadataSha ?? "") && token &&
    (prefix === "preview-full" || prefix === "preview-scoped" || prefix === "preview-reuse" || (prefix === "quality-summary" && suffix === undefined)),
  "artifact request identity or token is missing")
  const name = prefix === "quality-summary" ? `${prefix}-${runId}-${attempt}` : `${prefix}-${runId}-${attempt}-${suffix}`
  const item = selectArtifact(await get(`/actions/runs/${runId}/artifacts?per_page=100`), { name, runId, sha, metadataSha })
  const response = await fetchImpl(`${api}/repos/${repository}/actions/artifacts/${item.id}/zip`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
  })
  requireValue(response.ok, `GitHub artifact ${item.id} download returned HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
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
