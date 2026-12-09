/** Provisional Ubuntu evidence only. This script never authorizes main publication. */
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { verifyLocalArtifact, verifyRemoteProof } from "./site-ahead-artifact.mjs"
import { legacyPages, localCheckout, previewPatch, releaseCommit, releaseId,
  releaseVersion, repository } from "./site-ahead-gate.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const sourceCandidateSha = "2f536e5b645ac76f814753810d87c57ed23b67a8"
const expectedMainSha = "a98e5dabe458a3e9b1834e27940b1623ac60222a"
const probeRef = "refs/heads/ISSEI51/site-ahead-ubuntu-probe"
const probeFiles = [".github/workflows/site-ahead-ubuntu-probe.yml",
  "scripts/quality/site-ahead-ubuntu-probe.mjs"]
const sha = /^[a-f0-9]{40}$/
const digest = /^[a-f0-9]{64}$/
const requireValue = (value, reason) => { if (!value) throw new Error(reason) }
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()

async function githubJson(path) {
  requireValue(process.env.GITHUB_TOKEN, "GITHUB_TOKEN is required")
  const response = await fetch(`https://api.github.com/repos/${repository}${path}`, {
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
  })
  requireValue(response.ok, `GitHub API ${path}: HTTP ${response.status}`)
  return response.json()
}

async function publicJson(path) {
  const url = `https://issei51.github.io/flow-design/${path}`
  const response = await fetch(url, { redirect: "error" })
  requireValue(response.status === 200 && response.url === url, `Public ${path}: HTTP ${response.status}`)
  return response.json()
}

export async function probeIdentity(env = process.env) {
  const checkout = localCheckout()
  requireValue(env.GITHUB_ACTIONS === "true" && env.GITHUB_EVENT_NAME === "push" &&
    env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === probeRef &&
    sha.test(env.GITHUB_SHA ?? "") && env.GITHUB_SHA === checkout.head &&
    Number.isSafeInteger(Number(env.GITHUB_RUN_ID)) && Number(env.GITHUB_RUN_ID) > 0 &&
    Number.isSafeInteger(Number(env.GITHUB_RUN_ATTEMPT)) && Number(env.GITHUB_RUN_ATTEMPT) > 0,
  "Probe must run from the dedicated push ref and exact checkout")
  requireValue(git("merge-base", sourceCandidateSha, "HEAD") === sourceCandidateSha &&
    git("rev-list", "--count", `${sourceCandidateSha}..HEAD`) === "1" &&
    JSON.stringify(git("diff", "--name-only", sourceCandidateSha, "HEAD").split("\n").sort()) ===
      JSON.stringify([...probeFiles].sort()),
  "Probe branch must differ from the fixed candidate only by its temporary workflow and script")
  return checkout
}

async function currentPublicState() {
  const [main, latest, release, tag, catalog, changelog] = await Promise.all([
    githubJson("/git/ref/heads/main"), githubJson("/releases/latest"),
    githubJson(`/releases/tags/${releaseVersion}`), githubJson(`/git/ref/tags/${releaseVersion}`),
    publicJson("r/catalog.json"), publicJson("r/changelog.json"),
  ])
  requireValue(main?.object?.sha === expectedMainSha && main.ref === "refs/heads/main",
    "Main changed; a fresh provisional plan is required")
  requireValue(latest?.id === releaseId && latest.tag_name === releaseVersion &&
    release?.id === releaseId && release.tag_name === releaseVersion &&
    release.target_commitish === releaseCommit && release.draft === false &&
    release.prerelease === false && Boolean(release.published_at) &&
    tag?.object?.type === "commit" && tag.object.sha === releaseCommit,
  "Official v0.1.0 release changed")
  requireValue(catalog?.version === releaseVersion && changelog?.releases?.length === 1 &&
    changelog.releases[0].version === releaseVersion, "Public Registry latest changed")
  return { mainSha: expectedMainSha, releaseId,
    expectedPublishedFrameSha256: previewPatch.publishedFrameSha256 }
}

