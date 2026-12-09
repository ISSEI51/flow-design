import assert from "node:assert/strict"
import { test } from "node:test"
import { RUNNER_INFO_SCHEMA, captureRunnerInfo, parentPid, parseCpuinfo, parseLscpu, parseMeminfo, parseOsRelease, parseSetupInfo,
  runnerEnvironment, runnerEnvironments, runnerEnvironmentsMarkdown, runnerInfoProblems } from "./runner-info.mjs"

// Constructed in the formats of util-linux 2.39 lscpu (LC_ALL=C, nested fields indented), Linux /proc files and the
// runner's .setup_info. Region, Cloud, agent and image values are those printed at the start of the job log of
// run 48352859081 (pages-webkit); the CPU values are illustrative, not captured from a runner.
const LSCPU = `Architecture:                         x86_64
  CPU op-mode(s):                     32-bit, 64-bit
  Address sizes:                      48 bits physical, 48 bits virtual
CPU(s):                               4
  On-line CPU(s) list:                0-3
Vendor ID:                            AuthenticAMD
  Model name:                         AMD EPYC 7763 64-Core Processor
    CPU family:                       25
    Model:                            1
    Thread(s) per core:               2
    Core(s) per socket:               2
    Socket(s):                        1
Virtualization features:
  Hypervisor vendor:                  Microsoft
  Virtualization type:                full
NUMA:
  NUMA node(s):                       1
  NUMA node0 CPU(s):                  0-3
`
const CPUINFO = [0, 1, 2, 3].map((n) => `processor\t: ${n}
vendor_id\t: AuthenticAMD
model name\t: AMD EPYC 7763 64-Core Processor
physical id\t: 0
siblings\t: 4
cpu cores\t: 2
`).join("\n")
const MEMINFO = "MemTotal:       16366488 kB\nMemFree:         1000000 kB\nMemAvailable:   15000000 kB\nSwapTotal:       4194300 kB\n"
const OS_RELEASE = `PRETTY_NAME="Ubuntu 24.04.3 LTS"
NAME="Ubuntu"
VERSION_ID="24.04"
VERSION="24.04.3 LTS (Noble Numbat)"
VERSION_CODENAME=noble
ID=ubuntu
ID_LIKE=debian
`
const WORKER_ID = "{e56ef0a7-9d77-4273-bf59-43cfad4cf6ca}"
const SETUP_INFO = JSON.stringify([
  { group: "Runner Image Provisioner", detail: `Hosted Compute Agent\nVersion: 20261111.635\nCommit: b8a594ea514ff44cadb5342986c68b1eac6e22ed\nBuild Date: 2026-11-11T01:49:01Z\nWorker ID: ${WORKER_ID}\nRegion: eastus2\nCloud: Azure` },
  { group: "Operating System", detail: "Ubuntu\n24.04.5\nLTS" },
  { group: "Runner Image", detail: "Image: ubuntu-24.04\nVersion: 20261129.29.1\nIncluded Software: https://github.com/actions/runner-images/blob/ubuntu24/20261129.29/images/ubuntu/Ubuntu2404-Readme.md" },
])
const ENV = { RUNNER_NAME: "GitHub Actions 1000001017", RUNNER_OS: "Linux", RUNNER_ARCH: "X64", RUNNER_ENVIRONMENT: "github-hosted",
  ImageOS: "ubuntu24", ImageVersion: "20261129.29.1", GITHUB_TOKEN: "must-not-be-copied" }
const ROOT = "/home/runner/actions-runner/cached"

