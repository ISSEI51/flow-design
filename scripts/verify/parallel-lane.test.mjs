import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { LANE_SCOPES, TRACE_PROFILES, TRACE_PROFILE_LANES, laneEvents, laneTrace } from "../quality/parallel-full-ci.mjs"
import { LANES } from "../quality/parallel-selection.mjs"
import { LIMITS as RECORD_LIMITS, collect, look } from "./webkit-records.mjs"
import { classifyPreviewGroups, scopedLanes } from "../quality/plan.mjs"

const repo = process.cwd()
// lane → Playwright workers (LANES[lane].workers): 3 for ssr, 2 for the WebKit and Chromium lanes
const LANE_WORKERS = { ssr: 3, "patterns-chromium-desktop": 2, "patterns-chromium-mobile": 2, "patterns-webkit": 2,
  "pages-chromium-1": 2, "pages-chromium-2": 2, "pages-chromium-3": 2, "pages-webkit-1": 2, "pages-webkit-2": 2, "pages-webkit-3": 2, "components-chromium": 2, "components-webkit": 2 }
// evidence: the evidence directory name under the fixture root (the workflow uses $RUNNER_TEMP/<scope prefix>-<lane>)
function fixture(evidence = "evidence") {
  const root = mkdtempSync(join(tmpdir(), "flow-parallel-lane-test-"))
  const bin = join(root, "bin")
  const out = join(root, evidence)
  mkdirSync(bin)
  mkdirSync(out)
  writeFileSync(join(out, "selection.txt"), "one test\n")
  writeFileSync(join(out, "selection.json"), "{}\n")
  const mock = `#!/bin/sh
# before the log line: a test that sees the command in the log can read the process number
[ "$2" = watch ] && echo $$ > "$MOCK_LOG.watch"
printf '%s %s\\n' "$(basename "$0")" "$*" >> "$MOCK_LOG"
if [ "$(basename "$0")" = node ]; then
  case "$1" in
    scripts/verify/lane-heartbeat.mjs) exit 0 ;;
    scripts/verify/webkit-records.mjs) [ "$2" = watch ] && exec sleep 60; exit "\${MOCK_RECORDS_EXIT:-0}" ;;
    scripts/verify/apt-sources.mjs) exit "\${MOCK_APT_EXIT:-0}" ;;
    # the real script with short limits; npx, sudo and dpkg are stubs
    scripts/verify/install-browsers.mjs) shift; exec '${process.execPath}' '${join(repo, "scripts/verify/testdata/install-browsers-short.mjs")}' "$@" ;;
    scripts/quality/parallel-selection.mjs)
      # the lane's workers: the real LANES lookup, or MOCK_WORKERS (and MOCK_WORKERS_EXIT) when a test sets it
      if [ -n "\${MOCK_WORKERS+x}" ]; then printf '%s\\n' "$MOCK_WORKERS"; exit "\${MOCK_WORKERS_EXIT:-0}"; fi
      exec '${process.execPath}' "$@" ;;
    scripts/verify/measure-runtime-versions.mjs)
      if [ "$MOCK_VERSION_EXIT" = 8 ]; then exit 8; fi
      printf '{"schemaVersion":1,"lane":"%s","packages":{"vite":"8.3.8","@playwright/test":"1.65.1"},"browserVersions":{"chromium":"159.0.8154.6"}}\n' "$3" > "$2"
      if [ -n "\${PREVIEW_TEST_FRAME_DELAY_MS+x}" ] || [ -n "\${PREVIEW_TEST_TASK_DELAY_MS+x}" ]; then exit 8; fi
      exit 0 ;;
    node_modules/playwright/cli.js)
      printf 'trace-profile=%s\\n' "\${PREVIEW_TRACE_PROFILE-unset}" >> "$MOCK_LOG"
      printf '{}\\n' > "$PLAYWRIGHT_JSON_OUTPUT_FILE"
      # the watcher runs beside the tests: a test that looks for its command waits until it is logged
      if [ -n "\${MOCK_AWAIT_WATCH:-}" ]; then for _ in $(seq 100); do grep -q 'records.mjs watch' "$MOCK_LOG" && break; sleep 0.1; done; fi
      if [ -n "\${MOCK_END_LANE:-}" ]; then kill -TERM "$PPID"; exit 0; fi
      printf 'tests-start %s\\n' "$(date +%s)" >> "$MOCK_LOG"
      sleep "\${MOCK_TEST_SECONDS:-0}"
      exit "$MOCK_EXIT" ;;
  esac
fi
# MOCK_INSTALL: one word per attempt of the browser installation: ok, stall, or an exit code
if [ "$(basename "$0")" = npx ]; then
  printf 'installing\\n'
  set -- $MOCK_INSTALL
  shift "$(($(grep -c '^npx ' "$MOCK_LOG") - 1))" 2>/dev/null
  case "\${1:-ok}" in
    ok) exit 0 ;;
    stall) sleep 60 & echo $! >> "$MOCK_LOG.pids"; echo $$ > "$TEST_STARTED"; wait ;;
    *) exit "$1" ;;
  esac
fi
exit 0
`
  for (const name of ["node", "npx", "npm", "dpkg"]) {
    const path = join(bin, name)
    writeFileSync(path, mock, { mode: 0o755 })
  }
  writeFileSync(join(bin, "sudo"), `#!/bin/sh\n[ "$1" = -n ] && shift\nexec "$@"\n`, { mode: 0o755 })
  return { root, bin, out, log: join(root, "commands.log") }
}

