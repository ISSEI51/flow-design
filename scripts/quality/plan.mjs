import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, readFileSync, realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { previousRunBaseFromEnv } from "./plan-base.mjs"

function readSpecOwners() {
  const manifest = new URL("../../preview/test-ledger.json", import.meta.url)
  if (!existsSync(manifest)) return new Map()
  const groups = JSON.parse(readFileSync(manifest, "utf8")).groups
  return new Map(Object.entries(groups).flatMap(([group, paths]) => paths.map(path => [path, group])))
}

function siteOnly(file) {
  return /^(?:site\/src\/(?:app|docs|gallery|search|website-content|agent-skills)\.tsx$|site\/src\/(?:docs|style|website)\.css$|site\/content\/(?:pages|agent-skills)\.json$|site\/scripts\/(?:docs-static|gallery-static|agent-skills-static|website-static)\.mjs$|site\/tests\/[a-z0-9-]+\.spec\.ts$|site\/public\/(?:brand|images|gallery-images)\/)/.test(file)
}

function knownSkillsPath(file) {
  return /^skills\/flow-design\/(?:SKILL\.md|LICENSE|references\/(?:philosophy|design|registry|implementation|review)\.md|scripts\/check-package\.mjs)$/.test(file)
}

function knownAgentDocsPath(file) {
  return /^docs\/agent-skills\/[a-z0-9-]+\.md$/.test(file)
    || /^docs\/agent-skills\/fixtures\/(?:[a-z0-9-]+\/)*[a-zA-Z0-9_.-]+\.(?:md|html|mjs|js|json|csv|tsx|ts|css)$/.test(file)
    || file === "docs/agent-skills/fixtures/react-host/.gitignore"
}

// The area of each skills job of quality.yml: the files whose change selects it (classifySkills), the plan field and the
// plan job output that select it, and the words for a commit without a file of the area (noFiles). skills-package checks the Agent Skill package and the pages
// that describe it; skills-fixtures builds the fixtures. plan.test.mjs binds the paths the two jobs read in quality.yml
// to these areas.
export const SKILLS_AREAS = Object.freeze({
  "skills-package": Object.freeze({ field: "skills", output: "skills",
    pattern: /^(?:skills\/flow-design\/|docs\/agent-skills\/|site\/content\/agent-skills\.json$)/,
    noFiles: "no file under skills/flow-design/ or docs/agent-skills/, and no site/content/agent-skills.json" }),
  "skills-fixtures": Object.freeze({ field: "skillsFixtures", output: "skills_fixtures", pattern: /^docs\/agent-skills\/fixtures\//,
    noFiles: "no file under docs/agent-skills/fixtures/" }),
})

export function classifySkills(files) {
  const selects = (job) => files.some((file) => SKILLS_AREAS[job].pattern.test(file))
  return { skills: selects("skills-package"), skillsFixtures: selects("skills-fixtures") }
}

// Product and Preview sources that specs of every group open: a Components spec tests a layer on a complete Page, a Patterns
// spec presses buttons on real Pages, and specs of all groups open the harnesses in preview/src/ssr/. The group of a spec in
// preview/test-ledger.json follows its subject, not the files it opens, so a change to these sources selects every group.
// plan.test.mjs reads what each spec opens (preview-spec-sources.mjs) and fails if a change to it would not select the spec.
// The site shows the same sources (its Gallery and documents load the Preview screens, and its frame builds its CSS from all of
// preview/src/ and registry/), so a change also selects the browser tests of the site. The other files there are `full`.
const sharedPreviewSources = /^(?:registry\/(?:patterns|pages)\/|preview\/src\/(?:reference\/pages|ssr|pages|data)\/)/

// Documents that a spec reads as a file, with the group of the spec: glass.spec.ts compares its list of parts with the table in
// glass.md. A change selects this group in addition to the checks of a document. plan.test.mjs fails for a document missing here.
const documentsReadBySpecs = new Map([["docs/web/glass.md", "Components"]])

