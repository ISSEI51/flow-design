/**
 * The execution environment of one browser lane runner: CPU model and logical CPU count, memory, operating system,
 * GitHub runner identity and, where the runner exposes them, the host provider and region. lane-start records it once,
 * before browser installation and tests, as runner-info.json in the lane evidence directory.
 *
 * It is a record for comparing lane durations between runners, not evidence of the verdict: a value that cannot be
 * read is null and the reason is listed in `errors`, capturing never throws, and the judges list the values per lane
 * without using them for pass or fail. Environment variables are read by name only; none is copied wholesale.
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, readlinkSync } from "node:fs"
import { availableParallelism, cpus, release, totalmem } from "node:os"
import { dirname, join } from "node:path"

export const RUNNER_INFO_FILE = "runner-info.json"
export const RUNNER_INFO_SCHEMA = 1
// Directories that hold a GitHub-hosted runner's root when the runner process cannot be found from /proc.
const RUNNER_ROOT_CANDIDATES = ["/home/runner/actions-runner/cached", "/home/runner/actions-runner", "/opt/actions-runner"]
const RUNNER_VERSIONS_DIR = "/home/runner/runners"
const DMI_FIELDS = { sysVendor: "sys_vendor", productName: "product_name", productVersion: "product_version",
  boardVendor: "board_vendor", biosVendor: "bios_vendor", chassisVendor: "chassis_vendor" }

const message = (error) => String(error?.message ?? error).split("\n")[0].slice(0, 300)
const integerOrNull = (value) => {
  const number = typeof value === "number" ? value : /^[0-9]+$/.test(String(value ?? "").trim()) ? Number(String(value).trim()) : NaN
  return Number.isSafeInteger(number) && number >= 0 ? number : null
}
const text = (value) => typeof value === "string" && value.trim() ? value.trim() : null

/** `lscpu` (LC_ALL=C) "Name: value" lines; util-linux 2.39 indents nested fields. Returns the fields used here. */
export function parseLscpu(output) {
  const fields = {}
  for (const line of String(output).split("\n")) {
    const match = /^\s*([^:]+?):\s*(.*?)\s*$/.exec(line)
    if (match && !(match[1] in fields)) fields[match[1]] = match[2]
  }
  return { architecture: text(fields["Architecture"]), cpus: integerOrNull(fields["CPU(s)"]), vendorId: text(fields["Vendor ID"]),
    modelName: text(fields["Model name"]), threadsPerCore: integerOrNull(fields["Thread(s) per core"]),
    coresPerSocket: integerOrNull(fields["Core(s) per socket"]), sockets: integerOrNull(fields["Socket(s)"]),
    hypervisorVendor: text(fields["Hypervisor vendor"]), virtualizationType: text(fields["Virtualization type"]) }
}

/** /proc/cpuinfo: the number of processor entries and the first entry's model, vendor, cores and siblings. */
export function parseCpuinfo(output) {
  const first = {}
  const physicalIds = new Set()
  let processors = 0
  for (const line of String(output).split("\n")) {
    const match = /^([^:]+?)\s*:\s*(.*)$/.exec(line)
    if (!match) continue
    const [, key, value] = match
    if (key === "processor") processors++
    if (key === "physical id") physicalIds.add(value.trim())
    if (!(key in first)) first[key] = value.trim()
  }
  return { processors, modelName: text(first["model name"]), vendorId: text(first["vendor_id"]),
    cpuCores: integerOrNull(first["cpu cores"]), siblings: integerOrNull(first["siblings"]), physicalIds: physicalIds.size }
}

/** /proc/meminfo kB values as bytes. */
export function parseMeminfo(output) {
  const kib = {}
  for (const line of String(output).split("\n")) {
    const match = /^(\w+):\s+([0-9]+) kB$/.exec(line.trim())
    if (match) kib[match[1]] = Number(match[2])
  }
  const bytes = (key) => Number.isSafeInteger(kib[key]) ? kib[key] * 1024 : null
  return { totalBytes: bytes("MemTotal"), availableBytes: bytes("MemAvailable"), swapTotalBytes: bytes("SwapTotal") }
}

