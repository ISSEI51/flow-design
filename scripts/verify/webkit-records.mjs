#!/usr/bin/env node
/**
 * WebKit lanes in CI: what tells a page that runs without end from a web process that ended by itself.
 *
 *   node scripts/verify/webkit-records.mjs watch <evidence-dir>                               beside the tests
 *   node scripts/verify/webkit-records.mjs collect <evidence-dir> <seconds since 1970>        after the tests failed
 *
 * collect: the runner image hands every core to systemd-coredump, which stores it. While it does, 20 to 30 s, the ended
 * process still exists and the page answers nothing; only then does Playwright report "Target crashed". The core gives the
 * signal and the stacks. A core contains the memory and the environment of the process: it is never kept.
 *
 * watch: a page in an endless loop does not end. The test reaches its limits, the browser closes, and the web process stays
 * without a parent for 10 s until WebKit ends it (SIGTRAP on the thread WatchDogQueue). Playwright ends it 10 s later, which
 * cuts the core off when the runner is busy (proof run 52207617003). So the stacks are read twice while it still runs. No
 * process that belongs to an open browser is touched; otherwise the watcher only reads /proc once a second.
 *
 * parallel-lane.sh starts both and ignores their results. They write <evidence-dir>/webkit-records/: records.json, <pid>.txt
 * (stacks from a core) and <pid>.live.txt (stacks from a running process). How to read them: docs/quality/ci-verification.md.
 *
 * Root is used only to install elfutils (eu-stack, 0.5 MB) when there is a process or core to read, and to read a running
 * process that is not a child (ptrace_scope 1). systemd-coredump cannot read below /home (ProtectHome=yes), so its own
 * stacks end at the first frame of libWPEWebKit.
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statfsSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"

// A core of 7 GB is written in 11 s and read in 1.3 s; elfutils is installed in 2.2 s (proof runs).
export const LIMITS = Object.freeze({ cores: 3, live: 3, listed: 20, stackBytes: 100_000, kernelLines: 40, freeBytes: 20e9, waitMs: 60_000, commandMs: 60_000 })
const BROWSER = /^(?:WPE|WebKit|MiniBrowser)/
const KERNEL = /segfault|trap |general protection|out of memory|oom-kill|killed process/i
const firstLine = (error) => String(error?.stderr || error?.message || error).trim().split("\n")[0].slice(0, 300)

const run = (command, args) => execFileSync(command, args, { encoding: "utf8", timeout: LIMITS.commandMs, killSignal: "SIGKILL",
  maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] })
const host = { run, sleep: (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
  freeBytes: (dir) => { const { bavail, bsize } = statfsSync(dir); return bavail * bsize },
  processes: () => readdirSync("/proc").filter((name) => /^[0-9]+$/.test(name)).map(stat).filter(Boolean) }

/** /proc/<pid>/stat: null when the process has ended. */
function stat(pid) {
  let text
  try { text = readFileSync(`/proc/${pid}/stat`, "utf8") } catch { return null }
  const fields = text.slice(text.lastIndexOf(")") + 2).split(" ")
  return { pid: Number(pid), name: text.slice(text.indexOf("(") + 1, text.lastIndexOf(")")), state: fields[0], ppid: Number(fields[1]),
    cpuSeconds: (Number(fields[11]) + Number(fields[12])) / 100 }
}

const installReader = (run) => {
  try { run("eu-stack", ["--version"]) }
  catch { run("sudo", ["-n", "env", "NEEDRESTART_SUSPEND=1", "DEBIAN_FRONTEND=noninteractive", "apt-get", "-o", "DPkg::Lock::Timeout=30", "install", "-y", "--no-install-recommends", "elfutils"]) }
}
// -m, -b: module, build ID and offset of each frame. The library has no symbols; the offsets are the same in every run.
const STACK = ["-m", "-b", "-n", "256"]

/** One look at the processes. seen: the web processes without a parent at the last look. A closing page is there for less than one second. */
export function look({ out, seen, done, host: { run, sleep, processes } = host }) {
  const orphans = processes().filter(({ name, ppid, state }) => name === "WPEWebProcess" && ppid === 1 && state !== "Z")
  for (const { pid } of orphans) {
    if (!seen.has(pid) || done.has(pid) || done.size >= LIMITS.live) continue
    done.add(pid)
    const lines = []
    const cpu = () => processes().find((process) => process.pid === pid)?.cpuSeconds ?? "ended"
    try {
      installReader(run)
      for (const sample of [1, 2]) {
        if (sample === 2) sleep(500)
        lines.push(`SAMPLE ${sample} at ${new Date().toISOString()} cpuSeconds ${cpu()}`)
        let stacks
        try { stacks = run("sudo", ["-n", "eu-stack", ...STACK, "-p", String(pid)]) }
        catch (error) { stacks = `${error.stdout ?? ""}\nERROR ${firstLine(error)}` }
        lines.push(stacks.slice(0, LIMITS.stackBytes))
      }
      lines.push(`END at ${new Date().toISOString()} cpuSeconds ${cpu()}`)
    } catch (error) { lines.push(`ERROR ${firstLine(error)}`) }
    mkdirSync(join(out, "webkit-records"), { recursive: true })
    writeFileSync(join(out, "webkit-records", `${pid}.live.txt`), lines.join("\n") + "\n")
  }
  return new Set(orphans.map(({ pid }) => pid))
}

