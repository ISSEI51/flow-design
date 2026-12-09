// 診断用（branch diag/lane-failures-repro-09aac78 だけ。main に入れない）。
// run 48263142177（PR #53 head 09aac78）の通常失敗のうち、次の 3 件を限定した条件で再実行し、原票を残す。
// - members（pages-administration-members.spec.ts:507、desktop）
// - workspace A -> B -> A（system-account-app.spec.ts:314、mobile）
// - bulk delete（data-display.spec.ts:523/524、webkit・webkit-mobile）
// 既存の assert、timeout、retry、skip、playwright.config.ts は変えない。条件の途中の失敗で後続の条件を止めない。
//
// 使い方（GitHub Actions の job の中、またはローカルの確認）:
//   node scripts/diagnostics/lane-failures-repro.mjs verify-source <out>
//   node scripts/diagnostics/lane-failures-repro.mjs versions <out> <group>
//   node scripts/diagnostics/lane-failures-repro.mjs run <out> <group> [condition-id ...]
//   node scripts/diagnostics/lane-failures-repro.mjs list <out> <group> [condition-id ...]   （--list だけ。実行しない）
//   node scripts/diagnostics/lane-failures-repro.mjs write <out> <group>
//   node scripts/diagnostics/lane-failures-repro.mjs check <out>
//   node scripts/diagnostics/lane-failures-repro.mjs analyze-members-trace <trace.zip>
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import { join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../../", import.meta.url))

export const BRANCH = "diag/lane-failures-repro-09aac78"
// 親は 5de04fc（7a4e44c の子。tree は 7a4e44c に members 372cfa5・一括削除 f051393 の候補の spec の変更を加えたもの）。
// 09aac78・7a4e44c の内容は親の tree（PARENT_TREE）で固定する。checkout の fetch-depth: 2 で HEAD と親だけを取得し、
// この guard は 09aac78・7a4e44c の object を参照しない。この commit の変更は、この guard の定数だけ。
export const PARENT = "5de04fc82a8a33149948b7da60877e7b038e2f83"
export const PARENT_TREE = "d9e26f7fc03bc6d5188d95c61b47695cad0e3725"
export const CHANGED_FILES = [
  "scripts/diagnostics/lane-failures-repro.mjs",
]
// 末尾に行を足すだけの spec（親 5de04fc の blob の内容が、そのまま先頭に残ること）
export const APPEND_ONLY = {
  "preview/tests/system-account-app.spec.ts": "ced1e59e7c5a0f5db0be96ede4c62855c945a061",
  "preview/tests/data-display.spec.ts": "f40bda623a01bd4d90451a9687e5955d499f6aa4",
}
export const UNCHANGED = {
  "preview/tests/pages-administration-members.spec.ts": "3d8398d4f117a6819fc8cdabeb92611575bc14bf",
  "preview/playwright.config.ts": "87b905b83412b6923124284d5006d30b73431dcf",
  "package-lock.json": "4700ec5acfcf68605a17c2953253e6497bd2e0ac",
  "package.json": "5c9d4e81617cc463f94510eaf70936621a4ecfc9",
  ".github/workflows/quality.yml": "30008bd2d41bcaa1c56cb61ba8fa0bd930ed68e3",
  "preview/test-ledger.json": "d3d833d0aa07ec1cd16114dd93d3c263e342052f",
}
export const EXPECTED_VERSIONS = { node: "v26.14.0", playwright: "1.65.1", browsers: { chromium: "159.0.8154.6", webkit: "27.2" } }
// 正式 run 48263142177 の pages-chromium lane の lane-start.json（selection）
export const OFFICIAL_PAGES_CHROMIUM = {
  run: "48263142177",
  lane: "pages-chromium",
  checkoutTree: "85aec130ba6087e79373c0789da78249e19d804e",
  listSha256: "e08be3e450997ac38bdf588e31be9fe3bc824342e511cad67a588ea77675a0d4",
  jsonSha256: "b7da686dc3344366fe8c9d380ee6dc64a4c0ed4b44ad245d42b5e72d8a466d66",
  count: 1366,
}
// lane と同じ 5489。ローカルの確認だけは LANE_FAILURES_LOCAL_PORT で変えられる（GitHub Actions では使わない）
const PORT = process.env.GITHUB_ACTIONS !== "true" && /^\d+$/.test(process.env.LANE_FAILURES_LOCAL_PORT ?? "") ? process.env.LANE_FAILURES_LOCAL_PORT : "5489"
// 選択の全件（lane で約 30 分）を 30 分の job に収めるため、対象の test の後で打ち切る。
// lane では対象（members desktop）の開始は test の開始から 129.7 秒後だった。
export const GLOBAL_TIMEOUT_MS = 480000

export const TARGETS = {
  members: {
    file: "pages-administration-members.spec.ts",
    titles: ["member management", "hides the protected list while re-checking permissions and removes actions after losing them"],
    assertLine: 507,
    attachment: null,
  },
  account: {
    file: "system-account-app.spec.ts",
    titles: ["Account app: scope boundaries", "workspace A -> B -> A: no notification from another workspace is ever shown"],
    assertLine: 314,
    attachment: "lane-failures-account-workspace.json",
  },
  bulk: {
    file: "data-display.spec.ts",
    titles: ["Data Table: client", "bulk delete asks for confirmation; async; focus moves to the row now in that place"],
    assertLine: 523,
    attachment: "lane-failures-bulk-delete.json",
  },
}
const listLine = (project, target) => `[${project}] › ${TARGETS[target].file} › ${TARGETS[target].titles.join(" › ")}`

const single = (target, project, workers, repeatEach, extra = {}) => ({
  testList: [listLine(project, target)], projects: [project], workers, repeatEach, trace: "on", expectedListCount: repeatEach, ...extra,
})

// 条件の一覧。group は GitHub Actions の matrix の 1 job（1 runner）に対応する。job の中の条件は順に実行する。
export const GROUPS = {
  "members-lane": {
    browsers: ["chromium"], target: "members", diag: false,
    conditions: [{
      id: "a-lane-selection-w3",
      purpose: "(a) 正式 run の pages-chromium lane と同じ --test-list の選択・project・3 worker・retain-on-failure（lane と同じ trace の設定）",
      selection: "pages-chromium", projects: ["desktop", "mobile"], workers: 3, trace: "retain-on-failure",
      globalTimeoutMs: GLOBAL_TIMEOUT_MS, expectedListCount: OFFICIAL_PAGES_CHROMIUM.count, targetProjects: ["desktop"],
    }],
  },
  "members-lane-traceon": {
    browsers: ["chromium"], target: "members", diag: false,
    conditions: [{
      id: "a-lane-selection-w3-trace-on",
      purpose: "(a) と同じ選択で --trace=on（成功した場合も対象の trace の DOM snapshot を残す。対象以外の成功の trace は実行後に削除する）",
      selection: "pages-chromium", projects: ["desktop", "mobile"], workers: 3, trace: "on",
      globalTimeoutMs: GLOBAL_TIMEOUT_MS, expectedListCount: OFFICIAL_PAGES_CHROMIUM.count, targetProjects: ["desktop"], prune: true,
    }],
  },
  "members-single": {
    browsers: ["chromium"], target: "members", diag: false,
    conditions: [
      { id: "warmup", purpose: "Vite の依存の最適化のキャッシュを作る（比較に使わない）", ...single("members", "desktop", 1, 1), warmup: true },
      { id: "b-single-w1", purpose: "(b) この 1 件だけ、1 worker（順に 3 回）", ...single("members", "desktop", 1, 3) },
    ],
  },
  "members-serial": {
    browsers: ["chromium", "webkit"], target: "members", diag: false,
    conditions: [{
      id: "c-serial-pages-w3-trace-on",
      purpose: "(c) a98e5da の直列の test:pages の Playwright のコマンド（tests/pages-、4 project、3 worker）に --trace=on を加えたもの",
      paths: ["tests/pages-"], workers: 3, trace: "on", globalTimeoutMs: GLOBAL_TIMEOUT_MS, targetProjects: ["desktop"], prune: true,
    }],
  },
  "members-serial-notrace": {
    browsers: ["chromium", "webkit"], target: "members", diag: false,
    conditions: [{
      id: "c0-serial-pages-w3-no-trace",
      purpose: "(c) と同じコマンドで --trace を付けない（a98e5da の直列の実行と同じ trace なし。DOM snapshot は残らない）",
      paths: ["tests/pages-"], workers: 3, trace: null, globalTimeoutMs: GLOBAL_TIMEOUT_MS, targetProjects: ["desktop"],
    }],
  },
  "account-workspace": {
    browsers: ["chromium"], target: "account", diag: true,
    conditions: [
      { id: "warmup", purpose: "Vite の依存の最適化のキャッシュを作る（比較に使わない）", ...single("account", "mobile", 1, 1), warmup: true },
      { id: "mobile-w1", purpose: "mobile、1 worker（順に 3 回）", ...single("account", "mobile", 1, 3) },
      { id: "mobile-w3", purpose: "mobile、3 worker で同じ test を 3 つ同時に実行（--repeat-each=3）", ...single("account", "mobile", 3, 3) },
    ],
  },
  "bulk-delete": {
    browsers: ["webkit"], target: "bulk", diag: true,
    conditions: [
      { id: "warmup", purpose: "Vite の依存の最適化のキャッシュを作る（比較に使わない）", ...single("bulk", "webkit", 1, 1), warmup: true },
      { id: "webkit-w1", purpose: "webkit、1 worker（順に 3 回）", ...single("bulk", "webkit", 1, 3) },
      { id: "webkit-w3", purpose: "webkit、3 worker で同じ test を 3 つ同時に実行（--repeat-each=3）", ...single("bulk", "webkit", 3, 3) },
      { id: "webkit-mobile-w1", purpose: "webkit-mobile、1 worker（順に 3 回）", ...single("bulk", "webkit-mobile", 1, 3) },
      { id: "webkit-mobile-w3", purpose: "webkit-mobile、3 worker で同じ test を 3 つ同時に実行（--repeat-each=3）", ...single("bulk", "webkit-mobile", 3, 3) },
    ],
  },
}

// ---------------------------------------------------------------- 共通
const sha256 = (value) => createHash("sha256").update(value).digest("hex")
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim()
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"))
const tryJson = (file) => {
  try { return { ok: true, value: readJson(file) } } catch (error) { return { ok: false, error: String(error.message ?? error).slice(0, 300) } }
}
const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + "\n")
const loadavg = () => { const [one, five, fifteen] = os.loadavg(); return { one, five, fifteen } }
const memory = () => ({ freeMiB: Math.round(os.freemem() / 1048576), totalMiB: Math.round(os.totalmem() / 1048576) })
const groupOf = (name) => {
  const group = GROUPS[name]
  if (!group) throw new Error(`unknown group: ${name}（${Object.keys(GROUPS).join(", ")}）`)
  return group
}
const unzipText = (zip, entry) => execFileSync("unzip", ["-p", zip, entry], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 })
const unzipEntries = (zip) => execFileSync("unzip", ["-Z1", zip], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).split("\n").filter(Boolean)
const stripAnsi = (text) => String(text ?? "").replace(/\u001b\[[0-9;]*m/g, "")
// report.json の添付は path（ファイル）か body（base64）のどちらか
const attachmentPresent = (a) => Boolean(a && ((a.path && existsSync(a.path)) || typeof a.body === "string"))
const readAttachmentJson = (a) => JSON.parse(a.path && existsSync(a.path) ? readFileSync(a.path, "utf8") : Buffer.from(a.body, "base64").toString("utf8"))

// ---------------------------------------------------------------- source
function verifySource(out) {
  mkdirSync(out, { recursive: true })
  const problems = []
  const head = git("rev-parse", "HEAD")
  const record = {
    ref: process.env.GITHUB_REF ?? `refs/heads/${git("branch", "--show-current")}`,
    githubSha: process.env.GITHUB_SHA ?? null,
    head,
    tree: git("rev-parse", "HEAD^{tree}"),
    parents: git("rev-list", "--parents", "-n", "1", "HEAD").split(" ").slice(1),
    parentTree: null,
    changedFiles: [],
    blobs: {},
    appendOnly: {},
    dirty: git("status", "--porcelain", "--untracked-files=no"),
  }
  if (record.ref !== `refs/heads/${BRANCH}`) problems.push(`ref is ${record.ref}, expected refs/heads/${BRANCH}`)
  if (record.githubSha !== null && record.githubSha !== head) problems.push(`GITHUB_SHA ${record.githubSha} differs from HEAD ${head}`)
  if (record.parents.length !== 1 || record.parents[0] !== PARENT) problems.push(`HEAD parents are ${record.parents.join(" ")}, expected only ${PARENT}`)
  try { record.parentTree = git("rev-parse", `${PARENT}^{tree}`) } catch (error) { problems.push(`parent ${PARENT} is not available: ${error.message}`) }
  if (record.parentTree !== PARENT_TREE) problems.push(`parent tree is ${record.parentTree}, expected ${PARENT_TREE}`)
  if (record.dirty) problems.push(`working tree has tracked changes:\n${record.dirty}`)
  try {
    record.changedFiles = git("diff", "--name-only", PARENT, "HEAD").split("\n").filter(Boolean).sort()
    if (JSON.stringify(record.changedFiles) !== JSON.stringify(CHANGED_FILES)) problems.push(`changed files differ: ${record.changedFiles.join(", ")}`)
    record.diffCheck = spawnSync("git", ["diff", "--check", PARENT, "HEAD"], { cwd: root, encoding: "utf8" }).stdout
    if (record.diffCheck) problems.push(`git diff --check reported whitespace problems`)
  } catch (error) { problems.push(`git diff failed: ${error.message}`) }
  for (const [file, blob] of Object.entries(UNCHANGED)) {
    record.blobs[file] = git("rev-parse", `HEAD:${file}`)
    if (record.blobs[file] !== blob) problems.push(`${file} blob ${record.blobs[file]} differs from the parent blob ${blob}`)
  }
  for (const [file, blob] of Object.entries(APPEND_ONLY)) {
    const parent = execFileSync("git", ["cat-file", "blob", blob], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
    const current = execFileSync("git", ["show", `HEAD:${file}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
    const prefix = current.subarray(0, parent.length).equals(parent)
    const added = current.subarray(parent.length).toString("utf8")
    record.blobs[file] = git("rev-parse", `HEAD:${file}`)
    record.appendOnly[file] = { parentBlob: blob, parentBytes: parent.length, currentBytes: current.length, parentIsPrefix: prefix, addedLines: added.split("\n").length - 1, added }
    if (!prefix) problems.push(`${file} is not the parent blob ${blob} followed by added lines`)
  }
  record.problems = problems
  writeJson(join(out, "source.json"), record)
  writeFileSync(join(out, "changed-files.txt"), record.changedFiles.join("\n") + "\n")
  console.log(JSON.stringify({ head: record.head, tree: record.tree, parents: record.parents, problems }))
  if (problems.length) throw new Error(problems.join("\n"))
}

// ---------------------------------------------------------------- versions
async function versions(out, groupName) {
  const group = groupOf(groupName)
  mkdirSync(out, { recursive: true })
  const problems = []
  const pkg = (name) => readJson(join(root, "node_modules", name, "package.json")).version
  const record = {
    measuredAt: new Date().toISOString(),
    group: groupName,
    node: process.version,
    npm: spawnSync("npm", ["-v"], { encoding: "utf8" }).stdout.trim(),
    packages: { "@playwright/test": pkg("@playwright/test"), playwright: pkg("playwright"), "playwright-core": pkg("playwright-core"), vite: pkg("vite") },
    browsersJson: readJson(join(root, "node_modules/playwright-core/browsers.json")).browsers
      .filter((b) => ["chromium", "chromium-headless-shell", "webkit"].includes(b.name))
      .map(({ name, revision, browserVersion }) => ({ name, revision, browserVersion })),
    launched: {},
    osRelease: existsSync("/etc/os-release") ? readFileSync("/etc/os-release", "utf8") : null,
    uname: os.version?.() ?? null,
    cpus: os.cpus().length,
    availableParallelism: os.availableParallelism?.() ?? null,
    memory: memory(),
    runner: {
      os: process.env.RUNNER_OS ?? null, arch: process.env.RUNNER_ARCH ?? null,
      imageOS: process.env.ImageOS ?? null, imageVersion: process.env.ImageVersion ?? null, name: process.env.RUNNER_NAME ?? null,
    },
    ci: process.env.CI ?? null,
  }
  const playwright = await import("@playwright/test")
  for (const engine of group.browsers) {
    try {
      const browser = await playwright[engine].launch()
      try { record.launched[engine] = browser.version() } finally { await browser.close() }
    } catch (error) {
      record.launched[engine] = null
      problems.push(`${engine} launch failed: ${String(error.message ?? error).split("\n")[0]}`)
    }
    if (record.launched[engine] !== EXPECTED_VERSIONS.browsers[engine]) problems.push(`${engine} version ${record.launched[engine]} differs from ${EXPECTED_VERSIONS.browsers[engine]}`)
  }
  if (record.node !== EXPECTED_VERSIONS.node) problems.push(`node ${record.node} differs from ${EXPECTED_VERSIONS.node}`)
  if (record.packages["@playwright/test"] !== EXPECTED_VERSIONS.playwright) problems.push(`@playwright/test ${record.packages["@playwright/test"]} differs from ${EXPECTED_VERSIONS.playwright}`)
  record.problems = problems
  writeJson(join(out, "versions.json"), record)
  console.log(JSON.stringify({ node: record.node, packages: record.packages, launched: record.launched, problems }))
}

// ---------------------------------------------------------------- selection（pages-chromium）
async function writeSelection(out) {
  const file = join(out, "selection-check.json")
  const record = { official: OFFICIAL_PAGES_CHROMIUM, generatedAt: new Date().toISOString(), problems: [] }
  try {
    const { listCurrentCheckout, selectionEvidence, hash } = await import(join(root, "scripts/quality/parallel-selection.mjs"))
    const byLane = listCurrentCheckout(root)
    const selected = selectionEvidence(byLane, OFFICIAL_PAGES_CHROMIUM.lane)
    writeFileSync(join(out, "selection.txt"), selected.list)
    writeFileSync(join(out, "selection.json"), JSON.stringify(selected.selected) + "\n")
    record.count = selected.selected.length
    record.listSha256 = hash(selected.list)
    record.jsonSha256 = hash(JSON.stringify(selected.selected) + "\n")
    record.matchesOfficial = record.listSha256 === OFFICIAL_PAGES_CHROMIUM.listSha256 && record.jsonSha256 === OFFICIAL_PAGES_CHROMIUM.jsonSha256 &&
      record.count === OFFICIAL_PAGES_CHROMIUM.count
    record.targetLine = listLine("desktop", "members")
    record.targetPosition = selected.list.split("\n").indexOf(record.targetLine) + 1
    if (!record.matchesOfficial) record.problems.push("generated pages-chromium selection differs from run 48263142177 lane-start.json")
    if (record.targetPosition < 1) record.problems.push("selection does not contain the members desktop test")
  } catch (error) {
    record.problems.push(`selection generation failed: ${String(error.message ?? error).slice(0, 1000)}`)
  }
  writeJson(file, record)
  console.log(JSON.stringify({ count: record.count, listSha256: record.listSha256, matchesOfficial: record.matchesOfficial, problems: record.problems }))
  return record
}

// ---------------------------------------------------------------- 条件の実行
function buildArgs(cond, dir, testListFile, { list = false } = {}) {
  const args = ["node_modules/playwright/cli.js", "test", "-c", "preview/playwright.config.ts", ...(cond.paths ?? [])]
  if (testListFile) args.push(`--test-list=${testListFile}`)
  for (const project of cond.projects ?? []) args.push(`--project=${project}`)
  args.push(`--workers=${cond.workers}`)
  if (cond.repeatEach && cond.repeatEach !== 1) args.push(`--repeat-each=${cond.repeatEach}`)
  if (list) return [...args, "--list", "--reporter=json"]
  args.push("--reporter=list,json", `--output=${join(dir, "test-results")}`)
  if (cond.trace) args.push(`--trace=${cond.trace}`)
  if (cond.globalTimeoutMs) args.push(`--global-timeout=${cond.globalTimeoutMs}`)
  return args
}

function buildEnv(group, extra = {}) {
  const env = { ...process.env, PREVIEW_TEST_PORT: PORT, ...extra }
  // lane（parallel-lane.sh）と同じく、負荷の再現と trace の profile を無効にする
  for (const name of ["PREVIEW_TEST_FRAME_DELAY_MS", "PREVIEW_TEST_TASK_DELAY_MS", "PREVIEW_TRACE_PROFILE"]) delete env[name]
  if (group.diag) env.FLOW_DIAG_LANE_FAILURES = "1"
  else delete env.FLOW_DIAG_LANE_FAILURES
  return env
}

function prepareCondition(out, groupName, cond) {
  const dir = join(out, cond.id)
  mkdirSync(dir, { recursive: true })
  let testListFile = null
  if (cond.selection) {
    const source = join(out, "selection.txt")
    if (existsSync(source)) {
      testListFile = join(dir, "selection.txt")
      writeFileSync(testListFile, readFileSync(source))
    }
  } else if (cond.testList) {
    testListFile = join(dir, "test-list.txt")
    writeFileSync(testListFile, cond.testList.join("\n") + "\n")
  }
  return { dir, testListFile, ready: !cond.selection || testListFile !== null, groupName }
}

function listCondition(group, cond, dir, testListFile) {
  const args = buildArgs(cond, dir, testListFile, { list: true })
  const started = Date.now()
  const result = spawnSync(process.execPath, args, { cwd: root, env: buildEnv(group), encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
  writeFileSync(join(dir, "list.json"), result.stdout ?? "")
  writeFileSync(join(dir, "list.stderr"), result.stderr ?? "")
  const record = { argv: args, exitCode: result.status, signal: result.signal, ms: Date.now() - started }
  writeJson(join(dir, "list-command.json"), record)
  return record
}

function runPlaywright(args, env, logFile) {
  return new Promise((resolvePromise) => {
    const log = createWriteStream(logFile)
    const child = spawn(process.execPath, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] })
    const forward = (chunk) => { log.write(chunk); process.stdout.write(chunk) }
    child.stdout.on("data", forward)
    child.stderr.on("data", forward)
    child.on("error", (error) => { log.write(`\n[spawn error] ${error.message}\n`) })
    child.on("close", (code, signal) => log.end(() => resolvePromise({ code, signal })))
  })
}

async function runConditions(out, groupName, only, { list: listOnly = false } = {}) {
  const group = groupOf(groupName)
  mkdirSync(out, { recursive: true })
  const conditions = group.conditions.filter((c) => only.length === 0 || only.includes(c.id))
  if (only.length && conditions.length !== only.length) throw new Error(`unknown condition in ${only.join(", ")}`)
  if (conditions.some((c) => c.selection) && !existsSync(join(out, "selection-check.json"))) await writeSelection(out)
  for (const cond of conditions) {
    const { dir, testListFile, ready } = prepareCondition(out, groupName, cond)
    const record = {
      id: cond.id, group: groupName, purpose: cond.purpose, warmup: cond.warmup === true, target: group.target,
      workers: cond.workers, repeatEach: cond.repeatEach ?? 1, projects: cond.projects ?? null, paths: cond.paths ?? null,
      trace: cond.trace, globalTimeoutMs: cond.globalTimeoutMs ?? null, diagEnv: group.diag === true, port: PORT,
      testList: testListFile ? relative(out, testListFile) : null,
    }
    if (!ready) {
      record.notRun = "selection.txt is not available"
      writeJson(join(dir, "condition.json"), record)
      console.log(`CONDITION ${cond.id} not run: ${record.notRun}`)
      continue
    }
    record.list = listCondition(group, cond, dir, testListFile)
    if (listOnly) {
      writeJson(join(dir, "condition.json"), record)
      continue
    }
    if (existsSync(join(dir, "report.json")) || existsSync(join(dir, "test-results"))) throw new Error(`condition output already exists: ${dir}`)
    const args = buildArgs(cond, dir, testListFile)
    const env = buildEnv(group, { PLAYWRIGHT_JSON_OUTPUT_FILE: join(dir, "report.json") })
    record.argv = args
    record.startedAt = new Date().toISOString()
    record.before = { loadavg: loadavg(), memory: memory() }
    console.log(`CONDITION ${cond.id} start ${record.startedAt}`)
    const { code, signal } = await runPlaywright(args, env, join(dir, "raw.log"))
    record.endedAt = new Date().toISOString()
    record.wallMs = Date.parse(record.endedAt) - Date.parse(record.startedAt)
    record.after = { loadavg: loadavg(), memory: memory() }
    record.exitCode = code
    record.signal = signal
    writeFileSync(join(dir, "raw-exit-code"), `${code ?? `signal ${signal}`}\n`)
    console.log(`CONDITION ${cond.id} end exit=${code} signal=${signal} wallMs=${record.wallMs}`)
    if (cond.prune) record.prune = pruneTraces(dir, group.target)
    writeJson(join(dir, "condition.json"), record)
  }
}

// ---------------------------------------------------------------- report.json の読み取り
function resultsOf(report) {
  const rows = []
  const walk = (suite, titles) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        for (const result of test.results ?? []) {
          rows.push({ file: spec.file, titles: [...titles, spec.title], specLine: spec.line, project: test.projectName, expectedStatus: test.expectedStatus,
            testStatus: test.status, timeout: test.timeout, annotations: test.annotations, result })
        }
        if ((test.results ?? []).length === 0) {
          rows.push({ file: spec.file, titles: [...titles, spec.title], specLine: spec.line, project: test.projectName, expectedStatus: test.expectedStatus,
            testStatus: test.status, timeout: test.timeout, annotations: test.annotations, result: null })
        }
      }
    }
    for (const child of suite.suites ?? []) walk(child, [...titles, child.title])
  }
  for (const suite of report.suites ?? []) walk(suite, [])
  return rows
}
const isTarget = (row, target) => row.file === TARGETS[target].file && JSON.stringify(row.titles) === JSON.stringify(TARGETS[target].titles)

// trace=on の多数の test の条件で、対象と失敗以外の trace を削除する（lane の retain-on-failure と同じ範囲に、対象の trace を加える）
function pruneTraces(dir, target) {
  const record = { keptTraces: [], deletedTraces: 0, deletedBytes: 0, problems: [] }
  const parsed = tryJson(join(dir, "report.json"))
  if (!parsed.ok) {
    record.problems.push(`report.json unreadable, traces kept: ${parsed.error}`)
    return record
  }
  const keep = new Set()
  for (const row of resultsOf(parsed.value)) {
    if (!row.result) continue
    const failed = !["passed", "skipped"].includes(row.result.status)
    if (!failed && !isTarget(row, target)) continue
    for (const attachment of row.result.attachments ?? []) if (attachment.path) keep.add(resolve(attachment.path))
  }
  const walk = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        if (readdirSync(full).length === 0) rmdirSync(full)
      } else if (entry.name === "trace.zip" && !keep.has(resolve(full))) {
        record.deletedBytes += statSync(full).size
        record.deletedTraces++
        rmSync(full)
      } else if (entry.name === "trace.zip") {
        record.keptTraces.push(relative(dir, full))
      }
    }
  }
  if (existsSync(join(dir, "test-results"))) walk(join(dir, "test-results"))
  return record
}

// ---------------------------------------------------------------- trace の読み取り
function readTrace(zip) {
  const entries = unzipEntries(zip)
  const parse = (text) => text.split("\n").filter(Boolean).map((line) => JSON.parse(line))
  const test = entries.includes("test.trace") ? parse(unzipText(zip, "test.trace")) : []
  const driver = entries.filter((name) => /^\d+-trace\.trace$/.test(name)).map((name) => ({ name, events: parse(unzipText(zip, name)) }))
  const context = test.find((event) => event.type === "context-options")
  const toWall = (monotonic) => context && typeof monotonic === "number" ? context.wallTime + (monotonic - context.monotonicTime) : null
  return { entries, test, driver, toWall }
}

/**
 * test.trace の before/after を、spec の行ごとに並べる（行が同じものは順に）。
 * 既定は最初の spec のフレームの行で照合する。anyFrame では stack の中のどの spec のフレームでも照合する（helper の中の呼び出しを含める）
 */
function stepsAt(trace, specFile, lines, { anyFrame = false } = {}) {
  const afters = new Map(trace.test.filter((e) => e.type === "after").map((e) => [e.callId, e]))
  const steps = []
  for (const event of trace.test) {
    if (event.type !== "before") continue
    // 最初の spec のフレームの行で照合する（WebKit では pointer-guard.ts が click を包むため、先頭のフレームは spec ではない）
    const specFrames = (event.stack ?? []).filter((f) => f.file?.endsWith(`/${specFile}`))
    const frame = specFrames[0]
    if (!frame || !(anyFrame ? specFrames.some((f) => lines.includes(f.line)) : lines.includes(frame.line))) continue
    const after = afters.get(event.callId)
    steps.push({ line: frame.line, specLines: specFrames.map((f) => f.line), callId: event.callId, title: event.title, method: event.method, via: event.stack[0] === frame ? null : event.stack[0]?.file?.split("/").pop() ?? null,
      startWall: trace.toWall(event.startTime), endWall: after ? trace.toWall(after.endTime) : null,
      error: after?.error ? stripAnsi(after.error.message).split("\n").slice(0, 4).join(" / ").slice(0, 400) : null })
  }
  return steps
}

// Playwright の frame snapshot（NodeSnapshot）を木にする。部分木の参照 [[差, 番号]] は、同じ frame の前の snapshot の
// 後順の節点の番号を指す（Playwright の snapshotRenderer と同じ規則）。
function materializeSnapshots(events) {
  const byFrame = new Map()
  const all = []
  for (const event of events) {
    if (event.type !== "frame-snapshot") continue
    const snapshot = event.snapshot
    let list = byFrame.get(snapshot.frameId)
    if (!list) byFrame.set(snapshot.frameId, list = [])
    all.push({ snapshot, list, index: list.length })
    list.push(snapshot)
  }
  const nodesCache = new Map()
  const nodesOf = (snapshot) => {
    if (!nodesCache.has(snapshot)) {
      const nodes = []
      const visit = (n) => {
        if (typeof n === "string") nodes.push(n)
        else if (Array.isArray(n) && typeof n[0] === "string") {
          for (const child of n.slice(2)) visit(child)
          nodes.push(n)
        }
      }
      visit(snapshot.html)
      nodesCache.set(snapshot, nodes)
    }
    return nodesCache.get(snapshot)
  }
  const build = (list, index) => {
    const visit = (n, at, depth) => {
      if (depth > 2000) throw new Error("snapshot nesting too deep")
      if (typeof n === "string") return { text: n }
      if (Array.isArray(n) && Array.isArray(n[0])) {
        const ref = at - n[0][0]
        if (ref < 0 || ref > at) return null
        const node = nodesOf(list[ref])[n[0][1]]
        return node === undefined ? null : visit(node, ref, depth + 1)
      }
      if (Array.isArray(n) && typeof n[0] === "string") {
        const [tag, attrs, ...children] = n
        const element = { tag: tag.toLowerCase(), attrs: attrs && typeof attrs === "object" && !Array.isArray(attrs) ? attrs : {}, children: [] }
        for (const child of children) {
          const built = visit(child, at, depth + 1)
          if (built) { built.parent = element; element.children.push(built) }
        }
        return element
      }
      return null
    }
    return visit(list[index].html, index, 0)
  }
  return { all, build }
}

const SKIP_TEXT = new Set(["script", "style", "noscript", "head"])
function textOf(node, cache) {
  if (node.text !== undefined) return node.text
  if (cache.has(node)) return cache.get(node)
  const value = SKIP_TEXT.has(node.tag) ? "" : node.children.map((child) => textOf(child, cache)).join("")
  cache.set(node, value)
  return value
}
const normalize = (text) => text.replace(/​/g, "").trim().replace(/\s+/g, " ")
function elements(node, out = []) {
  if (node && node.tag) {
    out.push(node)
    for (const child of node.children) elements(child, out)
  }
  return out
}
function describeElement(element) {
  const chain = []
  for (let e = element; e; e = e.parent) chain.push(e)
  const attr = (name) => element.attrs[name] ?? null
  return {
    tag: element.tag,
    attrs: { "data-slot": attr("data-slot"), "data-testid": attr("data-testid"), role: attr("role"), value: attr("value"), hidden: attr("hidden") },
    ancestorTestIds: chain.map((e) => e.attrs?.["data-testid"]).filter(Boolean),
    hiddenAncestors: chain.filter((e) => e.attrs && Object.prototype.hasOwnProperty.call(e.attrs, "hidden")).map((e) => ({ tag: e.tag, testid: e.attrs["data-testid"] ?? null, class: e.attrs.class ?? null })),
    inClosedDetails: chain.some((e, i) => e.tag === "details" && !Object.prototype.hasOwnProperty.call(e.attrs, "open") && !(chain[i - 1]?.tag === "summary")),
    ariaHiddenAncestor: chain.some((e) => e.attrs?.["aria-hidden"] === "true"),
    inlineDisplayNone: chain.some((e) => /display\s*:\s*none/.test(e.attrs?.style ?? "")),
  }
}

/** members の :507（getByText("高橋 健", { exact: true }).toBeHidden()）の前後の DOM snapshot を調べる */
export function analyzeMembersTrace(zip) {
  const trace = readTrace(zip)
  const [step] = stepsAt(trace, TARGETS.members.file, [TARGETS.members.assertLine])
  const result = { trace: zip, expect: step ?? null, snapshots: {} }
  if (!step) {
    result.problem = `trace has no expect at ${TARGETS.members.file}:${TARGETS.members.assertLine}`
    return result
  }
  const needle = "高橋 健"
  for (const { events } of trace.driver) {
    const { all, build } = materializeSnapshots(events)
    for (const { snapshot, list, index } of all) {
      if (snapshot.callId !== step.callId || !snapshot.isMainFrame) continue
      const tree = build(list, index)
      const cache = new Map()
      const elems = elements(tree)
      const matches = elems.filter((e) => !SKIP_TEXT.has(e.tag) && normalize(textOf(e, cache)) === needle &&
        !e.children.some((c) => c.tag && normalize(textOf(c, cache)) === needle))
      const search = elems.find((e) => e.attrs.role === "search" && e.attrs["aria-label"] === "メンバーの検索と絞り込み")
      const listRoot = search?.parent ?? null
      const pending = elems.find((e) => e.attrs["data-testid"] === "members-access-pending")
      const scroll = elems.find((e) => e.attrs["data-testid"] === "members-scroll")
      result.snapshots[snapshot.phase ?? snapshot.snapshotName ?? `snapshot-${index}`] = {
        wallTime: snapshot.wallTime ?? null,
        collectionTimeMs: snapshot.collectionTime ?? null,
        matchCount: matches.length,
        matches: matches.map(describeElement),
        listRoot: listRoot ? {
          tag: listRoot.tag,
          hiddenAttribute: Object.prototype.hasOwnProperty.call(listRoot.attrs, "hidden"),
          hiddenValue: listRoot.attrs.hidden ?? null,
          testid: listRoot.attrs["data-testid"] ?? null,
          class: listRoot.attrs.class ?? null,
        } : null,
        membersListTestidPresent: elems.some((e) => e.attrs["data-testid"] === "members-list"),
        rowTriggersInScroll: scroll ? elements(scroll).filter((e) => e.attrs["data-slot"] === "data-table-row-trigger").length : null,
        pendingText: pending ? normalize(textOf(pending, cache)) : null,
      }
    }
  }
  if (Object.keys(result.snapshots).length === 0) result.problem = `trace has no DOM snapshot for call ${step.callId}`
  return result
}

/** bulk delete の、ページ側の記録と test 側の呼び出しの時刻を、「2件を削除する」のクリックの受け付けからの ms で並べる */
export function analyzeBulk(record, zip) {
  const recorder = record?.recorder?.ok ? record.recorder.value : null
  const events = recorder?.events ?? []
  // 処理中に表示の文が変わる場合に備え、名前は部分一致で照合する（Alert Dialog の中のボタンだけ）
  const isAction = (target) => target?.inAlertDialog === true && /削除する/.test(target?.name ?? "")
  const isCancel = (target) => target?.inAlertDialog === true && /キャンセル/.test(target?.name ?? "")
  const click = events.find((e) => e.type === "click" && e.trusted && isAction(e.target))
  const t0 = click?.t ?? null
  const rel = (t) => (t0 !== null && typeof t === "number" ? Math.round((t - t0) * 10) / 10 : null)
  const after = (predicate) => events.find((e) => t0 !== null && e.t >= t0 && predicate(e))
  const busyOn = after((e) => e.type === "attribute" && e.attribute === "aria-busy" && e.value === "true" && isAction(e.target))
  const busyOff = busyOn ? events.find((e) => e.t > busyOn.t && e.type === "attribute" && e.attribute === "aria-busy" && e.value !== "true" && isAction(e.target)) : null
  const cancelOff = after((e) => e.type === "attribute" && ["disabled", "data-disabled", "aria-disabled"].includes(e.attribute) && e.value !== null && e.value !== "false" && isCancel(e.target))
  const deleteStart = after((e) => e.type === "mock-delete-start")
  const deleteApplied = after((e) => e.type === "mock-delete-applied")
  const ending = after((e) => e.type === "alertdialog-attribute" && e.attribute === "data-ending-style" && e.value !== null)
  const absent = after((e) => e.type === "alertdialog-absent")
  const timeline = {
    pageClickEpochMs: t0,
    ariaBusyTrueMs: rel(busyOn?.t), ariaBusyClearedMs: rel(busyOff?.t), cancelDisabledMs: rel(cancelOff?.t),
    mockDeleteStartMs: rel(deleteStart?.t), mockDeleteAppliedMs: rel(deleteApplied?.t),
    dialogEndingStyleMs: rel(ending?.t), dialogRemovedMs: rel(absent?.t),
    recorderEvents: events.length, recorderErrors: recorder?.hookErrors ?? null,
    recorderReadError: record?.recorder && !record.recorder.ok ? record.recorder.error : null,
    // ページの時計（performance.timeOrigin + now）と test の Date.now() の差の目安（ms）。正ならページの時刻が進んでいる
    clockOffsetMs: typeof record?.clock?.pageEpochMs === "number" ? Math.round((record.clock.pageEpochMs - (record.clock.testBefore + record.clock.testAfter) / 2) * 10) / 10 : null,
    clockSampleSpanMs: record?.clock ? record.clock.testAfter - record.clock.testBefore : null,
  }
  if (zip && existsSync(zip)) {
    try {
      const trace = readTrace(zip)
      timeline.testSide = stepsAt(trace, TARGETS.bulk.file, [521, 522, 523, 524, 525]).map((s) => ({
        line: s.line, title: s.title, via: s.via, startMs: rel(s.startWall), endMs: rel(s.endWall), error: s.error,
      }))
    } catch (error) {
      timeline.testSideError = String(error.message ?? error).slice(0, 300)
    }
  }
  return timeline
}

/**
 * workspace A -> B -> A の :313（hash を ws=west に変える evaluate）と :314 の poll の時刻を、:313 の evaluate の終了からの ms で並べる。
 * 成否にかかわらず trace から読む（ページ側の記録は :314 の失敗のときだけ添付される）
 */
export function accountPollTiming(zip) {
  const trace = readTrace(zip)
  const steps = stepsAt(trace, TARGETS.account.file, [312, 313, 314], { anyFrame: true })
  // go() は helper（:82）の中の evaluate のため、stack の中に :313 を含む呼び出しを探す
  const go = steps.find((s) => s.specLines.includes(313))
  const t0 = go?.endWall ?? null
  const rel = (t) => (t0 !== null && typeof t === "number" ? Math.round((t - t0) * 10) / 10 : null)
  const poll = steps.find((s) => s.line === 314 && s.method === "expect")
  return {
    goEndEpochMs: t0,
    goMs: go ? { startMs: rel(go.startWall), endMs: 0 } : null,
    poll: poll ? { title: poll.title, startMs: rel(poll.startWall), endMs: rel(poll.endWall), error: poll.error } : null,
    pollEvaluations: steps.filter((s) => s.specLines.includes(314) && s.method !== "expect").map((s) => ({ title: s.title, startMs: rel(s.startWall), endMs: rel(s.endWall) })),
  }
}

/** workspace A -> B -> A の添付を、ws=west への hashchange からの ms で並べる */
function analyzeAccount(record) {
  const recorder = record?.state?.ok ? record.state.value?.recorder : null
  const west = recorder?.hashchanges?.find((h) => /ws=west/.test(h.hash))
  const t0 = west?.t ?? null
  const rel = (t) => (t0 !== null && typeof t === "number" ? Math.round((t - t0) * 10) / 10 : null)
  return {
    heldRequests: record?.state?.ok ? record.state.value.heldRequests : null,
    heldCountList: record?.state?.ok ? record.state.value.heldCountList : null,
    hashToWestEpochMs: t0,
    listRequests: (recorder?.listRequests ?? []).map((r) => ({ ms: rel(r.t), workspaceId: r.workspaceId, heldAfter: r.heldAfter })),
    scopeVersions: (recorder?.scopeVersions ?? []).map((s) => ({ ms: rel(s.t), componentName: s.componentName, workspaceId: s.workspaceId, scopeVersion: s.scopeVersion, mounted: s.mounted })),
    access: (recorder?.access ?? []).map((a) => ({ ms: rel(a.t), settledMs: rel(a.settledAt), scope: a.scope, outcome: a.outcome, permissionKeyOfResponse: a.permissionKeyOfResponse })),
    commitObservation: recorder?.commitObservation ?? null,
    recorderErrors: recorder?.hookErrors ?? null,
    stateError: record?.state && !record.state.ok ? record.state.error : null,
  }
}

// ---------------------------------------------------------------- 要約
function summarizeCondition(out, group, cond) {
  const dir = join(out, cond.id)
  const problems = []
  const record = tryJson(join(dir, "condition.json"))
  const condition = record.ok ? record.value : null
  const summary = { id: cond.id, warmup: cond.warmup === true, purpose: cond.purpose, problems }
  if (!condition) {
    problems.push(`condition.json missing: ${record.error}`)
    return summary
  }
  Object.assign(summary, {
    argv: condition.argv ?? null, workers: condition.workers, repeatEach: condition.repeatEach, trace: condition.trace,
    globalTimeoutMs: condition.globalTimeoutMs, diagEnv: condition.diagEnv, startedAt: condition.startedAt ?? null,
    wallMs: condition.wallMs ?? null, rawExitCode: condition.exitCode ?? null, signal: condition.signal ?? null,
    loadBefore: condition.before?.loadavg ?? null, loadAfter: condition.after?.loadavg ?? null, prune: condition.prune ?? null,
  })
  if (condition.notRun) {
    problems.push(`not run: ${condition.notRun}`)
    return summary
  }
  // --list の確認
  const listed = tryJson(join(dir, "list.json"))
  if (!listed.ok || condition.list?.exitCode !== 0) {
    problems.push(`--list failed (exit ${condition.list?.exitCode}): ${listed.ok ? "" : listed.error}`)
  } else {
    const rows = resultsOf(listed.value)
    const targets = rows.filter((row) => isTarget(row, group.target))
    summary.list = { tests: rows.length, targetEntries: targets.length, projects: [...new Set(targets.map((row) => row.project))],
      configWorkers: listed.value.config?.workers ?? null, errors: (listed.value.errors ?? []).length }
    if (cond.expectedListCount !== undefined && rows.length !== cond.expectedListCount) problems.push(`--list has ${rows.length} tests, expected ${cond.expectedListCount}`)
    if (targets.length === 0) problems.push("--list does not include the target test")
    if (targets.some((row) => row.timeout !== 30000 || row.expectedStatus !== "passed")) problems.push("target timeout/expectedStatus differs from 30000/passed")
  }
  if (!existsSync(join(dir, "raw.log"))) problems.push("raw.log missing")
  if (!existsSync(join(dir, "raw-exit-code"))) problems.push("raw-exit-code missing")
  const parsed = tryJson(join(dir, "report.json"))
  if (!parsed.ok) {
    problems.push(`report.json unreadable: ${parsed.error}`)
    return summary
  }
  const report = parsed.value
  const rows = resultsOf(report)
  const statuses = {}
  for (const row of rows) statuses[row.result?.status ?? "not-run"] = (statuses[row.result?.status ?? "not-run"] ?? 0) + 1
  summary.report = {
    stats: report.stats ?? null, resultStatuses: statuses, playwrightVersion: report.config?.version ?? null,
    configWorkers: report.config?.workers ?? null, actualWorkers: report.config?.metadata?.actualWorkers ?? null,
    globalTimeout: report.config?.globalTimeout ?? null,
    projects: (report.config?.projects ?? []).map((p) => ({ name: p.name, timeout: p.timeout, retries: p.retries, repeatEach: p.repeatEach })),
    errors: (report.errors ?? []).map((e) => stripAnsi(e.message).split("\n")[0]).slice(0, 5),
  }
  if ((report.config?.projects ?? []).some((p) => p.timeout !== 30000 || p.retries !== 0)) problems.push("configured timeout/retries differ from 30000/0")
  const targetRows = rows.filter((row) => isTarget(row, group.target) && (!cond.targetProjects || cond.targetProjects.includes(row.project)))
  const executed = targetRows.filter((row) => row.result && row.result.status !== "skipped")
  if (executed.length === 0) problems.push("target test did not run")
  if (executed.some((row) => row.result.status === "interrupted")) problems.push("target test was interrupted (global timeout or stop)")
  const withResult = rows.filter((row) => row.result && row.result.startTime)
  summary.targets = targetRows.map((row) => {
    const r = row.result
    if (!r) return { project: row.project, status: "not-run" }
    const error = r.errors?.[0] ?? r.error ?? null
    const start = Date.parse(r.startTime)
    const end = start + r.duration
    const entry = {
      project: row.project, status: r.status, retry: r.retry, durationMs: r.duration, startTime: r.startTime,
      workerIndex: r.workerIndex, parallelIndex: r.parallelIndex, repeatEachIndex: r.repeatEachIndex ?? null,
      errorLine: error?.location?.line ?? null, errorFirstLine: error ? stripAnsi(error.message).split("\n").filter(Boolean).slice(0, 3).join(" / ").slice(0, 400) : null,
      attachments: (r.attachments ?? []).map((a) => ({ name: a.name, path: a.path ? relative(out, a.path) : null, exists: a.path ? existsSync(a.path) : null, inlineBody: typeof a.body === "string" })),
      concurrent: withResult.filter((o) => o !== row && Date.parse(o.result.startTime) < end && Date.parse(o.result.startTime) + o.result.duration > start)
        .slice(0, 12).map((o) => ({ project: o.project, file: o.file, title: o.titles.at(-1), parallelIndex: o.result.parallelIndex, status: o.result.status })),
    }
    const trace = (r.attachments ?? []).find((a) => a.name === "trace")
    const needTrace = condition.trace === "on" || (condition.trace === "retain-on-failure" && r.status !== "passed" && r.status !== "skipped")
    if (r.status !== "skipped" && needTrace && (!trace?.path || !existsSync(trace.path))) problems.push(`trace missing for ${row.project} ${r.startTime}`)
    if (group.target === "members" && trace?.path && existsSync(trace.path)) {
      try { entry.dom = analyzeMembersTrace(trace.path); entry.dom.trace = relative(out, trace.path) } catch (error) { entry.dom = { problem: String(error.message ?? error).slice(0, 300) } }
    }
    const diag = TARGETS[group.target].attachment ? (r.attachments ?? []).find((a) => a.name === TARGETS[group.target].attachment) : null
    if (group.target === "account") {
      if (trace?.path && existsSync(trace.path)) {
        try { entry.pollTiming = accountPollTiming(trace.path) } catch (error) { entry.pollTiming = { problem: String(error.message ?? error).slice(0, 300) } }
      }
      const at314 = entry.errorLine === TARGETS.account.assertLine
      if (at314 && !diag) problems.push(`:314 failure without ${TARGETS.account.attachment} (${row.project} ${r.startTime})`)
      if (!at314 && diag) problems.push(`${TARGETS.account.attachment} attached without a :314 failure`)
      if (attachmentPresent(diag)) entry.account = analyzeAccount(readAttachmentJson(diag))
    }
    if (group.target === "bulk" && r.status !== "skipped") {
      if (!attachmentPresent(diag)) problems.push(`${TARGETS.bulk.attachment} missing (${row.project} ${r.startTime})`)
      else entry.bulk = analyzeBulk(readAttachmentJson(diag), trace?.path)
    }
    return entry
  })
  return summary
}

function writeSummary(out, groupName) {
  const group = groupOf(groupName)
  const problems = []
  const source = tryJson(join(out, "source.json"))
  if (!source.ok) problems.push(`source.json: ${source.error}`)
  else problems.push(...source.value.problems.map((p) => `source: ${p}`))
  const versionRecord = tryJson(join(out, "versions.json"))
  if (!versionRecord.ok) problems.push(`versions.json: ${versionRecord.error}`)
  else problems.push(...versionRecord.value.problems.map((p) => `versions: ${p}`))
  let selection = null
  if (group.conditions.some((c) => c.selection)) {
    const parsed = tryJson(join(out, "selection-check.json"))
    selection = parsed.ok ? parsed.value : { problems: [parsed.error] }
    problems.push(...(selection.problems ?? []).map((p) => `selection: ${p}`))
  }
  const conditions = group.conditions.map((cond) => summarizeCondition(out, group, cond))
  for (const c of conditions) problems.push(...c.problems.map((p) => `${c.id}: ${p}`))
  const summary = {
    schemaVersion: 1, group: groupName, target: group.target, targetTest: TARGETS[group.target],
    source: source.ok ? { head: source.value.head, tree: source.value.tree, parents: source.value.parents, ref: source.value.ref } : null,
    versions: versionRecord.ok ? { node: versionRecord.value.node, packages: versionRecord.value.packages, launched: versionRecord.value.launched, runner: versionRecord.value.runner } : null,
    selection, conditions, problems,
  }
  writeJson(join(out, "summary.json"), summary)
  const md = [`## ${groupName}`, "", `target: \`${TARGETS[group.target].file}\` › ${TARGETS[group.target].titles.join(" › ")}`, "",
    "| condition | workers × repeat | trace | raw exit | target results | evidence problems |", "| --- | --- | --- | --- | --- | --- |"]
  for (const c of conditions) {
    const results = (c.targets ?? []).map((t) => `${t.project}:${t.status}${t.errorLine ? `@${t.errorLine}` : ""}`).join(", ")
    md.push(`| ${c.id}${c.warmup ? " (warmup)" : ""} | ${c.workers ?? "?"} × ${c.repeatEach ?? "?"} | ${c.trace ?? "none"} | ${c.rawExitCode ?? c.signal ?? "-"} | ${results || "-"} | ${c.problems.length} |`)
  }
  md.push("", `problems: ${problems.length}`, ...problems.map((p) => `- ${p}`), "")
  writeFileSync(join(out, "summary.md"), md.join("\n"))
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join("\n") + "\n")
  console.log(md.join("\n"))
}

function check(out) {
  const summary = readJson(join(out, "summary.json"))
  if (summary.problems.length) throw new Error(`evidence problems:\n${summary.problems.join("\n")}`)
}

// ---------------------------------------------------------------- 入口
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, target, groupName, ...only] = process.argv.slice(2)
  if (!mode || !target) {
    console.error("usage: lane-failures-repro.mjs <verify-source|versions|list|run|write|check|analyze-members-trace> <out|trace.zip> [group] [condition-id ...]")
    process.exit(2)
  }
  const out = resolve(target)
  if (mode === "verify-source") verifySource(out)
  else if (mode === "versions") await versions(out, groupName)
  else if (mode === "list") await runConditions(out, groupName, only, { list: true })
  else if (mode === "run") await runConditions(out, groupName, only)
  else if (mode === "write") writeSummary(out, groupName)
  else if (mode === "check") check(out)
  else if (mode === "analyze-members-trace") console.log(JSON.stringify(analyzeMembersTrace(out), null, 2))
  else {
    console.error(`unknown mode: ${mode}`)
    process.exit(2)
  }
}
