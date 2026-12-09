import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, readFileSync, realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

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

export function classifySkills(files) {
  const skill = files.some(file => /^(?:skills\/flow-design\/|docs\/agent-skills\/|site\/content\/agent-skills\.json$)/.test(file))
  const fixtures = files.some(file => file.startsWith("docs/agent-skills/fixtures/"))
  return { skills: skill, skillsFixtures: fixtures }
}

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
  const preview = full || matches(/^(preview\/|registry\/(?:pages|patterns)\/|docs\/web\/(components|patterns|pages)\/)/)
  const site = full || matches(/^(site\/|docs\/web\/|docs\/diagrams\/|README\.md$|SOURCE_IMAGE_NOTICES\.md$)/)
  const registry = full || matches(/^(registry\/|site\/scripts\/postbuild\.mjs$)/)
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
    } else if (/^preview\/src\/reference\/pages\//.test(file) || /^registry\/pages\//.test(file)) {
      groups = ["Pages", "SSR"]
    } else if (/^preview\/src\/ssr\//.test(file)) {
      groups = ["SSR"]
    } else if (/^registry\/patterns\//.test(file) || /^preview\/src\/(?:pages\/(?:app-structure|data-analysis|data-browsing|forms-workflows|patterns-integration|system-account)|data\/(?:app-structure|data-analysis|data-browsing|forms-workflows|patterns-integration|system-account))\//.test(file)) {
      groups = ["Patterns", "Pages", "SSR"]
    } else if (/^preview\/src\/(?:pages\/(?:advanced|data-display|feedback|forms|navigation|overlays)\/|pages\/button-page\.tsx$|data\/data-display\/)/.test(file)) {
      groups = ["Components", "SSR"]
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
  Pages: Object.freeze(["pages-chromium", "pages-webkit"]),
  Components: Object.freeze(["components-chromium", "components-webkit"]),
})

// A scoped run executes every full lane of each planned group and no other lane.
// A full run uses the fixed eight-lane matrix instead, so its scoped list is empty.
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

const directRun = import.meta.main === true || (import.meta.main === undefined &&
  !process.execArgv.some((arg) => ["-e", "--eval", "-p", "--print"].includes(arg)) &&
  process.argv[1] && existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)))
if (directRun) {
  const base = process.argv[2]
  const head = process.argv[3] ?? "HEAD"
  if (!base || !/^[a-f0-9]{7,40}$/.test(base)) throw new Error("usage: node scripts/quality/plan.mjs <base-sha> [head]")
  const files = execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", `${base}...${head}`], { encoding: "utf8" }).split("\0").filter(Boolean)
  const scope = classify(files)
  const dateCandidate = scope.full && dateOnlyPlan({ files,
    event: process.env.GITHUB_EVENT_NAME, attempt: Number(process.env.GITHUB_RUN_ATTEMPT) })
  const previewGroups = classifyPreviewGroups(files)
  const skillsScope = classifySkills(files)
  const lanes = scopedLanes({ ...scope, previewGroups })
  const plan = { base, head, files, ...scope, ...skillsScope, previewGroups, scopedLanes: lanes, dateCandidate }
  console.log(JSON.stringify(plan))
  if (process.env.GITHUB_OUTPUT) {
    for (const key of ["full", "preview", "site", "registry"]) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${plan[key]}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, `preview_groups=${previewGroups.join(",")}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, `scoped_lanes=${JSON.stringify(lanes)}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, `skills=${skillsScope.skills}\nskills_fixtures=${skillsScope.skillsFixtures}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, `date_candidate=${dateCandidate}\nbase_sha=${base}\n`)
  }
}