/** Never throws: what cannot be read is listed in errors. */
export function collect({ out, since, host: { run, sleep, freeBytes } = host }) {
  const dir = join(out, "webkit-records")
  const tmp = tmpdir()
  const started = Date.now()
  const records = { schemaVersion: 1, since: new Date(since * 1000).toISOString(), live: [], cores: [], kernel: [], errors: [] }
  const attempt = (item, action) => {
    try { return action() } catch (error) { records.errors.push({ item, message: firstLine(error) }); return null }
  }
  mkdirSync(dir, { recursive: true })
  records.live = readdirSync(dir).filter((name) => name.endsWith(".live.txt")).sort()
  // A core of the last test may still be on its way to the store. pgrep exits with 1 when there is no such process.
  const writing = () => { try { return run("pgrep", ["-x", "systemd-coredum"]) !== "" } catch { return false } }
  while (writing() && Date.now() - started < LIMITS.waitMs) sleep(1000)

  const list = attempt("coredumpctl list", () => {
    try { return JSON.parse(run("coredumpctl", ["list", "--json=short", `--since=@${since}`])) }
    catch (error) { if (/No coredumps found/.test(String(error.stderr))) return []; throw error }
  }) ?? []
  records.cores = list.filter((core) => BROWSER.test(basename(String(core.exe)))).slice(0, LIMITS.listed).map((core) => ({
    at: new Date(core.time / 1000).toISOString(), pid: core.pid, signal: core.sig, process: basename(core.exe), stored: core.corefile, stack: null }))
  records.kernel = (attempt("journalctl", () => run("journalctl", ["-k", "-o", "short-iso-precise", "--no-pager", `--since=@${since}`])) ?? "")
    .split("\n").filter((line) => KERNEL.test(line)).slice(0, LIMITS.kernelLines).map((line) => line.slice(0, 300))

  const write = () => writeFileSync(join(dir, "records.json"), JSON.stringify(records, null, 2) + "\n")
  // Before the cores are read: a collection ended by its limit leaves the signals and kernel lines, without "seconds".
  write()

  const isLive = ({ pid }) => { const file = join(dir, `${pid}.live.txt`); return existsSync(file) && /^#0 /m.test(readFileSync(file, "utf8")) }
  const readable = records.cores.filter((core) => core.stored === "present" && !isLive(core)).slice(0, LIMITS.cores)
  if (readable.length) attempt("elfutils", () => installReader(run))
  for (const core of readable) attempt(`core ${core.pid}`, () => {
    const exe = list.find(({ pid }) => pid === core.pid).exe
    const file = join(tmp, `webkit-records-${core.pid}.core`)
    try {
      if (freeBytes(tmp) < LIMITS.freeBytes) throw new Error("not enough free disk space for the core")
      run("coredumpctl", ["dump", String(core.pid), `--since=@${since}`, `--output=${file}`])
      let stacks
      try { stacks = run("eu-stack", [...STACK, `--core=${file}`, "-e", exe]) }
      catch (error) { if (!error.stdout) throw error; stacks = error.stdout; records.errors.push({ item: `eu-stack ${core.pid}`, message: firstLine(error) }) }
      writeFileSync(join(dir, `${core.pid}.txt`), stacks.slice(0, LIMITS.stackBytes))
      core.stack = `${core.pid}.txt`
    } finally { rmSync(file, { force: true }) }
  })
  records.seconds = Math.round((Date.now() - started) / 100) / 10
  write()
  return records
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, out, since] = process.argv.slice(2)
  if (command === "watch" && out && since === undefined) {
    const done = new Set()
    // parallel-lane.sh ends this process after the tests
    for (let seen = new Set(); ; host.sleep(1000)) try { seen = look({ out, seen, done }) } catch { /* the next look */ }
  }
  if (command !== "collect" || !out || !/^[0-9]+$/.test(since ?? "")) {
    process.stderr.write("usage: node webkit-records.mjs watch <evidence-dir> | collect <evidence-dir> <seconds since 1970>\n")
    process.exit(2)
  }
  const { live, cores, errors, seconds } = collect({ out, since: Number(since) })
  // No signal names here: summarize-log.mjs counts them in raw.log as anomalies of the lane.
  process.stdout.write(`WEBKIT-RECORDS live=${live.length} cores=${cores.length} stacks=${cores.filter((core) => core.stack).length} errors=${errors.length} seconds=${seconds}\n`)
}
