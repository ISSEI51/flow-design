#!/usr/bin/env node
/**
 * Run `npx playwright install --with-deps <browser>...`, end it when it makes no progress, and repeat it once.
 *
 * In run 51531649604 (2026-12-24) the lane components-webkit started no test: `apt-get update` printed nothing after
 * 08:08:45 UTC, the used disk space changed by at most 2.1 MB, and the lane ended only when the run was cancelled at 10:51 UTC.
 *
 * Command: node scripts/verify/install-browsers.mjs [--evidence <dir> --lane <lane>] <browser>...
 * - Progress is output of the installation, or a change of the bytes in the download directories (downloadDirs). Output
 *   alone is not enough: apt prints a package when its download starts, so a slow download is silent. In 534 successful
 *   installations (2026-12-22 to 2026-12-24) the longest silence was 664.7 s, in an installation of 3260.6 s.
 * - Without progress for LIMITS.idleMs, every process of the installation is ended: SIGTERM, then SIGKILL. apt runs as
 *   root below sudo, so a signal of this user does not reach it; the signals are sent through sudo as well.
 * - Before that, the processes (pid, parent, state, running time, command) and the last sizes of the download directories
 *   are printed, to show where the installation stopped. The commands contain no secret: the arguments are browser names,
 *   Playwright's apt-get command with package names, and paths. The environment is not printed.
 * - The installation is repeated only after such an end, only when none of the processes that were found is left (the
 *   kernel releases apt's and dpkg's fcntl locks when their process ends), and at most LIMITS.attempts times in all.
 *   Processes are found by their parent; one whose parent ended before the search is not found. An installation that
 *   exits with an error is not repeated; its exit code is returned.
 * - Exit 124: no attempt made progress to its end. Exit 2: usage.
 * - With --evidence, the phases browser-install-timeout and browser-install-retry go to <dir>/events.jsonl, in the form
 *   of parallel-lane.sh. The judge (laneEvents in scripts/quality/parallel-full-ci.mjs) knows them.
 * There is no limit on the whole duration: an installation that makes progress may take as long as its job allows.
 */
import { execFile, spawn } from "node:child_process"
import { appendFileSync, existsSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"

// idleMs: about three times the longest silence measured with apt 2.8.4 (Ubuntu 24.04, default options) before it gave a server up
// and printed an Ign line: 61 s for a server that accepts the connection and sends nothing, 31 s for one that does not accept
// it. The longest silence of the 534 installations outside a package download was 7.1 s.
export const LIMITS = Object.freeze({ attempts: 2, idleMs: 180_000, pollMs: 10_000, killMs: 15_000 })
export const TIMEOUT_EXIT = 124
const APT_DIRS = ["/var/lib/apt/lists", "/var/cache/apt/archives"]
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/** Output of a short command, or "" when it cannot run. du and ps also print useful output with a nonzero exit code. */
const output = (command, args) => new Promise((done) => {
  execFile(command, args, { timeout: 5000, maxBuffer: 16 * 1024 * 1024 }, (_error, stdout) => done(stdout ?? ""))
})

/** The directories that grow during a download: apt's (readable by root only) and those of Playwright's browser archives. */
function downloadDirs() {
  let own = []
  try { own = readdirSync(tmpdir()).filter((name) => name.startsWith("playwright-download-")).map((name) => join(tmpdir(), name)) } catch {}
  return [...APT_DIRS.filter((dir) => existsSync(dir)), ...own]
}

function host({ platform = process.platform, uid = process.getuid?.() } = {}) {
  const sudo = platform === "linux" && uid !== 0
  const asRoot = (command, args) => sudo ? ["sudo", ["-n", command, ...args]] : [command, args]
  return {
    linux: platform === "linux",
    asRoot,
    /** Bytes in the download directories as text; null when there is no such directory, "" when they cannot be read. */
    async downloaded() {
      const dirs = downloadDirs()
      return dirs.length ? output(...asRoot("du", [platform === "linux" ? "-sb" : "-sk", ...dirs])) : null
    },
    signal: (name, pids) => output(...asRoot("kill", ["-s", name, ...pids.map(String)])),
  }
}

/** The known processes and their descendants, which are added to known. */
async function processes(known) {
  const rows = (await output("ps", ["-A", "-o", "pid=,ppid=,stat=,etime=,args="])).split("\n").flatMap((row) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s*(.*)$/.exec(row)
    return match ? [{ pid: Number(match[1]), ppid: Number(match[2]), stat: match[3], etime: match[4], command: match[5] }] : []
  })
  if (rows.length < 2) throw new Error("the process list could not be read")
  for (let size = -1; size !== known.size;) {
    size = known.size
    for (const { pid, ppid } of rows) if (known.has(ppid)) known.add(pid)
  }
  return rows.filter(({ pid }) => known.has(pid))
}

/** The known processes and their descendants that still run. */
const running = async (known) => (await processes(known)).filter(({ stat }) => !stat.startsWith("Z")).map(({ pid }) => pid)

