// The pinned inputs of the candidate install check (registry-install, QUALITY_INSTALL_MODE=candidate), one set recorded
// together and updated in one reviewed change (docs/quality/ci-verification.md, "Registryの導入の検品"):
// - template: the shadcn-ui/ui commit whose templates/ step 1 copies (SHADCN_TEMPLATE_DIR), and the git tree of that
//   templates/ directory (the files the job gives to the CLI);
// - responses: a copy of every https://ui.shadcn.com response that the shadcn CLI read in the recording run (the init
//   response, styles, colors and items), served to the CLI through REGISTRY_URL;
// - npmBefore: npm's `before` time (npm_config_before), so that npm resolves every version range and dist-tag
//   (`shadcn@latest` in the init response) to the versions published before it. Tarballs still come from the npm
//   registry at run time;
// - installed: the versions of the main packages that each project received in the recording run.
// The files are scripts/quality/shadcn-pin/pin.json and one <sha256>.body file per recorded response body.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readdir, readFile, rm, writeFile, mkdir } from "node:fs/promises"
import { join } from "node:path"

export const UPSTREAM = "https://ui.shadcn.com"
export const TEMPLATE_REPOSITORY = "https://github.com/shadcn-ui/ui.git"
export const PROJECTS = ["docs", "vite", "next"]
export const MAIN_PACKAGES = ["shadcn", "vite", "tailwindcss", "react", "typescript"]
// Variables that would change what the install check reads: the template (shadcn CLI), the shadcn registry (REGISTRY_URL,
// the init response and items), and npm's resolution time. The job sets them itself in candidate mode.
export const GUARDED_ENV = ["SHADCN_TEMPLATE_DIR", "SHADCN_GITHUB_URL", "REGISTRY_URL", "npm_config_before", "NPM_CONFIG_BEFORE"]

const sha = /^[0-9a-f]{40}$/
const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex")

/** The names in GUARDED_ENV that the environment sets. */
export const guardedEnv = (env) => GUARDED_ENV.filter((name) => env[name] !== undefined)

/**
 * Problems of a pin: the set must be complete and consistent. The npm before time and the template must not be later than
 * the recording of the responses (a before time after the recording would let npm resolve versions that the recorded
 * init response was never served with), and the recording must not be in the future.
 */
export function pinProblems(pin, { now = new Date() } = {}) {
  const problems = []
  if (pin?.template?.repository !== TEMPLATE_REPOSITORY || !sha.test(pin?.template?.commit ?? "")) problems.push("template must be a full commit of shadcn-ui/ui")
  if (!sha.test(pin?.template?.tree ?? "")) problems.push("template.tree must be the full SHA of the commit's templates/ tree")
  if (pin?.source !== UPSTREAM) problems.push(`source must be ${UPSTREAM}`)
  for (const name of ["recorded", "npmBefore", "templateRead"]) if (!iso.test(pin?.[name] ?? "")) problems.push(`${name} must be an ISO time in seconds (UTC)`)
  if (!problems.length) {
    if (Date.parse(pin.npmBefore) > Date.parse(pin.recorded)) problems.push(`npmBefore ${pin.npmBefore} is later than the recording ${pin.recorded}`)
    if (Date.parse(pin.templateRead) > Date.parse(pin.recorded)) problems.push(`the template commit was read at ${pin.templateRead}, after the recording ${pin.recorded}`)
    if (Date.parse(pin.recorded) > now.getTime()) problems.push(`the recording ${pin.recorded} is in the future`)
  }
  const responses = Object.entries(pin?.responses ?? {})
  if (!responses.length) problems.push("responses must not be empty")
  for (const [path, response] of responses)
    if (!path.startsWith("/") || !Number.isInteger(response?.status) || !/^[0-9a-f]{64}$/.test(response?.sha256 ?? "") ||
        (response.contentType !== null && typeof response.contentType !== "string")) problems.push(`response ${path} is invalid`)
  for (const project of PROJECTS) for (const name of MAIN_PACKAGES) {
    const version = pin?.installed?.[project]?.[name]
    if (version !== null && typeof version !== "string") problems.push(`installed.${project}.${name} must be a version or null`)
  }
  for (const project of PROJECTS) if (typeof pin?.installed?.[project]?.shadcn !== "string") problems.push(`installed.${project}.shadcn must be recorded`)
  return problems
}

/** The committer time of a commit in a local git directory, as an ISO time in seconds (UTC). */
export function committerTime(dir, commit) {
  const value = execFileSync("git", ["-C", dir, "log", "-1", "--format=%cI", commit], { encoding: "utf8" }).trim()
  const time = Date.parse(value)
  if (Number.isNaN(time)) throw new Error(`git gave no committer time for ${commit}: ${JSON.stringify(value)}`)
  return new Date(time).toISOString().replace(/\.\d{3}Z$/, "Z")
}

/**
 * The template commit must not be committed after the time the recording read the template (`templateRead`): such a commit
 * cannot be the one that the recording read. This refuses a pin edit that changes only the commit to a later one. A commit
 * earlier than the read is not detected here; templateTreeProblem refuses it when its templates/ tree differs.
 */