test("SSR lane keeps four projects, three workers, raw JSON, and trace option", () => {
  const f = fixture()
  try {
    const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, "ssr"], {
      cwd: repo, encoding: "utf8",
      env: { ...process.env, PATH: f.bin + ":" + process.env.PATH,
        GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: "0",
        PREVIEW_TEST_FRAME_DELAY_MS: "99", PREVIEW_TEST_TASK_DELAY_MS: "99" },
    })
    assert.equal(run.status, 0, run.stderr)
    const commands = readFileSync(f.log, "utf8")
    assert.match(commands, /npx playwright install --with-deps chromium webkit/)
    assert.match(commands, /node scripts\/verify\/measure-runtime-versions\.mjs .*runtime-versions\.json ssr/)
    assert.ok(commands.indexOf("playwright install") < commands.indexOf("measure-runtime-versions.mjs"))
    assert.ok(commands.indexOf("measure-runtime-versions.mjs") < commands.indexOf("node_modules/playwright/cli.js"))
    assert.match(commands, /node node_modules\/playwright\/cli\.js test -c preview\/playwright\.config\.ts/)
    for (const project of ["desktop", "mobile", "webkit", "webkit-mobile"]) {
      assert.match(commands, new RegExp("--project=" + project + "(?: |$)"))
    }
    assert.match(commands, /--workers=3 --reporter=list,json/)
    assert.match(commands, /--trace=retain-on-failure/)
    assert.equal(readFileSync(join(f.out, "report.json"), "utf8"), "{}\n")
    assert.equal(readFileSync(join(f.out, "events.jsonl"), "utf8").trim().split("\n").length, 4)
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

test("the lane removes unused apt sources inside its install phase, and a failure there stops the install", () => {
  for (const [aptExit, status] of [["0", 0], ["1", 1]]) {
    const f = fixture()
    try {
      const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, "pages-chromium-1"], {
        cwd: repo, encoding: "utf8",
        env: { ...process.env, PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: "0", MOCK_APT_EXIT: aptExit },
      })
      assert.equal(run.status, status, run.stderr)
      const commands = readFileSync(f.log, "utf8")
      assert.match(commands, /^node scripts\/verify\/apt-sources\.mjs prune$/m)
      const phases = readFileSync(join(f.out, "events.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line).phase)
      if (aptExit === "0") {
        assert.ok(commands.indexOf("apt-sources.mjs prune") < commands.indexOf("npx playwright install --with-deps chromium"))
        assert.deepEqual(phases.slice(0, 2), ["browser-install-start", "browser-install-end"])
      } else {
        // The lane fails as a browser installation failure; Playwright's install and the tests do not run.
        assert.doesNotMatch(commands, /playwright install|node_modules\/playwright\/cli\.js/)
        assert.deepEqual(phases, ["browser-install-start", "browser-install-end"])
        assert.match(run.stderr, /browser installation failed: exit 1/)
      }
    } finally { rmSync(f.root, { recursive: true, force: true }) }
  }
})

// Run 51531649604: the installation of components-webkit made no progress and had no limit.
test("an installation without progress is ended and repeated once; the lane records it and otherwise fails before any test", async () => {
  const cases = [
    ["ok", 0, 1, []],
    ["stall ok", 0, 2, ["browser-install-timeout", "browser-install-retry"]],
    ["stall stall ok", 124, 2, ["browser-install-timeout", "browser-install-retry", "browser-install-timeout"]],
    ["7 ok", 7, 1, []],
    ["stall 7 ok", 7, 2, ["browser-install-timeout", "browser-install-retry"]],
  ]
  await Promise.all(cases.map(async ([install, status, attempts, extra]) => {
    const f = fixture()
    try {
      const child = spawn("bash", ["scripts/verify/parallel-lane.sh", f.out, "components-webkit"], {
        cwd: repo, timeout: 170_000,
        env: { ...process.env, PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: "0", MOCK_INSTALL: install, TEST_IDLE_MS: "2000", TEST_STARTED: `${f.log}.started` },
      })
      const run = { stdout: "", stderr: "" }
      for (const name of ["stdout", "stderr"]) child[name].on("data", (chunk) => { run[name] += chunk })
      ;[run.status] = await once(child, "close")
      assert.equal(run.status, status, `${install}: ${run.stderr}`)
      const commands = readFileSync(f.log, "utf8")
      assert.equal(commands.match(/^npx playwright install --with-deps webkit$/gm).length, attempts, install)
      const events = readFileSync(join(f.out, "events.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line))
      assert.deepEqual(events.map((event) => event.phase), ["browser-install-start", ...extra, "browser-install-end",
        ...(status ? [] : ["test-start", "test-end"])], install)
      // The judge accepts the sequence of a lane that ran its tests, also after one repetition, and no other.
      assert.equal(laneEvents(events, "components-webkit") !== null, status === 0, install)
      for (const phase of extra) assert.match(run.stdout, new RegExp(`^PHASE components-webkit ${phase} attempt=[12]$`, "m"), install)
      if (status) {
        assert.doesNotMatch(commands, /node_modules\/playwright\/cli\.js|measure-runtime-versions/, install)
        assert.equal(existsSync(join(f.out, "report.json")), false, install)
        assert.match(run.stderr, new RegExp(`browser installation failed: exit ${status}; no test has run`), install)
      }
      if (status === 124) assert.match(run.stderr, /2 attempts made no progress for [\d.]+ s each\. The installation is the cause of this failure; no test has run\./)
      if (extra.length) for (const pid of readFileSync(`${f.log}.pids`, "utf8").trim().split("\n"))
        assert.throws(() => process.kill(Number(pid), 0), { code: "ESRCH" }, `${install}: process ${pid} was ended`)
    } finally { rmSync(f.root, { recursive: true, force: true }) }
  }))
})

test("WebKit lane preserves test failure exit and excludes Chromium projects", () => {
  const f = fixture()
  try {
    const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, "pages-webkit-1"], {
      cwd: repo, encoding: "utf8",
      env: { ...process.env, PATH: f.bin + ":" + process.env.PATH,
        GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: "7" },
    })
    assert.equal(run.status, 7)
    const commands = readFileSync(f.log, "utf8")
    assert.match(commands, /npx playwright install --with-deps webkit/)
    assert.match(commands, /--project=webkit --project=webkit-mobile --workers=2 --reporter=list,json/)
    assert.doesNotMatch(commands, /--project=desktop|--project=mobile(?: |$)/)
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

test("Patterns Chromium lanes each select one project with two workers", () => {
  for (const project of ["desktop", "mobile"]) {
    const f = fixture()
    try {
      const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, `patterns-chromium-${project}`], {
        cwd: repo, encoding: "utf8",
        env: { ...process.env, PATH: f.bin + ":" + process.env.PATH,
          GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: "0" },
      })
      assert.equal(run.status, 0, run.stderr)
      const commands = readFileSync(f.log, "utf8")
      assert.match(commands, /npx playwright install --with-deps chromium/)
      assert.match(commands, new RegExp(`--project=${project} --workers=2 --reporter=list,json`))
      assert.doesNotMatch(commands, new RegExp(`--project=${project === "desktop" ? "mobile" : "desktop"}`))
      // patterns-chromium-desktop uses its trace profile instead of the CLI trace; patterns-chromium-mobile keeps the CLI trace
      if (project === "desktop") assert.doesNotMatch(commands, /--trace/)
      else assert.match(commands, /--trace=retain-on-failure/)
    } finally { rmSync(f.root, { recursive: true, force: true }) }
  }
  const f = fixture()
  try {
    const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, "patterns-chromium"], {
      cwd: repo, encoding: "utf8", env: { ...process.env, GITHUB_ACTIONS: "true" },
    })
    assert.equal(run.status, 2)
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

// pages-chromium is split by spec file; each part runs both Chromium projects of its own selection with 2 workers and the CLI
// full trace. The former single lane names pages-chromium and pages-webkit are no longer lanes.
test("pages-chromium-1 to -3 run desktop and mobile with two workers; the former pages-chromium and pages-webkit lanes are rejected", () => {
  for (const lane of ["pages-chromium-1", "pages-chromium-2", "pages-chromium-3"]) {
    const f = fixture()
    try {
      const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, lane], {
        cwd: repo, encoding: "utf8",
        env: { ...process.env, PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: "0" },
      })
      assert.equal(run.status, 0, `${lane}: ${run.stderr}`)
      const commands = readFileSync(f.log, "utf8")
      assert.match(commands, /npx playwright install --with-deps chromium\n/, lane)
      assert.match(commands, / --project=desktop --project=mobile --workers=2 --reporter=list,json .* --trace=retain-on-failure\n/, lane)
      assert.match(commands, /trace-profile=unset/, lane)
    } finally { rmSync(f.root, { recursive: true, force: true }) }
  }
  for (const lane of ["pages-chromium", "pages-chromium-4", "pages-webkit", "pages-webkit-4"]) {
    const f = fixture()
    try {
      const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, lane], {
        cwd: repo, encoding: "utf8", env: { ...process.env, PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: "0" },
      })
      assert.equal(run.status, 2, lane)
      assert.match(run.stderr, new RegExp(`unknown lane: ${lane}`), lane)
      assert.equal(existsSync(f.log) ? readFileSync(f.log, "utf8") : "", "", lane)
    } finally { rmSync(f.root, { recursive: true, force: true }) }
  }
})

