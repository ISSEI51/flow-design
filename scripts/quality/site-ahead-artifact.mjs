/** Verify a site-only artifact against the currently published bytes, then recheck before deployment. */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile, readdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { legacyPages, previewPatch, releaseCommit, releaseVersion, repository } from "./site-ahead-gate.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const origin = "https://issei51.github.io/flow-design"
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const requireValue = (value, reason) => { if (!value) throw new Error(reason) }

export function verifySiteUpdateMetadata({ manifest, fixedCatalog, latestCatalog, changelog }) {
  assert.equal(manifest.latest, releaseVersion, "Site-only latest must remain v0.1.0")
  assert.deepEqual(Object.keys(manifest.versions), [releaseVersion], "Site-only build must contain only the published version")
  assert.equal(manifest.versions[releaseVersion].status, "released")
  assert.equal(manifest.cli, "4.23.1")
  assert.equal(fixedCatalog.version, releaseVersion)
  const expected = structuredClone(fixedCatalog)
  for (const item of expected.items) {
    if (item.auxiliary) continue
    item.install = { command: `npx shadcn@${manifest.cli} add @flow-design/${item.name}`,
      namespace: `${origin}/r/{name}.json`, url: `${origin}/r/${item.name}.json`, version: releaseVersion }
  }
  assert.deepEqual(latestCatalog, expected, "Latest catalog install URLs differ from the fixed version")
  assert.deepEqual(changelog, { source: "registry/releases/manifest.json",
    releases: [{ version: releaseVersion, ...manifest.versions[releaseVersion].release }] },
  "Latest Changelog differs from the published release")
}

async function filesUnder(dir, prefix = "") {
  const names = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    requireValue(!entry.isSymbolicLink(), `Symlink in site artifact: ${entry.name}`)
    const name = `${prefix}${entry.name}`
    if (entry.isDirectory()) names.push(...await filesUnder(join(dir, entry.name), `${name}/`))
    else if (entry.isFile()) names.push(name)
  }
  return names.sort()
}

export async function artifactDigest(dist) {
  const digest = createHash("sha256")
  const names = await filesUnder(dist)
  for (const name of names) {
    digest.update(name); digest.update("\0")
    digest.update(await readFile(join(dist, name))); digest.update("\0")
  }
  return { sha256: digest.digest("hex"), files: names.length }
}

async function publicBytes(path, request) {
  const url = `${origin}/${path}`
  const response = await request(url, { redirect: "error" })
  requireValue(response.status === 200 && response.url === url, `${path}: public HTTP status or redirect changed`)
  return Buffer.from(await response.arrayBuffer())
}

async function mapLimited(paths, mapper, limit = 8) {
  let index = 0
  const output = new Array(paths.length)
  await Promise.all(Array.from({ length: Math.min(limit, paths.length) }, async () => {
    while (index < paths.length) {
      const at = index++
      output[at] = await mapper(paths[at])
    }
  }))
  return output
}

export function verifyProtectedByte({ path, candidate, published, baselineId }) {
  if (path === "preview-frame-app.js") {
    requireValue(sha256(candidate) === previewPatch.patchedFrameSha256 &&
      sha256(published) === (baselineId === legacyPages.deploymentId ?
        previewPatch.publishedFrameSha256 : previewPatch.patchedFrameSha256),
    "Only the approved Preview frame change is permitted")
  } else {
    assert.deepEqual(candidate, published, `${path}: isolated output differs from published HTTPS`)
  }
}