/** A Linux GitHub-hosted runner: this process (300) ← bash (200) ← Runner.Worker (100). */
function linuxDeps(files = {}) {
  const all = { "/proc/cpuinfo": CPUINFO, "/proc/meminfo": MEMINFO, "/etc/os-release": OS_RELEASE,
    "/sys/fs/cgroup/cpu.max": "max 100000\n", "/sys/class/dmi/id/sys_vendor": "Microsoft Corporation\n",
    "/sys/class/dmi/id/product_name": "Virtual Machine\n", "/sys/class/dmi/id/product_version": "7.0\n",
    "/sys/class/dmi/id/board_vendor": "Microsoft Corporation\n", "/sys/class/dmi/id/bios_vendor": "Microsoft Corporation\n",
    "/sys/class/dmi/id/chassis_vendor": "Microsoft Corporation\n", "/proc/300/stat": "300 (node) S 200 300 1",
    "/proc/200/stat": "200 (bash) S 100 200 1", [`${ROOT}/.setup_info`]: SETUP_INFO, ...files }
  const links = { "/proc/300/exe": "/opt/hostedtoolcache/node/26.14.0/x64/bin/node", "/proc/200/exe": "/usr/bin/bash",
    "/proc/100/exe": `${ROOT}/bin/Runner.Worker` }
  return {
    readText: (file) => { if (typeof all[file] !== "string") throw new Error(`ENOENT: no such file or directory, open '${file}'`); return all[file] },
    readLink: (file) => { if (!links[file]) throw new Error(`ENOENT: readlink '${file}'`); return links[file] },
    exists: (file) => typeof all[file] === "string",
    listDir: () => { throw new Error("ENOENT: scandir '/home/runner/runners'") },
    run: (command) => {
      if (command === "lscpu") return LSCPU
      if (command === "nproc") return "4\n"
      throw new Error(`spawnSync ${command} ENOENT`)
    },
    node: () => ({ availableParallelism: 4, cpus: 4, model: "AMD EPYC 7763 64-Core Processor", totalmemBytes: 16759283712, kernel: "6.11.0-1018-azure" }),
    pid: 300, now: () => new Date("2026-12-09T16:47:40.000Z"),
  }
}

// Every source is unavailable: no lscpu or nproc, no /proc, /etc or /sys file, no runner root and node:os throws.
const failingDeps = () => ({
  readText: (file) => { throw new Error(`EACCES: permission denied, open '${file}'`) },
  readLink: () => { throw new Error("ENOENT") }, exists: () => false, listDir: () => { throw new Error("ENOENT") },
  run: (command) => { throw new Error(`spawnSync ${command} ENOENT`) }, node: () => { throw new Error("os.cpus failed") },
  pid: 300, now: () => new Date("2026-12-09T16:47:40.000Z"),
})

test("lscpu, /proc/cpuinfo, /proc/meminfo and /etc/os-release are parsed into the recorded fields", () => {
  assert.deepEqual(parseLscpu(LSCPU), { architecture: "x86_64", cpus: 4, vendorId: "AuthenticAMD", modelName: "AMD EPYC 7763 64-Core Processor",
    threadsPerCore: 2, coresPerSocket: 2, sockets: 1, hypervisorVendor: "Microsoft", virtualizationType: "full" })
  assert.deepEqual(parseCpuinfo(CPUINFO), { processors: 4, modelName: "AMD EPYC 7763 64-Core Processor", vendorId: "AuthenticAMD",
    cpuCores: 2, siblings: 4, physicalIds: 1 })
  assert.deepEqual(parseMeminfo(MEMINFO), { totalBytes: 16759283712, availableBytes: 15360000000, swapTotalBytes: 4294963200 })
  assert.deepEqual(parseOsRelease(OS_RELEASE), { id: "ubuntu", versionId: "24.04", versionCodename: "noble", prettyName: "Ubuntu 24.04.3 LTS" })
  // An lscpu without a field leaves it null instead of guessing.
  assert.equal(parseLscpu("Architecture: x86_64\n").modelName, null)
})