/** /etc/os-release KEY=value lines (values may be quoted). */
export function parseOsRelease(output) {
  const values = {}
  for (const line of String(output).split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (match) values[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2")
  }
  return { id: text(values.ID), versionId: text(values.VERSION_ID), versionCodename: text(values.VERSION_CODENAME),
    prettyName: text(values.PRETTY_NAME) }
}

/**
 * The runner's .setup_info: a JSON array of { group, detail } that the runner prints at the start of the job log
 * ("Runner Image Provisioner" with Region and Cloud, "Operating System", "Runner Image"). Worker ID and Commit are
 * not copied. Throws when the text is not such an array.
 */
export function parseSetupInfo(output) {
  const entries = JSON.parse(output)
  if (!Array.isArray(entries)) throw new Error(".setup_info is not a JSON array")
  const groups = new Map()
  for (const entry of entries) {
    const group = entry?.group ?? entry?.Group
    const detail = entry?.detail ?? entry?.Detail
    if (typeof group === "string" && typeof detail === "string") groups.set(group, detail.replace(/\r\n/g, "\n").trim().split("\n"))
  }
  const keyed = (lines) => Object.fromEntries((lines ?? []).map((line) => /^([^:]+?):\s*(.*)$/.exec(line.trim()))
    .filter(Boolean).map(([, key, value]) => [key, value.trim()]))
  const provisionerLines = groups.get("Runner Image Provisioner")
  const provisioner = keyed(provisionerLines)
  const image = keyed(groups.get("Runner Image"))
  const os = groups.get("Operating System")
  return { groups: [...groups.keys()], provider: text(provisioner.Cloud), region: text(provisioner.Region),
    provisioner: text(provisionerLines?.find((line) => line.trim() && !line.includes(":"))),
    provisionerVersion: text(provisioner.Version), image: text(image.Image), imageVersion: text(image.Version),
    operatingSystem: os ? text(os.map((line) => line.trim()).filter(Boolean).join(" ")) : null }
}

/** The parent process ID from /proc/<pid>/stat (the command name in parentheses may contain spaces). */
export function parentPid(stat) {
  const fields = String(stat).slice(String(stat).lastIndexOf(")") + 2).split(" ")
  return integerOrNull(fields[1])
}

// lscpu and nproc are run by execFile (execFileSync unless a test replaces it) with a 5 s limit each.
const defaultDeps = (execFile = execFileSync) => ({
  readText: (file) => readFileSync(file, "utf8"),
  readLink: (file) => readlinkSync(file),
  exists: (file) => existsSync(file),
  listDir: (dir) => readdirSync(dir),
  run: (command, args) => execFile(command, args, { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, LC_ALL: "C" } }),
  node: () => {
    const list = cpus()
    return { availableParallelism: availableParallelism(), cpus: list.length, model: text(list[0]?.model), totalmemBytes: totalmem(),
      kernel: release() }
  },
  pid: process.pid,
  now: () => new Date(),
})

/** The runner root: the directory above bin/Runner.Worker among this process's ancestors, then fixed candidates. */
function setupInfoFile(deps) {
  const looked = []
  let pid = deps.pid
  for (let depth = 0; depth < 12 && integerOrNull(pid) && pid > 1; depth++) {
    let exe = null
    try { exe = deps.readLink(`/proc/${pid}/exe`) } catch { /* another user's process or no /proc */ }
    if (typeof exe === "string" && exe.endsWith("/bin/Runner.Worker")) {
      const file = join(dirname(dirname(exe)), ".setup_info")
      looked.push(file)
      if (deps.exists(file)) return { file, looked }
      break
    }
    try { pid = parentPid(deps.readText(`/proc/${pid}/stat`)) } catch { break }
  }
  let versions = []
  try { versions = deps.listDir(RUNNER_VERSIONS_DIR).sort().reverse().map((name) => join(RUNNER_VERSIONS_DIR, name)) } catch { /* absent */ }
  for (const dir of [...RUNNER_ROOT_CANDIDATES, ...versions]) {
    const file = join(dir, ".setup_info")
    looked.push(file)
    if (deps.exists(file)) return { file, looked }
  }
  return { file: null, looked }
}

/** The record when capturing failed as a whole: every value null, the item errors so far and one "capture" error. */
export function unavailableRunnerInfo(lane, capturedAt, error, previous = []) {
  return { schemaVersion: RUNNER_INFO_SCHEMA, lane, capturedAt, cpu: null, memory: null, os: null, runner: null, host: null,
    sources: null, errors: [...previous, { item: "capture", message: message(error) }] }
}

/**
 * Capture every item independently; an item that fails leaves its values null and adds { item, message } to errors.
 * deps replaces the sources in tests; deps.execFile replaces only execFileSync under the default run.
 */