export function classify(files) {
  const matches = (pattern) => files.some((file) => pattern.test(file))
  const specOwners = readSpecOwners()
  const pageGroups = "dashboard|data-management|analytics|workflows|settings|authentication|administration|app|foundation"
  const narrowReferencePage = new RegExp(`^preview/src/reference/pages/(?:${pageGroups})/`)
  const narrowPreviewPage = /^preview\/src\/pages\/(?:advanced|app-structure|data-analysis|data-browsing|data-display|feedback|forms|forms-workflows|navigation|overlays|patterns-integration|system-account)\//
  const narrowPreviewData = /^preview\/src\/data\/(?:data-analysis|data-browsing|data-display|forms-workflows|patterns-integration|system-account)\//
  const narrowPreview = (file) => narrowReferencePage.test(file)
    || narrowPreviewPage.test(file)
    || narrowPreviewData.test(file)
    || file.startsWith("preview/src/ssr/")
    || file === "preview/src/pages/button-page.tsx"
    || (file.startsWith("preview/tests/") && specOwners.has(file.slice("preview/tests/".length)))
  const narrowSite = siteOnly
  const narrowRegistry = (file) => /^(?:registry\/pages\/|registry\/patterns\/)/.test(file)
  const full = files.some((file) => /^(scripts\/|vendor\/|package(-lock)?\.json$|\.node-version$|\.github\/|\.gitignore$|AGENTS\.md$|LICENSE$|docs\/web\/(?:pages\/reference-contract\.md$|registry-gallery\/foundation\.md$)|(?:\.agents|\.claude|\.codex)\/)/.test(file)
    || (file.startsWith("registry/") && !narrowRegistry(file))
    || (file.startsWith("preview/") && !narrowPreview(file))
    || (file.startsWith("site/") && !narrowSite(file))
    || (file.startsWith("docs/agent-skills/") && !knownAgentDocsPath(file))
    || (file.startsWith("skills/flow-design/") && !knownSkillsPath(file))
    || !/^(?:preview\/|site\/|registry\/|scripts\/|vendor\/|docs\/web\/|docs\/diagrams\/|docs\/agent-skills\/|skills\/flow-design\/|\.github\/|(?:\.agents|\.claude|\.codex)\/|README\.md$|SOURCE_IMAGE_NOTICES\.md$)/.test(file))
  const preview = full || matches(/^(preview\/|registry\/(?:pages|patterns)\/|docs\/web\/(components|patterns|pages)\/)/) || files.some((file) => documentsReadBySpecs.has(file))
  const site = full || matches(/^(site\/|docs\/web\/|docs\/diagrams\/|README\.md$|SOURCE_IMAGE_NOTICES\.md$)/) || matches(sharedPreviewSources)
  // registry-install runs the install steps of the built Get Started page (site/content/pages.json, rendered to static HTML by
  // site/src/docs.tsx), so a change to those steps runs it. It also compares step 4's Next.js theme.css path with
  // the source document docs/web/registry-gallery/get-started.md.
  const registry = full || matches(/^(registry\/|site\/scripts\/(?:postbuild|website-static|docs-static)\.mjs$|site\/src\/docs\.tsx$|site\/content\/pages\.json$|docs\/web\/registry-gallery\/get-started\.md$)/)
  return { full, preview, site, registry }
}

const allPreviewGroups = ["Components", "Patterns", "Pages", "SSR"]

// Each known spec has one owner. Unknown specs and shared paths use all groups.
export function classifyPreviewGroups(files, specOwners = undefined) {
  if (!specOwners) specOwners = readSpecOwners()
  const selected = new Set()
  for (const file of files) {
    let groups = []
    if (/^(?:preview\/tests\/[^/]+\.spec\.ts)$/.test(file)) {
      const owner = specOwners.get(file.slice("preview/tests/".length))
      groups = owner ? [owner] : allPreviewGroups
    } else if (sharedPreviewSources.test(file)) {
      groups = allPreviewGroups
    } else if (documentsReadBySpecs.has(file)) {
      groups = [documentsReadBySpecs.get(file)]
    } else if (/^docs\/web\/components\//.test(file)) {
      groups = ["Components"]
    } else if (/^docs\/web\/patterns\//.test(file)) {
      groups = ["Patterns"]
    } else if (/^docs\/web\/pages\//.test(file) && file !== "docs/web/pages/reference-contract.md") {
      groups = ["Pages"]
    } else if (knownAgentDocsPath(file) || knownSkillsPath(file)) {
      groups = []
    } else if (classify([file]).full) {
      groups = allPreviewGroups
    }
    for (const group of groups) selected.add(group)
  }
  return allPreviewGroups.filter(group => selected.has(group))
}