test(".setup_info gives the provider and region of the job log header and does not copy the worker ID", () => {
  const parsed = parseSetupInfo(SETUP_INFO)
  assert.deepEqual(parsed, { groups: ["Runner Image Provisioner", "Operating System", "Runner Image"], provider: "Azure", region: "eastus2",
    provisioner: "Hosted Compute Agent", provisionerVersion: "20261111.635", image: "ubuntu-24.04", imageVersion: "20261129.29.1",
    operatingSystem: "Ubuntu 24.04.5 LTS" })
  assert.doesNotMatch(JSON.stringify(parsed), /e56ef0a7|b8a594ea/)
  assert.equal(parseSetupInfo(JSON.stringify([{ Group: "Runner Image Provisioner", Detail: "Region: us-west-2\r\nCloud: AWS" }])).provider, "AWS")
  assert.throws(() => parseSetupInfo("{}"), /not a JSON array/)
  // The command name of /proc/<pid>/stat may contain spaces and parentheses.
  assert.equal(parentPid("123 (a (b) c) S 45 123 1"), 45)
})

test("a Linux runner is recorded with CPU, memory, OS, runner and host values and no errors", () => {
  const info = captureRunnerInfo({ lane: "pages-webkit", env: ENV, deps: linuxDeps() })
  assert.equal(info.schemaVersion, RUNNER_INFO_SCHEMA)
  assert.equal(info.capturedAt, "2026-12-09T16:47:40.000Z")
  assert.deepEqual(info.cpu, { model: "AMD EPYC 7763 64-Core Processor", vendor: "AuthenticAMD", logicalCpus: 4, nproc: 4,
    threadsPerCore: 2, coresPerSocket: 2, sockets: 1, hypervisorVendor: "Microsoft", cgroupCpuMax: "max 100000" })
  assert.deepEqual(info.memory, { totalBytes: 16759283712, availableBytes: 15360000000 })
  assert.deepEqual(info.os, { id: "ubuntu", versionId: "24.04", prettyName: "Ubuntu 24.04.3 LTS", kernel: "6.11.0-1018-azure" })
  assert.deepEqual(info.runner, { name: "GitHub Actions 1000001017", os: "Linux", arch: "X64", environment: "github-hosted",
    imageOS: "ubuntu24", imageVersion: "20261129.29.1" })
  assert.equal(info.host.provider, "Azure")
  assert.equal(info.host.region, "eastus2")
  assert.equal(info.host.setupInfo, `${ROOT}/.setup_info`)
  assert.equal(info.host.dmi.sysVendor, "Microsoft Corporation")
  assert.deepEqual(info.errors, [])
  assert.deepEqual(runnerInfoProblems(info, "pages-webkit"), [])
  // Environment variables are read by name; the token is not copied.
  assert.doesNotMatch(JSON.stringify(info), /must-not-be-copied/)
  assert.deepEqual(JSON.parse(JSON.stringify(info)), info)
})

test("without the runner process in /proc, .setup_info is read from the newest runner version directory", () => {
  const deps = linuxDeps({ [`${ROOT}/.setup_info`]: undefined, "/home/runner/runners/2.338.2/.setup_info": SETUP_INFO })
  deps.readLink = () => { throw new Error("EACCES") }
  deps.listDir = () => ["2.337.0", "2.338.2"]
  const info = captureRunnerInfo({ lane: "ssr", env: ENV, deps })
  assert.equal(info.host.setupInfo, "/home/runner/runners/2.338.2/.setup_info")
  assert.equal(info.host.region, "eastus2")
})

