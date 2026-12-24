import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { LIMITS } from "./install-browsers.mjs"

const repo = process.cwd()

/** Run the script with short limits. npx is a stub whose body is given; sudo, dpkg and du are recorded stubs. */
async function run(npx, { args = ["webkit"], dpkg = "exit 0", du = "exit 0", env = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "flow-install-browsers-test-"))
  const bin = join(root, "bin")
  mkdirSync(bin)
  const stub = (name, body) => writeFileSync(join(bin, name), `#!/bin/bash\necho "${name} $*" >> "$LOG"\n${body}\n`, { mode: 0o755 })
  stub("npx", `n=$(grep -c '^npx ' "$LOG")\n${npx}`)
  stub("dpkg", dpkg)
  stub("du", du)
  stub("sudo", `shift\nexec "$@"`)
  const child = spawn(process.execPath, ["scripts/verify/testdata/install-browsers-short.mjs", ...args.map((arg) => arg.replace("<out>", root))],
    { cwd: repo, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOG: join(root, "log"), PIDS: join(root, "pids"),
      TMPDIR: root, TEST_PLATFORM: "linux", TEST_UID: "1001", TEST_IDLE_MS: "4000", ...env } })
  let stdout = "", stderr = ""
  child.stdout.on("data", (chunk) => { stdout += chunk })
  child.stderr.on("data", (chunk) => { stderr += chunk })
  const guard = setTimeout(() => child.kill("SIGKILL"), 90_000)
  const status = await new Promise((done) => child.on("close", done))
  clearTimeout(guard)
  const read = (name) => existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8") : ""
  const result = { status, stdout, stderr, log: read("log"), events: read("events.jsonl"), pids: read("pids").trim().split("\n").filter(Boolean).map(Number) }
  rmSync(root, { recursive: true, force: true })
  return result
}
const count = (text, pattern) => (text.match(pattern) ?? []).length
const gone = (pid) => assert.throws(() => process.kill(pid, 0), { code: "ESRCH" }, `process ${pid} was ended`)

test("the limit: 180 s without progress, two attempts", () => {
  assert.deepEqual({ ...LIMITS }, { attempts: 2, idleMs: 180_000, pollMs: 10_000, killMs: 15_000 })
})