export async function verifyRemoteProof(proof, { request = fetch } = {}) {
  requireValue(proof?.schema === 1 && proof.repository === repository && proof.releaseCommit === releaseCommit &&
    Number.isSafeInteger(proof.baseline?.deploymentId) &&
    /^[a-f0-9]{64}$/.test(proof.artifactSha256 ?? ""), "Site artifact proof is incomplete")
  const records = proof.publicBytes
  requireValue(Array.isArray(records) && records.length === 254 &&
    new Set(records.map((item) => item.path)).size === records.length,
  "Published byte inventory must contain 114 fixed, 114 latest, and 26 Preview files")
  const fixed = records.filter((item) => /^r\/v0\.1\.0\/[a-z0-9.-]+\.(?:json|tgz)$/.test(item.path))
  const latest = records.filter((item) => /^r\/[a-z0-9.-]+\.json$/.test(item.path))
  const preview = records.filter((item) => /^(?:preview-frame-app\.(?:js|css)|preview-contract\.js|preview-pages\/[a-z0-9-]+\.js)$/.test(item.path))
  requireValue(fixed.length === 114 && latest.length === 114 && preview.length === 26 &&
    records.every((item) => /^[a-f0-9]{64}$/.test(item.sha256 ?? "")),
  "Published byte inventory has an invalid path or digest")
  await mapLimited(records, async (item) => {
    const bytes = await publicBytes(item.path, request)
    requireValue(sha256(bytes) === item.sha256, `${item.path}: public bytes changed after the isolated build`)
  })
  return records.length
}

export async function verifyLocalArtifact(proof, dist) {
  requireValue(proof?.schema === 1 && proof.repository === repository &&
    /^[a-f0-9]{64}$/.test(proof.artifactSha256 ?? "") &&
    Number.isSafeInteger(proof.artifactFiles), "Candidate artifact proof is incomplete")
  const actual = await artifactDigest(dist)
  requireValue(actual.sha256 === proof.artifactSha256 && actual.files === proof.artifactFiles,
    "Candidate artifact changed after verification")
  return actual
}

