import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { DOWNLOAD_TIMEOUT_MS, downloadTimeoutMs, githubRequest, REQUEST_TIMEOUT_MS, RequestDeadlineError, RETRY_DELAYS_MS, selectArtifact,
  verifiedArtifact } from "./github-artifact.mjs"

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

// A loopback server whose n-th request gets steps[n] (the last step repeats): a status, or "reset" (the socket closes
// before a response), "cut" (a 200 whose body stops after 10 of its bytes), "hang" (no response), "stall" (a 200 whose
// body stops after 10 of its bytes, with the connection kept open) or "zip" (the bytes).
async function sequenceServer(steps, bytes) {
  const requests = []
  const server = createServer((request, response) => {
    const step = steps[Math.min(requests.length, steps.length - 1)]
    requests.push({ url: request.url, step, authorization: request.headers.authorization })
    if (step === "reset") return request.socket.destroy()
    if (step === "hang") return
    if (step === "stall") { response.writeHead(200, { "content-length": String(bytes.length) }); return response.write(bytes.subarray(0, 10)) }
    if (step === "cut") {
      response.writeHead(200, { "content-length": String(bytes.length) })
      response.write(bytes.subarray(0, 10))
      return setTimeout(() => request.socket.destroy(), 20)
    }
    if (step === "zip") { response.writeHead(200, { "content-type": "application/zip" }); return response.end(bytes) }
    response.writeHead(step, { "content-type": "application/json" })
    response.end(JSON.stringify(step === 200 ? { ok: true } : { message: `stub ${step}` }))
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  return { url: `http://127.0.0.1:${server.address().port}`, requests,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve) }) }
}

// The ZIP of one verdict.json, its listing item (id 709, run 4747) and the arguments of verifiedArtifact for it.
function summaryArtifact(dir) {
  writeFileSync(join(dir, "verdict.json"), '{"selectedJobsConcluded":true}\n')
  execFileSync("zip", ["-q", "artifact.zip", "verdict.json"], { cwd: dir })
  const bytes = readFileSync(join(dir, "artifact.zip"))
  const item = { id: 709, name: "quality-summary-4747-1", digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    size_in_bytes: bytes.length, expired: false, workflow_run: { id: 4747, head_sha: sha } }
  return { bytes, args: { repository: "ISSEI51/flow-design", token: "fixture-token", runId: "4747", attempt: "1", sha,
    prefix: "quality-summary", file: "verdict.json", get: async () => ({ total_count: 1, artifacts: [item] }) } }
}
const retryRecorder = () => {
  const lines = []
  const waits = []
  return { lines, waits, retry: { log: (line) => lines.push(line), sleep: async (ms) => { waits.push(ms) } } }
}

test("an artifact download that returns HTTP 500 and then 200 is retried once, logged, and verified as before", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-artifact-retry-test-"))
  const { bytes, args } = summaryArtifact(dir)
  const server = await sequenceServer([500, "zip"], bytes)
  try {
    const { lines, waits, retry } = retryRecorder()
    const result = await verifiedArtifact({ ...args, api: server.url, retry })
    assert.equal(result.content, '{"selectedJobsConcluded":true}\n')
    assert.deepEqual(server.requests.map((request) => request.step), [500, "zip"])
    assert.ok(server.requests.every((request) => request.url === "/repos/ISSEI51/flow-design/actions/artifacts/709/zip" &&
      request.authorization === "Bearer fixture-token"))
    assert.deepEqual(lines, [`GitHub request artifact 709 download failed with HTTP 500; retry 1 of 2 in ${RETRY_DELAYS_MS[0]} ms`])
    assert.deepEqual(waits, [RETRY_DELAYS_MS[0]])
  } finally { await server.close(); rmSync(dir, { recursive: true, force: true }) }
})

test("an artifact download that always returns HTTP 500 fails after 3 attempts and logs 2 retries", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-artifact-retry-test-"))
  const { bytes, args } = summaryArtifact(dir)
  const server = await sequenceServer([500], bytes)
  try {
    const { lines, waits, retry } = retryRecorder()
    await assert.rejects(verifiedArtifact({ ...args, api: server.url, retry }), /^Error: GitHub artifact 709 download returned HTTP 500$/)
    assert.equal(server.requests.length, 3)
    assert.deepEqual(lines, [
      `GitHub request artifact 709 download failed with HTTP 500; retry 1 of 2 in ${RETRY_DELAYS_MS[0]} ms`,
      `GitHub request artifact 709 download failed with HTTP 500; retry 2 of 2 in ${RETRY_DELAYS_MS[1]} ms`])
    assert.deepEqual(waits, RETRY_DELAYS_MS)
  } finally { await server.close(); rmSync(dir, { recursive: true, force: true }) }
})