test("concurrent cases of one installation", { concurrency: true }, async (t) => {
  await Promise.all([
    t.test("a successful installation runs once and passes its output on", async () => {
      const r = await run(`echo out; echo err >&2; exit 0`, { args: ["chromium", "webkit"] })
      assert.deepEqual([r.status, r.stdout, r.stderr], [0, "out\n", "err\n"])
      assert.match(r.log, /^npx playwright install --with-deps chromium webkit$/m)
      assert.equal(count(r.log, /^npx /gm), 1)
      assert.doesNotMatch(r.log, /^(?:dpkg|sudo -n kill)/m)
    }),
    t.test("an installation that fails with an error is not repeated", async () => {
      const r = await run(`echo 'E: failed' >&2; exit 100`)
      assert.deepEqual([r.status, count(r.log, /^npx /gm)], [100, 1])
      assert.doesNotMatch(r.stderr, /attempt/)
    }),
    t.test("the second attempt starts after the processes of the first ended and dpkg --configure -a ran", async () => {
      const r = await run(`if [ "$n" = 1 ]; then (sleep 300 & echo $! >> "$PIDS"; wait) & wait; fi
        kill -0 "$(cat "$PIDS")" 2>/dev/null && exit 9
        echo second`, { args: ["--evidence", "<out>", "--lane", "ssr", "webkit"] })
      assert.equal(r.status, 0, r.stderr)
      const order = r.log.split("\n").filter((line) => /^(?:npx|dpkg|sudo -n kill)/.test(line)).map((line) => line.split(" ").slice(0, 5).join(" "))
      assert.deepEqual([order[0], order.at(-2), order.at(-1)], ["npx playwright install --with-deps webkit", "dpkg --configure -a", "npx playwright install --with-deps webkit"])
      assert.match(r.log, /^sudo -n kill -s TERM \d+/m)
      assert.deepEqual(r.events.trim().split("\n").map((line) => JSON.parse(line)).map(({ time, ...event }) => event), [
        { phase: "browser-install-timeout", laneId: "ssr", attempt: 1 }, { phase: "browser-install-retry", laneId: "ssr", attempt: 2 }])
      assert.match(r.stdout, /^PHASE ssr browser-install-timeout attempt=1\nPHASE ssr browser-install-retry attempt=2\nsecond$/m)
      r.pids.forEach(gone)
    }),
    t.test("an installation that never makes progress ends with exit 124 and names the installation", async () => {
      // The child ignores SIGTERM: SIGKILL ends it.
      const r = await run(`trap '' TERM; echo start; (trap '' TERM; while :; do sleep 1; done) & echo $! >> "$PIDS"; wait; while :; do sleep 1; done`)
      assert.deepEqual([r.status, count(r.log, /^npx /gm)], [124, 2])
      assert.match(r.log, /^sudo -n kill -s KILL \d+/m)
      assert.match(r.stderr, /browser installation failed: 2 attempts made no progress for 4 s each\. The installation is the cause of this failure; no test has run\./)
      assert.equal(r.pids.length, 2)
      r.pids.forEach(gone)
    }),
    t.test("output is progress", async () => {
      const r = await run(`for i in 1 2 3 4 5 6 7 8; do echo $i; sleep 1; done`)
      assert.deepEqual([r.status, count(r.log, /^npx /gm)], [0, 1])
    }),
    t.test("downloaded bytes are progress while the installation prints nothing", async () => {
      // A download of about 8 s, longer than the limit of 4 s; the directory is one of Playwright's browser archives.
      const slow = `mkdir "$TMPDIR/playwright-download-x"; for i in 1 2 3 4 5 6 7 8; do echo $i >> "$TMPDIR/playwright-download-x/a"; sleep 1; done`
      const size = `cat "$TMPDIR"/playwright-download-x/a 2>/dev/null | wc -c`
      const r = await run(slow, { du: size })
      assert.deepEqual([r.status, count(r.log, /^npx /gm)], [0, 1], r.stderr)
      // The same installation without readable sizes is ended.
      assert.equal((await run(slow.replace("mkdir ", "mkdir -p "))).status, 124)
    }),
    t.test("dpkg --configure -a has the limit too; an error of it does not stop the repetition", async () => {
      const stall = `[ "$n" = 1 ] && sleep 300; exit 0`
      const stalled = await run(stall, { dpkg: `sleep 300 & echo $! >> "$PIDS"; wait` })
      assert.deepEqual([stalled.status, count(stalled.log, /^npx /gm)], [124, 1])
      assert.match(stalled.stderr, /dpkg --configure -a made no progress/)
      stalled.pids.forEach(gone)
      const failed = await run(stall, { dpkg: "exit 1" })
      assert.deepEqual([failed.status, count(failed.log, /^npx /gm)], [0, 2])
    }),
    t.test("on another system than Linux neither sudo nor dpkg runs", async () => {
      const r = await run(`[ "$n" = 1 ] && sleep 300; exit 0`, { env: { TEST_PLATFORM: "darwin" } })
      assert.deepEqual([r.status, count(r.log, /^npx /gm)], [0, 2])
      assert.doesNotMatch(r.log, /^(?:sudo|dpkg)/m)
    }),
    t.test("invalid arguments run nothing", async () => {
      for (const args of [[], ["--with-deps"], ["--evidence", "<out>", "webkit"], ["--evidence", "<out>", "--lane", "ssr"], ["webkit; true"]]) {
        const r = await run("exit 0", { args })
        assert.deepEqual([r.status, r.log], [2, ""], args.join(" "))
        assert.match(r.stderr, /^usage: /)
      }
    }),
  ])
})