async function prepare(file) {
  const checkout = await probeIdentity()
  const publicState = await currentPublicState()
  const proof = { schema: 1, repository, provisional: true, formalMainApproval: false,
    sourceCandidateSha, probeSha: checkout.head, approvedSha: checkout.head,
    runId: Number(process.env.GITHUB_RUN_ID), attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    releaseVersion, releaseCommit, releaseId, publicState,
    baseline: { deploymentId: legacyPages.deploymentId, sha: legacyPages.sha,
      runId: legacyPages.runId, attempt: legacyPages.attempt,
      workflow: ".github/workflows/pages-site-update.yml", provenanceSha256: null },
    previewSourceSha: legacyPages.sha, previewTree: legacyPages.previewTree,
    patchCommit: previewPatch.commit, patchFileSha256: previewPatch.patchedSha256,
    lockSha256: checkout.lockSha256, packageScriptDifferences: checkout.packageScriptDifferences,
    buildInputs: checkout.buildInputs }
  await writeFile(file, JSON.stringify(proof, null, 2) + "\n", { flag: "wx" })
  console.log(`Provisional probe prepared for ${proof.probeSha}; formal main approval: false`)
}

async function audit(proofPath, dist, summaryPath) {
  const checkout = await probeIdentity()
  const proof = JSON.parse(await readFile(proofPath, "utf8"))
  requireValue(proof.provisional === true && proof.formalMainApproval === false &&
    proof.sourceCandidateSha === sourceCandidateSha && proof.probeSha === checkout.head &&
    proof.approvedSha === checkout.head && proof.runId === Number(process.env.GITHUB_RUN_ID) &&
    proof.attempt === Number(process.env.GITHUB_RUN_ATTEMPT) &&
    digest.test(proof.artifactSha256 ?? "") && proof.artifactFiles === 1362,
  "Provisional proof identity or candidate digest differs")
  assert.deepEqual(await currentPublicState(), proof.publicState, "Public baseline changed during probe")
  await verifyRemoteProof(proof)
  await verifyLocalArtifact(proof, dist)
  const fixed = proof.publicBytes.filter((item) => item.path.startsWith("r/v0.1.0/"))
  const latest = proof.publicBytes.filter((item) => /^r\/[^/]+$/.test(item.path))
  const preview = proof.publicBytes.filter((item) => !item.path.startsWith("r/"))
  requireValue(fixed.length === 114 && latest.length === 114 && preview.length === 26 &&
    [...fixed, ...latest].every((item) => item.sha256 === item.candidateSha256) &&
    preview.filter((item) => item.sha256 !== item.candidateSha256).length === 1 &&
    preview.find((item) => item.path === "preview-frame-app.js")?.sha256 ===
      previewPatch.publishedFrameSha256 &&
    preview.find((item) => item.path === "preview-frame-app.js")?.candidateSha256 ===
      previewPatch.patchedFrameSha256,
  "Protected HTTPS assets differ from the approved single-frame candidate")
  const summary = { schema: 1, kind: "provisional-ubuntu-probe", formalMainApproval: false,
    sourceCandidateSha, probeSha: checkout.head, runId: proof.runId, attempt: proof.attempt,
    mainShaAtProbe: expectedMainSha, baseline: proof.baseline,
    artifactSha256: proof.artifactSha256, artifactFiles: proof.artifactFiles,
    fixedMatches: fixed.length, latestMatches: latest.length, unchangedPreviewMatches: 25,
    changedPreviewPath: "preview-frame-app.js",
    changedPreviewSha256: previewPatch.patchedFrameSha256 }
  await writeFile(summaryPath, JSON.stringify(summary, null, 2) + "\n", { flag: "wx" })
  console.log(`Provisional probe audited: ${summary.artifactFiles} files; formal main approval: false`)
}

const [mode, ...args] = process.argv.slice(2)
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (mode === "prepare" && args.length === 1) await prepare(args[0])
  else if (mode === "audit" && args.length === 3) await audit(...args)
  else throw new Error("usage: site-ahead-ubuntu-probe.mjs prepare <proof> | audit <proof> <dist> <summary>")
}