test("browser version measurement failure stops the lane before Playwright tests", () => {
  const f = fixture()
  try {
    const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, "components-chromium"], {
      cwd: repo, encoding: "utf8", env: { ...process.env, PATH: f.bin + ":" + process.env.PATH,
        GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_VERSION_EXIT: "8" },
    })
    assert.equal(run.status, 8)
    const commands = readFileSync(f.log, "utf8")
    assert.match(commands, /measure-runtime-versions\.mjs/)
    assert.doesNotMatch(commands, /node_modules\/playwright\/cli\.js/)
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

test("only a failed lane with WebKit reads the stored cores, after test-end, and the result of the lane stays", () => {
  for (const [lane, exit, recordsExit, expected] of [["pages-webkit-1", "1", "0", true], ["components-webkit", "1", "9", true], ["ssr", "1", "0", true],
    ["pages-webkit-1", "0", "0", false], ["components-chromium", "1", "0", false]]) {
    const f = fixture()
    try {
      // timeout is not part of macOS
      writeFileSync(join(f.bin, "timeout"), `#!/bin/sh\necho "timeout $*" >> "$MOCK_LOG"\nshift 3\n"$@"\n`, { mode: 0o755 })
      const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, lane], { cwd: repo, encoding: "utf8", env: { ...process.env,
        PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: exit, MOCK_RECORDS_EXIT: recordsExit, MOCK_TEST_SECONDS: expected ? "1.1" : "0", MOCK_AWAIT_WATCH: lane === "components-chromium" ? "" : "1" } })
      assert.equal(run.status, Number(exit), `${lane}: ${run.stderr}`)
      const commands = readFileSync(f.log, "utf8")
      assert.equal(/^node scripts\/verify\/webkit-records\.mjs collect \S+ [0-9]{10}$/m.test(commands), expected, `${lane} exit ${exit}`)
      assert.equal(/^node scripts\/verify\/webkit-records\.mjs watch \S+$/m.test(commands), lane !== "components-chromium", lane)
      if (expected) {
        const since = /^timeout -k 5 300 node scripts\/verify\/webkit-records\.mjs collect \S+ ([0-9]{10})$/m.exec(commands)?.[1]
        assert.ok(Number(since) <= Number(/^tests-start ([0-9]+)$/m.exec(commands)[1]), `${lane}: collection without its limit, or since after the start of the tests: ${since}`)
        assert.ok(commands.indexOf("node_modules/playwright/cli.js") < commands.indexOf("webkit-records.mjs collect"))
      }
      assert.equal(readFileSync(join(f.out, "events.jsonl"), "utf8").trim().split("\n").length, 4)
    } finally { rmSync(f.root, { recursive: true, force: true }) }
  }
})