// The full preview matrix lanes of each group, in the matrix order of LANES in
// scripts/quality/parallel-selection.mjs. plan.mjs runs without npm ci and other
// modules; plan.test.mjs checks this table against LANES.
export const LANES_BY_PREVIEW_GROUP = Object.freeze({
  SSR: Object.freeze(["ssr"]),
  Patterns: Object.freeze(["patterns-chromium-desktop", "patterns-chromium-mobile", "patterns-webkit"]),
  Pages: Object.freeze(["pages-chromium-1", "pages-chromium-2", "pages-chromium-3", "pages-webkit-1", "pages-webkit-2", "pages-webkit-3"]),
  Components: Object.freeze(["components-chromium", "components-webkit"]),
})

// A scoped run executes every full lane of each planned group and no other lane.
// A full run uses the fixed matrix of every lane instead, so its scoped list is empty.
export function scopedLanes({ full, preview, previewGroups }) {
  if (full || !preview) return []
  return Object.entries(LANES_BY_PREVIEW_GROUP).filter(([group]) => previewGroups.includes(group)).flatMap(([, lanes]) => lanes)
}

export function dateOnlyPlan({ files, event, attempt }) {
  if (event !== "push" || attempt !== 1) return false
  // This is only a candidate. The candidate-only preflight verifies the
  // source, audit trailer, GitHub baseline and paired builds before raw skip.
  return files.length === 1 && files[0] === "registry/releases/manifest.json"
}

const fullSha = /^[a-f0-9]{40}$/

// The commit range whose changes this run verifies. Quality runs on pull_request and on push to main.
// - pull_request: GitHub checks out a merge commit (github.sha) of the pull request head into the base
//   branch tip at the time the merge commit was made. Its first parent is that base tip and its second
//   parent is the pull request head, so first parent..merge commit is exactly what the pull request
//   changes in the tree under test. The event's pull_request.base.sha is not used: it can remain an
//   older base tip after the base branch moved (run 48326783209 reported 09aac78 while its merge commit
//   was made on 1a28c90), and an older base adds the base branch's own changes to the range.
// - push: the head SHA of the newest earlier main push Quality run whose selected jobs ran to a conclusion
//   (`previous`, found by scripts/quality/plan-base.mjs), so base..head also holds the pushes of runs that were
//   cancelled while pending or did not finish their selected jobs. github.event.before is only recorded: a newer
//   push cancels the pending run of the previous push, and before..head would leave that push's range unchecked
//   (run 50083051873 for 8aa77592, cancelled by run 50089008835 for ec5ee0d2).
// When the range cannot be established, every check runs (full) and the reason is recorded: a head that
// is not a full commit SHA or not in the clone, a pull_request head that is not a two-parent merge commit,
// a missing pull request head SHA, a second parent that is not the event's pull request head, a first
// parent that is not in the clone (shallow fetch), a push base that could not be determined (plan-base.mjs
// gives the reason: a failed GitHub request, no earlier run that counts, and so on), a push base that is not
// in the clone (in a clone that is not shallow: no fetched ref reaches it, as after a force push; in a shallow
// clone the fetch depth is a second possible cause), a push base that is not an ancestor of head (rewritten
// history), or an event other than pull_request and push.
export function resolveRange({ event, head, prHead, before, previous, git }) {
  const unresolved = (reason) => ({ event: event ?? null, base: null, head: head ?? null, source: "unresolved", reason })
  const commit = (sha) => { try { git(["cat-file", "-e", `${sha}^{commit}`]); return true } catch { return false } }
  if (!fullSha.test(head ?? "")) return unresolved(`head is not a full commit SHA: ${JSON.stringify(head ?? null)}`)
  if (!commit(head)) return unresolved(`head ${head} is not in the clone`)
  if (event === "pull_request") {
    // Parent lines of the commit object's header; a shallow clone keeps them even when the parents are not fetched.
    const header = git(["cat-file", "commit", head]).split("\n\n")[0]
    const parents = header.split("\n").filter((line) => line.startsWith("parent ")).map((line) => line.slice(7))
    if (parents.length !== 2) return unresolved(`pull_request head ${head} has ${parents.length} parent(s), not the two of a GitHub merge commit`)
    if (!fullSha.test(prHead ?? "")) return unresolved(`pull request head SHA is missing: ${JSON.stringify(prHead ?? null)}`)
    if (parents[1] !== prHead) return unresolved(`second parent ${parents[1]} of ${head} is not the pull request head ${prHead}`)
    if (!commit(parents[0])) return unresolved(`first parent ${parents[0]} of ${head} is not in the clone (shallow fetch)`)
    return { event, base: parents[0], head, source: "merge-first-parent", reason: null }
  }
  if (event === "push") {
    // How the base was chosen, recorded in the plan whether or not the range is resolved.
    const push = { before: before ?? null, baseRun: previous?.baseRun ?? null, passedOver: previous?.passedOver ?? [] }
    const unresolvedPush = (reason) => ({ ...unresolved(reason), push })
    if (!previous || previous.base === null) return unresolvedPush(previous?.reason ?? "the base of the push was not searched")
    const base = previous.base
    const of = `the head of run ${previous.baseRun?.id ?? "?"}`
    if (!fullSha.test(base)) return unresolvedPush(`push base is not a full commit SHA: ${JSON.stringify(base)}`)
    if (!commit(base)) {
      // A clone that is not shallow has every commit reachable from its fetched refs, so the base is missing only
      // when none of them reaches it (a force push moved the branch away from it). A shallow clone can also
      // miss it because of the fetch depth, and the two causes cannot be told apart from the clone.
      let shallow = null
      try { shallow = git(["rev-parse", "--is-shallow-repository"]).trim() } catch {}
      return unresolvedPush(shallow === "false"
        ? `push base ${base} (${of}) is not in the clone, which is not shallow: no fetched ref reaches it (for example after a force push)`
        : `push base ${base} (${of}) is not in the clone, which is ${shallow === "true" ? "shallow" : "of unknown depth"}: ` +
          "the fetch depth or a force push can have left it out, and the two causes cannot be told apart")
    }
    try { git(["merge-base", "--is-ancestor", base, head]) } catch {
      return unresolvedPush(`push base ${base} (${of}) is not an ancestor of ${head} (rewritten history)`)
    }
    return { event, base, head, source: "push-previous-run", reason: null, push }
  }
  return unresolved(`event ${JSON.stringify(event ?? null)} has no defined range`)
}

