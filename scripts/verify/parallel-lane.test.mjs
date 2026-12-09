import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

const repo = process.cwd()
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "flow-parallel-lane-test-"))
  const bin = join(root, "bin")
  const out = join(root, "evidence")
  mkdirSync(bin)
  mkdirSync(out)
  writeFileSync(join(out, "selection.txt"), "one test\n")
  writeFileSync(join(out, "selection.json"), "{}\n")
  const mock = `#!/bin/sh
printf '%s %s\\n' "$(basename "$0")" "$*" >> "$MOCK_LOG"
if [ "$(basename "$0")" = node ]; then
  case "$1" in
    scripts/verify/lane-heartbeat.mjs) exit 0 ;;
    scripts/verify/measure-runtime-versions.mjs)
      if [ "$MOCK_VERSION_EXIT" = 8 ]; then exit 8; fi
      printf '{"schemaVersion":1,"lane":"%s","packages":{"vite":"8.3.8","@playwright/test":"1.65.1"},"browserVersions":{"chromium":"159.0.8154.6"}}\n' "$3" > "$2"
      if [ -n "\${PREVIEW_TEST_FRAME_DELAY_MS+x}" ] || [ -n "\${PREVIEW_TEST_TASK_DELAY_MS+x}" ]; then exit 8; fi
      exit 0 ;;
    node_modules/playwright/cli.js)
      printf '{}\\n' > "$PLAYWRIGHT_JSON_OUTPUT_FILE"
      exit "$MOCK_EXIT" ;;
  esac
fi
exit 0
`
  for (const name of ["node", "npx", "npm"]) {
    const path = join(bin, name)
    writeFileSync(path, mock, { mode: 0o755 })
  }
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

test("WebKit lane preserves test failure exit and excludes Chromium projects", () => {
  const f = fixture()
  try {
    const run = spawnSync("bash", ["scripts/verify/parallel-lane.sh", f.out, "pages-webkit"], {
      cwd: repo, encoding: "utf8",
      env: { ...process.env, PATH: f.bin + ":" + process.env.PATH,
        GITHUB_ACTIONS: "true", MOCK_LOG: f.log, MOCK_EXIT: "7" },
    })
    assert.equal(run.status, 7)
    const commands = readFileSync(f.log, "utf8")
    assert.match(commands, /npx playwright install --with-deps webkit/)
    assert.match(commands, /--project=webkit --project=webkit-mobile/)
    assert.doesNotMatch(commands, /--project=desktop|--project=mobile(?: |$)/)
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

test("Patterns Chromium lanes each select one project with three workers", () => {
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
      assert.match(commands, new RegExp(`--project=${project} --workers=3 --reporter=list,json`))
      assert.doesNotMatch(commands, new RegExp(`--project=${project === "desktop" ? "mobile" : "desktop"}`))
      assert.match(commands, /--trace=retain-on-failure/)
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

test("scoped runner executes every selected group and keeps the first failure", () => {
  const f = fixture()
  try {
    writeFileSync(join(f.bin, "npm"), `#!/bin/sh
printf '%s\\n' "$*" >> "$MOCK_LOG"
case "$*" in *test:patterns*) exit 5 ;; esac
exit 0
`, { mode: 0o755 })
    const run = spawnSync("bash", ["scripts/verify/scoped-ci.sh", "Patterns,Pages", join(f.root, "scoped")], {
      cwd: repo, encoding: "utf8",
      env: { ...process.env, PATH: f.bin + ":" + process.env.PATH,
        GITHUB_ACTIONS: "true", MOCK_LOG: f.log },
    })
    assert.equal(run.status, 5, run.stdout + run.stderr)
    const commands = readFileSync(f.log, "utf8")
    assert.match(commands, /test:patterns -- --workers=3/)
    assert.match(commands, /test:pages -- --workers=3/)
    assert.doesNotMatch(commands, /--test-list/)
    const invalid = spawnSync("bash", ["scripts/verify/scoped-ci.sh", "Unknown", join(f.root, "other")], {
      cwd: repo, encoding: "utf8", env: { ...process.env, GITHUB_ACTIONS: "true" },
    })
    assert.equal(invalid.status, 2)
  } finally { rmSync(f.root, { recursive: true, force: true }) }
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