test("a lane that is ended during its tests ends the watcher too", () => {
  const f = fixture()
  try {
    const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, "pages-webkit-1"], { cwd: repo, stdio: "ignore", env: { ...process.env,
      PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: "0", MOCK_AWAIT_WATCH: "1", MOCK_END_LANE: "1" } })
    assert.equal(run.signal, "SIGTERM")
    const pid = Number(readFileSync(f.log + ".watch", "utf8"))
    let running = true
    try { process.kill(pid, 0); process.kill(pid, "SIGKILL") } catch { running = false }
    assert.equal(running, false)
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

// answers: command name → (args) => stdout; a command without an answer fails as a missing program does
function recordsOf(answers, { free = 80e9 } = {}) {
  const root = mkdtempSync(join(tmpdir(), "webkit-records-test-"))
  const out = join(root, "evidence"), tmp = join(root, "tmp")
  for (const dir of [out, tmp]) mkdirSync(dir)
  const { TMPDIR } = process.env
  process.env.TMPDIR = tmp
  const calls = []
  const run = (command, args) => {
    calls.push([command, ...args])
    // a core holds the environment of the job: also when the collection is ended here, it is outside the uploaded evidence
    const core = args.find((arg) => arg.startsWith("--output="))?.slice("--output=".length)
    if (core) {
      assert.equal(dirname(core), tmp)
      const early = JSON.parse(readFileSync(join(out, "webkit-records", "records.json"), "utf8"))
      assert.ok(early.cores.length && early.kernel.length && early.cores[0].signal && !("seconds" in early), "records.json before the cores are read")
    }
    if (["coredumpctl", "journalctl"].includes(command)) assert.ok(args.includes("--since=@1798423000"), `${command} ${args}`)
    if (!answers[command]) throw new Error(`spawnSync ${command} ENOENT`)
    return answers[command](args)
  }
  try {
    const records = collect({ out, since: 1798423000, host: { run, sleep: () => {}, freeBytes: () => free } })
    const dir = join(out, "webkit-records")
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "records.json"), "utf8")), records)
    const files = readdirSync(dir).sort()
    const stacks = Object.fromEntries(files.filter((file) => file.endsWith(".txt")).map((file) => [file, readFileSync(join(dir, file), "utf8")]))
    return { records, calls, files, left: [...readdirSync(out), ...readdirSync(tmp)], stacks }
  } finally {
    if (TMPDIR === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = TMPDIR
    rmSync(root, { recursive: true, force: true })
  }
}
const failure = (stderr, stdout) => Object.assign(new Error("Command failed"), { stderr, stdout })
const storedCore = (pid, more = {}) => ({ time: 1798423428000000, pid, uid: 1001, gid: 1001, sig: 6, corefile: "present", exe: "/cache/bin/WPEWebProcess", size: 1, ...more })
const KERNEL_LINES = ["WPEWebProcess[7]: segfault at 20 ip 0 error 4 in libWPEWebKit", "traps: WatchDogQueue[8] trap int3 ip:0 error:0 in libglib",
  "WPEWebProcess invoked oom-killer: gfp_mask=0x0", "Out of memory: Killed process 7 (WPEWebProcess)"]
