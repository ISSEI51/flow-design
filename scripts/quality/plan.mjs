import { execFileSync } from "node:child_process"
import { appendFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

export function classify(files) {
  const matches = (pattern) => files.some((file) => pattern.test(file))
  const full = matches(/^(registry\/|scripts\/verify\/|package(-lock)?\.json$|\.node-version$|\.github\/workflows\/|scripts\/quality\/)/)
    || matches(/^preview\/src\/reference\/(?!pages\/(?:dashboard|data-management|analytics|workflows|settings|authentication|administration)\/)/)
    || matches(/^preview\/src\/(?:ssr|data)\//)
    || matches(/^preview\/(?:playwright\.config\.ts|vite\.config\.ts|tsconfig\.json|tests\/(?:page-errors|pointer-guard|helpers|ssr-server|load-simulation)\.(?:ts|tsx))$/)
    || matches(/^site\/(?:content\/pages\.json|vite\.config\.ts|scripts\/(?:postbuild|preview-artifacts|verify)\.mjs|src\/(?:preferences|preview-contract|preview-child|content)\.)/)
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