// The files tracked in a commit, relative to the repository root (git ls-tree; the working tree is not read). --full-tree
// lists the whole tree also when cwd is a subdirectory; without it, git lists only that subdirectory's files.
export function trackedFilesOf(commit, cwd) {
  return execFileSync("git", ["ls-tree", "-r", "--full-tree", "--name-only", "-z", commit], { cwd, encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean)
}

/**
 * The skills jobs for an unresolved range: classifySkills over every file tracked in the checked-out commit (trackedFiles),
 * as if each had changed. So a job runs when any file of its area is tracked, and a deleted or renamed file that it needs
 * makes it fail, as on a resolved range. A job is left out only when no file of its area is tracked (main before Agent
 * Skills: run 50188000567 failed both jobs because they ran without their files); unselectedJobs names it and why.
 */
export function unresolvedSkillsScope(trackedFiles) {
  const scope = classifySkills(trackedFiles)
  const unselectedJobs = Object.entries(SKILLS_AREAS).filter(([, area]) => !scope[area.field])
    .map(([job, area]) => ({ job, reason: `the commit tracks ${area.noFiles}` }))
  return { ...scope, unselectedJobs }
}

/**
 * The plan for a resolved range's files, or every check when the range is unresolved. On an unresolved range the skills
 * jobs follow unresolvedSkillsScope(trackedFiles), the files tracked in the checked-out commit.
 */
export function planFromRange(range, files, { attempt, trackedFiles } = {}) {
  const resolved = range.base !== null
  if (!resolved && !Array.isArray(trackedFiles)) throw new Error("an unresolved range needs the tracked files of the commit")
  const scope = resolved ? classify(files) : { full: true, preview: true, site: true, registry: true }
  const dateCandidate = resolved && scope.full && dateOnlyPlan({ files, event: range.event, attempt })
  const previewGroups = resolved ? classifyPreviewGroups(files) : [...allPreviewGroups]
  const skillsScope = resolved ? { ...classifySkills(files), unselectedJobs: [] } : unresolvedSkillsScope(trackedFiles)
  const lanes = scopedLanes({ ...scope, previewGroups })
  return { base: range.base, head: range.head,
    range: { event: range.event, source: range.source, reason: range.reason, ...(range.push ? { push: range.push } : {}) },
    files, ...scope, ...skillsScope, previewGroups, scopedLanes: lanes, dateCandidate }
}

// The warning of an unresolved range: the reason, and the skills jobs left out because no file of their area is tracked.
function everyCheckWarning(plan) {
  const leftOut = plan.unselectedJobs.map((item) => `${item.job} (${item.reason})`).join("; ")
  return `${plan.range.reason}${leftOut ? `. Not selected, because they have no file to check: ${leftOut}` : ""}`
}

const usage = "usage: node scripts/quality/plan.mjs --event <pull_request|push> --head <sha> [--pr-head <sha>] [--before <sha>]\n" +
  "       node scripts/quality/plan.mjs <base-sha> [head]   (local comparison with an explicit base)"
const directRun = import.meta.main === true || (import.meta.main === undefined &&
  !process.execArgv.some((arg) => ["-e", "--eval", "-p", "--print"].includes(arg)) &&
  process.argv[1] && existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)))