export function templateTimeProblem({ commit, committed, templateRead }) {
  return Date.parse(committed) > Date.parse(templateRead)
    ? `the template commit ${commit} was committed at ${committed}, after the recording read the template at ${templateRead}` : null
}

/** The git tree of the templates/ directory at a commit in a local git directory: what step 1 copies (SHADCN_TEMPLATE_DIR). */
export function templateTree(dir, commit) {
  const value = execFileSync("git", ["-C", dir, "rev-parse", "--verify", "--quiet", `${commit}:templates`], { encoding: "utf8" }).trim()
  if (!sha.test(value)) throw new Error(`git gave no templates/ tree for ${commit}: ${JSON.stringify(value)}`)
  return value
}

/**
 * The cloned templates/ tree must be the recorded one (`template.tree`). This refuses a pin edit that changes only the
 * commit, to a later or an earlier commit whose templates/ differ (PR #102 review, Minor 1). An edit that changes the commit
 * and the tree together is not detected here; the review of the pin update covers it.
 */
export function templateTreeProblem({ commit, tree, recordedTree }) {
  return tree === recordedTree ? null : `the templates/ tree of the template commit ${commit} is ${tree}, not the recorded ${recordedTree}`
}

/** Read and check the pin and its response bodies (each body's SHA-256 is its file name and is compared again). */
export async function loadPin(dir, options) {
  const pin = JSON.parse(await readFile(join(dir, "pin.json"), "utf8"))
  const problems = pinProblems(pin, options)
  if (problems.length) throw new Error(`scripts/quality/shadcn-pin/pin.json: ${problems.join("; ")}`)
  const bodies = new Map()
  for (const { sha256 } of Object.values(pin.responses)) {
    if (bodies.has(sha256)) continue
    const body = await readFile(join(dir, `${sha256}.body`))
    if (digest(body) !== sha256) throw new Error(`scripts/quality/shadcn-pin/${sha256}.body differs from its SHA-256`)
    bodies.set(sha256, body)
  }
  return { pin, bodies }
}

/** The recorded response for a request path with its query (`/init?…`, `/r/styles/…`), or null if none was recorded. */
export function recordedResponse({ pin, bodies }, path) {
  const response = pin.responses[path]
  return response ? { status: response.status, contentType: response.contentType, body: bodies.get(response.sha256) } : null
}

/** Write a recorded set (replacing the previous body files). responses: Map of path to { status, contentType, body }. */
export async function writePin(dir, { template, templateRead, recorded, npmBefore, installed, responses }) {
  await mkdir(dir, { recursive: true })
  for (const name of await readdir(dir)) if (name.endsWith(".body")) await rm(join(dir, name))
  const entries = {}
  for (const [path, { status, contentType, body }] of [...responses].sort(([a], [b]) => a.localeCompare(b))) {
    const sha256 = digest(body)
    await writeFile(join(dir, `${sha256}.body`), body)
    entries[path] = { status, contentType, sha256 }
  }
  const pin = { note: "Recorded by QUALITY_SHADCN_RECORD=1 npm run quality:install-candidate; update the whole set in one reviewed pull request " +
    "(docs/quality/ci-verification.md).", source: UPSTREAM, template, templateRead, recorded, npmBefore, installed, responses: entries }
  const problems = pinProblems(pin)
  if (problems.length) throw new Error(`recorded pin is invalid: ${problems.join("; ")}`)
  await writeFile(join(dir, "pin.json"), `${JSON.stringify(pin, null, 2)}\n`)
  return pin
}

/**
 * Compare the installed main packages with the recorded set. shadcn must match in every project: step 1's init response
 * installs shadcn@latest, so a different shadcn means that the responses or npm's resolution differ from the recording.
 * Other differences are listed (job summary) and do not fail.
 */
export function versionDifferences(recorded, installed) {
  const shadcn = []
  const other = []
  for (const project of PROJECTS) for (const name of MAIN_PACKAGES) {
    const [want, got] = [recorded?.[project]?.[name] ?? null, installed?.[project]?.[name] ?? null]
    if (want === got) continue
    const line = `${project} ${name}: recorded ${want ?? "none"}, installed ${got ?? "none"}`
    ;(name === "shadcn" ? shadcn : other).push(line)
  }
  return { shadcn, other }
}

/** A Markdown table of the main package versions of each project, with the recorded set when there is one. */
export function versionsSummary(installed, recorded = null) {
  const rows = []
  for (const project of PROJECTS) for (const name of MAIN_PACKAGES) {
    const got = installed?.[project]?.[name] ?? "none"
    const want = recorded ? recorded?.[project]?.[name] ?? "none" : null
    rows.push(`| ${project} | ${name} | ${got} |${recorded ? ` ${want} | ${want === got ? "same" : "differs"} |` : ""}`)
  }
  const head = recorded ? "| Project | Package | Installed | Recorded | |\n| --- | --- | --- | --- | --- |" : "| Project | Package | Installed |\n| --- | --- | --- |"
  return `${head}\n${rows.join("\n")}\n`
}