const recordsTools = (cores) => ({
  pgrep: () => { throw failure("") },
  coredumpctl: ([command, ...args]) => {
    if (command === "list") return JSON.stringify(cores)
    writeFileSync(args.find((arg) => arg.startsWith("--output=")).slice("--output=".length), "memory of the process")
    return ""
  },
  journalctl: () => ["eth1: joined to eth0", ...KERNEL_LINES, ""].join("\n"),
  "eu-stack": () => "TID 7:\n#0 frame\n",
})

test("the records hold the stacks of the first browser cores and the kernel lines, and never a core", () => {
  const cores = [storedCore(1, { exe: "/usr/bin/node" }), storedCore(2, { corefile: "missing" }), ...[3, 4, 5].map((pid) => storedCore(pid)), storedCore(6, { exe: "/cache/bin/WPENetworkProcess" })]
  const { records, calls, files, left, stacks } = recordsOf(recordsTools(cores))
  assert.deepEqual(records.errors, [])
  assert.deepEqual(records.cores.map(({ pid, stack }) => [pid, stack]), [[2, null], [3, "3.txt"], [4, "4.txt"], [5, "5.txt"], [6, null]])
  assert.deepEqual(records.cores[1], { at: "2026-12-28T02:03:48.000Z", pid: 3, signal: 6, process: "WPEWebProcess", stored: "present", stack: "3.txt" })
  assert.deepEqual(records.kernel, KERNEL_LINES)
  const read = calls.find(([command, first]) => command === "eu-stack" && first !== "--version")
  assert.deepEqual([...read.slice(1, 5), ...read.slice(-2)], ["-m", "-b", "-n", "128", "-e", "/cache/bin/WPEWebProcess"])
  assert.deepEqual(files, ["3.txt", "4.txt", "5.txt", "records.json"])
  assert.deepEqual(left, ["webkit-records"])
  assert.equal(stacks["3.txt"], "TID 7:\n#0 frame\n")
})

test("the stacks of a web process are read twice when it has no parent at two looks, and its core is not read again", () => {
  const out = mkdtempSync(join(tmpdir(), "webkit-records-test-"))
  try {
    const calls = []
    const web = (pid, more = {}) => ({ pid, name: "WPEWebProcess", state: "R", ppid: 1, cpuSeconds: 40, ...more })
    let now = [web(5), web(6, { ppid: 99 }), web(7, { state: "Z" }), { ...web(8), name: "node" }]
    const host = { run: (command, args) => { calls.push([command, ...args]); return "TID 5:\n#0  0x1\n" }, sleep: () => {}, processes: () => now }
    const done = new Set()
    let seen = look({ out, seen: new Set(), done, host })
    assert.deepEqual([[...seen], calls, readdirSync(out)], [[5], [], []])
    now = [...now, web(9)]
    for (let i = 0; i < 2; i++) seen = look({ out, seen: i ? new Set([5]) : seen, done, host })
    const stack = ["sudo", "-n", "eu-stack", "-m", "-b", "-n", "128", "-p", "5"]
    assert.deepEqual(calls, [["eu-stack", "--version"], stack, stack])
    assert.equal(readFileSync(join(out, "webkit-records", "5.live.txt"), "utf8").match(/^SAMPLE [12] at \S+ cpuSeconds 40$/gm).length, 2)

    const failing = { ...host, run: () => { throw failure("sudo: a password is required\n") } }
    look({ out, seen: new Set([9]), done, host: failing })
    assert.equal(readFileSync(join(out, "webkit-records", "9.live.txt"), "utf8"), "ERROR sudo: a password is required\n")

    const tools = recordsTools([storedCore(5, { sig: 5 }), storedCore(9)])
    const records = collect({ out, since: 1798423000, host: { run: (command, args) => tools[command](args), sleep: () => {}, freeBytes: () => 80e9 } })
    assert.deepEqual(records.live, ["5.live.txt", "9.live.txt"])
    assert.deepEqual(records.cores.map(({ pid, stack }) => [pid, stack]), [[5, null], [9, "9.txt"]])

    now = [10, 11, 12].map((pid) => web(pid))
    look({ out, seen: new Set([10, 11, 12]), done, host })
    assert.equal(done.size, RECORD_LIMITS.live)
  } finally { rmSync(out, { recursive: true, force: true }) }
})

test("a missing tool, no core, a full disk and an incomplete stack are recorded and do not stop the collection", () => {
  assert.deepEqual(recordsOf({}).records.errors.map(({ item }) => item), ["coredumpctl list", "journalctl"])

  const none = recordsOf({ ...recordsTools([]), coredumpctl: () => { throw failure("No coredumps found.\n") } })
  assert.deepEqual([none.records.cores, none.records.errors, none.files], [[], [], ["records.json"]])
  assert.ok(!none.calls.some(([command]) => command === "sudo" || command === "eu-stack"))

  const full = recordsOf(recordsTools([storedCore(3)]), { free: RECORD_LIMITS.freeBytes - 1 })
  assert.deepEqual([full.records.errors.map(({ item }) => item), full.files], [["core 3"], ["records.json"]])

  const cut = recordsOf({ ...recordsTools([storedCore(3)]), "eu-stack": (args) => { if (args[0] === "--version") return ""; throw failure("cannot read memory\n", "x".repeat(RECORD_LIMITS.stackBytes + 1)) } })
  assert.deepEqual(cut.records.errors, [{ item: "eu-stack 3", message: "cannot read memory" }])
  assert.equal(cut.stacks["3.txt"].length, RECORD_LIMITS.stackBytes)

  const unread = recordsOf({ ...recordsTools([storedCore(3)]), "eu-stack": (args) => { if (args[0] === "--version") return ""; throw failure("no thread\n") } })
  assert.deepEqual([unread.records.errors.map(({ item }) => item), unread.files, unread.left], [["core 3"], ["records.json"], ["webkit-records"]])

  const install = recordsOf({ ...recordsTools([storedCore(3)]), "eu-stack": undefined, sudo: () => "" })
  assert.deepEqual(install.calls.find(([command]) => command === "sudo").slice(-4), ["install", "-y", "--no-install-recommends", "elfutils"])
})

