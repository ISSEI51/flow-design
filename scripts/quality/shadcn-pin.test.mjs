import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { execFileSync } from "node:child_process"
import { committerTime, guardedEnv, loadPin, pinProblems, recordedResponse, templateTimeProblem, versionDifferences, versionsSummary, writePin } from "./shadcn-pin.mjs"

const versions = (shadcn = "4.23.1") => ({ shadcn, vite: "8.4.1", tailwindcss: "4.2.4", react: "19.2.3", typescript: "5.9.3" })
const installed = () => ({ docs: versions(), vite: { ...versions(), shadcn: "4.23.1" }, next: { ...versions(), vite: null } })
const body = Buffer.from('{"name":"button"}')
const sha256 = createHash("sha256").update(body).digest("hex")
const pin = (changes = {}) => ({
  source: "https://ui.shadcn.com",
  template: { repository: "https://github.com/shadcn-ui/ui.git", commit: "a".repeat(40), at: "2026-12-14T00:00:00Z" },
  templateRead: "2026-12-15T05:00:00Z",
  recorded: "2026-12-15T05:00:10Z",
  npmBefore: "2026-12-15T05:00:10Z",
  installed: installed(),
  responses: { "/r/styles/base-nova/button.json": { status: 200, contentType: "application/json", sha256 } },
  ...changes,
})
const now = new Date("2026-12-15T06:00:00Z")

test("a complete pin has no problems", () => {
  assert.deepEqual(pinProblems(pin(), { now }), [])
})

test("the template, the recorded responses and the npm before time are one set: a pin that disagrees stops the job", () => {
  // Coordinator condition (1): a before time later than the recording would let npm resolve versions that the recorded
  // init response was never served with.
  assert.deepEqual(pinProblems(pin({ npmBefore: "2026-12-15T05:00:11Z" }), { now }), ["npmBefore 2026-12-15T05:00:11Z is later than the recording 2026-12-15T05:00:10Z"])
  assert.deepEqual(pinProblems(pin({ templateRead: "2026-12-15T05:00:11Z" }), { now }), ["the template commit was read at 2026-12-15T05:00:11Z, after the recording 2026-12-15T05:00:10Z"])
  assert.deepEqual(pinProblems(pin(), { now: new Date("2026-12-15T05:00:09Z") }), ["the recording 2026-12-15T05:00:10Z is in the future"])
  for (const [name, changed, problem] of [
    ["a short commit", { template: { repository: "https://github.com/shadcn-ui/ui.git", commit: "abc1234" } }, /full commit/],
    ["another template repository", { template: { repository: "https://github.com/other/ui.git", commit: "a".repeat(40) } }, /full commit/],
    ["another source", { source: "https://example.com" }, /source must be/],
    ["no npm before time", { npmBefore: undefined }, /npmBefore must be an ISO time/],
    ["a local time", { recorded: "2026-12-15 05:00:10" }, /recorded must be an ISO time/],
    ["no responses", { responses: {} }, /responses must not be empty/],
    ["a response without a digest", { responses: { "/init": { status: 200, contentType: null, sha256: "x" } } }, /response \/init is invalid/],
    ["no shadcn version of a project", { installed: { ...installed(), next: { ...versions(), shadcn: null } } }, /installed\.next\.shadcn must be recorded/],
    ["a version that is not a string", { installed: { ...installed(), vite: { ...versions(), react: 19 } } }, /installed\.vite\.react must be a version or null/],
  ]) assert.match(pinProblems(pin(changed), { now }).join("; "), problem, name)
})

test("a template commit committed after the recording read the template stops the job (PR #91 delta review, P3)", async () => {
  // P3 changed only template.commit in pin.json, from c666d3cf (committed 2026-12-07T21:07:39Z) to e9cd91b9 (committed
  // 2026-12-16T20:56:04Z). The recording read the template at 2026-12-15T06:45:15Z, and the job passed with exit 0.
  const dir = await mkdtemp(join(tmpdir(), "shadcn-template-"))
  try {
    const git = (args, date) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8",
      env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid",
        GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }).trim()
    git(["init", "-q"])
    git(["commit", "-q", "--allow-empty", "-m", "recorded"], "2026-12-07T21:07:39Z")
    const recorded = git(["rev-parse", "HEAD"])
    // A committer time with another offset is the same instant in UTC.
    git(["commit", "-q", "--allow-empty", "-m", "later"], "2026-12-17T05:56:04+09:00")
    const later = git(["rev-parse", "HEAD"])
    assert.equal(committerTime(dir, recorded), "2026-12-07T21:07:39Z")
    assert.equal(committerTime(dir, later), "2026-12-16T20:56:04Z")
    const templateRead = "2026-12-15T06:45:15Z"
    assert.equal(templateTimeProblem({ commit: recorded, committed: committerTime(dir, recorded), templateRead }), null)
    assert.equal(templateTimeProblem({ commit: "e9cd91b9cb8aa37b7666f17a500738ffafa71899", committed: committerTime(dir, later), templateRead }),
      "the template commit e9cd91b9cb8aa37b7666f17a500738ffafa71899 was committed at 2026-12-16T20:56:04Z, after the recording read the template at 2026-12-15T06:45:15Z")
    // A commit made in the same second as the read is accepted; one second later is not.
    assert.equal(templateTimeProblem({ commit: recorded, committed: templateRead, templateRead }), null)
    assert.match(templateTimeProblem({ commit: recorded, committed: "2026-12-15T06:45:16Z", templateRead }) ?? "", /after the recording read the template/)
    assert.throws(() => committerTime(dir, "0".repeat(40)))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  // The job checks the cloned template against the pin's templateRead (scripts/quality/install-candidate.mjs, pinnedTemplate).
  const job = await readFile(new URL("./install-candidate.mjs", import.meta.url), "utf8")
  assert.match(job, /const committed = committerTime\(dir, head\)\n  const late = templateTimeProblem\(\{ commit: head, committed, templateRead \}\)\n  if \(late\) throw new Error\(late\)\n/)
  assert.match(job, /pinnedTemplate\(templatePin, recording \? isoSeconds\(new Date\(templatePin\.at\)\) : pinned\.pin\.templateRead\)/)
})

