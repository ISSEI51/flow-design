import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { selectArtifact, verifiedArtifact } from "./github-artifact.mjs"

const sha = "a".repeat(40)
const identity = { repository: "ISSEI51/flow-design", token: "fixture-token", runId: "4747", attempt: "1", sha, suffix: "run1" }

test("GitHub artifact ID, HEAD and ZIP byte digest bind a raw attempt", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-github-artifact-test-"))
  try {
    writeFileSync(join(dir, "ci-start.json"), "fixture\n")
    execFileSync("zip", ["-q", "artifact.zip", "ci-start.json"], { cwd: dir })
    const bytes = readFileSync(join(dir, "artifact.zip"))
    const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`
    const item = { id: 707, name: "preview-full-4747-1-run1", digest, size_in_bytes: bytes.length,
      expired: false, workflow_run: { id: 4747, head_sha: sha } }
    const listing = { total_count: 1, artifacts: [item] }
    const fetchImpl = async () => new Response(bytes, { status: 200 })
    const result = await verifiedArtifact({ ...identity, get: async () => listing, fetchImpl, extractTo: join(dir, "raw") })
    assert.equal(result.id, 707)
    assert.equal(result.digest, digest)
    assert.equal(readFileSync(join(dir, "raw/ci-start.json"), "utf8"), "fixture\n")
    for (const wrong of [
      { ...item, id: null }, { ...item, digest: `sha256:${"b".repeat(64)}` },
      { ...item, workflow_run: { id: 4748, head_sha: sha } },
      { ...item, workflow_run: { id: 4747, head_sha: "b".repeat(40) } },
      { ...item, name: "preview-full-4747-2-run1" }, { ...item, expired: true },
    ]) await assert.rejects(verifiedArtifact({ ...identity, get: async () => ({ total_count: 1, artifacts: [wrong] }), fetchImpl }))
    await assert.rejects(verifiedArtifact({ ...identity, get: async () => listing,
      fetchImpl: async () => new Response(Buffer.from(bytes).fill(0), { status: 200 }) }))
    assert.throws(() => selectArtifact({ total_count: 2, artifacts: [item, { ...item, id: 708 }] }, { name: item.name, runId: 4747, sha }))
    assert.equal(existsSync(join(dir, "raw/ci-start.json")), true)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("PR artifact metadata uses the authenticated PR head while ZIP belongs to the merge checkout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-pr-artifact-test-"))
  try {
    writeFileSync(join(dir, "ci-start.json"), "merge checkout fixture\n")
    execFileSync("zip", ["-q", "artifact.zip", "ci-start.json"], { cwd: dir })
    const bytes = readFileSync(join(dir, "artifact.zip"))
    const head = "88da616d396c6cae3772c5a864ef902b301ace4a"
    const merge = "10828e95e9bc079811cbea0aa4718334e146460c"
    const item = { id: 16069525898, name: "preview-full-47803640311-1-run1", expired: false,
      digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`, size_in_bytes: bytes.length,
      workflow_run: { id: 47803640311, head_sha: head } }
    const args = { ...identity, runId: "47803640311", attempt: "1", sha: merge, metadataSha: head,
      get: async () => ({ total_count: 1, artifacts: [item] }), fetchImpl: async () => new Response(bytes, { status: 200 }) }
    const result = await verifiedArtifact(args)
    assert.equal(result.sha, merge)
    assert.equal(result.metadataSha, head)
    for (const wrong of [
      { ...item, id: item.id + 1, name: "another-artifact" },
      { ...item, workflow_run: { id: item.workflow_run.id + 1, head_sha: head } },
      { ...item, workflow_run: { id: item.workflow_run.id, head_sha: merge } },
      { ...item, digest: `sha256:${"0".repeat(64)}` },
    ]) await assert.rejects(verifiedArtifact({ ...args, get: async () => ({ total_count: 1, artifacts: [wrong] }) }))
    await assert.rejects(verifiedArtifact({ ...args, attempt: "2" }))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("a quality-summary artifact has no suffix and is downloaded from the given API root", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-summary-artifact-test-"))
  try {
    writeFileSync(join(dir, "verdict.json"), '{"selectedJobsConcluded":true}\n')
    execFileSync("zip", ["-q", "artifact.zip", "verdict.json"], { cwd: dir })
    const bytes = readFileSync(join(dir, "artifact.zip"))
    const item = { id: 708, name: "quality-summary-4747-1", digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
      size_in_bytes: bytes.length, expired: false, workflow_run: { id: 4747, head_sha: sha } }
    const urls = []
    const fetchImpl = async (url) => { urls.push(url); return new Response(bytes, { status: 200 }) }
    const summary = { repository: "ISSEI51/flow-design", token: "fixture-token", runId: "4747", attempt: "1", sha, prefix: "quality-summary",
      get: async () => ({ total_count: 1, artifacts: [item] }), fetchImpl, api: "http://127.0.0.1:8123", file: "verdict.json" }
    const result = await verifiedArtifact(summary)
    assert.equal(result.content, '{"selectedJobsConcluded":true}\n')
    assert.deepEqual(urls, ["http://127.0.0.1:8123/repos/ISSEI51/flow-design/actions/artifacts/708/zip"])
    // The default root is GitHub's REST API.
    await verifiedArtifact({ ...summary, api: undefined })
    assert.equal(urls[1], "https://api.github.com/repos/ISSEI51/flow-design/actions/artifacts/708/zip")
    // quality-summary takes no suffix, and its name has none.
    await assert.rejects(verifiedArtifact({ ...summary, suffix: "verdict" }), /artifact request identity or token is missing/)
    await assert.rejects(verifiedArtifact({ ...summary, get: async () => ({ total_count: 1, artifacts: [{ ...item, name: "quality-summary-4747-1-verdict" }] }) }),
      /expected one GitHub artifact named quality-summary-4747-1/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
