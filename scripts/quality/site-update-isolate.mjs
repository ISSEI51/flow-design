/** Compose a site-only build without importing unpublished Registry or Preview source. */
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { isAbsolute, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { buildInputPaths, localCheckout, publishedPages, releaseCommit, repository } from "./site-update-gate.mjs"

const sourceRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const requireValue = (value, reason) => { if (!value) throw new Error(reason) }

export function archiveCommands(head) {
  return [
    [head, ".", ":(exclude)registry", ":(exclude)preview"],
    [releaseCommit, "registry"],
    [publishedPages.sha, "preview"],
  ]
}

export async function isolate({ target, proof, repo = sourceRoot, git = execFileSync, tar = spawnSync }) {
  const destination = resolve(target)
  requireValue(isAbsolute(target) && destination !== repo && !destination.startsWith(`${repo}${sep}`),
    "Isolated destination must be an absolute path outside the checkout")
  requireValue(proof?.schema === 1 && proof.repository === repository && proof.releaseCommit === releaseCommit &&
    proof.publishedPages?.sha === publishedPages.sha && proof.publishedPages.previewTree === publishedPages.previewTree,
  "Site publication proof is invalid")
  const checkout = localCheckout(repo)
  requireValue(checkout.head === proof.approvedSha && checkout.lockSha256 === proof.lockSha256 &&
    JSON.stringify(checkout.packageScriptDifferences) === JSON.stringify(proof.packageScriptDifferences) &&
    JSON.stringify(checkout.buildInputs) === JSON.stringify(proof.buildInputs),
  "Source checkout differs from reviewed proof")
  await mkdir(destination, { recursive: true })
  requireValue((await readdir(destination)).length === 0, "Isolated destination is not empty")
  for (const args of archiveCommands(checkout.head)) {
    const bytes = git("git", ["archive", ...args], { cwd: repo, maxBuffer: 128 * 1024 * 1024 })
    const result = tar("tar", ["-xf", "-", "-C", destination], { input: bytes, encoding: "utf8" })
    requireValue(result.status === 0, `Git archive extraction failed: ${result.stderr ?? result.error}`)
  }
  const [isolatedLock, sourceLock, isolatedPackage, sourcePackage] = await Promise.all([
    readFile(resolve(destination, "package-lock.json")), readFile(resolve(repo, "package-lock.json")),
    readFile(resolve(destination, "package.json")), readFile(resolve(repo, "package.json")),
  ])
  assert.deepEqual(isolatedLock, sourceLock, "Isolated lockfile differs from the reviewed checkout")
  assert.deepEqual(isolatedPackage, sourcePackage, "Isolated package scripts differ from the reviewed checkout")
  requireValue(hash(isolatedLock) === proof.lockSha256, "Isolated lockfile differs from v0.1.0")
  for (const path of buildInputPaths) {
    requireValue(hash(await readFile(resolve(destination, path))) === proof.buildInputs[path],
      `Isolated build input differs from reviewed main: ${path}`)
  }
  const record = { schema: 1, approvedSha: checkout.head, releaseCommit,
    previewSha: publishedPages.sha, previewTree: publishedPages.previewTree,
    lockSha256: proof.lockSha256, packageScriptDifferences: proof.packageScriptDifferences,
    buildInputs: proof.buildInputs }
  await writeFile(`${destination}.provenance.json`, JSON.stringify(record, null, 2) + "\n", { flag: "wx" })
  return record
}

async function main() {
  const [target, proofPath] = process.argv.slice(2)
  requireValue(target && proofPath, "usage: site-update-isolate.mjs <empty-absolute-dir> <gate-proof.json>")
  const proof = JSON.parse(await readFile(proofPath, "utf8"))
  const record = await isolate({ target, proof })
  console.log(`Isolated website source: ${JSON.stringify(record)}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
