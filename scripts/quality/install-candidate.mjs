import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { closeSync, existsSync, mkdtempSync, openSync } from "node:fs"
import { access, appendFile, copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, expect } from "@playwright/test"
import { repeatingRequest, verifyReleaseHttp } from "./check-release-http.mjs"
import { checkThemeImport, existingProjectCss, markdownStepTexts, nextThemeImport, stepsFromPages } from "./install-steps.mjs"
import { MAIN_PACKAGES, PROJECTS, UPSTREAM, committerTime, guardedEnv, loadPin, recordedResponse, templateTimeProblem, templateTree, templateTreeProblem, versionDifferences, versionsSummary, writePin } from "./shadcn-pin.mjs"
import { registryUrl, vendoredPackages } from "../registry/validate-artifact-set.mjs"

const repo = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const mode = process.env.QUALITY_INSTALL_MODE ?? "candidate"
assert.ok(mode === "candidate" || mode === "published", "QUALITY_INSTALL_MODE must be candidate or published")
// Template variables, REGISTRY_URL and npm's before time from the job's environment would change what the steps read.
// Candidate mode sets them itself from the pinned set (scripts/quality/shadcn-pin/).
for (const name of guardedEnv(process.env)) assert.fail(`${name} must not be set for the install check`)
// QUALITY_SHADCN_RECORD=1 records a new pinned set (candidate mode, outside GitHub Actions): the upstream template HEAD,
// the ui.shadcn.com responses that the CLI reads, npm's before time and the installed versions.
const recording = process.env.QUALITY_SHADCN_RECORD === "1"
assert.ok(!recording || (mode === "candidate" && process.env.GITHUB_ACTIONS !== "true"), "QUALITY_SHADCN_RECORD=1 records the pin locally in candidate mode only")
const pinDir = join(repo, "scripts/quality/shadcn-pin")
const isoSeconds = (date) => date.toISOString().replace(/\.\d{3}Z$/, "Z")
const pinned = recording ? null : await loadPin(pinDir).catch((error) => {
  if (mode === "candidate") throw error
  console.log(`published mode: the pinned set is not compared (${error.message})`)
  return null
})
const output = resolve(process.argv[2] ?? "registry/dist")
const record = process.env.QUALITY_INSTALL_OUT ? resolve(process.env.QUALITY_INSTALL_OUT) : mkdtempSync(join(tmpdir(), "flow-quality-install-"))
await mkdir(record, { recursive: true })
const manifest = JSON.parse(await readFile(join(repo, "registry/releases/manifest.json"), "utf8"))
const publishedVersion = mode === "published" ? (process.env.QUALITY_RELEASE_VERSION ?? "v0.1.0") : null
if (mode === "published") assert.equal(manifest.latest, publishedVersion, "Published latest differs from the requested release")
const catalog = JSON.parse(await readFile(mode === "published" ? join(repo, "registry/releases", publishedVersion, "catalog.json") : join(output, "r/catalog.json"), "utf8"))
const names = catalog.items.filter((item) => !item.auxiliary && item.name !== "foundation").map((item) => item.name)
// Glass is a Foundation item of its own. The releases up to v0.1.5 do not have it.
assert.equal(names.filter((name) => name !== "glass").length, 86, "Expected all 39 Components, 27 Patterns, and 20 Pages")
if (mode === "candidate") assert.ok(names.includes("glass"), "Expected the item glass")
const notice = await readFile(join(repo, "registry/THIRD_PARTY_NOTICES.md"))
// npm tarballs that the items reference by their fixed Registry URL (the same bytes the Preview installs from vendor/).
const vendored = await vendoredPackages(repo)

// Candidate mode: REGISTRY_URL (the recorded ui.shadcn.com responses, served by server()) and npm's before time.
let pinnedEnv = {}
function command(label, executable, args, cwd, env = {}) {
  return new Promise((done, reject) => {
    const log = join(record, `${label}.log`)
    const fd = openSync(log, "w")
    console.log(`${label}: ${executable} ${args.join(" ")} (cwd ${cwd})`)
    const child = spawn(executable, args, { cwd, env: { ...process.env, CI: "1", NEXT_TELEMETRY_DISABLED: "1", ...pinnedEnv, ...env }, stdio: ["ignore", fd, fd] })
    let spawnError
    child.on("error", (error) => { spawnError = error })
    child.on("close", async (code) => {
      closeSync(fd)
      if (spawnError) { reject(spawnError); return }
      if (code === 0) { console.log(`${label}: pass`); done(log); return }
      const tail = (await readFile(log, "utf8")).split("\n").slice(-35).join("\n")
      reject(new Error(`${label}: exit ${code}; log ${log}\n${tail}`))
    })
  })
}

