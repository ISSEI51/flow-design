import assert from "node:assert/strict"
import { test } from "node:test"
import { previousReleases, releaseCommit, releaseId, verifySiteUpdate } from "./site-update-gate.mjs"

const sha = "a".repeat(40)
const nextCommit = "c".repeat(40)
const repository = "ISSEI51/flow-design"
const env = { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: repository,
  GITHUB_REF: "refs/heads/main", GITHUB_SHA: sha, APPROVED_SHA: sha }
const manifest = JSON.stringify({ latest: "v0.1.0", cli: "4.23.1",
  versions: { "v0.1.0": { status: "released" } } })
const nextManifest = JSON.stringify({ latest: "v0.1.1", cli: "4.23.1",
  versions: { "v0.1.0": { status: "released" }, "v0.1.1": { status: "released" } } })
const run = { id: 19, run_number: 43, run_attempt: 2, head_sha: sha, head_branch: "main", event: "push",
  repository: { full_name: repository }, head_repository: { full_name: repository } }
const jobs = ["plan", "static", "site-browser"].map((name, index) => ({ id: 200 + index,
  run_id: 19, run_attempt: 2, head_sha: sha, name, status: "completed", conclusion: "success" }))
const runsPath = `/actions/workflows/quality.yml/runs?head_sha=${sha}&event=push&branch=main&per_page=100`
const jobsPath = "/actions/runs/19/attempts/2/jobs?per_page=100"
const responses = {
  "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha } },
  "/releases/tags/v0.1.0": { id: releaseId, tag_name: "v0.1.0", draft: false, prerelease: false,
    published_at: "2026-12-08T02:18:27Z" },
  "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "tag", sha: "b".repeat(40) } },
  [`/git/tags/${"b".repeat(40)}`]: { object: { type: "commit", sha: releaseCommit } },
  [runsPath]: { total_count: 1, workflow_runs: [run] },
  "/actions/runs/19": run,
  [jobsPath]: { total_count: 3, jobs },
}
const verify = (changed = {}, api = {}) => verifySiteUpdate({
  env: { ...env, ...changed.env }, head: changed.head ?? sha,
  tagCommit: changed.tagCommit ?? releaseCommit,
  registryUnchanged: changed.registryUnchanged ?? true,
  lockUnchanged: changed.lockUnchanged ?? true,
  initialTagCommit: changed.initialTagCommit ?? releaseCommit,
  historicalUnchanged: changed.historicalUnchanged ?? true,
  previous: changed.previous,
  manifest: changed.manifest ?? manifest,
  taggedManifest: changed.taggedManifest ?? manifest,
  get: async (path) => ({ ...responses, ...api })[path],
})

// The other tests take these values from the gate itself, so a wrong ID or commit is found only here.
test("the published v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, v0.2.1, v0.2.2, v0.2.3, and v0.2.4 Releases have fixed IDs and commits", () => {
  assert.deepEqual(previousReleases, {
    "v0.1.1": { id: 481067558, commit: "71450a721da79e70b43154c321a6428b0f9d9eb3" },
    "v0.1.2": { id: 493772690, commit: "825ce4427ea4ca5b928672f6bac0c7926ec516eb" },
    "v0.1.3": { id: 495598602, commit: "bdb3cdbd0049eb18463ef3a3ea85ffc29494975a" },
    "v0.1.4": { id: 496863675, commit: "e2f1ac2a8444e05842c8246bd1fed2e4ad3757f3" },
    "v0.1.5": { id: 497349740, commit: "d4b2204baf16601c15bd75fda65285a0206ec140" },
    "v0.2.0": { id: 497651489, commit: "388323b954509d230d79d00c21ff98424a1aade8" },
    "v0.2.1": { id: 499008217, commit: "e869385301ab3a981854129a12750012508796ea" },
    "v0.2.2": { id: 499376380, commit: "a00016e7ad8b8203fe9c4e08926bf2d0dc673e2b" },
    "v0.2.3": { id: 500134355, commit: "f588d5799dc94bd5ada2548277c581f35a59d764" },
    "v0.2.4": { id: 502255233, commit: "d2713604f67127946b650a4b70f4839995e3806e" },
  })
})

test("site update accepts a newer main commit while the release tag stays fixed", async () => {
  assert.deepEqual(await verify(), { approved: sha, releaseCommit, releaseId, qualityRunId: 19, qualityAttempt: 2 })
  assert.deepEqual(await verify({}, {
    [jobsPath]: { total_count: 4, jobs: [...jobs, { id: 203, run_id: 19, head_sha: sha,
      name: "registry-install", status: "in_progress", conclusion: null }] },
  }), { approved: sha, releaseCommit, releaseId, qualityRunId: 19, qualityAttempt: 2 })
})

test("v0.1.1 accepts only the published canonical tag and identical Registry source", async () => {
  const published = { id: 500, tag_name: "v0.1.1", draft: false, prerelease: false,
    published_at: "2026-12-09T00:00:00Z" }
  const api = { "/releases/tags/v0.1.1": published,
    "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha: nextCommit } } }
  const changed = { manifest: nextManifest, taggedManifest: nextManifest, tagCommit: nextCommit }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 500, qualityRunId: 19, qualityAttempt: 2 })
  for (const invalid of [
    { historicalUnchanged: false }, { registryUnchanged: false }, { lockUnchanged: false },
    { taggedManifest: `${nextManifest}\n` }, { tagCommit: "short" },
    { initialTagCommit: nextCommit },
  ]) await assert.rejects(verify({ ...changed, ...invalid }, api))
  for (const invalidApi of [
    { "/releases/tags/v0.1.1": undefined },
    { "/releases/tags/v0.1.1": { ...published, draft: true } },
    { "/releases/tags/v0.1.1": { ...published, published_at: null } },
    { "/releases/tags/v0.1.1": { ...published, id: 0 } },
    { "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha } } },
  ]) await assert.rejects(verify(changed, { ...api, ...invalidApi }))
})

