#!/usr/bin/env node
/**
 * After a failed WebKit lane: the stacks of the browser processes that ended with a core during its tests.
 *
 * Command: node scripts/verify/webkit-records.mjs <evidence-dir> <start of the tests, seconds since 1970>
 *
 * The runner image hands every core to systemd-coredump, which stores it (proof run 52205814760, core limit of the lane
 * unchanged). While it does, about 20 s, the ended process still exists and the page answers nothing; only then does
 * Playwright report "Target crashed". A page in an endless loop leaves a core too: WebKit ends a web process that is still
 * running 10 s after the browser closed (SIGTRAP on the thread WatchDogQueue). The cores therefore answer whether the web
 * process ended by itself or was kept busy, and where, without a process that watches the tests.
 *
 * parallel-lane.sh runs this only when Playwright failed, after test-end, and ignores its result. It writes
 * <evidence-dir>/webkit-records/: records.json and one <pid>.txt with the stacks of all threads for each of the first
 * LIMITS.cores cores. A core itself contains the memory and the environment of the process: it is never kept. How to read
 * the files: docs/quality/ci-verification.md.
 *
 * Root is used only to install elfutils (eu-stack, 0.5 MB). systemd-coredump cannot read below /home (ProtectHome=yes), so
 * its own stacks end at the first frame of libWPEWebKit.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, statfsSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"

// A core of 7 GB is written in 11 s and read in 1.3 s; elfutils is installed in 2.2 s (proof runs).
export const LIMITS = Object.freeze({ cores: 3, listed: 20, stackBytes: 100_000, kernelLines: 40, freeBytes: 20e9, waitMs: 60_000, commandMs: 60_000 })
const BROWSER = /^(?:WPE|WebKit|MiniBrowser)/
const KERNEL = /segfault|trap |general protection|out of memory|oom-kill|killed process/i
const firstLine = (error) => String(error?.stderr || error?.message || error).trim().split("\n")[0].slice(0, 300)

const run = (command, args) => execFileSync(command, args, { encoding: "utf8", timeout: LIMITS.commandMs, killSignal: "SIGKILL",
  maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] })
const host = { run, sleep: (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
  freeBytes: (dir) => { const { bavail, bsize } = statfsSync(dir); return bavail * bsize } }

/** Never throws: what cannot be read is listed in errors. */
export function collect({ out, since, host: { run, sleep, freeBytes } = host, tmp = tmpdir() }) {
  const dir = join(out, "webkit-records")
  const started = Date.now()
  const records = { schemaVersion: 1, since: new Date(since * 1000).toISOString(), cores: [], kernel: [], errors: [] }
  const attempt = (item, action) => {
    try { return action() } catch (error) { records.errors.push({ item, message: firstLine(error) }); return null }
  }
  mkdirSync(dir, { recursive: true })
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

  const readable = records.cores.filter((core) => core.stored === "present").slice(0, LIMITS.cores)
  if (readable.length) attempt("elfutils", () => {
    try { run("eu-stack", ["--version"]) }
    catch { run("sudo", ["-n", "env", "NEEDRESTART_SUSPEND=1", "DEBIAN_FRONTEND=noninteractive", "apt-get", "install", "-y", "--no-install-recommends", "elfutils"]) }
  })
  for (const core of readable) attempt(`core ${core.pid}`, () => {
    const exe = list.find(({ pid }) => pid === core.pid).exe
    const file = join(tmp, `webkit-records-${core.pid}.core`)
    try {
      if (freeBytes(tmp) < LIMITS.freeBytes) throw new Error("not enough free disk space for the core")
      run("coredumpctl", ["dump", String(core.pid), `--since=@${since}`, `--output=${file}`])
      // -m, -b: module, build ID and offset of each frame. The library has no symbols; the offsets are the same in every run.
      let stacks
      try { stacks = run("eu-stack", ["-m", "-b", "-n", "128", `--core=${file}`, "-e", exe]) }
      catch (error) { if (!error.stdout) throw error; stacks = error.stdout; records.errors.push({ item: `eu-stack ${core.pid}`, message: firstLine(error) }) }
      writeFileSync(join(dir, `${core.pid}.txt`), stacks.slice(0, LIMITS.stackBytes))
      core.stack = `${core.pid}.txt`
    } finally { rmSync(file, { force: true }) }
  })
  records.seconds = Math.round((Date.now() - started) / 100) / 10
  writeFileSync(join(dir, "records.json"), JSON.stringify(records, null, 2) + "\n")
  return records
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [out, since] = process.argv.slice(2)
  if (!out || !/^[0-9]+$/.test(since ?? "")) {
    process.stderr.write("usage: node webkit-records.mjs <evidence-dir> <seconds since 1970>\n")
    process.exit(2)
  }
  const { cores, errors, seconds } = collect({ out, since: Number(since) })
  // No signal names here: summarize-log.mjs counts them in raw.log as anomalies of the lane.
  process.stdout.write(`WEBKIT-RECORDS cores=${cores.length} stacks=${cores.filter((core) => core.stack).length} errors=${errors.length} seconds=${seconds}\n`)
}