/** Print where a command without progress stopped. */
async function printState(pid, bytes) {
  const rows = await processes(new Set([pid]))
  console.error(["no progress; processes (pid, parent, state, running time, command):",
    ...rows.map((row) => `  ${row.pid} ${row.ppid} ${row.stat} ${row.etime} ${row.command.slice(0, 300)}`),
    "last sizes of the download directories:", ...(bytes?.trim() || "unknown").split("\n").map((line) => `  ${line}`)].join("\n"))
}

/** End a process and all its descendants. Returns the processes that still run after SIGKILL. */
async function endTree(pid, { killMs }, { signal }) {
  const known = new Set([pid])
  let left = await running(known)
  for (const name of ["TERM", "KILL"]) {
    if (left.length) await signal(name, left)
    for (const until = performance.now() + killMs; (left = await running(known)).length && performance.now() < until;) await sleep(200)
    if (!left.length) break
  }
  return left
}

/** Run a command until it exits or makes no progress. Returns { code } or { stalled: true, left }. */
async function runLimited([command, args], limits, on) {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] })
  let last = performance.now()
  let code = null
  const closed = new Promise((done) => child.on("close", done))
  const exited = new Promise((done) => {
    child.on("exit", (status, signal) => { code = status ?? (signal ? 1 : 0); done() })
    child.on("error", (error) => { console.error(`${command}: ${error.message}`); code = 127; done() })
  })
  for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]])
    from.on("data", (chunk) => { last = performance.now(); to.write(chunk) })
  const release = () => { child.stdout.destroy(); child.stderr.destroy(); child.unref() }
  let unread = false
  const sizes = async () => {
    const now = await on.downloaded()
    if (now === "" && !unread) {
      unread = true
      console.error("the sizes of the download directories could not be read; until they can be read, only output is progress")
    }
    return now
  }
  let bytes = await sizes()
  while (code === null) {
    let timer
    await Promise.race([exited, new Promise((done) => { timer = setTimeout(done, limits.pollMs) })])
    clearTimeout(timer)
    if (code !== null) break
    const now = await sizes()
    if (now && now !== bytes) { bytes = now; last = performance.now() }
    if (code === null && performance.now() - last >= limits.idleMs) {
      await printState(child.pid, bytes)
      const left = await endTree(child.pid, limits, on)
      release()
      return { stalled: true, left }
    }
  }
  // The output that is still in the pipes; a process that keeps a pipe open does not hold this script.
  let timer
  await Promise.race([closed, new Promise((done) => { timer = setTimeout(done, 5000) })])
  clearTimeout(timer)
  release()
  return { code }
}

export async function installBrowsers({ browsers, evidence, lane, limits = LIMITS, on = host() }) {
  const seconds = limits.idleMs / 1000
  const event = (phase, attempt) => {
    if (!evidence) return
    // Whole seconds, as the events of parallel-lane.sh: the judge compares the times of neighbouring events.
    const time = new Date().toISOString().replace(/\.\d+Z$/, "Z")
    appendFileSync(join(evidence, "events.jsonl"), JSON.stringify({ time, phase, laneId: lane, attempt }) + "\n")
    console.log(`PHASE ${lane} ${phase} attempt=${attempt}`)
  }
  const failed = (reason) => {
    console.error(`browser installation failed: ${reason}. The installation is the cause of this failure; no test has run.`)
    return TIMEOUT_EXIT
  }
  for (let attempt = 1; ; attempt++) {
    const result = await runLimited(["npx", ["playwright", "install", "--with-deps", ...browsers]], limits, on)
    if (!result.stalled) return result.code
    event("browser-install-timeout", attempt)
    console.error(`browser installation attempt ${attempt} of ${limits.attempts} ended: no output and no downloaded bytes for ${seconds} s`)
    if (result.left.length) return failed(`processes ${result.left.join(", ")} still run after SIGKILL, so it is not repeated`)
    if (attempt >= limits.attempts) return failed(`${limits.attempts} attempts made no progress for ${seconds} s each`)
    if (on.linux) {
      // A dpkg that was ended during its work makes the next apt-get install fail until this has run; otherwise it does nothing.
      const configured = await runLimited(on.asRoot("dpkg", ["--configure", "-a"]), limits, on)
      if (configured.stalled) return failed(`dpkg --configure -a made no progress for ${seconds} s after attempt ${attempt}`)
      if (configured.code !== 0) console.error(`dpkg --configure -a: exit ${configured.code}`)
    }
    event("browser-install-retry", attempt + 1)
    console.error(`browser installation attempt ${attempt + 1} of ${limits.attempts} starts`)
  }
}

/** options (limits, platform, uid) are for tests. */
export async function main(argv = process.argv.slice(2), { limits, ...system } = {}) {
  const browsers = [...argv]
  let evidence, lane
  if (browsers[0] === "--evidence" && browsers[2] === "--lane") [, evidence, , lane] = browsers.splice(0, 4)
  if (!browsers.length || browsers.some((name) => !/^[a-z][a-z-]*$/.test(name)) || (evidence !== undefined && (!evidence || !lane))) {
    console.error("usage: node scripts/verify/install-browsers.mjs [--evidence <dir> --lane <lane>] <browser>...")
    return 2
  }
  return installBrowsers({ browsers, evidence, lane, limits, on: host(system) })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main()