test("an artifact download is not retried on 4xx or on bytes that fail verification", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-artifact-retry-test-"))
  const { bytes, args } = summaryArtifact(dir)
  try {
    for (const status of [401, 403, 404, 410, 499]) {
      const server = await sequenceServer([status, "zip"], bytes)
      try {
        const { lines, retry } = retryRecorder()
        await assert.rejects(verifiedArtifact({ ...args, api: server.url, retry }), new RegExp(`download returned HTTP ${status}$`))
        assert.equal(server.requests.length, 1, `HTTP ${status}`)
        assert.deepEqual(lines, [], `HTTP ${status}`)
      } finally { await server.close() }
    }
    // A 200 whose bytes differ from the listed digest: verification fails, and the download is not repeated.
    const server = await sequenceServer(["zip"], Buffer.from(bytes).fill(0))
    try {
      const { lines, retry } = retryRecorder()
      await assert.rejects(verifiedArtifact({ ...args, api: server.url, retry }), /ZIP SHA-256 differs from metadata/)
      assert.equal(server.requests.length, 1)
      assert.deepEqual(lines, [])
    } finally { await server.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("a connection reset, a body cut off and a timeout are retried; the 3rd network error ends the download", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-artifact-retry-test-"))
  const { bytes, args } = summaryArtifact(dir)
  try {
    let server = await sequenceServer(["reset", "cut", "zip"], bytes)
    try {
      const { lines, retry } = retryRecorder()
      const result = await verifiedArtifact({ ...args, api: server.url, retry })
      assert.equal(result.content, '{"selectedJobsConcluded":true}\n')
      assert.equal(server.requests.length, 3)
      assert.match(lines[0], /^GitHub request artifact 709 download failed with fetch failed \(UND_ERR_SOCKET\); retry 1 of 2 in 2000 ms$/)
      assert.match(lines[1], /^GitHub request artifact 709 download failed with terminated \(UND_ERR_SOCKET\); retry 2 of 2 in 8000 ms$/)
    } finally { await server.close() }
    server = await sequenceServer(["hang", "zip"], bytes)
    try {
      const { lines, retry } = retryRecorder()
      await verifiedArtifact({ ...args, api: server.url, retry: { ...retry, timeoutMs: 200 } })
      assert.deepEqual(lines, ["GitHub request artifact 709 download failed with no response within 200 ms; retry 1 of 2 in 2000 ms"])
    } finally { await server.close() }
    // The headers arrive and the body stalls: the timeout says so.
    server = await sequenceServer(["stall", "zip"], bytes)
    try {
      const { lines, retry } = retryRecorder()
      await verifiedArtifact({ ...args, api: server.url, retry: { ...retry, timeoutMs: 200 } })
      assert.deepEqual(lines, ["GitHub request artifact 709 download failed with no complete response body within 200 ms (the headers arrived); " +
        "retry 1 of 2 in 2000 ms"])
    } finally { await server.close() }
    server = await sequenceServer(["reset"], bytes)
    try {
      const { lines, retry } = retryRecorder()
      await assert.rejects(verifiedArtifact({ ...args, api: server.url, retry }),
        /^Error: GitHub request artifact 709 download failed after 3 attempts: fetch failed \(UND_ERR_SOCKET\)$/)
      assert.equal(server.requests.length, 3)
      assert.equal(lines.length, 2)
    } finally { await server.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("githubRequest does not retry an invalid URL or a body that is complete but not valid", async () => {
  const { lines, retry } = retryRecorder()
  await assert.rejects(githubRequest("not a url", { read: (response) => response.json(), ...retry }), /Failed to parse URL/)
  const server = await sequenceServer([200], Buffer.alloc(0))
  try {
    await assert.rejects(githubRequest(`${server.url}/x`, { read: async (response) => JSON.parse("{" + await response.text()), ...retry }),
      SyntaxError)
    assert.equal(server.requests.length, 1)
  } finally { await server.close() }
  assert.deepEqual(lines, [])
})

// A fetch stub that records each call's options and answers from steps: "timeout" (the TimeoutError that fetch throws when
// the signal ends the attempt), or a Response.
function fetchRecorder(steps) {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, options })
    const step = steps[Math.min(calls.length - 1, steps.length - 1)]
    if (step === "timeout") throw new DOMException("The operation was aborted due to timeout", "TimeoutError")
    return step()
  }
  return { calls, fetchImpl }
}

test("every attempt has a timeout: 30 s for a request, and 90 s and 1 s per MB of the listed size for an artifact download", async () => {
  assert.equal(REQUEST_TIMEOUT_MS, 30_000)
  assert.equal(DOWNLOAD_TIMEOUT_MS, 90_000)
  assert.equal(downloadTimeoutMs(2_400_000), 92_400)
  const { lines, retry } = retryRecorder()
  const json = fetchRecorder(["timeout", () => Response.json({ ok: true })])
  const result = await githubRequest("https://api.github.com/x", { read: (response) => response.json(), label: "GET /x", fetchImpl: json.fetchImpl, ...retry })
  assert.deepEqual(result, { ok: true, status: 200, body: { ok: true } })
  assert.ok(json.calls.every((call) => call.options.signal instanceof AbortSignal))
  assert.deepEqual(lines, [`GitHub request GET /x failed with no response within ${REQUEST_TIMEOUT_MS} ms; retry 1 of 2 in 2000 ms`])
  // verifiedArtifact sets the download's limit from the listed size (selectArtifact checked it).
  const dir = mkdtempSync(join(tmpdir(), "flow-artifact-timeout-test-"))
  try {
    const { bytes, args } = summaryArtifact(dir)
    const zip = fetchRecorder(["timeout", () => new Response(bytes, { status: 200 })])
    const download = retryRecorder()
    await verifiedArtifact({ ...args, fetchImpl: zip.fetchImpl, retry: download.retry })
    assert.ok(zip.calls.every((call) => call.options.signal instanceof AbortSignal))
    assert.deepEqual(download.lines, [`GitHub request artifact 709 download failed with no response within ${downloadTimeoutMs(bytes.length)} ms; ` +
      "retry 1 of 2 in 2000 ms"])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("a deadline ends a request: no attempt after it and no retry that would start after it; onRetry runs before each retry", async () => {
  const clock = { now: 1_000_000 }
  const now = () => clock.now
  // The deadline has passed: nothing is sent.
  const passed = fetchRecorder([() => Response.json({})])
  await assert.rejects(githubRequest("https://api.github.com/x", { read: (response) => response.json(), label: "GET /x", fetchImpl: passed.fetchImpl,
    deadline: clock.now, now }), (error) => error instanceof RequestDeadlineError && /^GitHub request GET \/x was not sent: its deadline has passed$/.test(error.message))
  assert.equal(passed.calls.length, 0)
  // An HTTP 503 with 1,500 ms left: the 2,000 ms wait would end after the deadline, so there is no retry and no wait.
  const unavailable = fetchRecorder([() => new Response("busy", { status: 503 })])
  const { lines, waits, retry } = retryRecorder()
  const retries = []
  await assert.rejects(githubRequest("https://api.github.com/x", { read: (response) => response.json(), label: "GET /x", fetchImpl: unavailable.fetchImpl,
    deadline: clock.now + 1500, now, onRetry: (attempt) => retries.push(attempt), ...retry }),
  (error) => error instanceof RequestDeadlineError && error.message === "GitHub request GET /x failed with HTTP 503; no retry, because a retry after the " +
    "2000 ms wait would start at or after its deadline")
  assert.equal(unavailable.calls.length, 1)
  assert.deepEqual([lines, waits, retries], [[], [], []])
  // With 2,500 ms left, the retry runs; onRetry is called before it.
  const once = fetchRecorder([() => new Response("busy", { status: 503 }), () => Response.json({ ok: 1 })])
  const result = await githubRequest("https://api.github.com/x", { read: (response) => response.json(), label: "GET /x", fetchImpl: once.fetchImpl,
    deadline: clock.now + 2500, now, onRetry: (attempt) => retries.push(attempt), ...retry })
  assert.deepEqual([result.body, retries, waits], [{ ok: 1 }, [1], [2000]])
  // onRetry runs before the retry line and the wait (review of PR #118, N3).
  const order = []
  const ordered = fetchRecorder([() => new Response("busy", { status: 503 }), () => Response.json({ ok: 2 })])
  await githubRequest("https://api.github.com/x", { read: (response) => response.json(), label: "GET /x", fetchImpl: ordered.fetchImpl,
    onRetry: (attempt) => order.push(`onRetry ${attempt}`), log: () => order.push("log"), sleep: async (ms) => { order.push(`wait ${ms}`) } })
  assert.deepEqual(order, ["onRetry 1", "log", "wait 2000"])
  // An error that onRetry throws ends the request before the retry, with no retry line and no wait: a search that has used
  // its request budget does not log a retry and wait for it.
  const refused = fetchRecorder([() => new Response("busy", { status: 503 })])
  const quiet = retryRecorder()
  await assert.rejects(githubRequest("https://api.github.com/x", { read: (response) => response.json(), fetchImpl: refused.fetchImpl,
    onRetry: () => { throw new Error("budget reached") }, ...quiet.retry }), /^Error: budget reached$/)
  assert.equal(refused.calls.length, 1)
  assert.deepEqual([quiet.lines, quiet.waits], [[], []])
})

test("an attempt that hangs ends at the deadline, not at its 30 s timeout, and the request is not retried", async () => {
  const server = await sequenceServer(["hang"], Buffer.alloc(0))
  try {
    const { lines, retry } = retryRecorder()
    const started = Date.now()
    await assert.rejects(githubRequest(`${server.url}/x`, { read: (response) => response.json(), label: "GET /x", deadline: started + 300, ...retry }),
      (error) => error instanceof RequestDeadlineError && /^GitHub request GET \/x reached its deadline: no response within (29\d|300) ms$/.test(error.message))
    assert.ok(Date.now() - started < 5000)
    assert.equal(server.requests.length, 1)
    assert.deepEqual(lines, [])
  } finally { await server.close() }
})

test("githubRequest passes fetch's redirect option", async () => {
  const stub = fetchRecorder([() => Response.json({})])
  await githubRequest("https://api.github.com/x", { read: (response) => response.json(), fetchImpl: stub.fetchImpl, redirect: "error" })
  assert.equal(stub.calls[0].options.redirect, "error")
  await githubRequest("https://api.github.com/x", { read: (response) => response.json(), fetchImpl: stub.fetchImpl })
  assert.equal("redirect" in stub.calls[1].options, false)
})
