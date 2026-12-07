import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

export function classify(files) {
  const matches = (pattern) => files.some((file) => pattern.test(file))
  const pageGroups = "dashboard|data-management|analytics|workflows|settings|authentication|administration"
  const narrowReferencePage = new RegExp(`^preview/src/reference/pages/(?:${pageGroups})/`)
  const narrowPreviewPage = /^preview\/src\/pages\/(?:advanced|app-structure|data-analysis|data-browsing|data-display|feedback|forms|forms-workflows|navigation|overlays|patterns-integration|system-account)\//
  const narrowPageTest = new RegExp(`^preview/tests/pages-(?:${pageGroups})-[a-z0-9-]+\\.spec\\.ts$`)
  const narrowFeatureTest = /^preview\/tests\/(?:button|advanced|app-structure|data-analysis|data-browsing|data-display|feedback|forms|forms-workflows|navigation|overlays|patterns-integration|system-account)(?:-[a-z0-9-]+)?\.spec\.ts$/
  const narrowPreview = (file) => narrowReferencePage.test(file)
    || narrowPreviewPage.test(file)
    || file === "preview/src/pages/button-page.tsx"
    || narrowPageTest.test(file)
    || narrowFeatureTest.test(file)
  const narrowSite = (file) => file === "site/src/style.css" || file === "site/src/search.tsx" || file === "site/tests/shortcut.spec.ts"
  const full = files.some((file) => /^(registry\/|scripts\/|vendor\/|package(-lock)?\.json$|\.node-version$|\.github\/|\.gitignore$|AGENTS\.md$|LICENSE$|docs\/web\/(?:pages\/reference-contract\.md$|registry-gallery\/foundation\.md$))/.test(file)
    || (file.startsWith("preview/") && !narrowPreview(file))
    || (file.startsWith("site/") && !narrowSite(file)))
  const preview = full || matches(/^(preview\/|docs\/web\/(components|patterns|pages)\/)/)
  const site = full || matches(/^(site\/|docs\/web\/|README\.md$)/)
  const registry = full || matches(/^(registry\/|site\/scripts\/postbuild\.mjs$)/)
  return { full, preview, site, registry }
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
  const plan = { base, head, files, ...scope, dateCandidate }
  console.log(JSON.stringify(plan))
  if (process.env.GITHUB_OUTPUT) {
    for (const key of ["full", "preview", "site", "registry"]) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${plan[key]}\n`)
    appendFileSync(process.env.GITHUB_OUTPUT, `date_candidate=${dateCandidate}\nbase_sha=${base}\n`)
  }
}