if (directRun) {
  const git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  const args = process.argv.slice(2)
  let range
  if (args[0]?.startsWith("--")) {
    // GitHub Actions: the range is derived from the checked-out commit, not from the event's base SHA.
    const options = {}
    for (let i = 0; i < args.length; i += 2) {
      const name = args[i]
      if (!["--event", "--head", "--pr-head", "--before"].includes(name) || i + 1 >= args.length || name in options) throw new Error(usage)
      options[name] = args[i + 1]
    }
    if (!options["--event"] || options["--head"] === undefined) throw new Error(usage)
    // A push needs the earlier runs (GitHub API, GITHUB_TOKEN of the plan step); a pull request does not.
    const previous = options["--event"] === "push" ? await previousRunBaseFromEnv({ env: process.env, head: options["--head"] }) : undefined
    range = resolveRange({ event: options["--event"], head: options["--head"], prHead: options["--pr-head"] || undefined,
      before: options["--before"] || undefined, previous, git })
  } else {
    const base = args[0]
    const head = args[1] ?? "HEAD"
    if (!base || !/^[a-f0-9]{7,40}$/.test(base)) throw new Error(usage)
    range = { event: process.env.GITHUB_EVENT_NAME ?? null, base, head, source: "explicit", reason: null }
  }
  const files = range.base === null ? [] : git(["diff", "--no-renames", "--name-only", "-z",
    range.source === "explicit" ? `${range.base}...${range.head}` : `${range.base}..${range.head}`]).split("\0").filter(Boolean)
  // The plan job and the skills jobs check out the same commit (github.sha), so HEAD's tree is the tree those jobs check.
  const plan = planFromRange(range, files, { attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    trackedFiles: range.base === null ? trackedFilesOf("HEAD") : undefined })
  console.log(JSON.stringify(plan))
  const escape = (text) => text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")
  if (range.base === null && process.env.GITHUB_ACTIONS === "true") {
    console.log(`::warning title=Quality plan selects every check::${escape(everyCheckWarning(plan))}`)
  }
  if (range.base !== null && range.push && process.env.GITHUB_ACTIONS === "true") {
    const run = range.push.baseRun
    const passed = range.push.passedOver.map((item) => `#${item.number} ${item.headSha.slice(0, 8)} (${item.reason})`)
    console.log(`::notice title=Quality plan base::${escape(`base ${range.base} is the head of run ${run.id} (#${run.number}, attempt ` +
      `${run.attempt}, ${run.conclusion}), the newest earlier main push run whose selected jobs ran to a conclusion; ` +
      `push before ${range.push.before ?? "none"}; newer runs passed over: ${passed.length ? passed.join("; ") : "none"}`)}`)
  }
  if (process.env.GITHUB_OUTPUT) {
    for (const key of ["full", "preview", "site", "registry"]) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${plan[key]}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, `preview_groups=${plan.previewGroups.join(",")}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, `scoped_lanes=${JSON.stringify(plan.scopedLanes)}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, `skills=${plan.skills}\nskills_fixtures=${plan.skillsFixtures}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, `unselected_jobs=${JSON.stringify(plan.unselectedJobs)}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, `date_candidate=${plan.dateCandidate}\nbase_sha=${plan.base ?? ""}\n`)
  }
}