// The candidate is not published, so its fixed npm tarball URLs (`${registryUrl}/<version>/<file>.tgz`) cannot be
// fetched yet. This local fixture serves the vendored bytes at the same path below its own origin and changes only
// that URL prefix in the served JSON; the lockfile check below proves the installed tarball has the vendored SRI.
function server() {
  const packagePrefix = `${registryUrl}/${catalog.version}/`
  const app = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost")
    const path = url.pathname
    if (path.startsWith("/shadcn/")) { await shadcnResponse(`${path.slice("/shadcn".length)}${url.search}`, res); return }
    const local = `http://127.0.0.1:${app.address().port}/r/${catalog.version}/`
    const tarball = path.startsWith(`/r/${catalog.version}/`) ? vendored.get(path.slice(`/r/${catalog.version}/`.length)) : undefined
    if (tarball) {
      // No `Cache-Control: no-store` on the tarball: with it, npm 11.6.0 and 11.21.3 omit `integrity` from
      // package-lock.json, and checkPackages requires the vendored SRI there. The JSON responses keep no-store.
      res.writeHead(200, { "Content-Type": "application/octet-stream" })
      res.end(tarball.bytes)
      return
    }
    if (!/^\/r\/candidate\/[a-z0-9-]+\.json$/.test(path)) { res.writeHead(404); res.end(); return }
    try {
      const item = JSON.parse(await readFile(join(output, path.slice(1)), "utf8"))
      const localize = (dependencies) => dependencies?.map((dependency) => {
        const at = dependency.indexOf("@", 1)
        const spec = dependency.slice(at + 1)
        return at > 0 && spec.startsWith(packagePrefix) && vendored.has(spec.slice(packagePrefix.length)) ? `${dependency.slice(0, at)}@${local}${spec.slice(packagePrefix.length)}` : dependency
      })
      for (const entry of path.endsWith("/registry.json") ? item.items : [item]) if (entry.dependencies) entry.dependencies = localize(entry.dependencies)
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" })
      res.end(`${JSON.stringify(item, null, 2)}\n`)
    } catch { res.writeHead(404); res.end() }
  })
  return new Promise((resolveServer) => app.listen(0, "127.0.0.1", () => resolveServer(app)))
}

// The ui.shadcn.com requests of the shadcn CLI (REGISTRY_URL=<origin>/shadcn/r): the recorded copy, or, when recording,
// the upstream response, which is kept. A request without a recorded copy gets HTTP 404 and fails the check.
const shadcnRequests = []
const unrecorded = new Set()
const recordedResponses = new Map()
const recordingProblems = []
async function shadcnResponse(key, res) {
  shadcnRequests.push(key)
  let response
  if (recording) {
    const upstream = await fetch(`${UPSTREAM}${key}`)
    response = { status: upstream.status, contentType: upstream.headers.get("content-type"), body: Buffer.from(await upstream.arrayBuffer()) }
    const earlier = recordedResponses.get(key)
    if (earlier && (earlier.status !== response.status || !earlier.body.equals(response.body))) recordingProblems.push(`${key} changed during the recording`)
    if (!earlier) recordedResponses.set(key, response)
  } else {
    response = recordedResponse(pinned, key)
    if (!response) {
      unrecorded.add(key)
      console.error(`ui.shadcn.com request without a recorded copy: ${key}`)
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" })
      res.end(`No recorded copy of ${UPSTREAM}${key} in scripts/quality/shadcn-pin/\n`)
      return
    }
  }
  res.writeHead(response.status, { "Content-Type": response.contentType ?? "application/octet-stream", "Cache-Control": "no-store" })
  res.end(response.body)
}

/** Every vendored npm package resolves once, from the expected URL, with the vendored SRI. */
async function checkPackages(project, label, prefix) {
  const pkg = JSON.parse(await readFile(join(project, "package.json"), "utf8"))
  const lock = JSON.parse(await readFile(join(project, "package-lock.json"), "utf8"))
  for (const [file, { name, integrity }] of vendored) {
    const url = `${prefix}${file}`
    assert.equal(pkg.dependencies?.[name], url, `${label}: package.json ${name} is not the Registry tarball`)
    assert.deepEqual(Object.keys(lock.packages).filter((path) => path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`)), [`node_modules/${name}`], `${label}: ${name} must resolve exactly once`)
    const locked = lock.packages[`node_modules/${name}`]
    assert.deepEqual([locked.resolved, locked.integrity], [url, integrity], `${label}: ${name} lockfile source or SRI differs`)
    console.log(`${label}: ${name} resolved once from ${url} with ${integrity}`)
  }
}

/** Append to the job summary (GitHub Actions), if there is one. */
async function summary(markdown) {
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`)
}

function freePort() {
  return new Promise((done) => {
    const app = createServer()
    app.listen(0, "127.0.0.1", () => { const port = app.address().port; app.close(() => done(port)) })
  })
}

async function ready(url, process) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (process.exitCode !== null || process.signalCode !== null) throw new Error(`Server exited before ready: ${url}`)
    try { const response = await fetch(url); if (response.ok) return } catch { /* server starting */ }
    await new Promise((done) => setTimeout(done, 200))
  }
  throw new Error(`Server did not become ready: ${url}`)
}

