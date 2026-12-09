import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtemp, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { artifactDigest, verifyLocalArtifact, verifyProtectedByte, verifyRemoteProof,
  verifySiteUpdateMetadata } from "./site-ahead-artifact.mjs"
import { legacyPages, releaseCommit, repository } from "./site-ahead-gate.mjs"

const origin = "https://issei51.github.io/flow-design"
const manifest = { latest: "v0.1.0", cli: "4.23.1", versions: { "v0.1.0": {
  status: "released", release: { date: "2026-12-08" },
} } }
const fixedCatalog = { version: "v0.1.0", items: [{ name: "button" }, { name: "foundation", auxiliary: true }] }
const latestCatalog = { version: "v0.1.0", items: [{ name: "button", install: {
  command: "npx shadcn@4.23.1 add @flow-design/button",
  namespace: origin + "/r/{name}.json", url: origin + "/r/button.json", version: "v0.1.0",
} }, { name: "foundation", auxiliary: true }] }
const changelog = { source: "registry/releases/manifest.json",
  releases: [{ version: "v0.1.0", date: "2026-12-08" }] }
const metadata = (changed = {}) => verifySiteUpdateMetadata({
  manifest, fixedCatalog, latestCatalog, changelog, ...changed,
})

test("only published v0.1.0 may appear in Registry metadata", () => {
  metadata()
  assert.throws(() => metadata({ manifest: { ...manifest, latest: "v0.1.1" } }))
  assert.throws(() => metadata({ manifest: { ...manifest, versions: {
    ...manifest.versions, "v0.1.1": { status: "released" },
  } } }))
  assert.throws(() => metadata({ latestCatalog: { ...latestCatalog, items: [{
    ...latestCatalog.items[0], install: { ...latestCatalog.items[0].install, version: "v0.1.1" },
  }, latestCatalog.items[1]] } }))
  assert.throws(() => metadata({ changelog: { ...changelog,
    releases: [{ version: "v0.1.1" }, ...changelog.releases] } }))
})

test("the published baseline bytes are rechecked before deployment", async () => {
  const paths = [
    ...Array.from({ length: 114 }, (_, i) => "r/v0.1.0/file-" + i + ".json"),
    ...Array.from({ length: 114 }, (_, i) => "r/file-" + i + ".json"),
    ...Array.from({ length: 23 }, (_, i) => "preview-pages/page-" + i + ".js"),
    "preview-frame-app.js", "preview-frame-app.css", "preview-contract.js",
  ]
  const content = Buffer.from("published")
  const digest = createHash("sha256").update(content).digest("hex")
  const proof = { schema: 1, repository, releaseCommit,
    baseline: { deploymentId: legacyPages.deploymentId },
    artifactSha256: "a".repeat(64), publicBytes: paths.map((path) => ({ path, sha256: digest })) }
  const request = async (url) => ({ status: 200, url, arrayBuffer: async () => content })
  assert.equal(await verifyRemoteProof(proof, { request }), 254)
  await assert.rejects(verifyRemoteProof(proof, { request: async (url) => ({
    status: 200, url, arrayBuffer: async () => Buffer.from(url.endsWith("preview-frame-app.js") ?
      "changed" : "published"),
  }) }), /public bytes changed/)
  await assert.rejects(verifyRemoteProof({ ...proof, publicBytes: [...proof.publicBytes,
    proof.publicBytes[0]] }, { request }), /inventory/)
  await assert.rejects(verifyRemoteProof(proof, { request: async (url) => ({
    status: 302, url, arrayBuffer: async () => content,
  }) }), /HTTP status/)
})

test("fixed, latest, and the other 25 Preview resources cannot change", () => {
  for (const path of ["r/v0.1.0/button.json", "r/button.json", "preview-contract.js",
    "preview-frame-app.css", "preview-pages/reference-app.js"]) {
    verifyProtectedByte({ path, candidate: Buffer.from("same"), published: Buffer.from("same"),
      baselineId: legacyPages.deploymentId })
    assert.throws(() => verifyProtectedByte({ path, candidate: Buffer.from("new"),
      published: Buffer.from("old"), baselineId: legacyPages.deploymentId }))
  }
})

test("a verified local artifact cannot change before upload", async () => {
  const directory = await mkdtemp(join(tmpdir(), "site-only-artifact-test-"))
  try {
    await writeFile(join(directory, "index.html"), "original")
    const actual = await artifactDigest(directory)
    const proof = { schema: 1, repository, artifactSha256: actual.sha256, artifactFiles: actual.files }
    await verifyLocalArtifact(proof, directory)
    await writeFile(join(directory, "index.html"), "changed")
    await assert.rejects(verifyLocalArtifact(proof, directory), /changed after verification/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