test("a runner where nothing can be read is still recorded: null values and one error per item, no exception", () => {
  const info = captureRunnerInfo({ lane: "components-webkit", env: {}, deps: failingDeps() })
  assert.equal(info.cpu.model, null)
  assert.equal(info.cpu.logicalCpus, null)
  assert.equal(info.cpu.nproc, null)
  assert.equal(info.memory.totalBytes, null)
  assert.equal(info.host.provider, null)
  assert.equal(info.host.region, null)
  assert.deepEqual(info.runner, { name: null, os: null, arch: null, environment: null, imageOS: null, imageVersion: null })
  assert.deepEqual(info.errors.map((e) => e.item), ["lscpu", "/proc/cpuinfo", "nproc", "/proc/meminfo", "/etc/os-release",
    "/sys/fs/cgroup/cpu.max", "node:os", "/sys/class/dmi/id/sys_vendor", "/sys/class/dmi/id/product_name",
    "/sys/class/dmi/id/product_version", "/sys/class/dmi/id/board_vendor", "/sys/class/dmi/id/bios_vendor",
    "/sys/class/dmi/id/chassis_vendor", ".setup_info", "cpu.model"])
  assert.match(info.errors.find((e) => e.item === ".setup_info").message, /^not found: .*\/home\/runner\/actions-runner\/cached\/\.setup_info/)
  assert.deepEqual(runnerInfoProblems(info, "components-webkit"), [])
  // A .setup_info without Region and Cloud, or that is not JSON, is recorded as such.
  const partial = captureRunnerInfo({ lane: "ssr", env: ENV, deps: linuxDeps({ [`${ROOT}/.setup_info`]: "[]" }) })
  assert.deepEqual(partial.errors.map((e) => e.item), [".setup_info provider", ".setup_info region"])
  const broken = captureRunnerInfo({ lane: "ssr", env: ENV, deps: linuxDeps({ [`${ROOT}/.setup_info`]: "not json" }) })
  assert.deepEqual(broken.errors.map((e) => e.item), [".setup_info"])
  assert.equal(broken.host.provider, null)
  // An error outside the per-item guards (an override that is not a function) gives the minimal record.
  const minimal = captureRunnerInfo({ lane: "ssr", env: ENV, deps: { now: null } })
  assert.deepEqual(minimal.errors.map((e) => e.item), ["capture"])
  assert.equal(minimal.cpu, null)
  assert.deepEqual(runnerInfoProblems(minimal, "ssr"), [])
})

test("this machine's runner environment is captured without an exception and in the recorded format", () => {
  const info = captureRunnerInfo({ lane: "ssr", env: {} })
  assert.equal(info.lane, "ssr")
  assert.ok(Array.isArray(info.errors))
  assert.deepEqual(runnerInfoProblems(info, "ssr"), [])
})

test("lscpu and nproc are run with a 5 s timeout, the C locale and no standard input", () => {
  const sources = linuxDeps()
  delete sources.run
  const calls = []
  const execFile = (command, args, options) => {
    calls.push([command, args, options.encoding, options.timeout, options.stdio, options.env?.LC_ALL])
    if (command === "lscpu") return LSCPU
    if (command === "nproc") return "4\n"
    throw new Error(`spawnSync ${command} ENOENT`)
  }
  const info = captureRunnerInfo({ lane: "pages-webkit", env: ENV, deps: { ...sources, execFile } })
  assert.deepEqual(info.errors, [])
  assert.deepEqual([info.cpu.nproc, info.cpu.threadsPerCore], [4, 2])
  assert.deepEqual(calls, [["lscpu", [], "utf8", 5000, ["ignore", "pipe", "pipe"], "C"], ["nproc", [], "utf8", 5000, ["ignore", "pipe", "pipe"], "C"]])
  // A command stopped at the limit (execFileSync throws ETIMEDOUT) leaves its values null and is listed; the rest is captured.
  const timedOut = captureRunnerInfo({ lane: "pages-webkit", env: ENV, deps: { ...sources, execFile: (command) => {
    throw Object.assign(new Error(`spawnSync ${command} ETIMEDOUT`), { code: "ETIMEDOUT" })
  } } })
  assert.deepEqual(timedOut.errors, [{ item: "lscpu", message: "spawnSync lscpu ETIMEDOUT" }, { item: "nproc", message: "spawnSync nproc ETIMEDOUT" }])
  assert.deepEqual([timedOut.cpu.model, timedOut.cpu.logicalCpus, timedOut.cpu.nproc, timedOut.host.region],
    ["AMD EPYC 7763 64-Core Processor", 4, null, "eastus2"])
})

