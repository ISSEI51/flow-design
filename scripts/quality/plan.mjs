import { execFileSync } from "node:child_process"
import { appendFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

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
  const full = files.some((file) => /^(registry\/|scripts\/(?:verify|quality|tokens)\/|package(-lock)?\.json$|\.node-version$|\.github\/|\.gitignore$|AGENTS\.md$|LICENSE$|docs\/web\/(?:pages\/reference-contract\.md$|registry-gallery\/foundation\.md$))/.test(file)
    || (file.startsWith("preview/") && !narrowPreview(file))
    || (file.startsWith("site/") && !narrowSite(file)))
  const preview = full || matches(/^(preview\/|docs\/web\/(components|patterns|pages)\/)/)
  const site = full || matches(/^(site\/|docs\/web\/|README\.md$)/)
  const registry = full || matches(/^(registry\/|site\/scripts\/postbuild\.mjs$)/)
  return { full, preview, site, registry }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const base = process.argv[2]
  const head = process.argv[3] ?? "HEAD"
  if (!base || !/^[a-f0-9]{7,40}$/.test(base)) throw new Error("usage: node scripts/quality/plan.mjs <base-sha> [head]")
  const files = execFileSync("git", ["diff", "--name-only", `${base}...${head}`], { encoding: "utf8" }).trim().split("\n").filter(Boolean)
  const plan = { base, head, files, ...classify(files) }
  console.log(JSON.stringify(plan))
  if (process.env.GITHUB_OUTPUT) for (const key of ["full", "preview", "site", "registry"]) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${plan[key]}\n`)
}