async function browserRun(label, cwd, executable, args, url, check, checkServerDom) {
  const log = join(record, `${label}-server.log`)
  const fd = openSync(log, "w")
  let child
  try {
    child = spawn(executable, args, { cwd, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" }, stdio: ["ignore", fd, fd] })
  } catch (error) {
    try { closeSync(fd) } catch (closeError) { throw new AggregateError([error, closeError], `${label}: spawn and log close failed`) }
    throw error
  }
  const childErrors = []
  let startSettled = false
  const started = new Promise((done) => {
    child.once("spawn", () => { startSettled = true; done(null) })
    child.on("error", (error) => {
      childErrors.push(error)
      console.error(`${label}: server process error`, error)
      if (!startSettled) { startSettled = true; done(error) }
    })
  })
  const closed = new Promise((done) => child.once("close", done))
  child.once("exit", (code, signal) => console.log(`${label}: server exit code=${code} signal=${signal}`))
  child.once("close", (code, signal) => console.log(`${label}: server close code=${code} signal=${signal}`))
  let logCloseError
  try { closeSync(fd) } catch (error) { logCloseError = error }
  async function waitForClose(ms) {
    let timer
    try {
      return await Promise.race([closed.then(() => true), new Promise((done) => { timer = setTimeout(() => done(false), ms) })])
    } finally { clearTimeout(timer) }
  }
  let browser
  let checkError
  try {
    const startError = await started
    if (startError) throw startError
    if (logCloseError) throw logCloseError
    await ready(url, child)
    if (childErrors.length) throw childErrors[0]
    browser = await chromium.launch()
    if (checkServerDom) {
      const noJsContext = await browser.newContext({ javaScriptEnabled: false })
      try {
        const noJsPage = await noJsContext.newPage()
        await noJsPage.goto(url)
        await checkServerDom(noJsPage)
        console.log(`${label}: server DOM without JavaScript pass`)
      } finally {
        await noJsContext.close()
      }
    }
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.goto(url)
    const theme = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement)
      const value = (name) => style.getPropertyValue(name).trim()
      return { primary: value("--primary"), neutral: value("--fd-neutral-800"), background: value("--background"), white: value("--fd-neutral-0") }
    })
    assert.notEqual(theme.neutral, "", `${label}: Flow neutral token is missing`)
    assert.notEqual(theme.white, "", `${label}: Flow white token is missing`)
    assert.equal(theme.primary, theme.neutral, `${label}: --primary does not resolve to the Flow token`)
    assert.equal(theme.background, theme.white, `${label}: --background does not resolve to the Flow token`)
    console.log(`${label}: computed Flow tokens ${JSON.stringify(theme)}`)
    await check(page)
    assert.deepEqual(errors, [], `Page errors in ${label}`)
    await page.screenshot({ path: join(record, `${label}.png`), fullPage: true })
    console.log(`${label}: browser pass`)
  } catch (error) {
    checkError = error
  } finally {
    const cleanupErrors = []
    if (logCloseError && logCloseError !== checkError) cleanupErrors.push(logCloseError)
    console.log(`${label}: browser close start`)
    try {
      await browser?.close()
      console.log(`${label}: browser close pass`)
    } catch (error) {
      cleanupErrors.push(error)
      console.error(`${label}: browser close failed`, error)
    }
    console.log(`${label}: server stop start pid=${child.pid}`)
    const priorErrors = cleanupErrors.length
    try {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        console.log(`${label}: server SIGTERM pid=${child.pid}`)
        child.kill("SIGTERM")
      }
      if (!await waitForClose(5000)) {
        const error = new Error(`${label}: server close did not finish within 5s of stop`)
        cleanupErrors.push(error)
        console.error(error)
        if (child.pid && child.exitCode === null && child.signalCode === null) {
          console.error(`${label}: server SIGKILL pid=${child.pid}`)
          child.kill("SIGKILL")
        }
        if (!await waitForClose(2000)) cleanupErrors.push(new Error(`${label}: server still did not close after SIGKILL`))
      }
      if (cleanupErrors.length === priorErrors) console.log(`${label}: server stop pass`)
    } catch (error) {
      cleanupErrors.push(error)
      console.error(`${label}: server stop failed`, error)
    }
    for (const error of childErrors) if (error !== checkError) cleanupErrors.push(error)
    if (logCloseError) console.error(`${label}: server log fd close failed`, logCloseError)
    if (checkError && cleanupErrors.length) throw new AggregateError([checkError, ...cleanupErrors], `${label}: browser check and cleanup failed`)
    if (cleanupErrors.length) throw new AggregateError(cleanupErrors, `${label}: cleanup failed`)
  }
  if (checkError) throw checkError
}

