import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { UBUNTU_URI, aptDisabled, deb822Stanzas, isUbuntuUri, moveAside, planSources, prune, sourceUris } from "./apt-sources.mjs"

// The two sources of the GitHub ubuntu-24.04 image as its apt-get update lists them (run 48795095397, pages-chromium-1:
// "Get:1 file:/etc/apt/apt-mirrors.txt Mirrorlist", "Err:6 https://packages.microsoft.com/ubuntu/24.04/prod noble InRelease 403").
const UBUNTU_SOURCES = `Types: deb
URIs: mirror+file:/etc/apt/apt-mirrors.txt
Suites: noble noble-updates noble-backports
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

Types: deb
URIs: mirror+file:/etc/apt/apt-mirrors.txt
Suites: noble-security
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
`
const MICROSOFT_LIST = "deb [arch=amd64,armhf,arm64 signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/ubuntu/24.04/prod noble main\n"

function aptRoot(files, main = "# Ubuntu sources have moved to /etc/apt/sources.list.d/ubuntu.sources\n") {
  const root = mkdtempSync(join(tmpdir(), "flow-apt-sources-"))
  mkdirSync(join(root, "etc/apt/sources.list.d"), { recursive: true })
  writeFileSync(join(root, "etc/apt/sources.list"), main)
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, "etc/apt/sources.list.d", name), text)
  return root
}

test("source URIs are read from one-line and deb822 files, and only the Ubuntu archive matches", () => {
  assert.deepEqual(sourceUris(UBUNTU_SOURCES, "sources"), ["mirror+file:/etc/apt/apt-mirrors.txt", "mirror+file:/etc/apt/apt-mirrors.txt"])
  assert.deepEqual(sourceUris(MICROSOFT_LIST, "list"), ["https://packages.microsoft.com/ubuntu/24.04/prod"])
  assert.deepEqual(sourceUris("# deb http://example.com/x noble main\ndeb-src http://azure.archive.ubuntu.com/ubuntu/ noble main # note\n", "list"),
    ["http://azure.archive.ubuntu.com/ubuntu/"])
  assert.deepEqual(sourceUris("Types: deb\nURIs: http://archive.ubuntu.com/ubuntu http://ppa.launchpadcontent.net/x/y/ubuntu\n", "sources"),
    ["http://archive.ubuntu.com/ubuntu", "http://ppa.launchpadcontent.net/x/y/ubuntu"])
  for (const uri of ["mirror+file:/etc/apt/apt-mirrors.txt", "http://azure.archive.ubuntu.com/ubuntu/", "http://us-west-2.ec2.archive.ubuntu.com/ubuntu",
    "http://security.ubuntu.com/ubuntu", "http://ports.ubuntu.com/ubuntu-ports"]) assert.match(uri, UBUNTU_URI, uri)
  for (const uri of ["https://packages.microsoft.com/ubuntu/24.04/prod", "http://ppa.launchpadcontent.net/git-core/ppa/ubuntu",
    "http://archive.ubuntu.com.example.org/ubuntu", "mirror+file:/tmp/other.txt", "http://archive.ubuntu.com/other"]) assert.doesNotMatch(uri, UBUNTU_URI, uri)
})