export function captureRunnerInfo({ lane, env = process.env, deps: overrides = {} } = {}) {
  const errors = []
  let capturedAt = null
  try {
    const deps = { ...defaultDeps(overrides.execFile), ...overrides }
    capturedAt = deps.now().toISOString()
    const attempt = (item, fn) => {
      try { return fn() } catch (error) { errors.push({ item, message: message(error) }); return null }
    }
    const lscpu = attempt("lscpu", () => parseLscpu(deps.run("lscpu", [])))
    const cpuinfo = attempt("/proc/cpuinfo", () => parseCpuinfo(deps.readText("/proc/cpuinfo")))
    const nproc = attempt("nproc", () => {
      const value = integerOrNull(deps.run("nproc", []))
      if (value === null) throw new Error("nproc printed no integer")
      return value
    })
    const meminfo = attempt("/proc/meminfo", () => parseMeminfo(deps.readText("/proc/meminfo")))
    const osRelease = attempt("/etc/os-release", () => parseOsRelease(deps.readText("/etc/os-release")))
    const cgroupCpuMax = attempt("/sys/fs/cgroup/cpu.max", () => text(deps.readText("/sys/fs/cgroup/cpu.max")))
    const node = attempt("node:os", () => deps.node())
    const dmi = {}
    for (const [key, file] of Object.entries(DMI_FIELDS)) dmi[key] = attempt(`/sys/class/dmi/id/${file}`, () => text(deps.readText(`/sys/class/dmi/id/${file}`)))
    const located = attempt("runner root", () => setupInfoFile(deps))
    const setup = located?.file ? attempt(".setup_info", () => parseSetupInfo(deps.readText(located.file))) : null
    if (located && !located.file) errors.push({ item: ".setup_info", message: `not found: ${located.looked.join(", ") || "no candidate"}` })
    for (const [key, value] of [["provider", setup?.provider], ["region", setup?.region]])
      if (setup && !value) errors.push({ item: `.setup_info ${key}`, message: "the Runner Image Provisioner group has no value" })
    const model = lscpu?.modelName ?? cpuinfo?.modelName ?? node?.model ?? null
    if (!model) errors.push({ item: "cpu.model", message: "no CPU model from lscpu, /proc/cpuinfo or node:os" })
    return {
      schemaVersion: RUNNER_INFO_SCHEMA, lane, capturedAt,
      cpu: { model, vendor: lscpu?.vendorId ?? cpuinfo?.vendorId ?? null,
        logicalCpus: lscpu?.cpus ?? (cpuinfo?.processors || null) ?? node?.cpus ?? null, nproc,
        threadsPerCore: lscpu?.threadsPerCore ?? null, coresPerSocket: lscpu?.coresPerSocket ?? null, sockets: lscpu?.sockets ?? null,
        hypervisorVendor: lscpu?.hypervisorVendor ?? null, cgroupCpuMax },
      memory: { totalBytes: meminfo?.totalBytes ?? node?.totalmemBytes ?? null, availableBytes: meminfo?.availableBytes ?? null },
      os: { id: osRelease?.id ?? null, versionId: osRelease?.versionId ?? null, prettyName: osRelease?.prettyName ?? null,
        kernel: node?.kernel ?? null },
      runner: { name: text(env.RUNNER_NAME), os: text(env.RUNNER_OS), arch: text(env.RUNNER_ARCH), environment: text(env.RUNNER_ENVIRONMENT),
        imageOS: text(env.ImageOS), imageVersion: text(env.ImageVersion) },
      host: { provider: setup?.provider ?? null, region: setup?.region ?? null, setupInfo: located?.file ?? null,
        provisioner: setup?.provisioner ?? null, provisionerVersion: setup?.provisionerVersion ?? null, image: setup?.image ?? null,
        imageVersion: setup?.imageVersion ?? null, operatingSystem: setup?.operatingSystem ?? null, dmi },
      sources: { lscpu, cpuinfo, node },
      errors,
    }
  } catch (error) {
    // Only an error outside the per-item guards reaches here (for example an override that is not a function).
    return unavailableRunnerInfo(lane, capturedAt, error, errors)
  }
}

const isNullableString = (v) => v === null || typeof v === "string"
const isNullableCount = (v) => v === null || (Number.isSafeInteger(v) && v >= 0)