// lane → PREVIEW_TRACE_PROFILE set by parallel-lane.sh; every other lane passes the CLI --trace=retain-on-failure
const LANE_PROFILES = { "patterns-chromium-desktop": "chromium-desktop-noscreencast",
  "patterns-webkit": "webkit-desktop-noscreencast", "pages-webkit-1": "webkit-desktop-noscreencast",
    "pages-webkit-2": "webkit-desktop-noscreencast", "pages-webkit-3": "webkit-desktop-noscreencast" }

test("each lane passes the judged Playwright argv; only patterns-chromium-desktop, patterns-webkit and pages-webkit-1 to -3 set a trace profile instead of the CLI trace", () => {
  assert.deepEqual({ ...TRACE_PROFILE_LANES }, LANE_PROFILES)
  for (const [lane, { projects }] of Object.entries(LANES)) {
    const f = fixture()
    try {
      const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, lane], {
        cwd: repo, encoding: "utf8",
        env: { ...process.env, PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: "0" },
      })
      assert.equal(run.status, 0, run.stderr)
      const lines = readFileSync(f.log, "utf8").trim().split("\n")
      const cli = lines.filter((line) => line.startsWith("node node_modules/playwright/cli.js "))
      assert.equal(cli.length, 1, lane)
      const profile = LANE_PROFILES[lane]
      assert.deepEqual(laneTrace(lane), profile ? { profile } : "retain-on-failure", lane)
      assert.equal(cli[0], ["node node_modules/playwright/cli.js test -c preview/playwright.config.ts", `--test-list=${f.out}/selection.txt`,
        ...projects.map((project) => `--project=${project}`), `--workers=${LANE_WORKERS[lane]} --reporter=list,json`, `--output=${f.out}/test-results`,
        ...(profile ? [] : ["--trace=retain-on-failure"])].join(" "), lane)
      assert.deepEqual(lines.filter((line) => line.startsWith("trace-profile=")), [`trace-profile=${profile ?? "unset"}`], lane)
    } finally { rmSync(f.root, { recursive: true, force: true }) }
  }
})

// The full matrix (preview-full-lane) and the scoped matrix (preview-scoped-lane) call this script with their own evidence
// directory ($RUNNER_TEMP/preview-full-<lane> or $RUNNER_TEMP/preview-scoped-<lane>) and job. The trace follows the lane
// name only: each lane gets the same Playwright options and PREVIEW_TRACE_PROFILE in both scopes.
test("full and scoped evidence paths and jobs run each lane with the same trace profile and Playwright options", () => {
  assert.deepEqual(Object.keys(LANE_SCOPES), ["full", "scoped"])
  for (const [lane, { projects }] of Object.entries(LANES)) {
    const profile = LANE_PROFILES[lane]
    const expected = { cli: ["node node_modules/playwright/cli.js test -c preview/playwright.config.ts", "--test-list=<out>/selection.txt",
      ...projects.map((project) => `--project=${project}`), `--workers=${LANE_WORKERS[lane]} --reporter=list,json`, "--output=<out>/test-results",
      ...(profile ? [] : ["--trace=retain-on-failure"])].join(" "), profile: [`trace-profile=${profile ?? "unset"}`] }
    for (const [name, scope] of Object.entries(LANE_SCOPES)) {
      const f = fixture(`${scope.prefix}-${lane}`)
      try {
        const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, lane], {
          cwd: repo, encoding: "utf8",
          env: { ...process.env, PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true", GITHUB_JOB: scope.job,
            RUNNER_TEMP: f.root, MOCK_LOG: f.log, MOCK_EXIT: "0" },
        })
        assert.equal(run.status, 0, `${name} ${lane}: ${run.stderr}`)
        const lines = readFileSync(f.log, "utf8").trim().split("\n")
        const cli = lines.filter((line) => line.startsWith("node node_modules/playwright/cli.js "))
        assert.equal(cli.length, 1, `${name} ${lane}`)
        assert.deepEqual({ cli: cli[0].replaceAll(f.out, "<out>"), profile: lines.filter((line) => line.startsWith("trace-profile=")) },
          expected, `${name} ${lane}`)
      } finally { rmSync(f.root, { recursive: true, force: true }) }
    }
  }
})

