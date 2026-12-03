import { execFileSync } from "node:child_process"

const base = process.argv[2]
const head = process.argv[3] ?? "HEAD"
if (!base || !/^[a-f0-9]{7,40}$/.test(base)) throw new Error("usage: node scripts/quality/plan.mjs <base-sha> [head]")
const files = execFileSync("git", ["diff", "--name-only", `${base}...${head}`], { encoding: "utf8" }).trim().split("\n").filter(Boolean)
const matches = (pattern) => files.some((file) => pattern.test(file))
const full = matches(/^(registry\/|scripts\/verify\/|package(-lock)?\.json$|\.node-version$|\.github\/workflows\/|scripts\/quality\/)/)
  || matches(/^preview\/src\/(reference\/(adapter|services|backend|core|model|transport|routes)|ssr)\//)
  || matches(/^site\/src\/(preferences|preview-contract|preview-child|content)\./)
const preview = full || matches(/^(preview\/|docs\/web\/(components|patterns|pages)\/)/)
const site = full || matches(/^(site\/|docs\/web\/|README\.md$)/)
const registry = full || matches(/^(registry\/|site\/scripts\/postbuild\.mjs$)/)
const plan = { base, head, files, full, preview, site, registry }
console.log(JSON.stringify(plan))
if (process.env.GITHUB_OUTPUT) {
  const { appendFileSync } = await import("node:fs")
  for (const key of ["full", "preview", "site", "registry"]) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${plan[key]}\n`)
}