/** Format problems of a runner-info.json record. They are reported next to the values, never as verdict reasons. */
export function runnerInfoProblems(info, lane) {
  if (info === null || typeof info !== "object" || Array.isArray(info)) return ["record is not an object"]
  const problems = []
  if (info.schemaVersion !== RUNNER_INFO_SCHEMA) problems.push(`schemaVersion is ${JSON.stringify(info.schemaVersion ?? null)}`)
  if (info.lane !== lane) problems.push(`lane is ${JSON.stringify(info.lane ?? null)}, not ${lane}`)
  if (info.capturedAt !== null && !(typeof info.capturedAt === "string" && Number.isFinite(Date.parse(info.capturedAt))))
    problems.push("capturedAt is not a timestamp")
  if (!Array.isArray(info.errors) || info.errors.some((e) => typeof e?.item !== "string" || typeof e?.message !== "string"))
    problems.push("errors is not a list of { item, message }")
  const fields = [["cpu.model", info.cpu?.model, isNullableString], ["cpu.logicalCpus", info.cpu?.logicalCpus, isNullableCount],
    ["cpu.nproc", info.cpu?.nproc, isNullableCount], ["memory.totalBytes", info.memory?.totalBytes, isNullableCount],
    ["host.provider", info.host?.provider, isNullableString], ["host.region", info.host?.region, isNullableString],
    ["runner.name", info.runner?.name, isNullableString], ["runner.imageVersion", info.runner?.imageVersion, isNullableString]]
  for (const [name, value, valid] of fields) if (value !== undefined && !valid(value)) problems.push(`${name} has an invalid value`)
  return problems
}

/** One lane's entry for the verdicts: the compared values, or recorded false with the reason. */
export function runnerEnvironment(lane, info, readError = null) {
  const empty = { cpuModel: null, logicalCpus: null, nproc: null, memoryTotalBytes: null, provider: null, region: null,
    runnerName: null, imageVersion: null }
  if (readError) return { lane, recorded: false, ...empty, errors: [], problems: [readError] }
  const problems = runnerInfoProblems(info, lane)
  if (problems.includes("record is not an object")) return { lane, recorded: false, ...empty, errors: [], problems }
  const pick = (value, valid) => value !== undefined && valid(value) ? value : null
  return { lane, recorded: true,
    cpuModel: pick(info.cpu?.model, isNullableString), logicalCpus: pick(info.cpu?.logicalCpus, isNullableCount),
    nproc: pick(info.cpu?.nproc, isNullableCount), memoryTotalBytes: pick(info.memory?.totalBytes, isNullableCount),
    provider: pick(info.host?.provider, isNullableString), region: pick(info.host?.region, isNullableString),
    runnerName: pick(info.runner?.name, isNullableString), imageVersion: pick(info.runner?.imageVersion, isNullableString),
    errors: Array.isArray(info.errors) ? info.errors.map((e) => String(e?.item)) : [], problems }
}

export const COMPARED_FIELDS = ["cpuModel", "logicalCpus", "nproc", "memoryTotalBytes", "provider", "region", "imageVersion"]

/**
 * The lanes of one run side by side. `differs` names each field with more than one known value across the lanes;
 * `unknown` lists the lanes without a value for a field. usedForVerdict is always false.
 */
export function runnerEnvironments(entries) {
  const lanes = entries.filter(Boolean)
  const distinct = {}
  const unknown = {}
  for (const field of COMPARED_FIELDS) {
    const values = lanes.map((entry) => entry[field]).filter((value) => value !== null && value !== undefined)
    distinct[field] = [...new Set(values)].sort((a, b) => String(a).localeCompare(String(b), "en"))
    const missing = lanes.filter((entry) => entry[field] === null || entry[field] === undefined).map((entry) => entry.lane)
    if (missing.length) unknown[field] = missing
  }
  return { usedForVerdict: false, lanes, distinct, differs: COMPARED_FIELDS.filter((field) => distinct[field].length > 1), unknown }
}

/**
 * A Markdown table of runnerEnvironments() for the job summary. "not captured" lists the items of a recorded file's
 * errors (— when no file was recorded); "record problems" lists the entry's problems, for a recorded file as well.
 */
export function runnerEnvironmentsMarkdown(environments) {
  const cell = (value) => value === null || value === undefined ? "—" : String(value).replace(/\|/g, "\\|")
  const gib = (bytes) => Number.isSafeInteger(bytes) ? `${(bytes / 2 ** 30).toFixed(1)} GiB` : null
  const rows = environments.lanes.map((entry) => `| ${cell(entry.lane)} | ${cell(entry.provider)} | ${cell(entry.region)} | ` +
    `${cell(entry.cpuModel)} | ${cell(entry.logicalCpus)} | ${cell(entry.nproc)} | ${cell(gib(entry.memoryTotalBytes))} | ` +
    `${cell(entry.runnerName)} | ${cell(entry.imageVersion)} | ${cell(entry.recorded ? entry.errors.join(", ") || "none" : null)} | ` +
    `${cell(entry.problems.join("; ") || "none")} |`)
  return ["### Lane runner environments (not used for the verdict)", "",
    "| lane | provider | region | CPU model | logical CPUs | nproc | memory | runner | image | not captured | record problems |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |", ...rows, "",
    `Fields with more than one value across lanes: ${environments.differs.length ? environments.differs.join(", ") : "none"}.`, ""].join("\n")
}