test("v0.1.2 accepts only the published tag, identical Registry source, and unchanged v0.1.0 and v0.1.1", async () => {
  const versions = Object.fromEntries(["v0.1.0", "v0.1.1", "v0.1.2"].map((name) => [name, { status: "released" }]))
  const selected = JSON.stringify({ latest: "v0.1.2", cli: "4.23.1", versions })
  const published = { id: 600, tag_name: "v0.1.2", draft: false, prerelease: false, published_at: "2026-12-23T00:00:00Z" }
  const previous = { id: previousReleases["v0.1.1"].id, tag_name: "v0.1.1", draft: false, prerelease: false, published_at: "2026-12-14T03:29:06Z" }
  const api = { "/releases/tags/v0.1.2": published, "/releases/tags/v0.1.1": previous,
    "/git/ref/tags/v0.1.2": { ref: "refs/tags/v0.1.2", object: { type: "commit", sha: nextCommit } },
    "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha: previousReleases["v0.1.1"].commit } } }
  const changed = { manifest: selected, taggedManifest: selected, tagCommit: nextCommit,
    previous: { "v0.1.1": { tagCommit: previousReleases["v0.1.1"].commit, unchanged: true } } }
  const previousChanged = (change) => ({ previous: { "v0.1.1": { ...changed.previous["v0.1.1"], ...change } } })
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 600, qualityRunId: 19, qualityAttempt: 2 })
  for (const [invalid, reason] of [
    [{ historicalUnchanged: false }, /Published v0\.1\.0 archive or release record changed/],
    [{ initialTagCommit: nextCommit }, /Local v0\.1\.0 tag/],
    [previousChanged({ unchanged: false }), /Published v0\.1\.1 archive or release record changed/],
    [previousChanged({ unchanged: undefined }), /Published v0\.1\.1 archive or release record changed/],
    [previousChanged({ tagCommit: nextCommit }), /Local v0\.1\.1 tag/],
    [{ previous: {} }, /Local v0\.1\.1 tag/],
    [{ registryUnchanged: false }, /Registry differs from published v0\.1\.2/],
    [{ lockUnchanged: false }, /package-lock\.json differs from published v0\.1\.2/],
    [{ taggedManifest: `${selected}\n` }, /Release manifest differs from published v0\.1\.2/],
    [{ tagCommit: "short" }, /Local v0\.1\.2 tag/],
  ]) await assert.rejects(verify({ ...changed, ...invalid }, api), reason)
  for (const versionsChanged of [
    { ...versions, "v0.1.1": undefined }, { ...versions, "v0.1.1": { status: "candidate" } },
    { ...versions, "v0.1.2": { status: "candidate" } }, { ...versions, "v0.1.3": { status: "released" } },
  ]) {
    const invalid = JSON.stringify({ latest: "v0.1.2", cli: "4.23.1", versions: versionsChanged })
    await assert.rejects(verify({ ...changed, manifest: invalid, taggedManifest: invalid }, api), /requires the published/)
  }
  const unsupported = JSON.stringify({ latest: "v0.2.6", cli: "4.23.1", versions: { ...versions, ...Object.fromEntries(["v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4", "v0.2.5", "v0.2.6"].map((name) => [name, { status: "released" }])) } })
  await assert.rejects(verify({ ...changed, manifest: unsupported, taggedManifest: unsupported }, api), /requires the published/)
  for (const [invalidApi, reason] of [
    [{ "/releases/tags/v0.1.2": { ...published, draft: true } }, /Published v0\.1\.2 GitHub Release/],
    [{ "/releases/tags/v0.1.2": { ...published, id: 0 } }, /Published v0\.1\.2 GitHub Release/],
    [{ "/releases/tags/v0.1.1": { ...previous, id: 1 } }, /Published v0\.1\.1 GitHub Release/],
    [{ "/releases/tags/v0.1.1": { ...previous, draft: true } }, /Published v0\.1\.1 GitHub Release/],
    [{ "/git/ref/tags/v0.1.2": { ref: "refs/tags/v0.1.2", object: { type: "commit", sha } } }, /Remote v0\.1\.2 tag moved/],
    [{ "/git/ref/tags/v0.1.1": { ref: "refs/tags/v0.1.1", object: { type: "commit", sha } } }, /Remote v0\.1\.1 tag moved/],
    [{ "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha } } }, /Remote v0\.1\.0 tag moved/],
  ]) await assert.rejects(verify(changed, { ...api, ...invalidApi }), reason)
})

test("v0.1.3 accepts only the published tag, identical Registry source, and unchanged v0.1.0, v0.1.1, and v0.1.2", async () => {
  const names = ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3"]
  const versions = Object.fromEntries(names.map((name) => [name, { status: "released" }]))
  const selection = (latest, record) => { const text = JSON.stringify({ latest, cli: "4.23.1", versions: record }); return { manifest: text, taggedManifest: text } }
  const release = (tag, id) => ({ id, tag_name: tag, draft: false, prerelease: false, published_at: "2026-12-23T00:10:34Z" })
  const tag = (name, commit) => ({ ref: `refs/tags/${name}`, object: { type: "commit", sha: commit } })
  const api = { "/releases/tags/v0.1.3": release("v0.1.3", 700), "/git/ref/tags/v0.1.3": tag("v0.1.3", nextCommit) }
  const previous = {}
  for (const name of ["v0.1.1", "v0.1.2"]) {
    const { id, commit } = previousReleases[name]
    api[`/releases/tags/${name}`] = release(name, id)
    api[`/git/ref/tags/${name}`] = tag(name, commit)
    previous[name] = { tagCommit: commit, unchanged: true }
  }
  const changed = { ...selection("v0.1.3", versions), tagCommit: nextCommit, previous }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 700, qualityRunId: 19, qualityAttempt: 2 })
  const rejects = (changes, apiChanges, reason) => assert.rejects(verify({ ...changed, ...changes }, { ...api, ...apiChanges }), reason)
  await rejects({ historicalUnchanged: false }, {}, /Published v0\.1\.0 archive or release record changed/)
  await rejects({ registryUnchanged: false }, {}, /Registry differs from published v0\.1\.3/)
  await rejects({ lockUnchanged: false }, {}, /package-lock\.json differs from published v0\.1\.3/)
  await rejects({ taggedManifest: `${changed.manifest}\n` }, {}, /Release manifest differs from published v0\.1\.3/)
  await rejects({ tagCommit: "short" }, {}, /Local v0\.1\.3 tag/)
  await rejects({}, { "/git/ref/tags/v0.1.3": tag("v0.1.3", sha) }, /Remote v0\.1\.3 tag moved/)
  await rejects({}, { "/releases/tags/v0.1.3": { ...release("v0.1.3", 700), draft: true } }, /Published v0\.1\.3 GitHub Release/)
  // Each earlier version is checked on its own: a change of one is rejected while the other is unchanged.
  for (const name of ["v0.1.1", "v0.1.2"]) {
    const escaped = name.replaceAll(".", "\\.")
    const { id, commit } = previousReleases[name]
    for (const change of [{ unchanged: false }, { unchanged: undefined }]) {
      await rejects({ previous: { ...previous, [name]: { ...previous[name], ...change } } }, {}, new RegExp(`Published ${escaped} archive or release record changed`))
    }
    await rejects({ previous: { ...previous, [name]: { tagCommit: nextCommit, unchanged: true } } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({ previous: { ...previous, [name]: undefined } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({}, { [`/git/ref/tags/${name}`]: tag(name, sha) }, new RegExp(`Remote ${escaped} tag moved`))
    for (const change of [{ id: id + 1 }, { draft: true }, { prerelease: true }, { published_at: null }]) {
      await rejects({}, { [`/releases/tags/${name}`]: { ...release(name, id), ...change } }, new RegExp(`Published ${escaped} GitHub Release`))
    }
    await rejects(selection("v0.1.3", { ...versions, [name]: undefined }), {}, /requires the published/)
    await rejects(selection("v0.1.3", { ...versions, [name]: { status: "candidate" } }), {}, /requires the published/)
    assert.match(commit, /^[0-9a-f]{40}$/)
  }
  await rejects(selection("v0.1.3", { ...versions, "v0.1.3": { status: "candidate" } }), {}, /requires the published/)
  await rejects(selection("v0.1.3", { ...versions, "v0.1.4": { status: "released" } }), {}, /requires the published/)
  await rejects(selection("v0.2.6", { ...versions, "v0.1.4": { status: "released" }, "v0.1.5": { status: "released" }, "v0.2.0": { status: "released" }, "v0.2.1": { status: "released" }, "v0.2.2": { status: "released" }, "v0.2.3": { status: "released" }, "v0.2.4": { status: "released" }, "v0.2.5": { status: "released" }, "v0.2.6": { status: "released" } }), {}, /requires the published/)
})

test("v0.1.4 accepts only the published tag, identical Registry source, and unchanged v0.1.0, v0.1.1, v0.1.2, and v0.1.3", async () => {
  const names = ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4"]
  const versions = Object.fromEntries(names.map((name) => [name, { status: "released" }]))
  const selection = (latest, record) => { const text = JSON.stringify({ latest, cli: "4.23.1", versions: record }); return { manifest: text, taggedManifest: text } }
  const release = (tag, id) => ({ id, tag_name: tag, draft: false, prerelease: false, published_at: "2026-12-23T00:10:34Z" })
  const tag = (name, commit) => ({ ref: `refs/tags/${name}`, object: { type: "commit", sha: commit } })
  const api = { "/releases/tags/v0.1.4": release("v0.1.4", 800), "/git/ref/tags/v0.1.4": tag("v0.1.4", nextCommit) }
  const previous = {}
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3"]) {
    const { id, commit } = previousReleases[name]
    api[`/releases/tags/${name}`] = release(name, id)
    api[`/git/ref/tags/${name}`] = tag(name, commit)
    previous[name] = { tagCommit: commit, unchanged: true }
  }
  const changed = { ...selection("v0.1.4", versions), tagCommit: nextCommit, previous }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 800, qualityRunId: 19, qualityAttempt: 2 })
  const rejects = (changes, apiChanges, reason) => assert.rejects(verify({ ...changed, ...changes }, { ...api, ...apiChanges }), reason)
  await rejects({ historicalUnchanged: false }, {}, /Published v0\.1\.0 archive or release record changed/)
  await rejects({ registryUnchanged: false }, {}, /Registry differs from published v0\.1\.4/)
  await rejects({ lockUnchanged: false }, {}, /package-lock\.json differs from published v0\.1\.4/)
  await rejects({ taggedManifest: `${changed.manifest}\n` }, {}, /Release manifest differs from published v0\.1\.4/)
  await rejects({ tagCommit: "short" }, {}, /Local v0\.1\.4 tag/)
  await rejects({}, { "/git/ref/tags/v0.1.4": tag("v0.1.4", sha) }, /Remote v0\.1\.4 tag moved/)
  await rejects({}, { "/releases/tags/v0.1.4": { ...release("v0.1.4", 800), draft: true } }, /Published v0\.1\.4 GitHub Release/)
  // Each earlier version is checked on its own: a change of one is rejected while the others are unchanged.
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3"]) {
    const escaped = name.replaceAll(".", "\\.")
    const { id, commit } = previousReleases[name]
    for (const change of [{ unchanged: false }, { unchanged: undefined }]) {
      await rejects({ previous: { ...previous, [name]: { ...previous[name], ...change } } }, {}, new RegExp(`Published ${escaped} archive or release record changed`))
    }
    await rejects({ previous: { ...previous, [name]: { tagCommit: nextCommit, unchanged: true } } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({ previous: { ...previous, [name]: undefined } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({}, { [`/git/ref/tags/${name}`]: tag(name, sha) }, new RegExp(`Remote ${escaped} tag moved`))
    for (const change of [{ id: id + 1 }, { draft: true }, { prerelease: true }, { published_at: null }]) {
      await rejects({}, { [`/releases/tags/${name}`]: { ...release(name, id), ...change } }, new RegExp(`Published ${escaped} GitHub Release`))
    }
    await rejects(selection("v0.1.4", { ...versions, [name]: undefined }), {}, /requires the published/)
    await rejects(selection("v0.1.4", { ...versions, [name]: { status: "candidate" } }), {}, /requires the published/)
    assert.match(commit, /^[0-9a-f]{40}$/)
  }
  await rejects(selection("v0.1.4", { ...versions, "v0.1.4": { status: "candidate" } }), {}, /requires the published/)
  await rejects(selection("v0.1.4", { ...versions, "v0.1.5": { status: "released" } }), {}, /requires the published/)
  await rejects(selection("v0.2.6", { ...versions, "v0.1.5": { status: "released" }, "v0.2.0": { status: "released" }, "v0.2.1": { status: "released" }, "v0.2.2": { status: "released" }, "v0.2.3": { status: "released" }, "v0.2.4": { status: "released" }, "v0.2.5": { status: "released" }, "v0.2.6": { status: "released" } }), {}, /requires the published/)
})

test("v0.1.5 accepts only the published tag, identical Registry source, and unchanged v0.1.0, v0.1.1, v0.1.2, v0.1.3, and v0.1.4", async () => {
  const names = ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5"]
  const versions = Object.fromEntries(names.map((name) => [name, { status: "released" }]))
  const selection = (latest, record) => { const text = JSON.stringify({ latest, cli: "4.23.1", versions: record }); return { manifest: text, taggedManifest: text } }
  const release = (tag, id) => ({ id, tag_name: tag, draft: false, prerelease: false, published_at: "2026-12-23T00:10:34Z" })
  const tag = (name, commit) => ({ ref: `refs/tags/${name}`, object: { type: "commit", sha: commit } })
  const api = { "/releases/tags/v0.1.5": release("v0.1.5", 900), "/git/ref/tags/v0.1.5": tag("v0.1.5", nextCommit) }
  const previous = {}
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4"]) {
    const { id, commit } = previousReleases[name]
    api[`/releases/tags/${name}`] = release(name, id)
    api[`/git/ref/tags/${name}`] = tag(name, commit)
    previous[name] = { tagCommit: commit, unchanged: true }
  }
  const changed = { ...selection("v0.1.5", versions), tagCommit: nextCommit, previous }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 900, qualityRunId: 19, qualityAttempt: 2 })
  const rejects = (changes, apiChanges, reason) => assert.rejects(verify({ ...changed, ...changes }, { ...api, ...apiChanges }), reason)
  await rejects({ historicalUnchanged: false }, {}, /Published v0\.1\.0 archive or release record changed/)
  await rejects({ registryUnchanged: false }, {}, /Registry differs from published v0\.1\.5/)
  await rejects({ lockUnchanged: false }, {}, /package-lock\.json differs from published v0\.1\.5/)
  await rejects({ taggedManifest: `${changed.manifest}\n` }, {}, /Release manifest differs from published v0\.1\.5/)
  await rejects({ tagCommit: "short" }, {}, /Local v0\.1\.5 tag/)
  await rejects({}, { "/git/ref/tags/v0.1.5": tag("v0.1.5", sha) }, /Remote v0\.1\.5 tag moved/)
  await rejects({}, { "/releases/tags/v0.1.5": { ...release("v0.1.5", 900), draft: true } }, /Published v0\.1\.5 GitHub Release/)
  // Each earlier version is checked on its own: a change of one is rejected while the others are unchanged.
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4"]) {
    const escaped = name.replaceAll(".", "\\.")
    const { id, commit } = previousReleases[name]
    for (const change of [{ unchanged: false }, { unchanged: undefined }]) {
      await rejects({ previous: { ...previous, [name]: { ...previous[name], ...change } } }, {}, new RegExp(`Published ${escaped} archive or release record changed`))
    }
    await rejects({ previous: { ...previous, [name]: { tagCommit: nextCommit, unchanged: true } } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({ previous: { ...previous, [name]: undefined } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({}, { [`/git/ref/tags/${name}`]: tag(name, sha) }, new RegExp(`Remote ${escaped} tag moved`))
    for (const change of [{ id: id + 1 }, { draft: true }, { prerelease: true }, { published_at: null }]) {
      await rejects({}, { [`/releases/tags/${name}`]: { ...release(name, id), ...change } }, new RegExp(`Published ${escaped} GitHub Release`))
    }
    await rejects(selection("v0.1.5", { ...versions, [name]: undefined }), {}, /requires the published/)
    await rejects(selection("v0.1.5", { ...versions, [name]: { status: "candidate" } }), {}, /requires the published/)
    assert.match(commit, /^[0-9a-f]{40}$/)
  }
  await rejects(selection("v0.1.5", { ...versions, "v0.1.5": { status: "candidate" } }), {}, /requires the published/)
  await rejects(selection("v0.1.5", { ...versions, "v0.2.0": { status: "released" } }), {}, /requires the published/)
  await rejects(selection("v0.2.6", { ...versions, "v0.2.0": { status: "released" }, "v0.2.1": { status: "released" }, "v0.2.2": { status: "released" }, "v0.2.3": { status: "released" }, "v0.2.4": { status: "released" }, "v0.2.5": { status: "released" }, "v0.2.6": { status: "released" } }), {}, /requires the published/)
})

test("v0.2.0 accepts only the published tag, identical Registry source, and unchanged v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, and v0.1.5", async () => {
  const names = ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0"]
  const versions = Object.fromEntries(names.map((name) => [name, { status: "released" }]))
  const selection = (latest, record) => { const text = JSON.stringify({ latest, cli: "4.23.1", versions: record }); return { manifest: text, taggedManifest: text } }
  const release = (tag, id) => ({ id, tag_name: tag, draft: false, prerelease: false, published_at: "2026-12-23T00:10:34Z" })
  const tag = (name, commit) => ({ ref: `refs/tags/${name}`, object: { type: "commit", sha: commit } })
  const api = { "/releases/tags/v0.2.0": release("v0.2.0", 900), "/git/ref/tags/v0.2.0": tag("v0.2.0", nextCommit) }
  const previous = {}
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5"]) {
    const { id, commit } = previousReleases[name]
    api[`/releases/tags/${name}`] = release(name, id)
    api[`/git/ref/tags/${name}`] = tag(name, commit)
    previous[name] = { tagCommit: commit, unchanged: true }
  }
  const changed = { ...selection("v0.2.0", versions), tagCommit: nextCommit, previous }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 900, qualityRunId: 19, qualityAttempt: 2 })
  const rejects = (changes, apiChanges, reason) => assert.rejects(verify({ ...changed, ...changes }, { ...api, ...apiChanges }), reason)
  await rejects({ historicalUnchanged: false }, {}, /Published v0\.1\.0 archive or release record changed/)
  await rejects({ registryUnchanged: false }, {}, /Registry differs from published v0\.2\.0/)
  await rejects({ lockUnchanged: false }, {}, /package-lock\.json differs from published v0\.2\.0/)
  await rejects({ taggedManifest: `${changed.manifest}\n` }, {}, /Release manifest differs from published v0\.2\.0/)
  await rejects({ tagCommit: "short" }, {}, /Local v0\.2\.0 tag/)
  await rejects({}, { "/git/ref/tags/v0.2.0": tag("v0.2.0", sha) }, /Remote v0\.2\.0 tag moved/)
  await rejects({}, { "/releases/tags/v0.2.0": { ...release("v0.2.0", 900), draft: true } }, /Published v0\.2\.0 GitHub Release/)
  // Each earlier version is checked on its own: a change of one is rejected while the others are unchanged.
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5"]) {
    const escaped = name.replaceAll(".", "\\.")
    const { id, commit } = previousReleases[name]
    for (const change of [{ unchanged: false }, { unchanged: undefined }]) {
      await rejects({ previous: { ...previous, [name]: { ...previous[name], ...change } } }, {}, new RegExp(`Published ${escaped} archive or release record changed`))
    }
    await rejects({ previous: { ...previous, [name]: { tagCommit: nextCommit, unchanged: true } } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({ previous: { ...previous, [name]: undefined } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({}, { [`/git/ref/tags/${name}`]: tag(name, sha) }, new RegExp(`Remote ${escaped} tag moved`))
    for (const change of [{ id: id + 1 }, { draft: true }, { prerelease: true }, { published_at: null }]) {
      await rejects({}, { [`/releases/tags/${name}`]: { ...release(name, id), ...change } }, new RegExp(`Published ${escaped} GitHub Release`))
    }
    await rejects(selection("v0.2.0", { ...versions, [name]: undefined }), {}, /requires the published/)
    await rejects(selection("v0.2.0", { ...versions, [name]: { status: "candidate" } }), {}, /requires the published/)
    assert.match(commit, /^[0-9a-f]{40}$/)
  }
  await rejects(selection("v0.2.0", { ...versions, "v0.2.0": { status: "candidate" } }), {}, /requires the published/)
  await rejects(selection("v0.2.0", { ...versions, "v0.2.1": { status: "released" } }), {}, /requires the published/)
  await rejects(selection("v0.2.6", { ...versions, "v0.2.1": { status: "released" }, "v0.2.2": { status: "released" }, "v0.2.3": { status: "released" }, "v0.2.4": { status: "released" }, "v0.2.5": { status: "released" }, "v0.2.6": { status: "released" } }), {}, /requires the published/)
})

test("v0.2.1 accepts only the published tag, identical Registry source, and unchanged v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, and v0.2.0", async () => {
  const names = ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1"]
  const versions = Object.fromEntries(names.map((name) => [name, { status: "released" }]))
  const selection = (latest, record) => { const text = JSON.stringify({ latest, cli: "4.23.1", versions: record }); return { manifest: text, taggedManifest: text } }
  const release = (tag, id) => ({ id, tag_name: tag, draft: false, prerelease: false, published_at: "2026-12-23T00:10:34Z" })
  const tag = (name, commit) => ({ ref: `refs/tags/${name}`, object: { type: "commit", sha: commit } })
  const api = { "/releases/tags/v0.2.1": release("v0.2.1", 900), "/git/ref/tags/v0.2.1": tag("v0.2.1", nextCommit) }
  const previous = {}
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0"]) {
    const { id, commit } = previousReleases[name]
    api[`/releases/tags/${name}`] = release(name, id)
    api[`/git/ref/tags/${name}`] = tag(name, commit)
    previous[name] = { tagCommit: commit, unchanged: true }
  }
  const changed = { ...selection("v0.2.1", versions), tagCommit: nextCommit, previous }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 900, qualityRunId: 19, qualityAttempt: 2 })
  const rejects = (changes, apiChanges, reason) => assert.rejects(verify({ ...changed, ...changes }, { ...api, ...apiChanges }), reason)
  await rejects({ historicalUnchanged: false }, {}, /Published v0\.1\.0 archive or release record changed/)
  await rejects({ registryUnchanged: false }, {}, /Registry differs from published v0\.2\.1/)
  await rejects({ lockUnchanged: false }, {}, /package-lock\.json differs from published v0\.2\.1/)
  await rejects({ taggedManifest: `${changed.manifest}\n` }, {}, /Release manifest differs from published v0\.2\.1/)
  await rejects({ tagCommit: "short" }, {}, /Local v0\.2\.1 tag/)
  await rejects({}, { "/git/ref/tags/v0.2.1": tag("v0.2.1", sha) }, /Remote v0\.2\.1 tag moved/)
  await rejects({}, { "/releases/tags/v0.2.1": { ...release("v0.2.1", 900), draft: true } }, /Published v0\.2\.1 GitHub Release/)
  // Each earlier version is checked on its own: a change of one is rejected while the others are unchanged.
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0"]) {
    const escaped = name.replaceAll(".", "\\.")
    const { id, commit } = previousReleases[name]
    for (const change of [{ unchanged: false }, { unchanged: undefined }]) {
      await rejects({ previous: { ...previous, [name]: { ...previous[name], ...change } } }, {}, new RegExp(`Published ${escaped} archive or release record changed`))
    }
    await rejects({ previous: { ...previous, [name]: { tagCommit: nextCommit, unchanged: true } } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({ previous: { ...previous, [name]: undefined } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({}, { [`/git/ref/tags/${name}`]: tag(name, sha) }, new RegExp(`Remote ${escaped} tag moved`))
    for (const change of [{ id: id + 1 }, { draft: true }, { prerelease: true }, { published_at: null }]) {
      await rejects({}, { [`/releases/tags/${name}`]: { ...release(name, id), ...change } }, new RegExp(`Published ${escaped} GitHub Release`))
    }
    await rejects(selection("v0.2.1", { ...versions, [name]: undefined }), {}, /requires the published/)
    await rejects(selection("v0.2.1", { ...versions, [name]: { status: "candidate" } }), {}, /requires the published/)
    assert.match(commit, /^[0-9a-f]{40}$/)
  }
  await rejects(selection("v0.2.1", { ...versions, "v0.2.1": { status: "candidate" } }), {}, /requires the published/)
  await rejects(selection("v0.2.1", { ...versions, "v0.2.2": { status: "released" } }), {}, /requires the published/)
  await rejects(selection("v0.2.6", { ...versions, "v0.2.2": { status: "released" }, "v0.2.3": { status: "released" }, "v0.2.4": { status: "released" }, "v0.2.5": { status: "released" }, "v0.2.6": { status: "released" } }), {}, /requires the published/)
})

test("v0.2.2 accepts only the published tag, identical Registry source, and unchanged v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, and v0.2.1", async () => {
  const names = ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2"]
  const versions = Object.fromEntries(names.map((name) => [name, { status: "released" }]))
  const selection = (latest, record) => { const text = JSON.stringify({ latest, cli: "4.23.1", versions: record }); return { manifest: text, taggedManifest: text } }
  const release = (tag, id) => ({ id, tag_name: tag, draft: false, prerelease: false, published_at: "2026-12-23T00:10:34Z" })
  const tag = (name, commit) => ({ ref: `refs/tags/${name}`, object: { type: "commit", sha: commit } })
  const api = { "/releases/tags/v0.2.2": release("v0.2.2", 900), "/git/ref/tags/v0.2.2": tag("v0.2.2", nextCommit) }
  const previous = {}
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1"]) {
    const { id, commit } = previousReleases[name]
    api[`/releases/tags/${name}`] = release(name, id)
    api[`/git/ref/tags/${name}`] = tag(name, commit)
    previous[name] = { tagCommit: commit, unchanged: true }
  }
  const changed = { ...selection("v0.2.2", versions), tagCommit: nextCommit, previous }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 900, qualityRunId: 19, qualityAttempt: 2 })
  const rejects = (changes, apiChanges, reason) => assert.rejects(verify({ ...changed, ...changes }, { ...api, ...apiChanges }), reason)
  await rejects({ historicalUnchanged: false }, {}, /Published v0\.1\.0 archive or release record changed/)
  await rejects({ registryUnchanged: false }, {}, /Registry differs from published v0\.2\.2/)
  await rejects({ lockUnchanged: false }, {}, /package-lock\.json differs from published v0\.2\.2/)
  await rejects({ taggedManifest: `${changed.manifest}\n` }, {}, /Release manifest differs from published v0\.2\.2/)
  await rejects({ tagCommit: "short" }, {}, /Local v0\.2\.2 tag/)
  await rejects({}, { "/git/ref/tags/v0.2.2": tag("v0.2.2", sha) }, /Remote v0\.2\.2 tag moved/)
  await rejects({}, { "/releases/tags/v0.2.2": { ...release("v0.2.2", 900), draft: true } }, /Published v0\.2\.2 GitHub Release/)
  // Each earlier version is checked on its own: a change of one is rejected while the others are unchanged.
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1"]) {
    const escaped = name.replaceAll(".", "\\.")
    const { id, commit } = previousReleases[name]
    for (const change of [{ unchanged: false }, { unchanged: undefined }]) {
      await rejects({ previous: { ...previous, [name]: { ...previous[name], ...change } } }, {}, new RegExp(`Published ${escaped} archive or release record changed`))
    }
    await rejects({ previous: { ...previous, [name]: { tagCommit: nextCommit, unchanged: true } } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({ previous: { ...previous, [name]: undefined } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({}, { [`/git/ref/tags/${name}`]: tag(name, sha) }, new RegExp(`Remote ${escaped} tag moved`))
    for (const change of [{ id: id + 1 }, { draft: true }, { prerelease: true }, { published_at: null }]) {
      await rejects({}, { [`/releases/tags/${name}`]: { ...release(name, id), ...change } }, new RegExp(`Published ${escaped} GitHub Release`))
    }
    await rejects(selection("v0.2.2", { ...versions, [name]: undefined }), {}, /requires the published/)
    await rejects(selection("v0.2.2", { ...versions, [name]: { status: "candidate" } }), {}, /requires the published/)
    assert.match(commit, /^[0-9a-f]{40}$/)
  }
  await rejects(selection("v0.2.2", { ...versions, "v0.2.2": { status: "candidate" } }), {}, /requires the published/)
  await rejects(selection("v0.2.2", { ...versions, "v0.2.3": { status: "released" } }), {}, /requires the published/)
  await rejects(selection("v0.2.6", { ...versions, "v0.2.3": { status: "released" }, "v0.2.4": { status: "released" }, "v0.2.5": { status: "released" }, "v0.2.6": { status: "released" } }), {}, /requires the published/)
})

test("v0.2.3 accepts only the published tag, identical Registry source, and unchanged v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, v0.2.1, and v0.2.2", async () => {
  const names = ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3"]
  const versions = Object.fromEntries(names.map((name) => [name, { status: "released" }]))
  const selection = (latest, record) => { const text = JSON.stringify({ latest, cli: "4.23.1", versions: record }); return { manifest: text, taggedManifest: text } }
  const release = (tag, id) => ({ id, tag_name: tag, draft: false, prerelease: false, published_at: "2026-12-23T00:10:34Z" })
  const tag = (name, commit) => ({ ref: `refs/tags/${name}`, object: { type: "commit", sha: commit } })
  const api = { "/releases/tags/v0.2.3": release("v0.2.3", 900), "/git/ref/tags/v0.2.3": tag("v0.2.3", nextCommit) }
  const previous = {}
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2"]) {
    const { id, commit } = previousReleases[name]
    api[`/releases/tags/${name}`] = release(name, id)
    api[`/git/ref/tags/${name}`] = tag(name, commit)
    previous[name] = { tagCommit: commit, unchanged: true }
  }
  const changed = { ...selection("v0.2.3", versions), tagCommit: nextCommit, previous }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 900, qualityRunId: 19, qualityAttempt: 2 })
  const rejects = (changes, apiChanges, reason) => assert.rejects(verify({ ...changed, ...changes }, { ...api, ...apiChanges }), reason)
  await rejects({ historicalUnchanged: false }, {}, /Published v0\.1\.0 archive or release record changed/)
  await rejects({ registryUnchanged: false }, {}, /Registry differs from published v0\.2\.3/)
  await rejects({ lockUnchanged: false }, {}, /package-lock\.json differs from published v0\.2\.3/)
  await rejects({ taggedManifest: `${changed.manifest}\n` }, {}, /Release manifest differs from published v0\.2\.3/)
  await rejects({ tagCommit: "short" }, {}, /Local v0\.2\.3 tag/)
  await rejects({}, { "/git/ref/tags/v0.2.3": tag("v0.2.3", sha) }, /Remote v0\.2\.3 tag moved/)
  await rejects({}, { "/releases/tags/v0.2.3": { ...release("v0.2.3", 900), draft: true } }, /Published v0\.2\.3 GitHub Release/)
  // Each earlier version is checked on its own: a change of one is rejected while the others are unchanged.
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2"]) {
    const escaped = name.replaceAll(".", "\\.")
    const { id, commit } = previousReleases[name]
    for (const change of [{ unchanged: false }, { unchanged: undefined }]) {
      await rejects({ previous: { ...previous, [name]: { ...previous[name], ...change } } }, {}, new RegExp(`Published ${escaped} archive or release record changed`))
    }
    await rejects({ previous: { ...previous, [name]: { tagCommit: nextCommit, unchanged: true } } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({ previous: { ...previous, [name]: undefined } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({}, { [`/git/ref/tags/${name}`]: tag(name, sha) }, new RegExp(`Remote ${escaped} tag moved`))
    for (const change of [{ id: id + 1 }, { draft: true }, { prerelease: true }, { published_at: null }]) {
      await rejects({}, { [`/releases/tags/${name}`]: { ...release(name, id), ...change } }, new RegExp(`Published ${escaped} GitHub Release`))
    }
    await rejects(selection("v0.2.3", { ...versions, [name]: undefined }), {}, /requires the published/)
    await rejects(selection("v0.2.3", { ...versions, [name]: { status: "candidate" } }), {}, /requires the published/)
    assert.match(commit, /^[0-9a-f]{40}$/)
  }
  await rejects(selection("v0.2.3", { ...versions, "v0.2.3": { status: "candidate" } }), {}, /requires the published/)
  await rejects(selection("v0.2.3", { ...versions, "v0.2.4": { status: "released" } }), {}, /requires the published/)
  await rejects(selection("v0.2.6", { ...versions, "v0.2.4": { status: "released" }, "v0.2.5": { status: "released" }, "v0.2.6": { status: "released" } }), {}, /requires the published/)
})

test("v0.2.4 accepts only the published tag, identical Registry source, and unchanged v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, v0.2.1, v0.2.2, and v0.2.3", async () => {
  const names = ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4"]
  const versions = Object.fromEntries(names.map((name) => [name, { status: "released" }]))
  const selection = (latest, record) => { const text = JSON.stringify({ latest, cli: "4.23.1", versions: record }); return { manifest: text, taggedManifest: text } }
  const release = (tag, id) => ({ id, tag_name: tag, draft: false, prerelease: false, published_at: "2026-12-23T00:10:34Z" })
  const tag = (name, commit) => ({ ref: `refs/tags/${name}`, object: { type: "commit", sha: commit } })
  const api = { "/releases/tags/v0.2.4": release("v0.2.4", 900), "/git/ref/tags/v0.2.4": tag("v0.2.4", nextCommit) }
  const previous = {}
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3"]) {
    const { id, commit } = previousReleases[name]
    api[`/releases/tags/${name}`] = release(name, id)
    api[`/git/ref/tags/${name}`] = tag(name, commit)
    previous[name] = { tagCommit: commit, unchanged: true }
  }
  const changed = { ...selection("v0.2.4", versions), tagCommit: nextCommit, previous }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 900, qualityRunId: 19, qualityAttempt: 2 })
  const rejects = (changes, apiChanges, reason) => assert.rejects(verify({ ...changed, ...changes }, { ...api, ...apiChanges }), reason)
  await rejects({ historicalUnchanged: false }, {}, /Published v0\.1\.0 archive or release record changed/)
  await rejects({ registryUnchanged: false }, {}, /Registry differs from published v0\.2\.4/)
  await rejects({ lockUnchanged: false }, {}, /package-lock\.json differs from published v0\.2\.4/)
  await rejects({ taggedManifest: `${changed.manifest}\n` }, {}, /Release manifest differs from published v0\.2\.4/)
  await rejects({ tagCommit: "short" }, {}, /Local v0\.2\.4 tag/)
  await rejects({}, { "/git/ref/tags/v0.2.4": tag("v0.2.4", sha) }, /Remote v0\.2\.4 tag moved/)
  await rejects({}, { "/releases/tags/v0.2.4": { ...release("v0.2.4", 900), draft: true } }, /Published v0\.2\.4 GitHub Release/)
  // Each earlier version is checked on its own: a change of one is rejected while the others are unchanged.
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3"]) {
    const escaped = name.replaceAll(".", "\\.")
    const { id, commit } = previousReleases[name]
    for (const change of [{ unchanged: false }, { unchanged: undefined }]) {
      await rejects({ previous: { ...previous, [name]: { ...previous[name], ...change } } }, {}, new RegExp(`Published ${escaped} archive or release record changed`))
    }
    await rejects({ previous: { ...previous, [name]: { tagCommit: nextCommit, unchanged: true } } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({ previous: { ...previous, [name]: undefined } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({}, { [`/git/ref/tags/${name}`]: tag(name, sha) }, new RegExp(`Remote ${escaped} tag moved`))
    for (const change of [{ id: id + 1 }, { draft: true }, { prerelease: true }, { published_at: null }]) {
      await rejects({}, { [`/releases/tags/${name}`]: { ...release(name, id), ...change } }, new RegExp(`Published ${escaped} GitHub Release`))
    }
    await rejects(selection("v0.2.4", { ...versions, [name]: undefined }), {}, /requires the published/)
    await rejects(selection("v0.2.4", { ...versions, [name]: { status: "candidate" } }), {}, /requires the published/)
    assert.match(commit, /^[0-9a-f]{40}$/)
  }
  await rejects(selection("v0.2.4", { ...versions, "v0.2.4": { status: "candidate" } }), {}, /requires the published/)
  await rejects(selection("v0.2.4", { ...versions, "v0.2.5": { status: "released" } }), {}, /requires the published/)
  await rejects(selection("v0.2.6", { ...versions, "v0.2.5": { status: "released" }, "v0.2.6": { status: "released" } }), {}, /requires the published/)
})

test("v0.2.5 accepts only the published tag, identical Registry source, and unchanged v0.1.0, v0.1.1, v0.1.2, v0.1.3, v0.1.4, v0.1.5, v0.2.0, v0.2.1, v0.2.2, v0.2.3, and v0.2.4", async () => {
  const names = ["v0.1.0", "v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4", "v0.2.5"]
  const versions = Object.fromEntries(names.map((name) => [name, { status: "released" }]))
  const selection = (latest, record) => { const text = JSON.stringify({ latest, cli: "4.23.1", versions: record }); return { manifest: text, taggedManifest: text } }
  const release = (tag, id) => ({ id, tag_name: tag, draft: false, prerelease: false, published_at: "2026-12-23T00:10:34Z" })
  const tag = (name, commit) => ({ ref: `refs/tags/${name}`, object: { type: "commit", sha: commit } })
  const api = { "/releases/tags/v0.2.5": release("v0.2.5", 900), "/git/ref/tags/v0.2.5": tag("v0.2.5", nextCommit) }
  const previous = {}
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4"]) {
    const { id, commit } = previousReleases[name]
    api[`/releases/tags/${name}`] = release(name, id)
    api[`/git/ref/tags/${name}`] = tag(name, commit)
    previous[name] = { tagCommit: commit, unchanged: true }
  }
  const changed = { ...selection("v0.2.5", versions), tagCommit: nextCommit, previous }
  assert.deepEqual(await verify(changed, api), { approved: sha, releaseCommit: nextCommit,
    releaseId: 900, qualityRunId: 19, qualityAttempt: 2 })
  const rejects = (changes, apiChanges, reason) => assert.rejects(verify({ ...changed, ...changes }, { ...api, ...apiChanges }), reason)
  await rejects({ historicalUnchanged: false }, {}, /Published v0\.1\.0 archive or release record changed/)
  await rejects({ registryUnchanged: false }, {}, /Registry differs from published v0\.2\.5/)
  await rejects({ lockUnchanged: false }, {}, /package-lock\.json differs from published v0\.2\.5/)
  await rejects({ taggedManifest: `${changed.manifest}\n` }, {}, /Release manifest differs from published v0\.2\.5/)
  await rejects({ tagCommit: "short" }, {}, /Local v0\.2\.5 tag/)
  await rejects({}, { "/git/ref/tags/v0.2.5": tag("v0.2.5", sha) }, /Remote v0\.2\.5 tag moved/)
  await rejects({}, { "/releases/tags/v0.2.5": { ...release("v0.2.5", 900), draft: true } }, /Published v0\.2\.5 GitHub Release/)
  // Each earlier version is checked on its own: a change of one is rejected while the others are unchanged.
  for (const name of ["v0.1.1", "v0.1.2", "v0.1.3", "v0.1.4", "v0.1.5", "v0.2.0", "v0.2.1", "v0.2.2", "v0.2.3", "v0.2.4"]) {
    const escaped = name.replaceAll(".", "\\.")
    const { id, commit } = previousReleases[name]
    for (const change of [{ unchanged: false }, { unchanged: undefined }]) {
      await rejects({ previous: { ...previous, [name]: { ...previous[name], ...change } } }, {}, new RegExp(`Published ${escaped} archive or release record changed`))
    }
    await rejects({ previous: { ...previous, [name]: { tagCommit: nextCommit, unchanged: true } } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({ previous: { ...previous, [name]: undefined } }, {}, new RegExp(`Local ${escaped} tag`))
    await rejects({}, { [`/git/ref/tags/${name}`]: tag(name, sha) }, new RegExp(`Remote ${escaped} tag moved`))
    for (const change of [{ id: id + 1 }, { draft: true }, { prerelease: true }, { published_at: null }]) {
      await rejects({}, { [`/releases/tags/${name}`]: { ...release(name, id), ...change } }, new RegExp(`Published ${escaped} GitHub Release`))
    }
    await rejects(selection("v0.2.5", { ...versions, [name]: undefined }), {}, /requires the published/)
    await rejects(selection("v0.2.5", { ...versions, [name]: { status: "candidate" } }), {}, /requires the published/)
    assert.match(commit, /^[0-9a-f]{40}$/)
  }
  await rejects(selection("v0.2.5", { ...versions, "v0.2.5": { status: "candidate" } }), {}, /requires the published/)
  await rejects(selection("v0.2.5", { ...versions, "v0.2.6": { status: "released" } }), {}, /requires the published/)
  await rejects(selection("v0.2.6", { ...versions, "v0.2.6": { status: "released" } }), {}, /requires the published/)
})

test("each required Quality job belongs to the selected run attempt", async () => {
  for (const name of ["plan", "static", "site-browser"]) {
    const withAttempt = (change) => jobs.map((job) => job.name === name ? change(job) : job)
    const matching = withAttempt((job) => ({ ...job, run_attempt: run.run_attempt }))
    assert.equal((await verify({}, { [jobsPath]: { total_count: matching.length, jobs: matching } })).qualityAttempt,
      run.run_attempt)
    for (const changed of [
      withAttempt((job) => ({ ...job, run_attempt: run.run_attempt - 1 })),
      withAttempt((job) => { const { run_attempt, ...missing } = job; return missing }),
    ]) await assert.rejects(verify({}, { [jobsPath]: { total_count: changed.length, jobs: changed } }),
      new RegExp(`The latest Quality attempt requires successful ${name}`))
  }
})

test("dispatch and fixed distribution guards reject changed inputs", async () => {
  for (const changed of [
    { env: { GITHUB_EVENT_NAME: "push" } }, { env: { GITHUB_REPOSITORY: "other/repo" } },
    { env: { GITHUB_REF: "refs/heads/feature" } }, { env: { APPROVED_SHA: "short" } },
    { env: { GITHUB_SHA: releaseCommit } }, { head: releaseCommit },
    { tagCommit: sha }, { registryUnchanged: false }, { lockUnchanged: false },
    { taggedManifest: `${manifest}\n` },
    { manifest: JSON.stringify({ ...JSON.parse(manifest), latest: null }) },
    { manifest: JSON.stringify({ ...JSON.parse(manifest), versions: { ...JSON.parse(manifest).versions,
      "v0.2.0": { status: "released" } } }) },
  ]) await assert.rejects(verify(changed))
})

test("moved main, tag, or replaced Release is rejected", async () => {
  for (const api of [
    { "/git/ref/heads/main": { ref: "refs/heads/main", object: { sha: releaseCommit } } },
    { "/releases/tags/v0.1.0": { ...responses["/releases/tags/v0.1.0"], id: releaseId + 1 } },
    { "/releases/tags/v0.1.0": { ...responses["/releases/tags/v0.1.0"], draft: true } },
    { "/git/ref/tags/v0.1.0": { ref: "refs/tags/v0.1.0", object: { type: "commit", sha } } },
  ]) await assert.rejects(verify({}, api))
})

test("only successful site checks from the newest main Quality attempt qualify", async () => {
  const old = { ...run, id: 18, run_number: 42, run_attempt: 1 }
  await assert.rejects(verify({}, { [runsPath]: { total_count: 2, workflow_runs: [old, run] },
    [jobsPath]: { total_count: 2, jobs: jobs.slice(0, 2) } }))
  for (const changed of [
    jobs.slice(0, 2),
    jobs.map((job) => job.name === "site-browser" ? { ...job, status: "in_progress", conclusion: null } : job),
    jobs.map((job) => job.name === "static" ? { ...job, conclusion: "failure" } : job),
    jobs.map((job) => job.name === "plan" ? { ...job, conclusion: "skipped" } : job),
    [...jobs, { ...jobs[0], id: 204 }],
    jobs.map((job) => job.name === "static" ? { ...job, head_sha: releaseCommit } : job),
  ]) await assert.rejects(verify({}, { [jobsPath]: { total_count: changed.length, jobs: changed } }))
  await assert.rejects(verify({}, { "/actions/runs/19": { ...run, run_attempt: 3 } }))
  await assert.rejects(verify({}, { [runsPath]: { total_count: 2, workflow_runs: [run] } }))
})