/** Where the CLI writes an item file: below src/ only in a project that has src/ (not the Next.js project without it). */
const installed = (project, target) => join(project, existsSync(join(project, "src")) ? target : target.replace(/^src\//, ""))
/** The installed Foundation theme.css, relative to the project root (POSIX separators). */
const themeTarget = catalog.items.find((item) => item.name === "foundation")?.files.find((file) => file.target.endsWith("/foundation/theme.css"))?.target
assert.ok(themeTarget, "The catalog's Foundation has no theme.css")
async function installedTheme(project) {
  const path = installed(project, themeTarget)
  await access(path)
  return relative(project, path).split(sep).join("/")
}

/** The installed version of a package in a project, or null. */
async function packageVersion(project, name) {
  try { return JSON.parse(await readFile(join(project, "node_modules", name, "package.json"), "utf8")).version } catch { return null }
}

/** The main package versions of a project, and a copy of its package.json, package-lock.json and components.json. */
async function projectRecord(project, label) {
  const versions = Object.fromEntries(await Promise.all(MAIN_PACKAGES.map(async (name) => [name, await packageVersion(project, name)])))
  const dir = join(record, "projects", label)
  await mkdir(dir, { recursive: true })
  for (const name of ["package.json", "package-lock.json", "components.json"]) await copyFile(join(project, name), join(dir, name))
  return versions
}

async function checkInstall(project, label) {
  for (const item of catalog.items) for (const file of item.files) await access(installed(project, file.target))
  const actual = await readFile(installed(project, "src/flow-design/THIRD_PARTY_NOTICES.md"))
  assert.deepEqual(actual, notice, `${label}: third-party notice differs from canonical bytes`)
  console.log(`${label}: all ${catalog.items.length} item file targets and notice SHA-256 ${createHash("sha256").update(actual).digest("hex")}`)
}

/**
 * The shadcn template that step 1 copies in candidate mode (`SHADCN_TEMPLATE_DIR`): the pinned commit (scripts/quality/shadcn-pin/).
 * templateRead is the time the recording read the template; a commit committed after it stops the job (templateTimeProblem).
 * The clone's templates/ tree must be the pin's template.tree (templateTreeProblem); a recording records the clone's tree.
 */
async function pinnedTemplate(pin, templateRead) {
  assert.match(pin.commit ?? "", /^[0-9a-f]{40}$/, "the pinned template must be a full commit SHA")
  const dir = join(record, "shadcn-template")
  await command("template-init", "git", ["init", "-q", dir], record)
  await command("template-fetch", "git", ["-C", dir, "fetch", "-q", "--depth", "1", "--filter=blob:none", pin.repository, pin.commit], record)
  await command("template-sparse", "git", ["-C", dir, "sparse-checkout", "set", "templates"], record)
  await command("template-checkout", "git", ["-C", dir, "checkout", "-q", "--detach", "FETCH_HEAD"], record)
  const head = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  assert.equal(head, pin.commit, "The template clone is not the pinned commit")
  const committed = committerTime(dir, head)
  const late = templateTimeProblem({ commit: head, committed, templateRead })
  if (late) throw new Error(late)
  const tree = templateTree(dir, head)
  const changed = recording ? null : templateTreeProblem({ commit: head, tree, recordedTree: pin.tree })
  if (changed) throw new Error(changed)
  console.log(`template: ${pin.repository} at ${head}, templates/ tree ${tree}, committed ${committed}, read ${templateRead} (${recording ? "upstream HEAD, recorded now" : "pinned in scripts/quality/shadcn-pin/pin.json"})`)
  return { env: { SHADCN_TEMPLATE_DIR: join(dir, "templates") }, record: { source: recording ? "recorded now" : "pinned", repository: pin.repository, commit: head, tree, committed } }
}

/** The upstream default branch, which step 1 clones when no template directory is given (published mode). */
function upstreamHead() {
  const output = execFileSync("git", ["ls-remote", "https://github.com/shadcn-ui/ui.git", "HEAD"], { encoding: "utf8" })
  const commit = /^([0-9a-f]{40})\tHEAD$/m.exec(output)?.[1]
  assert.ok(commit, `git ls-remote returned no HEAD: ${output}`)
  return { commit, at: new Date().toISOString() }
}

/** Run documented step lines in one shell, as a reader runs them in a terminal; `cd` in step 1 applies to the later lines. */
async function runSteps(label, lines, cwd, env = {}) {
  const script = join(record, `${label}.sh`)
  await writeFile(script, `set -euo pipefail\n${lines.join("\n")}\n`)
  await command(label, "bash", [script], cwd, env)
}

const registryServer = mode === "candidate" ? await server() : null
const origin = mode === "candidate" ? `http://127.0.0.1:${registryServer.address().port}` : "https://issei51.github.io/flow-design"
const latestNamespace = `${origin}/r/${mode === "candidate" ? "candidate/" : ""}{name}.json`
const fixedNamespace = `${origin}/r/${publishedVersion ?? "v0.1.0"}/{name}.json`
const packagePrefix = mode === "candidate" ? `${origin}/r/${catalog.version}/` : `${registryUrl}/${catalog.version}/`
const shadcn = join(repo, "node_modules/shadcn/dist/index.js")
assert.equal(JSON.parse(await readFile(join(repo, "node_modules/shadcn/package.json"), "utf8")).version, manifest.cli, "Installed shadcn CLI differs from the released version")
// The pinned set of candidate mode: the template, the npm before time and the recorded responses (served by server()).
// When recording, the template HEAD is read first; the recording time, which is also npm's before time, follows it, and
// every recorded response and npm resolution comes after it.
const templatePin = mode !== "candidate" ? null : recording ? { repository: "https://github.com/shadcn-ui/ui.git", ...upstreamHead() } : pinned.pin.template
const npmBefore = mode !== "candidate" ? null : recording ? isoSeconds(new Date()) : pinned.pin.npmBefore
if (mode === "candidate") {
  pinnedEnv = { REGISTRY_URL: `${origin}/shadcn/r`, npm_config_before: npmBefore }
  console.log(`pinned set: template ${templatePin.commit}, npm before ${npmBefore}, ui.shadcn.com responses ${recording ? "recorded now" : `recorded ${pinned.pin.recorded}`} at ${origin}/shadcn/`)
}
const timings = {}
async function timed(label, run) {
  const start = Date.now()
  try { return await run() } finally { timings[label] = Math.round((Date.now() - start) / 1000); console.log(`${label}: ${timings[label]} s`) }
}
try {
  let pages
  if (mode === "candidate") {
    const itemResponse = await fetch(`${origin}/r/candidate/button.json`)
    assert.equal(itemResponse.status, 200, "Candidate Button must be served")
    assert.match(itemResponse.headers.get("content-type") ?? "", /^application\/json\b/, "Candidate JSON MIME")
    assert.equal((await itemResponse.json()).name, "button")
    const missingResponse = await fetch(`${origin}/r/candidate/missing-item.json`)
    assert.equal(missingResponse.status, 404, "Missing candidate item must return HTTP 404")
    console.log(`Candidate HTTP passed: JSON MIME and missing-item 404 at ${origin}; this is a local fixture, not GitHub Pages`)
    const siteDist = resolve(process.env.QUALITY_INSTALL_SITE ?? join(repo, "site/dist"))
    pages = Object.fromEntries(await Promise.all(["ja", "en"].map(async (locale) => [locale, await readFile(join(siteDist, locale, "docs/get-started/index.html"), "utf8")])))
    console.log(`steps: read from the built Get Started pages in ${siteDist}`)
  } else {
    assert.equal(manifest.cli, "4.23.1", "Published release requires the reviewed shadcn CLI 4.23.1")
    // The public host: HTTP 408, 502, 503 and 504 and a broken connection are repeated with the limits of check-release-http.mjs.
    const { request, summary } = repeatingRequest()
    const result = await verifyReleaseHttp({ baseUrl: origin, publicRoot: join(repo, "site/dist"), manifest, request })
    console.log(`Published HTTP passed: ${JSON.stringify(result)} at ${origin}`)
    pages = {}
    for (const locale of ["ja", "en"]) {
      const response = await request(`${origin}/${locale}/docs/get-started/`)
      assert.equal(response.status, 200, `Public Get Started (${locale}) must be served`)
      pages[locale] = Buffer.from(await response.arrayBuffer()).toString("utf8")
    }
    console.log(summary())
    console.log(`steps: read from the public Get Started pages at ${origin}`)
  }
  const pageRecord = {}
  for (const [locale, html] of Object.entries(pages)) {
    await writeFile(join(record, `get-started-${locale}.html`), html)
    pageRecord[locale] = createHash("sha256").update(html).digest("hex")
  }
  const steps = stepsFromPages(pages, manifest.cli)
  // The source document gives the same Next.js theme.css path as the built pages (it is not built into the site).
  if (mode === "candidate") {
    const markdownNext = nextThemeImport(markdownStepTexts(await readFile(join(repo, "docs/web/registry-gallery/get-started.md"), "utf8"))[3] ?? "")
    assert.equal(markdownNext, steps.nextImport, "docs/web/registry-gallery/get-started.md gives another Next.js theme.css path than the built Get Started pages")
  }
  assert.equal(steps.namespace, catalog.namespace, "Step 2 registers another namespace than the catalog")
  assert.equal(steps.registryUrl, "https://issei51.github.io/flow-design/r/{name}.json", "Step 2 registers another Registry URL")
  // The candidate is served locally: only the Registry URL of step 2 changes; the command is otherwise run as shown.
  const register = (namespace) => steps.blocks[1].replace(steps.registryUrl, namespace)
  console.log(`steps: ${JSON.stringify(steps.blocks)}; step 2 runs with ${latestNamespace}`)

  // The documented new project: steps 1 to 4 as shown.
  const template = mode === "candidate" ? await timed("template", () => pinnedTemplate(templatePin, recording ? isoSeconds(new Date(templatePin.at)) : pinned.pin.templateRead)) : null
  const before = mode === "published" ? upstreamHead() : null
  const docsDir = join(record, "docs")
  await mkdir(docsDir, { recursive: true })
  await timed("docs-steps", () => runSteps("docs-steps", [steps.blocks[0], register(latestNamespace), steps.blocks[2]], docsDir, template?.env ?? {}))
  const after = mode === "published" ? upstreamHead() : null
  const templateRecord = template?.record ?? { source: "upstream default branch at run time", repository: "https://github.com/shadcn-ui/ui.git", before, after,
    commit: before.commit === after.commit ? before.commit : null }
  if (mode === "published") console.log(`template: upstream HEAD ${before.commit} at ${before.at}, ${after.commit} at ${after.at}`)
  const docs = join(docsDir, steps.project)
  await access(installed(docs, catalog.items.find((item) => item.name === steps.item).files[0].target))
  checkThemeImport("docs", steps.themeImport, "src/index.css", await installedTheme(docs))
  await writeFile(join(docs, "src/index.css"), steps.css)
  await timed("docs-add", () => command("docs-add", process.execPath, [shadcn, "add", "-y", ...names.map((name) => `@flow-design/${name}`)], docs))
  await checkInstall(docs, "docs")
  await checkPackages(docs, "docs", packagePrefix)
  await writeFile(join(docs, "src/App.tsx"), await readFile(join(repo, "scripts/quality/fixtures/vite-app.tsx")))
  assert.match(await readFile(join(docs, "tsconfig.app.json"), "utf8"), /"erasableSyntaxOnly": true/, "The template's erasableSyntaxOnly must remain enabled")
  await timed("docs-build", () => command("docs-build", "npm", ["run", "build"], docs))
  const docsPort = await freePort()
  await timed("docs-browser", () => browserRun("docs-browser", docs, process.execPath, [join(docs, "node_modules/vite/bin/vite.js"), "preview", "--host", "127.0.0.1", "--port", String(docsPort), "--strictPort"], `http://127.0.0.1:${docsPort}/`, async (page) => {
    await page.getByRole("button", { name: "Flow button" }).click()
    await expect.poll(() => page.locator("body").getAttribute("data-clicked")).toBe("yes")
  }))

  // An existing Vite project: steps 2 to 4 (step 4 for an existing project).
  const vite = join(record, "vite")
  await timed("vite-setup", async () => {
    await command("vite-create", "npm", ["create", "vite@9.4.0", "vite", "--", "--template", "react-ts"], record)
    await command("vite-install", "npm", ["install"], vite)
    await command("vite-tailwind", "npm", ["install", "-D", "tailwindcss@4.3.5", "@tailwindcss/vite@4.3.5"], vite)
    for (const name of ["tsconfig.json", "tsconfig.app.json"]) {
      const path = join(vite, name)
      const source = await readFile(path, "utf8")
      const revised = name === "tsconfig.json"
        ? source.replace('"files": []', '"compilerOptions": { "paths": { "@/*": ["./src/*"] } },\n  "files": []')
        : source.replace('"compilerOptions": {', '"compilerOptions": {\n    "paths": { "@/*": ["./src/*"] },')
      assert.notEqual(revised, source, `Could not configure ${name}`)
      await writeFile(path, revised)
    }
    await writeFile(join(vite, "vite.config.ts"), 'import { fileURLToPath } from "node:url"\nimport react from "@vitejs/plugin-react"\nimport tailwindcss from "@tailwindcss/vite"\nimport { defineConfig } from "vite"\nexport default defineConfig({ plugins: [react(), tailwindcss()], resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } } })\n')
    await writeFile(join(vite, "src/index.css"), '@import "tailwindcss";\n')
    await command("vite-shadcn-init", process.execPath, [shadcn, "init", "-t", "vite", "-b", "base", "-p", "nova", "-y"], vite)
  })
  await timed("vite-steps", () => runSteps("vite-steps", [register(latestNamespace), steps.blocks[2]], vite))
  await timed("vite-add", () => command("vite-add", process.execPath, [shadcn, "add", "-y", ...names.map((name) => `@flow-design/${name}`)], vite))
  await checkInstall(vite, "vite")
  await checkPackages(vite, "vite", packagePrefix)
  const viteImport = checkThemeImport("vite", steps.themeImport, "src/index.css", await installedTheme(vite))
  const viteCss = existingProjectCss(await readFile(join(vite, "src/index.css"), "utf8"), viteImport)
  await writeFile(join(vite, "src/index.css"), viteCss.css)
  console.log(`vite: step 4 for an existing project removed ${viteCss.removed.join(", ")} from src/index.css`)
  await writeFile(join(vite, "src/App.tsx"), await readFile(join(repo, "scripts/quality/fixtures/vite-app.tsx")))
  assert.match(await readFile(join(vite, "tsconfig.app.json"), "utf8"), /"erasableSyntaxOnly": true/, "Vite's standard erasableSyntaxOnly must remain enabled")
  await timed("vite-build", () => command("vite-build", "npm", ["run", "build"], vite))
  const vitePort = await freePort()
  await timed("vite-browser", () => browserRun("vite-browser", vite, process.execPath, [join(vite, "node_modules/vite/bin/vite.js"), "preview", "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort"], `http://127.0.0.1:${vitePort}/`, async (page) => {
    await page.getByRole("button", { name: "Flow button" }).click()
    await expect.poll(() => page.locator("body").getAttribute("data-clicked")).toBe("yes")
  }))

  // An existing Next.js project without src/: steps 2 to 4 (step 4 for an existing project, app/globals.css).
  const next = join(record, "next")
  const nextNamespace = mode === "published" ? fixedNamespace : latestNamespace
  await timed("next-setup", async () => {
    await command("next-create", "npx", ["--yes", "create-next-app@16.5.0", "next", "--ts", "--tailwind", "--eslint", "--app", "--no-src-dir", "--import-alias", "@/*", "--use-npm", "--yes"], record)
    await command("next-shadcn-init", process.execPath, [shadcn, "init", "-t", "next", "-b", "base", "-p", "nova", "-y"], next)
  })
  assert.equal(existsSync(join(next, "src")), false, "The Next.js project must not have src/")
  const existingButton = await readFile(join(next, "components/ui/button.tsx"))
  await timed("next-steps", () => runSteps("next-steps", [register(nextNamespace), steps.blocks[2]], next))
  await timed("next-add", () => command("next-add", process.execPath, [shadcn, "add", "-y", ...names.map((name) => `@flow-design/${name}`)], next))
  await checkInstall(next, "next")
  await checkPackages(next, "next", packagePrefix)
  assert.deepEqual(await readFile(join(next, "components/ui/button.tsx")), existingButton, "Existing shadcn Button changed during Flow Design installation")
  await mkdir(join(next, "app/registry-demo"), { recursive: true })
  await writeFile(join(next, "app/registry-demo/page.tsx"), await readFile(join(repo, "scripts/quality/fixtures/next-page.tsx")))
  await writeFile(join(next, "app/registry-demo/demo-client.tsx"), await readFile(join(repo, "scripts/quality/fixtures/next-demo-client.tsx")))
  // The documented path for Next.js (step 4's text), checked against where the CLI installed theme.css.
  const nextImport = checkThemeImport("next", steps.nextImport, "app/globals.css", await installedTheme(next))
  const nextCss = existingProjectCss(await readFile(join(next, "app/globals.css"), "utf8"), nextImport)
  await writeFile(join(next, "app/globals.css"), nextCss.css)
  console.log(`next: step 4 for an existing project removed ${nextCss.removed.join(", ")} from app/globals.css`)
  assert.match(await readFile(join(next, "tsconfig.json"), "utf8"), /"strict": true/, "Next's standard strict TypeScript setting must remain enabled")
  // A Server Component that uses the item glass, whose client file imports its own CSS file.
  if (names.includes("glass")) {
    await mkdir(join(next, "app/registry-glass"), { recursive: true })
    await writeFile(join(next, "app/registry-glass/page.tsx"), await readFile(join(repo, "scripts/quality/fixtures/next-glass.tsx")))
  }
  await timed("next-build", () => command("next-build", "npm", ["run", "build"], next))
  const nextPort = await freePort()
  await timed("next-browser", () => browserRun("next-browser", next, process.execPath, [join(next, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(nextPort)], `http://127.0.0.1:${nextPort}/registry-demo`, async (page) => {
    const serverHtml = await (await fetch(`http://127.0.0.1:${nextPort}/registry-demo`)).text()
    assert.match(serverHtml, /<h1(?:\s[^>]*)?>Registry server page<\/h1>/, "Next server HTML must contain the page heading before hydration")
    await expect(page.getByRole("heading", { name: "Registry server page" })).toBeVisible()
    await page.getByRole("button", { name: "Count 0" }).click()
    await expect(page.getByRole("button", { name: "Count 1" })).toBeVisible()
    await page.getByRole("button", { name: "Open dialog" }).click()
    await expect(page.getByRole("heading", { name: "Dialog title" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.locator("svg.recharts-surface")).toBeVisible()
    await page.getByTestId("sign-in-email").fill("candidate@example.test")
    await page.getByTestId("sign-in-password").fill("candidate-password")
    await page.getByTestId("sign-in-submit").click()
    await expect(page.getByTestId("sign-in-error")).toContainText("入力した内容を確かめて、もう一度お試しください。")
    if (names.includes("glass")) {
      await page.goto(`http://127.0.0.1:${nextPort}/registry-glass`)
      const glass = page.getByRole("button", { name: "Glass button" })
      await expect(glass).toHaveAttribute("data-surface", "glass")
      await expect(glass).toHaveCSS("background-image", /linear-gradient/)
    }
  }, async (page) => {
    const button = page.getByRole("button", { name: "Count 0" })
    await expect(button).toBeVisible()
    await expect(button).toHaveAttribute("data-slot", "button")
    await expect(page.locator('[data-slot="page-header-title"]')).toHaveText("Registry client components")
    await expect(page.locator('[data-slot="chart"][aria-label="Monthly totals"]')).toHaveCount(1)
  }))
  const projects = { docs: await projectRecord(docs, "docs"), vite: await projectRecord(vite, "vite"), next: await projectRecord(next, "next") }
  const differences = pinned ? versionDifferences(pinned.pin.installed, projects) : { shadcn: [], other: [] }
  await summary(`### registry-install (${mode}${recording ? ", recording" : ""}): main package versions\n\n${versionsSummary(projects, pinned?.pin.installed ?? null)}` +
    (differences.shadcn.length ? `\nshadcn differs from the recorded set${mode === "candidate" ? " (a failure)" : ""}: ${differences.shadcn.join("; ")}\n` : "") +
    (differences.other.length ? `\nOther differences from the recorded set (not a failure): ${differences.other.join("; ")}\n` : ""))
  if (mode === "candidate" && !recording) {
    assert.deepEqual([...unrecorded], [], "ui.shadcn.com requests without a recorded copy")
    assert.deepEqual(differences.shadcn, [], "The installed shadcn differs from the recorded set: the ui.shadcn.com responses or npm's resolution differ from the recording")
  }
  const versions = {
    node: process.version,
    npm: execFileSync("npm", ["--version"], { encoding: "utf8" }).trim(),
    template: templateRecord,
    getStarted: { source: mode === "candidate" ? "built site" : `${origin}/<locale>/docs/get-started/`, sha256: pageRecord, steps: steps.blocks },
    docsVite: JSON.parse(await readFile(join(docs, "node_modules/vite/package.json"), "utf8")).version,
    docsReact: JSON.parse(await readFile(join(docs, "node_modules/react/package.json"), "utf8")).version,
    docsTypeScript: JSON.parse(await readFile(join(docs, "node_modules/typescript/package.json"), "utf8")).version,
    createVite: "9.4.0",
    vite: JSON.parse(await readFile(join(vite, "node_modules/vite/package.json"), "utf8")).version,
    createNextApp: "16.5.0",
    next: JSON.parse(await readFile(join(next, "node_modules/next/package.json"), "utf8")).version,
    shadcnCli: JSON.parse(await readFile(join(repo, "node_modules/shadcn/package.json"), "utf8")).version,
    projects,
    pinned: mode === "candidate" ? { template: templatePin.commit, npmBefore, responses: recording ? "recorded now" : pinned.pin.recorded,
      shadcnRequests: shadcnRequests.length, unrecorded: [...unrecorded] } : null,
    items: names.length,
    mode,
    docsNamespace: latestNamespace,
    viteNamespace: latestNamespace,
    nextNamespace,
    seconds: timings,
  }
  await writeFile(join(record, "versions.json"), `${JSON.stringify(versions, null, 2)}\n`)
  console.log(`Fixture versions: ${JSON.stringify(versions)}`)
  if (recording) {
    assert.deepEqual(recordingProblems, [], "ui.shadcn.com responses changed during the recording")
    const written = await writePin(pinDir, { template: { repository: templatePin.repository, commit: templatePin.commit, tree: template.record.tree },
      templateRead: isoSeconds(new Date(templatePin.at)), recorded: npmBefore, npmBefore, installed: projects, responses: recordedResponses })
    console.log(`pinned set recorded in ${pinDir}: ${Object.keys(written.responses).length} responses, template ${written.template.commit}`)
  }
  console.log(`${mode} installation passed on ${process.version}; evidence: ${record}`)
} catch (error) {
  if (unrecorded.size) {
    console.error(`ui.shadcn.com requests without a recorded copy: ${[...unrecorded].join(", ")}`)
    await summary(`### registry-install: ui.shadcn.com requests without a recorded copy\n\n${[...unrecorded].map((key) => `- ${key}`).join("\n")}\n`)
  }
  console.error(`${mode} installation failed; evidence: ${record}`)
  throw error
} finally {
  if (registryServer) await new Promise((done) => registryServer.close(done))
}