export async function verifySiteUpdateArtifact({ sourceRoot = root, proof, request = fetch }) {
  requireValue(proof?.schema === 1 && proof.repository === repository && proof.releaseCommit === releaseCommit &&
    proof.previewSourceSha === legacyPages.sha && proof.patchCommit === previewPatch.commit &&
    proof.patchFileSha256 === previewPatch.patchedSha256 &&
    Number.isSafeInteger(proof.baseline?.deploymentId),
  "Gate proof differs from the isolated artifact")
  const dist = join(sourceRoot, "site/dist")
  const manifest = JSON.parse(await readFile(join(sourceRoot, "registry/releases/manifest.json"), "utf8"))
  const record = manifest.versions?.[releaseVersion]
  requireValue(manifest.latest === releaseVersion && Object.keys(manifest.versions ?? {}).length === 1 &&
    record?.status === "released", "Isolated manifest includes an unpublished version")
  const archive = join(sourceRoot, "registry/releases", releaseVersion)
  const fixed = join(dist, "r", releaseVersion)
  const fixedNames = (await readdir(fixed)).sort()
  const sourceNames = (await readdir(archive)).sort()
  requireValue(fixedNames.length === 114 && JSON.stringify(fixedNames) === JSON.stringify(sourceNames),
    "Fixed v0.1.0 file set differs from the official archive")
  requireValue(Object.keys(record.files ?? {}).length === 113 && Object.keys(record.packages ?? {}).length === 1 &&
    JSON.stringify(fixedNames.filter((name) => name.endsWith(".json"))) === JSON.stringify(Object.keys(record.files).sort()) &&
    JSON.stringify(fixedNames.filter((name) => name.endsWith(".tgz"))) === JSON.stringify(Object.keys(record.packages).sort()),
  "Fixed archive inventory differs from the manifest")
  const latestNames = (await readdir(join(dist, "r"), { withFileTypes: true }))
    .filter((entry) => entry.isFile()).map((entry) => entry.name).sort()
  requireValue(latestNames.length === 114 && JSON.stringify(latestNames) ===
    JSON.stringify([...fixedNames.filter((name) => name.endsWith(".json") && name !== "catalog.json"), "catalog.json", "changelog.json"].sort()),
  "Latest Registry alias inventory differs")
  for (const name of fixedNames) {
    const source = await readFile(join(archive, name))
    assert.deepEqual(await readFile(join(fixed, name)), source, `Fixed ${name} differs from the official archive`)
    if (name.endsWith(".json")) assert.equal(sha256(source), record.files[name], `${name}: manifest hash differs`)
    else assert.equal(sha256(source), record.packages[name].sha256, `${name}: package hash differs`)
    if (name !== "catalog.json" && name.endsWith(".json")) {
      assert.deepEqual(await readFile(join(dist, "r", name)), source, `${name}: latest alias differs`)
    }
  }
  const parse = async (path) => JSON.parse(await readFile(path, "utf8"))
  verifySiteUpdateMetadata({ manifest, fixedCatalog: await parse(join(fixed, "catalog.json")),
    latestCatalog: await parse(join(dist, "r/catalog.json")), changelog: await parse(join(dist, "r/changelog.json")) })
  const previewPages = (await readdir(join(dist, "preview-pages"))).sort()
  requireValue(previewPages.length === 23 && previewPages.includes("reference-app.js") &&
    previewPages.every((name) => /^[a-z0-9-]+\.js$/.test(name)), "Preview Page inventory changed")
  const previewPaths = ["preview-contract.js", "preview-frame-app.js", "preview-frame-app.css",
    ...previewPages.map((name) => `preview-pages/${name}`)]
  const fixedPaths = fixedNames.map((name) => `r/${releaseVersion}/${name}`)
  const latestPaths = latestNames.map((name) => `r/${name}`)
  const paths = [...fixedPaths, ...latestPaths, ...previewPaths].sort()
  const names = await filesUnder(dist)
  requireValue(!names.some((name) => name.startsWith("r/v0.1.1/") || name.startsWith("r/candidate/")),
    "Unpublished Registry path was generated")
  for (const name of names) {
    const bytes = await readFile(join(dist, name))
    requireValue(!bytes.includes("v0.1.1"), `${name}: unpublished version is advertised`)
  }
  for (const locale of ["ja", "en"]) {
    const html = await readFile(join(dist, locale, "changelog/index.html"), "utf8")
    requireValue(html.includes(releaseVersion) && !html.includes("v0.1.1"), `${locale} Changelog differs from v0.1.0`)
  }
  const publicRecords = await mapLimited(paths, async (path) => {
    const local = await readFile(join(dist, path))
    const remote = await publicBytes(path, request)
    verifyProtectedByte({ path, candidate: local, published: remote,
      baselineId: proof.baseline.deploymentId })
    return { path, sha256: sha256(remote), candidateSha256: sha256(local) }
  })
  const provenance = { schema: 1, repository, runId: proof.runId, attempt: proof.attempt,
    approvedSha: proof.approvedSha, releaseCommit,
    previewSourceSha: legacyPages.sha, previewTree: legacyPages.previewTree,
    patchCommit: previewPatch.commit, patchFileSha256: previewPatch.patchedSha256,
    patchedFrameSha256: previewPatch.patchedFrameSha256,
    protectedAssets: publicRecords.map(({ path, candidateSha256 }) => ({ path, sha256: candidateSha256 })) }
  await writeFile(join(dist, "site-ahead-provenance.json"), JSON.stringify(provenance, null, 2) + "\n", { flag: "wx" })
  const artifact = await artifactDigest(dist)
  return { ...proof, artifactSha256: artifact.sha256, artifactFiles: artifact.files, publicBytes: publicRecords }
}

async function main() {
  const [mode, file] = process.argv.slice(2)
  requireValue(["verify", "recheck", "local-recheck"].includes(mode) && file,
    "usage: site-ahead-artifact.mjs <verify|recheck|local-recheck> <proof.json>")
  const proof = JSON.parse(await readFile(file, "utf8"))
  if (mode === "verify") {
    const result = await verifySiteUpdateArtifact({ proof })
    await writeFile(file, JSON.stringify(result, null, 2) + "\n")
    console.log(`Site-only artifact passed: ${result.artifactFiles} files, sha256 ${result.artifactSha256}, ${result.publicBytes.length} published byte comparisons`)
  } else if (mode === "recheck") {
    const count = await verifyRemoteProof(proof)
    console.log(`Published bytes unchanged before deployment: ${count} files`)
  } else {
    const actual = await verifyLocalArtifact(proof, join(root, "site/dist"))
    console.log(`Candidate artifact unchanged after browser checks: ${actual.files} files, sha256 ${actual.sha256}`)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