test("deb822 fields continue on indented lines, and apt does not read a stanza with Enabled: no", () => {
  // URIs folded onto continuation lines (the first line is empty), with CRLF line ends.
  const folded = "Types: deb\r\nURIs:\r\n http://archive.ubuntu.com/ubuntu\r\n\thttps://packages.microsoft.com/ubuntu/24.04/prod\r\nSuites: noble\r\n"
  assert.deepEqual(sourceUris(folded, "sources"), ["http://archive.ubuntu.com/ubuntu", "https://packages.microsoft.com/ubuntu/24.04/prod"])
  const disabled = "# comment\nTypes: deb\nURIs: https://packages.microsoft.com/ubuntu/24.04/prod\nEnabled: no\n\nTypes: deb\nURIs: http://archive.ubuntu.com/ubuntu\nEnabled: yes\n"
  assert.deepEqual(deb822Stanzas(disabled).map((stanza) => stanza.enabled), ["no", "yes"])
  assert.deepEqual(sourceUris(disabled, "sources"), ["http://archive.ubuntu.com/ubuntu"])
  // A folded non-Ubuntu URI moves the file; a disabled Ubuntu stanza is not an Ubuntu source that remains.
  const root = aptRoot({ "ubuntu.sources": UBUNTU_SOURCES, "folded.sources": folded, "off.sources": disabled.replace("URIs: http://archive.ubuntu.com/ubuntu\nEnabled: yes", "URIs: http://archive.ubuntu.com/ubuntu\nEnabled: No") })
  try {
    const result = prune(root)
    assert.deepEqual(result.remove.map((entry) => entry.path.replace(root, "")), ["/etc/apt/sources.list.d/folded.sources"])
    // The 2 Ubuntu URIs of ubuntu.sources remain; the Ubuntu stanza of off.sources (Enabled: No) is not read (PR #95
    // review, nit C: counting it gives 3).
    assert.equal(result.ubuntuUris, 2)
  } finally { rmSync(root, { recursive: true, force: true }) }
  const none = aptRoot({ "ubuntu.sources": UBUNTU_SOURCES.replaceAll("Signed-By:", "Enabled: no\nSigned-By:"), "microsoft-prod.list": MICROSOFT_LIST })
  try {
    assert.throws(() => prune(none), /no Ubuntu archive source would remain/)
  } finally { rmSync(none, { recursive: true, force: true }) }
})

test("a stanza is disabled for every Enabled value that apt's StringToBool reads as false (PR #95 review, nit A)", () => {
  // apt-pkg/sourcelist.cc skips a stanza whose Enabled value is not empty and StringToBool gives false
  // (apt-pkg/contrib/strutl.cc: an integer 0 of strtol with base 0 that is the whole value, or no, false, without, off,
  // disable without case). Any other value is read: 1, the true words, and values that StringToBool does not know.
  for (const value of ["no", "No", "NO", "false", "False", "without", "off", "OFF", "disable", "Disable", "0", "00", "0x0", "0X0", "+0", "-0", " no "])
    assert.equal(aptDisabled(value), true, JSON.stringify(value))
  for (const value of [undefined, "", "yes", "1", "true", "on", "with", "enable", "2", "0x", "00x0", "0.0", "nope", "disabled"])
    assert.equal(aptDisabled(value), false, JSON.stringify(value))
  const stanzas = (enabled) => `Types: deb\nURIs: https://packages.microsoft.com/ubuntu/24.04/prod\nEnabled: ${enabled}\n\nTypes: deb\nURIs: http://archive.ubuntu.com/ubuntu\n`
  for (const enabled of ["false", "Off", "0", "without", "disable"])
    assert.deepEqual(sourceUris(stanzas(enabled), "sources"), ["http://archive.ubuntu.com/ubuntu"], enabled)
  assert.deepEqual(sourceUris(stanzas("yes"), "sources"), ["https://packages.microsoft.com/ubuntu/24.04/prod", "http://archive.ubuntu.com/ubuntu"])
  // A value that starts on the next line after a space is the same value to apt.
  assert.deepEqual(sourceUris("Types: deb\nURIs: https://packages.microsoft.com/ubuntu/24.04/prod\nEnabled:\n false\n", "sources"), [])
  // An Ubuntu stanza disabled with "false" is not an Ubuntu source that remains.
  const none = aptRoot({ "ubuntu.sources": UBUNTU_SOURCES.replaceAll("Signed-By:", "Enabled: false\nSigned-By:"), "microsoft-prod.list": MICROSOFT_LIST })
  try {
    assert.throws(() => prune(none), /no Ubuntu archive source would remain/)
  } finally { rmSync(none, { recursive: true, force: true }) }
})