test("LANES gives ssr 3 Playwright workers and the WebKit and Chromium lanes 2; the workers command prints only that value", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(LANES).map(([lane, { workers }]) => [lane, workers])), LANE_WORKERS)
  const workers = (...args) => spawnSync(process.execPath, ["scripts/quality/parallel-selection.mjs", ...args], { cwd: repo, encoding: "utf8" })
  for (const [lane, value] of Object.entries(LANE_WORKERS)) {
    const run = workers("workers", lane)
    assert.deepEqual([run.status, run.stdout, run.stderr], [0, `${value}\n`, ""], lane)
  }
  for (const args of [[], ["workers"], ["workers", "pages"], ["workers", "webkit"], ["workers", "__proto__"], ["workers", "constructor"],
    ["workers", "toString"], ["workers", ""], ["workers", "pages-webkit-1", "3"], ["lanes", "pages-webkit-1"], ["pages-webkit-1"],
    ["workers", "pages-webkit"], ["workers", "pages-webkit-4"],
    ["workers", "pages-chromium"], ["workers", "pages-chromium-4"]]) {
    const run = workers(...args)
    assert.deepEqual([run.status, run.stdout], [2, ""], JSON.stringify(args))
    assert.match(run.stderr, /usage: parallel-selection\.mjs workers <lane>/, JSON.stringify(args))
  }
})

test("a lane whose workers are not read from LANES stops before browsers or tests run", () => {
  for (const [value, exit] of [["", "0"], ["0", "0"], ["two", "0"], ["3 3", "0"], ["-2", "0"], ["2.5", "0"], ["2", "2"]]) {
    const f = fixture()
    try {
      const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, "pages-webkit-1"], {
        cwd: repo, encoding: "utf8", env: { ...process.env, PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true",
          MOCK_LOG: f.log, MOCK_EXIT: "0", MOCK_WORKERS: value, MOCK_WORKERS_EXIT: exit },
      })
      const where = `${JSON.stringify(value)} exit ${exit}`
      assert.equal(run.status, 2, where)
      assert.match(run.stderr, /Playwright workers of lane pages-webkit-1 were not read from LANES/, where)
      assert.deepEqual(readFileSync(f.log, "utf8").trim().split("\n"), ["node scripts/quality/parallel-selection.mjs workers pages-webkit-1"], where)
    } finally { rmSync(f.root, { recursive: true, force: true }) }
  }
})

// A scoped pull request (plan.mjs scoped_lanes, preview-scoped-lane) runs parallel-lane.sh for each planned lane: the
// WebKit and Chromium lanes of the planned groups run 2 workers there too, the SSR lane 3.
test("the lanes that the plan schedules for a scoped change run with their LANES workers", () => {
  const cases = [
    [["preview/tests/pages-app-flows.spec.ts"], ["Pages"], ["pages-chromium-1", "pages-chromium-2", "pages-chromium-3", "pages-webkit-1", "pages-webkit-2", "pages-webkit-3"]],
    [["preview/tests/forms-workflows.spec.ts", "preview/tests/navigation.spec.ts"], ["Components", "Patterns"],
      ["patterns-chromium-desktop", "patterns-chromium-mobile", "patterns-webkit", "components-chromium", "components-webkit"]],
    [["preview/tests/data-display-ssr.spec.ts"], ["SSR"], ["ssr"]],
  ]
  for (const [files, groups, lanes] of cases) {
    assert.deepEqual(classifyPreviewGroups(files), groups, files.join())
    assert.deepEqual(scopedLanes({ full: false, preview: true, previewGroups: groups }), lanes, files.join())
    for (const lane of lanes) {
      const f = fixture(`${LANE_SCOPES.scoped.prefix}-${lane}`)
      try {
        const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, lane], {
          cwd: repo, encoding: "utf8",
          env: { ...process.env, PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true", GITHUB_JOB: LANE_SCOPES.scoped.job,
            RUNNER_TEMP: f.root, MOCK_LOG: f.log, MOCK_EXIT: "0" },
        })
        assert.equal(run.status, 0, `${lane}: ${run.stderr}`)
        const cli = readFileSync(f.log, "utf8").split("\n").filter((line) => line.startsWith("node node_modules/playwright/cli.js "))
        assert.equal(cli.length, 1, lane)
        assert.match(cli[0], new RegExp(` --workers=${lane === "ssr" ? 3 : 2} --reporter=list,json `), lane)
        assert.equal(cli[0].match(/--workers=/g).length, 1, lane)
      } finally { rmSync(f.root, { recursive: true, force: true }) }
    }
  }
})

test("an inherited trace profile is rejected before browsers or tests run", () => {
  for (const [script, target] of [["parallel-lane.sh", "patterns-webkit"], ["parallel-lane.sh", "pages-webkit-1"],
    ["parallel-lane.sh", "patterns-chromium-desktop"], ["parallel-lane.sh", "patterns-chromium-mobile"],
    ["parallel-lane.sh", "pages-chromium-1"], ["parallel-lane.sh", "components-webkit"], ["parallel-lane.sh", "ssr"]]) {
    for (const value of ["webkit-desktop-noscreencast", "chromium-desktop-noscreencast", "", "on"]) {
      const f = fixture()
      try {
        const args = [f.out, target]
        const run = spawnSync("bash", [`scripts/verify/${script}`, ...args], {
          cwd: repo, encoding: "utf8",
          env: { ...process.env, PATH: f.bin + ":" + process.env.PATH, GITHUB_ACTIONS: "true", MOCK_LOG: f.log,
            MOCK_EXIT: "0", PREVIEW_TRACE_PROFILE: value },
        })
        assert.equal(run.status, 2, `${script} ${target} ${JSON.stringify(value)}`)
        assert.match(run.stderr, /PREVIEW_TRACE_PROFILE/)
        assert.throws(() => readFileSync(f.log, "utf8"), { code: "ENOENT" })
      } finally { rmSync(f.root, { recursive: true, force: true }) }
    }
  }
})

