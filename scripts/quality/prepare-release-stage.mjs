/** Prepare v0.1.0 in a new local worktree; never commit, tag, or publish. */
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve, join, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { validateReleaseNotes } from "../registry/release-notes.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const [stageArg, sha, notesArg] = process.argv.slice(2)
if (!stageArg || !sha || !notesArg) throw new Error("Usage: node scripts/quality/prepare-release-stage.mjs <new-temporary-worktree> <source-head-sha> <finalized-notes.json>")
const stage = resolve(stageArg)
const evidence = `${stage}.evidence`
assert.ok([resolve(tmpdir()), "/tmp", "/private/tmp"].some((directory) => stage.startsWith(`${directory}${sep}`)), "Stage must be a new temporary directory")
assert.match(sha, /^[0-9a-f]{40}$/, "Source commit must be a full SHA")
assert.equal(process.version, "v26.14.0", "Use the fixed Node LTS 26.14.0")
assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), sha, "Source HEAD differs from requested commit")
assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim(), "", "Source worktree must be clean")
try { await stat(stage); throw new Error("Stage directory already exists") } catch (error) { if (error.code !== "ENOENT") throw error }
try { await stat(evidence); throw new Error("Evidence directory already exists") } catch (error) { if (error.code !== "ENOENT") throw error }
const notes = JSON.parse(await readFile(resolve(notesArg), "utf8"))
const sourceCatalog = JSON.parse(await readFile(join(root, "registry/metadata/catalog.json"), "utf8"))
validateReleaseNotes(notes, new Set(sourceCatalog.items.map((item) => item.name)))
const publicNames = sourceCatalog.items.filter((item) => !item.auxiliary).map((item) => item.name).sort()
assert.deepEqual([...notes.affectedItems].sort(), publicNames, "Initial release notes must cover the final public catalog")

function run(label, executable, args, cwd) {
  const result = spawnSync(executable, args, { cwd, encoding: "utf8", env: process.env, maxBuffer: 32 * 1024 * 1024 })
  const log = `${result.stdout ?? ""}${result.stderr ?? ""}`
  return writeFile(join(evidence, `${label}.log`), log).then(() => {
    if (result.error || result.status !== 0) throw new Error(`${label} failed with ${result.status ?? result.error?.message}; see ${join(evidence, `${label}.log`)}`)
  })
}

await mkdir(evidence)
await run("source-archive", process.execPath, ["scripts/quality/check-source-archive.mjs"], root)
await run("worktree-add", "git", ["worktree", "add", "--detach", stage, sha], root)
await run("npm-ci", "npm", ["ci"], stage)
await run("npm-audit", "npm", ["audit"], stage)
await run("licenses", "npm", ["run", "quality:licenses"], stage)
await run("registry-verify", "npm", ["run", "registry:verify"], stage)
await run("catalog-clean", "git", ["diff", "--exit-code", "--", "registry/metadata/catalog.json"], stage)
await run("archive", process.execPath, ["scripts/registry/archive.mjs", "v0.1.0"], stage)

const manifestPath = join(stage, "registry/releases/manifest.json")
const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
assert.equal(manifest.latest, null, "Stage manifest already has a latest release")
assert.deepEqual(Object.keys(manifest.versions), ["v0.1.0"], "Stage must contain only v0.1.0")
assert.equal(manifest.versions["v0.1.0"].status, "candidate")
const installedCli = JSON.parse(await readFile(join(stage, "node_modules/shadcn/package.json"), "utf8")).version
assert.equal(installedCli, "4.23.1", "Reviewed shadcn CLI version changed")
manifest.cli = installedCli
manifest.latest = "v0.1.0"
manifest.versions["v0.1.0"].status = "released"
manifest.versions["v0.1.0"].release = notes
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

await run("quality-site", "npm", ["run", "quality:site"], stage)
await run("quality-artifact", "npm", ["run", "quality:artifact"], stage)
await run("isolated-http", process.execPath, ["scripts/quality/check-release-http.mjs", "isolated"], stage)
const rendered = spawnSync(process.execPath, ["scripts/registry/render-release-notes.mjs", "v0.1.0"], { cwd: stage, encoding: "utf8" })
if (rendered.status !== 0) throw new Error(`Release note rendering failed: ${rendered.stderr}`)
await writeFile(join(evidence, "release-notes-v0.1.0.md"), rendered.stdout)
await writeFile(join(evidence, "stage.json"), `${JSON.stringify({ sourceHead: sha, stage, manifest: manifestPath, cli: installedCli, publicItems: publicNames.length, status: "local staging only" }, null, 2)}\n`)
console.log(`Local v0.1.0 stage prepared at ${stage}; evidence ${evidence}; no commit, tag, Release, or deployment`)