test("the scheme and host of an Ubuntu archive URI are compared without case, the path with case", () => {
  for (const uri of ["http://Archive.Ubuntu.com/ubuntu/", "HTTP://AZURE.ARCHIVE.UBUNTU.COM/ubuntu", "Mirror+File:/etc/apt/apt-mirrors.txt"]) assert.equal(isUbuntuUri(uri), true, uri)
  for (const uri of ["http://archive.ubuntu.com/Ubuntu", "mirror+file:/etc/apt/APT-MIRRORS.txt", "https://Packages.Microsoft.com/ubuntu/24.04/prod"]) assert.equal(isUbuntuUri(uri), false, uri)
  const root = aptRoot({ "ubuntu.list": "deb http://Archive.Ubuntu.com/ubuntu/ noble main\n", "microsoft-prod.list": MICROSOFT_LIST }, "")
  try {
    const result = prune(root)
    assert.deepEqual([result.keep.map((entry) => entry.path.replace(root, "")), result.ubuntuUris], [["/etc/apt/sources.list.d/ubuntu.list"], 1])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("below the real root a process that is not root moves a source with sudo; below another root it renames the file", () => {
  const calls = []
  const run = (...args) => { calls.push(args) }
  const unused = "/etc/apt/sources.list.d.unused"
  moveAside("/etc/apt/sources.list.d/microsoft-prod.list", `${unused}/microsoft-prod.list`, { root: "/", unused, uid: 1001, run })
  assert.deepEqual(calls, [
    ["sudo", ["mkdir", "-p", unused], { stdio: "inherit" }],
    ["sudo", ["mv", "--", "/etc/apt/sources.list.d/microsoft-prod.list", `${unused}/microsoft-prod.list`], { stdio: "inherit" }],
  ])
  const root = aptRoot({ "microsoft-prod.list": MICROSOFT_LIST })
  try {
    calls.length = 0
    const dir = join(root, "etc/apt/sources.list.d.unused")
    moveAside(join(root, "etc/apt/sources.list.d/microsoft-prod.list"), join(dir, "microsoft-prod.list"), { root, unused: dir, uid: 1001, run })
    assert.deepEqual(calls, [])
    assert.equal(readFileSync(join(dir, "microsoft-prod.list"), "utf8"), MICROSOFT_LIST)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("prune moves each source through moveAside, which uses sudo below the system root (PR #95 review, nit D)", () => {
  // systemRoot makes the temporary directory the system root for moveAside, so the sudo branch that the GitHub runner
  // takes (root /, a user that is not root) is reached through prune. run records the commands and does not move.
  const root = aptRoot({ "ubuntu.sources": UBUNTU_SOURCES, "microsoft-prod.list": MICROSOFT_LIST })
  try {
    const calls = []
    const result = prune(root, { uid: 1001, run: (...args) => { calls.push(args) }, systemRoot: root })
    const unused = join(root, "etc/apt/sources.list.d.unused")
    const from = join(root, "etc/apt/sources.list.d/microsoft-prod.list")
    assert.deepEqual(calls, [
      ["sudo", ["mkdir", "-p", unused], { stdio: "inherit" }],
      ["sudo", ["mv", "--", from, join(unused, "microsoft-prod.list")], { stdio: "inherit" }],
    ])
    assert.deepEqual(result.remove.map((entry) => entry.movedTo), [join(unused, "microsoft-prod.list")])
    assert.ok(existsSync(from), "the recorded sudo commands did not run")
    // As root (uid 0) the file is renamed directly, without sudo.
    calls.length = 0
    prune(root, { uid: 0, run: (...args) => { calls.push(args) }, systemRoot: root })
    assert.deepEqual(calls, [])
    assert.equal(existsSync(from), false)
    assert.equal(readFileSync(join(unused, "microsoft-prod.list"), "utf8"), MICROSOFT_LIST)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("prune moves the packages.microsoft.com source aside and keeps the Ubuntu archive", () => {
  const root = aptRoot({ "ubuntu.sources": UBUNTU_SOURCES, "microsoft-prod.list": MICROSOFT_LIST, "notes.txt": "not a source\n", "empty.list": "# nothing\n" })
  try {
    const result = prune(root)
    assert.equal(result.changed, true)
    assert.deepEqual(result.remove.map((entry) => [entry.path.replace(root, ""), entry.uris]),
      [["/etc/apt/sources.list.d/microsoft-prod.list", ["https://packages.microsoft.com/ubuntu/24.04/prod"]]])
    assert.deepEqual(result.keep.map((entry) => entry.path.replace(root, "")), ["/etc/apt/sources.list.d/empty.list", "/etc/apt/sources.list.d/ubuntu.sources"])
    assert.equal(existsSync(join(root, "etc/apt/sources.list.d/microsoft-prod.list")), false)
    assert.equal(readFileSync(join(root, "etc/apt/sources.list.d.unused/microsoft-prod.list"), "utf8"), MICROSOFT_LIST)
    assert.equal(readFileSync(join(root, "etc/apt/sources.list.d/ubuntu.sources"), "utf8"), UBUNTU_SOURCES)
    assert.ok(existsSync(join(root, "etc/apt/sources.list.d/notes.txt")), "a file apt does not read is left alone")
    // A second run changes nothing.
    assert.equal(prune(root).changed, false)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("prune removes a file that mixes the Ubuntu archive with another host, and fails when no Ubuntu source remains", () => {
  const mixed = aptRoot({ "ubuntu.sources": UBUNTU_SOURCES, "mixed.sources": "Types: deb\nURIs: http://archive.ubuntu.com/ubuntu https://example.com/apt\n" })
  try {
    assert.deepEqual(prune(mixed).remove.map((entry) => entry.path.replace(mixed, "")), ["/etc/apt/sources.list.d/mixed.sources"])
  } finally { rmSync(mixed, { recursive: true, force: true }) }
  const none = aptRoot({ "microsoft-prod.list": MICROSOFT_LIST })
  try {
    assert.throws(() => prune(none), /no Ubuntu archive source would remain/)
    assert.ok(existsSync(join(none, "etc/apt/sources.list.d/microsoft-prod.list")), "nothing is moved when the check fails")
  } finally { rmSync(none, { recursive: true, force: true }) }
  // The Ubuntu archive in sources.list itself counts, and sources.list is never changed.
  const legacy = aptRoot({ "microsoft-prod.list": MICROSOFT_LIST }, "deb http://azure.archive.ubuntu.com/ubuntu/ noble main\n")
  try {
    const result = prune(legacy)
    assert.equal(result.ubuntuUris, 1)
    assert.equal(result.remove.length, 1)
    assert.equal(readFileSync(join(legacy, "etc/apt/sources.list"), "utf8"), "deb http://azure.archive.ubuntu.com/ubuntu/ noble main\n")
  } finally { rmSync(legacy, { recursive: true, force: true }) }
})

test("planSources keeps a file without URIs and counts the Ubuntu URIs that remain", () => {
  const plan = planSources({ files: [{ path: "/a.list", name: "a.list", text: "" }, { path: "/b.list", name: "b.list", text: MICROSOFT_LIST }], main: "" })
  assert.deepEqual(plan.keep.map((entry) => entry.path), ["/a.list"])
  assert.equal(plan.ubuntuUris, 0)
})

test("the command changes nothing without /etc/apt and reports a failure with exit 1", () => {
  const empty = mkdtempSync(join(tmpdir(), "flow-apt-sources-none-"))
  const none = aptRoot({ "microsoft-prod.list": MICROSOFT_LIST })
  const root = aptRoot({ "ubuntu.sources": UBUNTU_SOURCES, "microsoft-prod.list": MICROSOFT_LIST })
  try {
    const run = (...args) => spawnSync(process.execPath, ["scripts/verify/apt-sources.mjs", ...args], { encoding: "utf8" })
    const skipped = run("prune", empty)
    assert.equal(skipped.status, 0, skipped.stderr)
    assert.match(skipped.stdout, /"changed":false,"reason":".*etc\/apt does not exist"/)
    const failed = run("prune", none)
    assert.equal(failed.status, 1)
    assert.match(failed.stderr, /no Ubuntu archive source would remain/)
    const pruned = run("prune", root)
    assert.equal(pruned.status, 0, pruned.stderr)
    assert.match(pruned.stdout, /^apt sources: \{"changed":true,/)
    assert.match(pruned.stdout, /packages\.microsoft\.com/)
    assert.equal(run("clean").status, 2)
  } finally {
    for (const dir of [empty, none, root]) rmSync(dir, { recursive: true, force: true })
  }
})

// A browser install that uses apt: `playwright install --with-deps` or `playwright install-deps`, in any form of a step
// (a one-line `run:`, or a line of a `run: |` block).
const APT_INSTALL = /playwright install(?:-deps\b|\b[^\n]*--with-deps\b)/g
const PRUNE = "node scripts/verify/apt-sources.mjs prune"
// The only command that may install with apt: it runs `playwright install --with-deps` and ends it when it makes no progress.
const LIMITED = "node scripts/verify/install-browsers.mjs"

/**
 * The shell command lines of a part of a workflow: the value of a one-line `run:`, and the lines of a `run: |` or
 * `run: >` block (the lines indented more than the `run` key). YAML comments, other keys (`name:`, `if:`) and shell
 * comment lines are not commands.
 */
function commandLines(text) {
  const lines = text.split("\n")
  const commands = []
  for (let i = 0; i < lines.length; i++) {
    const match = /^(\s*(?:- )?)run:[ \t]*(.*)$/.exec(lines[i])
    if (!match) continue
    if (!/^[|>][-+]?[ \t]*$/.test(match[2])) { commands.push(match[2]); continue }
    const key = match[1].length
    for (; i + 1 < lines.length && (!lines[i + 1].trim() || lines[i + 1].search(/\S/) > key); i++) commands.push(lines[i + 1])
  }
  return commands.map((line) => line.trim()).filter((line) => line && !line.startsWith("#"))
}

const installsOf = (text) => [...text.matchAll(APT_INSTALL), ...text.matchAll(new RegExp(`${LIMITED.replaceAll(".", "\\.")} `, "g"))]
  .sort((a, b) => a.index - b.index)

/** Installs in a workflow without the prune command before them in the same job, or without the limit of install-browsers.mjs. */
function workflowProblems(text, name) {
  const problems = []
  for (const install of installsOf(text)) {
    const jobs = [...text.slice(0, install.index).matchAll(/^ {2}[A-Za-z0-9_-]+:[ \t]*$/gm)]
    const job = jobs.at(-1)
    const line = text.slice(0, install.index).split("\n").length
    if (!job) { problems.push(`${name}:${line} is not inside a job`); continue }
    if (!commandLines(text.slice(job.index, install.index)).some((command) => command.startsWith(PRUNE)))
      problems.push(`${name}:${line} (${job[0].trim()}) installs without ${PRUNE} before it`)
    if (!install[0].startsWith(LIMITED)) problems.push(`${name}:${line} (${job[0].trim()}) installs without a limit; use ${LIMITED}`)
  }
  return problems
}

test("the browser install check finds an install in any workflow and in a run block", () => {
  const ok = `jobs:\n  a:\n    steps:\n      - run: node scripts/verify/apt-sources.mjs prune\n      - run: ${LIMITED} chromium\n`
  assert.deepEqual(workflowProblems(ok, "ok.yml"), [])
  const block = `jobs:\n  a:\n    steps:\n      - run: npm ci\n      - run: |\n          npm run build\n          ${LIMITED} webkit\n`
  assert.deepEqual(workflowProblems(block, "pages-x.yml"), ["pages-x.yml:7 (a:) installs without node scripts/verify/apt-sources.mjs prune before it"])
  // The prune of another job does not count.
  const other = `jobs:\n  a:\n    steps:\n      - run: node scripts/verify/apt-sources.mjs prune\n  b:\n    steps:\n      - run: ${LIMITED} chromium\n`
  assert.equal(workflowProblems(other, "x.yml").length, 1)
  // An install without system packages does not use apt.
  assert.deepEqual(workflowProblems("jobs:\n  a:\n    steps:\n      - run: npx playwright install chromium\n", "x.yml"), [])
  // The prune command counts only as a command: a line of a run block, or a one-line run (PR #95 review, nit B).
  const install = `      - run: |\n          ${LIMITED} webkit\n`
  assert.deepEqual(workflowProblems(`jobs:\n  a:\n    steps:\n      - run: |\n          npm ci\n          ${PRUNE}\n${install}`, "x.yml"), [])
  assert.deepEqual(workflowProblems(`jobs:\n  a:\n    steps:\n      - name: prune\n        run: >-\n          ${PRUNE}\n        env:\n          CI: "true"\n${install}`, "x.yml"), [])
  for (const [what, before] of [
    ["a YAML comment", `      # - run: ${PRUNE}\n`],
    ["a shell comment in a run block", `      - run: |\n          # ${PRUNE}\n          npm ci\n`],
    ["a step name", `      - name: ${PRUNE}\n        run: npm ci\n`],
    ["an if: condition", `      - if: \${{ !contains('${PRUNE}', 'x') }}\n        run: npm ci\n`],
    ["an env value", `      - run: npm ci\n        env:\n          NOTE: ${PRUNE}\n`],
  ]) assert.deepEqual(workflowProblems(`jobs:\n  a:\n    steps:\n${before}${install}`, "x.yml").length, 1, what)
  // An install that does not go through install-browsers.mjs has no limit (run 51531649604 waited 2 h 42 min).
  for (const command of ["npx playwright install --with-deps chromium", "npx playwright install-deps", "timeout 10m npx playwright install webkit --with-deps"])
    assert.deepEqual(workflowProblems(`jobs:\n  a:\n    steps:\n      - run: ${PRUNE}\n      - run: ${command}\n`, "x.yml"),
      [`x.yml:5 (a:) installs without a limit; use ${LIMITED}`], command)
})

test("every browser install in the workflows and scripts removes the unused apt sources first and has the limit", () => {
  const dir = new URL("../../.github/workflows/", import.meta.url)
  let installs = 0
  for (const name of readdirSync(dir).filter((file) => /\.ya?ml$/.test(file)).sort()) {
    const text = readFileSync(new URL(name, dir), "utf8")
    installs += installsOf(text).length
    assert.deepEqual(workflowProblems(text, name), [])
  }
  assert.equal(installs, 2, "registry-install and site-browser in quality.yml")
  // In the two one-line steps of quality.yml, the prune is the step right before the install.
  const workflow = readFileSync(new URL("quality.yml", dir), "utf8")
  for (const install of workflow.matchAll(/^ {6}- run: node scripts\/verify\/install-browsers\.mjs .*$/gm)) {
    const before = workflow.slice(0, install.index).trimEnd().split("\n").filter((line) => !line.trim().startsWith("#")).at(-1)
    assert.equal(before, `      - run: ${PRUNE}`, install[0])
  }
  const lane = readFileSync(new URL("./parallel-lane.sh", import.meta.url), "utf8")
  const prunePos = lane.indexOf("node scripts/verify/apt-sources.mjs prune")
  assert.ok(prunePos > lane.indexOf("event browser-install-start"), "the lane records the pruning inside its install phase")
  assert.ok(prunePos < lane.indexOf(`${LIMITED} --evidence "$OUT" --lane "$LANE" "\${BROWSERS[@]}"`))
  // No other shell script or npm script installs with apt.
  const root = new URL("../../", import.meta.url)
  const files = ["package.json", "justfile", ...["scripts/verify", "scripts/quality", "site/scripts"].flatMap((folder) =>
    readdirSync(new URL(folder, root)).filter((file) => file.endsWith(".sh")).map((file) => `${folder}/${file}`))]
  for (const file of files) {
    const commands = readFileSync(new URL(file, root), "utf8").split("\n").filter((line) => !line.trim().startsWith("#")).join("\n")
    assert.deepEqual([...commands.matchAll(APT_INSTALL)].map((match) => match[0]), [], file)
  }
  assert.match(workflow, /scripts\/verify\/apt-sources\.test\.mjs/, "static runs this test")
})