const configUrl = pathToFileURL(join(repo, "preview/playwright.config.ts")).href
function loadConfig(profile) {
  const env = { ...process.env, CONFIG_URL: configUrl }
  delete env.PREVIEW_TRACE_PROFILE
  if (profile !== undefined) env.PREVIEW_TRACE_PROFILE = profile
  return spawnSync(process.execPath, ["--input-type=module", "-e", `
    const { default: config } = await import(process.env.CONFIG_URL)
    process.stdout.write(JSON.stringify({ keys: Object.keys(config), use: config.use, metadata: config.metadata ?? null,
      projects: config.projects.map((p) => ({ name: p.name, grep: String(p.grep ?? ""), use: p.use })) }))`], { cwd: repo, encoding: "utf8", env })
}

test("each trace profile changes only its one project; unset keeps the previous configuration", () => {
  const plain = loadConfig(undefined)
  assert.equal(plain.status, 0, plain.stderr)
  const before = JSON.parse(plain.stdout)
  assert.equal(before.metadata, null)
  assert.equal(before.keys.includes("metadata"), false)
  assert.deepEqual(Object.keys(before.use), ["baseURL"])
  for (const project of before.projects) for (const key of ["trace", "screenshot"]) assert.equal(project.use[key], undefined, project.name)

  const profiledUse = { trace: { mode: "retain-on-failure", screenshots: false, snapshots: true, sources: true, attachments: true },
    screenshot: "only-on-failure" }
  for (const [name, target] of [["webkit-desktop-noscreencast", "webkit"], ["chromium-desktop-noscreencast", "desktop"]]) {
    const run = loadConfig(name)
    assert.equal(run.status, 0, run.stderr)
    const after = JSON.parse(run.stdout)
    const expected = { name, trace: "retain-on-failure", [target]: profiledUse }
    assert.deepEqual(after.metadata, { previewTraceProfile: expected }, name)
    assert.deepEqual(JSON.parse(JSON.stringify(TRACE_PROFILES[name])), expected, name)
    assert.deepEqual(after.use, { baseURL: before.use.baseURL, trace: "retain-on-failure" }, name)
    assert.deepEqual(after.projects.map((p) => [p.name, p.grep]), before.projects.map((p) => [p.name, p.grep]), name)
    for (const [i, project] of after.projects.entries()) {
      if (project.name === target) {
        assert.deepEqual(project.use, { ...before.projects[i].use, ...profiledUse }, `${name} ${project.name}`)
      } else {
        // the other projects (webkit-mobile included) inherit the full retain-on-failure trace and get no PNG setting
        assert.deepEqual(project.use, before.projects[i].use, `${name} ${project.name}`)
      }
    }
  }
})

test("an unknown trace profile fails the configuration load", () => {
  for (const value of ["", "on", "off", "webkit-mobile-noscreencast", "chromium-mobile-noscreencast", "desktop-noscreencast",
    "WEBKIT-DESKTOP-NOSCREENCAST", "CHROMIUM-DESKTOP-NOSCREENCAST", " webkit-desktop-noscreencast", "chromium-desktop-noscreencast ",
    "webkit-desktop-noscreencast,chromium-desktop-noscreencast", "patterns-chromium-desktop", "pages-webkit-1", "constructor", "__proto__"]) {
    const run = loadConfig(value)
    assert.notEqual(run.status, 0, JSON.stringify(value))
    assert.match(run.stderr, /PREVIEW_TRACE_PROFILE は webkit-desktop-noscreencast または chromium-desktop-noscreencast だけを受け付ける/, JSON.stringify(value))
  }
})

test("heartbeat writes bounded resource and progress records without environment values", async () => {
  const root = mkdtempSync(join(tmpdir(), "flow-heartbeat-test-"))
  try {
    writeFileSync(join(root, "raw.log"), "test started\n")
    const child = spawn(process.execPath, ["scripts/verify/lane-heartbeat.mjs", root, "10"], {
      cwd: repo,
      env: { ...process.env, SECRET_SENTINEL: "must-not-appear-in-heartbeat" },
      stdio: ["ignore", "pipe", "pipe"],
    })
    const [chunk] = await once(child.stdout, "data")
    assert.match(chunk.toString(), /^HEARTBEAT /)
    const exited = once(child, "exit")
    child.kill("SIGTERM")
    const [code] = await exited
    assert.equal(code, 0)
    const record = JSON.parse(readFileSync(join(root, "heartbeat.jsonl"), "utf8").trim())
    assert.equal(typeof record.at, "string")
    assert.ok(record.memory.totalBytes > 0)
    assert.equal(record.progress.bytes, "test started\n".length)
    assert.doesNotMatch(JSON.stringify(record), /must-not-appear-in-heartbeat/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
