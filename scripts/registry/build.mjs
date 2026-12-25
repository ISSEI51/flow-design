import { readFile, readdir, mkdir, writeFile, rm } from "node:fs/promises"
import { resolve, relative, dirname, extname, join, posix } from "node:path"
import { fileURLToPath } from "node:url"
import { parse } from "@babel/parser"
import { registryItemSchema, registrySchema } from "shadcn/schema"
import { packageUrl, vendoredPackages } from "./validate-artifact-set.mjs"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const registryRoot = join(root, "registry")
const version = "v0.1.5"
const namespace = "@flow-design"
const schema = "https://ui.shadcn.com/schema/registry-item.json"
const normalized = (value) => value.replaceAll("\\", "/")
const slug = (value) => value.toLowerCase().replaceAll(" & ", "-and-").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

function rows(markdown, heading, endHeading) {
  const start = markdown.indexOf(heading)
  if (start < 0) throw new Error(`Missing catalog heading: ${heading}`)
  const end = endHeading ? markdown.indexOf(endHeading, start + heading.length) : markdown.length
  return markdown.slice(start, end < 0 ? undefined : end).split("\n").filter((line) => line.startsWith("| ")).map((line) => line.split("|").slice(1, -1).map((part) => part.trim()))
}

async function sourceCatalog() {
  const componentDoc = await readFile(join(root, "docs/web/components/README.md"), "utf8")
  const patternDoc = await readFile(join(root, "docs/web/patterns/integration-review.md"), "utf8")
  const pageDoc = await readFile(join(root, "docs/web/pages/overview.md"), "utf8")
  const items = []
  items.push({ name: "foundation", layer: "foundation", title: "Foundation", document: "docs/web/tokens.md", paths: ["registry/foundation/theme.css"] })
  // Optional. No other item depends on it, so a product without glass receives none of its styles.
  items.push({ name: "glass", layer: "foundation", title: "Glass", document: "docs/web/glass.md", paths: ["registry/glass/glass.tsx", "registry/glass/glass-background.tsx", "registry/glass/glass.css"] })
  for (const [title, link] of rows(componentDoc, "| コンポーネント | 資料 | 状態 |", "## ファイルの配置")) {
    if (!link?.startsWith("[")) continue
    const name = link.match(/\]\(([^)]+)\)/)?.[1]?.replace(/\.md$/, "")
    if (!name) throw new Error(`Invalid Component row: ${title}`)
    items.push({ name, layer: "component", title, document: `docs/web/components/${name}.md`, paths: [`registry/components/ui/${name}.tsx`] })
  }
  let group = ""
  for (const [groupCell, title, files] of rows(patternDoc, "### Patterns（27 種類）", "| 共通 |")) {
    if (groupCell && groupCell !== "グループ" && groupCell !== "---") group = groupCell
    if (!title || title === "Pattern" || title === "---" || !files?.includes("`")) continue
    const name = slug(title)
    const paths = [...files.matchAll(/`([^`]+)`/g)].map((match) => `registry/patterns/${match[1]}`)
    items.push({ name, layer: "pattern", title, document: `docs/web/patterns/${name}.md`, paths })
  }
  for (const [, title, , file] of rows(pageDoc, "## 初期の 20 種類", "20 種類とも実装")) {
    if (!file?.includes("`")) continue
    const path = file.match(/`([^`]+)`/)?.[1]
    if (!path || !path.endsWith(".tsx")) continue
    const name = posix.basename(path, ".tsx")
    items.push({ name, layer: "page", title, document: `docs/web/pages/${name}.md`, paths: [`registry/pages/${path}`] })
  }
  // Shared time calculations are consumed by period-comparison and analysis-filters.
  // Keep the source in one auxiliary item so item-level grouping cannot create a cycle.
  const analysisFilters = items.find((item) => item.name === "analysis-filters")
  analysisFilters.paths = analysisFilters.paths.filter((path) => path !== "registry/patterns/analysis-time.ts")
  const metricOverview = items.find((item) => item.name === "metric-overview")
  metricOverview.paths = metricOverview.paths.filter((path) => path !== "registry/patterns/metric-format.ts")
  // The kind of a restriction decides how blocked-press.tsx shows its reason, and permission-states uses blocked-press.tsx.
  const permissionStates = items.find((item) => item.name === "permission-states")
  permissionStates.paths = permissionStates.paths.filter((path) => path !== "registry/patterns/access-decision.ts")
  const expected = { component: 39, pattern: 27, page: 20 }
  for (const [layer, count] of Object.entries(expected)) {
    const actual = items.filter((item) => item.layer === layer).length
    if (actual !== count) throw new Error(`${layer} catalog has ${actual} items, expected ${count}`)
  }
  return items
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const paths = []
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) paths.push(...await walk(path))
    else if (entry.isFile()) paths.push(normalized(relative(root, path)))
  }
  return paths
}

function auxiliaryName(path) {
  const suffix = path.replace(/^registry\//, "").replace(/\.[^.]+$/, "").replaceAll("/", "-")
  return `support-${suffix}`
}

function installTarget(path) {
  return `src/flow-design/${path.replace(/^registry\//, "")}`
}

function resolveImport(sourcePath, specifier) {
  if (specifier.startsWith("@/")) return `registry/${specifier.slice(2)}`
  if (specifier.startsWith(".")) return normalized(posix.normalize(posix.join(posix.dirname(sourcePath), specifier)))
  return null
}

function lookupSource(base, sources) {
  for (const suffix of ["", ".ts", ".tsx", ".css", "/index.ts", "/index.tsx"]) {
    const path = `${base}${suffix}`
    if (sources.has(path)) return path
  }
  throw new Error(`Missing internal import: ${base}`)
}

function moduleSpecifiers(path, content) {
  if (!/\.tsx?$/.test(path)) return []
  const found = []
  const tree = parse(content, { sourceType: "module", plugins: ["typescript", "jsx"] })
  function add(literal) {
    if (literal?.type === "StringLiteral") found.push({ value: literal.value, start: literal.start + 1, end: literal.end - 1 })
  }
  function visit(node) {
    if (!node || typeof node !== "object") return
    if (["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(node.type)) add(node.source)
    if (node.type === "ImportExpression") add(node.source)
    if (node.type === "CallExpression" && ["Import", "Identifier"].includes(node.callee?.type) && (node.callee.type === "Import" || node.callee.name === "require")) add(node.arguments?.[0])
    for (const [key, value] of Object.entries(node)) {
      if (key === "loc" || key === "comments" || key === "tokens") continue
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === "object") visit(value)
    }
  }
  visit(tree.program)
  return found
}

function packageName(specifier) {
  if (specifier.startsWith("node:")) throw new Error(`Node built-in is not allowed in Registry: ${specifier}`)
  const parts = specifier.split("/")
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]
}

function assertGraph(items) {
  const byName = new Map(items.map((item) => [item.name, item]))
  const active = new Set()
  const visited = new Set()
  function visit(name, stack) {
    if (active.has(name)) throw new Error(`Registry cycle: ${[...stack, name].join(" -> ")}`)
    if (visited.has(name)) return
    const item = byName.get(name)
    if (!item) throw new Error(`Unknown Registry dependency: ${name}`)
    active.add(name)
    for (const dependency of item.registryDependencies) visit(dependency, [...stack, name])
    active.delete(name)
    visited.add(name)
  }
  for (const item of items) visit(item.name, [])
  for (const item of items) {
    if (item.name !== "foundation" && !closure(item.name, byName).has("foundation")) throw new Error(`Foundation missing from ${item.name}`)
  }
}

function closure(name, byName, result = new Set()) {
  for (const dependency of byName.get(name).registryDependencies) {
    if (result.has(dependency)) continue
    result.add(dependency)
    closure(dependency, byName, result)
  }
  return result
}

async function build() {
  const baseItems = await sourceCatalog()
  baseItems.push({ name: "third-party-notices", layer: "foundation", title: "Third-party notices", document: "docs/web/stack.md", paths: ["registry/THIRD_PARTY_NOTICES.md"], auxiliary: true })
  const allPaths = (await walk(registryRoot)).filter((path) => !path.startsWith("registry/metadata/") && !path.startsWith("registry/releases/") && !path.startsWith("registry/dist/") && path !== "registry/.gitignore")
  const sources = new Set(allPaths)
  const owner = new Map()
  for (const item of baseItems) for (const path of item.paths) {
    if (!sources.has(path)) throw new Error(`Catalog source missing: ${path}`)
    if (owner.has(path)) throw new Error(`Duplicate file: ${path}`)
    owner.set(path, item.name)
  }
  const unowned = allPaths.filter((path) => !owner.has(path))
  for (const path of unowned) {
    if (!/\.(ts|tsx)$/.test(path)) throw new Error(`Unowned non-code file: ${path}`)
    const name = auxiliaryName(path)
    baseItems.push({ name, layer: "foundation", title: name, document: "docs/web/stack.md", paths: [path], auxiliary: true })
    owner.set(path, name)
  }
  const names = new Set()
  const targets = new Set()
  const packageLock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"))
  // An npm package installed from a vendored tarball is published with this Registry version (archive.mjs)
  // and referenced by that fixed URL, so the Preview and every Registry recipient install the same bytes.
  const vendored = new Map([...(await vendoredPackages(root))].map(([file, value]) => [value.name, file]))
  const contents = new Map(await Promise.all(allPaths.map(async (path) => [path, await readFile(join(root, path), "utf8")])))
  const items = []
  for (const item of baseItems) {
    if (names.has(item.name)) throw new Error(`Duplicate item: ${item.name}`)
    names.add(item.name)
    const deps = new Set(item.name === "foundation" ? [] : ["foundation"])
    if (item.paths.some((path) => path.startsWith("registry/components/ui/") || path === "registry/lib/utils.ts" || path === "registry/hooks/use-mobile.ts")) deps.add("third-party-notices")
    const npm = new Set()
    const files = []
    for (const path of item.paths) {
      const target = installTarget(path)
      if (targets.has(target)) throw new Error(`Target collision: ${target}`)
      targets.add(target)
      let content = contents.get(path)
      const imports = moduleSpecifiers(path, content)
      for (const entry of imports.slice().reverse()) {
        const local = resolveImport(path, entry.value)
        if (local) {
          if (local.startsWith("preview/") || local.startsWith("site/")) throw new Error(`Reverse dependency: ${path} -> ${entry.value}`)
          const dependencyPath = lookupSource(local, sources)
          const dependencyOwner = owner.get(dependencyPath)
          if (!dependencyOwner) throw new Error(`Unowned import: ${dependencyPath}`)
          if (dependencyOwner !== item.name) deps.add(dependencyOwner)
          if (entry.value.startsWith("@/")) {
            let rewritten = posix.relative(posix.dirname(path), dependencyPath).replace(/\.(tsx?|css)$/, "")
            if (!rewritten.startsWith(".")) rewritten = `./${rewritten}`
            content = `${content.slice(0, entry.start)}${rewritten}${content.slice(entry.end)}`
          }
        } else {
          const name = packageName(entry.value)
          if (name !== "react" && name !== "react-dom") {
            const pinned = packageLock.packages[`node_modules/${name}`]?.version
            if (!pinned) throw new Error(`Npm dependency missing in lockfile: ${name} (${path})`)
            npm.add(vendored.has(name) ? `${name}@${packageUrl(version, vendored.get(name))}` : `${name}@${pinned}`)
          }
        }
      }
      files.push({ path, type: "registry:file", target, content })
    }
    const document = join(root, item.document)
    const docContent = await readFile(document, "utf8").catch(() => { throw new Error(`Missing item document: ${item.document}`) })
    const heading = docContent.match(/^# (.+)$/m)?.[1] ?? item.title
    const summaryLine = docContent.split("\n").slice(1).find((line) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(line) && line.length > 10 && !/^\s*(?:[-|#<`]|\d+\.)/.test(line) && !/^(状態|実装|プレビュー|資料)/.test(line)) ?? heading
    const summaryText = summaryLine.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replaceAll("`", "").trim()
    const japaneseSummary = summaryText.match(/^.{1,180}?[。.!?]/u)?.[0] ?? summaryText.slice(0, 180)
    const englishSummary = item.auxiliary ? "Internal source required by other Registry items." : item.name === "glass" ? "Optional glass surfaces for the Sidebar, header, menus, dialogs and controls." : item.layer === "foundation" ? "Design tokens and shared styles for React products." : `Flow Design ${item.title} ${item.layer === "page" ? "reference page" : item.layer === "pattern" ? "pattern" : "component"} for React.`
    items.push({
      name: item.name, layer: item.layer, title: { ja: heading, en: item.title },
      summary: { ja: japaneseSummary.trim(), en: englishSummary }, aliases: { ja: [], en: [] },
      document: item.document, files, registryDependencies: [...deps].sort(), npmDependencies: [...npm].sort(),
      status: "verified", auxiliary: !!item.auxiliary, install: null,
    })
  }
  assertGraph(items)
  items.sort((a, b) => a.name.localeCompare(b.name))
  const catalog = { version, namespace, items: items.map(({ files, ...item }) => ({ ...item, files: files.map(({ content, ...file }) => file) })) }
  const output = resolve(process.argv[2] ?? join(root, "registry/dist"))
  const rDirectory = join(output, "r")
  const candidate = join(rDirectory, "candidate")
  await rm(candidate, { recursive: true, force: true })
  await mkdir(candidate, { recursive: true })
  const registry = { $schema: "https://ui.shadcn.com/schema/registry.json", name: "flow-design", homepage: "https://issei51.github.io/flow-design/", items: [] }
  for (const item of items) {
    const type = item.layer === "component" ? "registry:ui" : item.layer === "page" ? "registry:page" : item.layer === "pattern" ? "registry:block" : "registry:lib"
    const json = { $schema: schema, name: item.name, type, title: item.title.en, description: item.summary.en, dependencies: item.npmDependencies, registryDependencies: item.registryDependencies.map((name) => `${namespace}/${name}`), files: item.files }
    const parsed = registryItemSchema.safeParse(json)
    if (!parsed.success) throw new Error(`shadcn item schema failed for ${item.name}: ${parsed.error.message}`)
    registry.items.push({ name: item.name, type, title: item.title.en, description: item.summary.en, dependencies: item.npmDependencies, registryDependencies: json.registryDependencies, files: item.files.map(({ content, ...file }) => file) })
    await writeFile(join(candidate, `${item.name}.json`), `${JSON.stringify(json, null, 2)}\n`)
  }
  const parsedRegistry = registrySchema.safeParse(registry)
  if (!parsedRegistry.success) throw new Error(`shadcn registry schema failed: ${parsedRegistry.error.message}`)
  await writeFile(join(candidate, "registry.json"), `${JSON.stringify(registry, null, 2)}\n`)
  await writeFile(join(rDirectory, "catalog.json"), `${JSON.stringify(catalog, null, 2)}\n`)
  await mkdir(join(root, "registry/metadata"), { recursive: true })
  await writeFile(join(root, "registry/metadata/catalog.json"), `${JSON.stringify(catalog, null, 2)}\n`)
  console.log(`Generated ${items.length} items (${items.filter((item) => !item.auxiliary).length} public) at ${candidate}; no released URL was written`)
}

await build()