test("the variables that would change what step 1 reads are refused, REGISTRY_URL among them", () => {
  assert.deepEqual(guardedEnv({ PATH: "/bin", REGISTRY_URL: "https://example.com/r" }), ["REGISTRY_URL"])
  assert.deepEqual(guardedEnv({ SHADCN_TEMPLATE_DIR: "/t", SHADCN_GITHUB_URL: "u", npm_config_before: "d", NPM_CONFIG_BEFORE: "d" }),
    ["SHADCN_TEMPLATE_DIR", "SHADCN_GITHUB_URL", "npm_config_before", "NPM_CONFIG_BEFORE"])
  // An empty value is still set (the shadcn CLI and npm would read it).
  assert.deepEqual(guardedEnv({ REGISTRY_URL: "" }), ["REGISTRY_URL"])
  assert.deepEqual(guardedEnv({}), [])
})

test("a written pin is read back with its bodies, and a changed body or an unrecorded request is found", async () => {
  const dir = await mkdtemp(join(tmpdir(), "shadcn-pin-"))
  try {
    await writeFile(join(dir, `${"0".repeat(64)}.body`), "left from an older recording")
    await writeFile(join(dir, "THIRD_PARTY_NOTICES.md"), "notice")
    const { note, ...written } = await writePin(dir, { ...pin(), responses: new Map([
      ["/r/styles/base-nova/button.json", { status: 200, contentType: "application/json", body }],
      ["/r/styles/new-york/font-geist.json", { status: 404, contentType: "text/html", body: Buffer.from("not found") }],
    ]) })
    assert.match(note, /one reviewed pull request/)
    assert.equal(written.npmBefore, "2026-12-15T05:00:10Z")
    // The body files of the previous recording are removed; one file per distinct body remains.
    assert.deepEqual((await readdir(dir)).filter((name) => name.endsWith(".body")).length, 2)
    // A recording keeps the notice of the recorded responses (scripts/quality/shadcn-pin/THIRD_PARTY_NOTICES.md).
    assert.equal(await readFile(join(dir, "THIRD_PARTY_NOTICES.md"), "utf8"), "notice")
    const loaded = await loadPin(dir, { now })
    assert.deepEqual(recordedResponse(loaded, "/r/styles/base-nova/button.json"), { status: 200, contentType: "application/json", body })
    assert.equal(recordedResponse(loaded, "/r/styles/new-york/font-geist.json").status, 404)
    assert.equal(recordedResponse(loaded, "/r/styles/base-nova/input.json"), null)
    await writeFile(join(dir, `${sha256}.body`), '{"name":"input"}')
    await assert.rejects(loadPin(dir, { now }), new RegExp(`${sha256}\\.body differs from its SHA-256`))
    const json = JSON.parse(await readFile(join(dir, "pin.json"), "utf8"))
    await writeFile(join(dir, "pin.json"), JSON.stringify({ ...json, npmBefore: "2026-12-15T05:00:11Z" }))
    await assert.rejects(loadPin(dir, { now }), /pin\.json: npmBefore 2026-12-15T05:00:11Z is later than the recording/)
    // writePin refuses an inconsistent set, so a recording cannot write one.
    await assert.rejects(writePin(dir, { ...pin({ npmBefore: "2026-12-16T00:00:00Z" }), responses: new Map([["/init", { status: 200, contentType: null, body }]]) }),
      /recorded pin is invalid: npmBefore/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("a shadcn version that differs from the recording fails; other differences are listed", () => {
  // Coordinator condition (2).
  assert.deepEqual(versionDifferences(installed(), installed()), { shadcn: [], other: [] })
  const got = installed()
  got.vite.shadcn = "4.24.1"
  got.docs.vite = "8.4.3"
  got.next.vite = "8.4.1"
  assert.deepEqual(versionDifferences(installed(), got), {
    shadcn: ["vite shadcn: recorded 4.23.1, installed 4.24.1"],
    other: ["docs vite: recorded 8.4.1, installed 8.4.3", "next vite: recorded none, installed 8.4.1"],
  })
  // Published mode has no recorded set to compare with: every installed shadcn differs from "none".
  assert.equal(versionDifferences(null, installed()).shadcn.length, 3)
  const table = versionsSummary(got, installed())
  assert.match(table, /\| vite \| shadcn \| 4\.24\.1 \| 4\.23\.1 \| differs \|/)
  assert.match(table, /\| docs \| react \| 19\.2\.3 \| 19\.2\.3 \| same \|/)
  assert.match(versionsSummary(got), /^\| Project \| Package \| Installed \|\n/)
  assert.equal(versionsSummary(got).split("\n").length, 2 + 15 + 1)
})