test("format problems are listed next to the values and a non-object is not recorded", () => {
  const info = captureRunnerInfo({ lane: "pages-webkit", env: ENV, deps: linuxDeps() })
  const changed = structuredClone(info)
  changed.lane = "ssr"
  changed.cpu.logicalCpus = "4"
  changed.host.region = 7
  assert.deepEqual(runnerInfoProblems(changed, "pages-webkit"), ['lane is "ssr", not pages-webkit', "cpu.logicalCpus has an invalid value",
    "host.region has an invalid value"])
  const entry = runnerEnvironment("pages-webkit", changed)
  assert.equal(entry.recorded, true)
  assert.equal(entry.logicalCpus, null)
  assert.equal(entry.region, null)
  assert.equal(entry.cpuModel, "AMD EPYC 7763 64-Core Processor")
  assert.deepEqual(runnerEnvironment("ssr", [1]).problems, ["record is not an object"])
  assert.equal(runnerEnvironment("ssr", null, "runner-info.json is missing").recorded, false)
})

test("the lane list shows which fields differ between lanes of one run and which lanes have no value", () => {
  const azure = captureRunnerInfo({ lane: "pages-webkit", env: ENV, deps: linuxDeps() })
  const awsSetup = SETUP_INFO.replace("Region: eastus2", "Region: us-west-2").replace("Cloud: Azure", "Cloud: AWS")
  const aws = captureRunnerInfo({ lane: "components-webkit", env: { ...ENV, RUNNER_NAME: "GitHub Actions 1000000987" },
    deps: { ...linuxDeps({ [`${ROOT}/.setup_info`]: awsSetup }), run: (command) => command === "nproc" ? "4\n" :
      LSCPU.replace("AMD EPYC 7763 64-Core Processor", "Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz") } })
  const environments = runnerEnvironments([runnerEnvironment("pages-webkit", azure), runnerEnvironment("components-webkit", aws),
    runnerEnvironment("ssr", null, "runner-info.json is missing")])
  assert.equal(environments.usedForVerdict, false)
  assert.deepEqual(environments.differs, ["cpuModel", "provider", "region"])
  assert.deepEqual(environments.distinct.region, ["eastus2", "us-west-2"])
  assert.deepEqual(environments.distinct.logicalCpus, [4])
  assert.deepEqual(environments.unknown.cpuModel, ["ssr"])
  const markdown = runnerEnvironmentsMarkdown(environments)
  assert.match(markdown, /\| not captured \| record problems \|\n/)
  assert.match(markdown, /\| pages-webkit \| Azure \| eastus2 \| AMD EPYC 7763 64-Core Processor \| 4 \| 4 \| 15\.6 GiB \| GitHub Actions 1000001017 \| 20261129\.29\.1 \| none \| none \|/)
  assert.match(markdown, /\| ssr \| — \| — \| — \| — \| — \| — \| — \| — \| — \| runner-info\.json is missing \|/)
  // A recorded file with errors and format problems shows both: the items not captured and the problems.
  const misfiled = runnerEnvironment("pages-chromium", { ...azure, errors: [{ item: "lscpu", message: "spawnSync lscpu ETIMEDOUT" },
    { item: ".setup_info", message: "not found" }] })
  assert.match(runnerEnvironmentsMarkdown(runnerEnvironments([misfiled])),
    /\| pages-chromium \| Azure \| eastus2 \| [^\n]* \| 20261129\.29\.1 \| lscpu, \.setup_info \| lane is "pages-webkit", not pages-chromium \|/)
  assert.match(markdown, /Fields with more than one value across lanes: cpuModel, provider, region\./)
  // Lanes with the same values differ in nothing.
  assert.deepEqual(runnerEnvironments([runnerEnvironment("pages-webkit", azure), runnerEnvironment("pages-chromium", { ...azure, lane: "pages-chromium" })]).differs, [])
})
