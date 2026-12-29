import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { parseAst } from "vite"

// What each Preview spec opens, and what the site loads from preview/ and registry/, read from the source text without running
// a test. plan.test.mjs compares both with what plan.mjs selects for a change to these files.
//
// Write no name of a file or folder of a published version in this file, also not in a comment: full-reuse.mjs searches the
// files preview-*.mjs for such names (its constant RELEASE_REFERENCE_PATTERN), and one match stops the reuse of results.
//
// Read for a spec:
// - the files it imports (static import, export from, import()), and the files these import
// - the pages it opens: "#/<id>" in a string of the spec or of a helper in preview/tests/ that it imports, with the component of
//   that id in the Preview catalog. For an address with a computed id (`#/${id}`, "#/pages-" + name) every string of the
//   spec or helper that completes a known id counts, also one with another purpose: the result can be too large, not too small
// - ssr.html and ssr-advanced.html (their entry script), and the harnesses of preview/src/ssr/ that replace this script
// - files and directories of the repository that one string of the spec names, for example for readFileSync: relative to
//   preview/tests/ ("../", "./"), or from the root of the repository ("docs/", "site/", "skills/", "scripts/")
// Not found for a spec:
// - an id or a file name that the spec builds from several parts (`#/${group}-${name}`, join(root, "docs", "web", "x.md"))
// - one unknown page or harness among several that are found, and page.goto(address) in a spec that also opens a known page
// - a file that a harness loads with import.meta.glob or new URL(…, import.meta.url)
// - what the Preview shell loads for every page (preview/src/app.tsx, catalog.ts); its change selects every check

const CODE = /\.(?:tsx?|mts|mjs|js)$/
const isFile = (path) => existsSync(path) && statSync(path).isFile()

function visit(node, seen) {
  if (Array.isArray(node)) { for (const item of node) visit(item, seen); return }
  if (!node || typeof node !== "object") return
  if (typeof node.type === "string") seen(node)
  for (const key in node) if (key !== "type") visit(node[key], seen)
}

/** Reads the sources of one checkout. Parsed files and results are kept, because the specs share most of them. */
export function createSpecReader(checkout) {
  const root = resolve(checkout)
  const parsed = new Map()
  const problems = new Set() // what the reader could not follow; it continues, so that one report names everything
  const reachable = new Map()
  const tests = join(root, "preview/tests")
  const path = (file) => relative(root, file).replaceAll("\\", "/")

  const moduleFile = (from, address) => {
    const name = address.replace(/\?.*$/, "") // "./x.md?raw" loads x.md
    const base = name.startsWith("@/") ? join(root, "registry", name.slice(2))
      : name.startsWith("/src/") ? join(root, "preview", name)
      : name.startsWith(".") ? resolve(dirname(from), name) : null
    if (base === null) return null // a package
    const found = [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`, `${base}.mjs`, `${base}/index.ts`, `${base}/index.tsx`].find(isFile)
    if (!found) problems.add(`${path(from)} imports ${name}, which is not a file`)
    return found ?? null
  }

  // imports: [{ file, names }], where names maps a local name of the import to nothing but its presence.
  // strings: { text, open, close }: open/close tell whether a computed part precedes or follows the text.
  function parse(file) {
    if (parsed.has(file)) return parsed.get(file)
    const result = { imports: [], strings: [], program: null }
    parsed.set(file, result)
    if (!CODE.test(file)) return result
    const lang = file.endsWith("x") ? "tsx" : /\.m?ts$/.test(file) ? "ts" : "js"
    const program = parseAst(readFileSync(file, "utf8"), { lang }, file)
    const add = (source, names = []) => {
      const target = moduleFile(file, source)
      if (target) result.imports.push({ file: target, names })
    }
    const text = (value, open = false, close = false) => result.strings.push({ text: value, open, close })
    visit(program, (node) => {
      if (node.type === "ImportDeclaration") {
        const values = node.specifiers.filter((item) => item.importKind !== "type")
        // `import type` and an import of types only are removed by the build; `import "x"` has no specifiers and stays.
        if (node.importKind !== "type" && (values.length > 0 || node.specifiers.length === 0)) add(node.source.value, values.map((item) => item.local.name))
      } else if ((node.type === "ExportNamedDeclaration" && node.source) || node.type === "ExportAllDeclaration") {
        if (node.exportKind !== "type") add(node.source.value)
      } else if (node.type === "ImportExpression" && node.source.type === "Literal") add(node.source.value)
      else if (node.type === "Literal" && typeof node.value === "string") text(node.value)
      else if (node.type === "TemplateLiteral") {
        node.quasis.forEach((part, i) => text(part.value.cooked ?? "", i > 0, i < node.quasis.length - 1))
      } else if (node.type === "BinaryExpression" && node.operator === "+" && node.left.type === "Literal" && typeof node.left.value === "string") {
        text(node.left.value, false, true)
      }
    })
    result.program = program
    return result
  }

  function closure(entry) {
    if (reachable.has(entry)) return reachable.get(entry)
    const files = new Set()
    const queue = [entry]
    while (queue.length > 0) {
      const file = queue.pop()
      if (files.has(file)) continue
      files.add(file)
      for (const item of parse(file).imports) queue.push(item.file)
    }
    reachable.set(entry, files)
    return files
  }

  // Page id → file of its component. The entries are { id: "<id>", …, page: <Component> } in catalog.ts and in the catalog of each Reference group.
  function readPages() {
    const pages = new Map()
    const groups = join(root, "preview/src/reference/pages")
    const catalogs = [join(root, "preview/src/catalog.ts"),
      ...(existsSync(groups) ? readdirSync(groups).map((name) => join(groups, name, "catalog.ts")).filter(isFile) : [])]
    for (const catalog of catalogs) {
      const { imports, program } = parse(catalog)
      visit(program, (node) => {
        if (node.type !== "ObjectExpression") return
        const value = (key) => node.properties.find((item) => item.type === "Property" && item.key.name === key)?.value
        const id = value("id")
        const page = value("page")
        if (id?.type !== "Literal" || !page) return
        const from = page.type === "Identifier" ? imports.find((item) => item.names.includes(page.name)) : null
        if (!from) problems.add(`${path(catalog)}: the component of the page ${id.value} is not an imported name, so its file is unknown; import it by name from its own file`)
        // Without the file of the component, the catalog with everything it imports counts as the page.
        pages.set(id.value, from?.file ?? catalog)
      })
    }
    return pages
  }
  const pages = readPages()

  const htmlEntry = (name) => {
    const script = /<script type="module" src="([^"]+)"/.exec(readFileSync(join(root, "preview", name), "utf8"))
    return moduleFile(join(root, "preview", name), script[1])
  }

  const filesBelow = (directory) => readdirSync(directory, { recursive: true, encoding: "utf8" }).map((name) => join(directory, name)).filter(isFile)

  const results = new Map()
  function read(spec) {
    if (!results.has(spec)) results.set(spec, readSpec(spec))
    return results.get(spec)
  }

  /**
   * opened: what the spec opens (page, harness, HTML file, or file by name) → repository paths it loads.
   * pages: the number of pages and harnesses found. unresolved: addresses with a computed part for which no id or harness was found.
   * null: the spec is not a file.
   */
  function readSpec(spec) {
    const file = join(tests, spec)
    if (!isFile(file)) return null
    const opened = new Map([["import", new Set([...closure(file)].filter((item) => !item.startsWith(`${tests}/`)).map(path))]])
    const unresolved = []
    let count = 0
    const open = (name, entry) => {
      if (opened.has(name) || entry === null) return
      opened.set(name, new Set([...closure(entry)].map(path)))
      count++
    }
    const sources = [...closure(file)].filter((item) => item.startsWith(`${tests}/`))
    const strings = sources.flatMap((item) => parse(item).strings)
    // The complete strings, and the part before "?" of an address with a query, such as `forms-app?page=${name}`
    const words = new Set(strings.filter((item) => !item.open && (!item.close || item.text.includes("?"))).map((item) => item.text.split("?")[0]))
    for (const { text, close } of strings) {
      for (const match of text.matchAll(/#\/([a-z0-9-]*)/g)) {
        const id = match[1]
        const computed = close && match.index + match[0].length === text.length
        if (pages.has(id)) open(`#/${id}`, pages.get(id))
        if (!computed) continue
        const found = [...pages.keys()].filter((key) => key !== id && key.startsWith(id) && (words.has(key) || words.has(key.slice(id.length))))
        for (const key of found) open(`#/${key}`, pages.get(key))
        if (found.length === 0 && !pages.has(id)) unresolved.push(`#/${id}\${…}`)
      }
      for (const [, name] of text.matchAll(/(?:^|\/)src\/([\w./-]+\.tsx?)(?![\w.])/g)) {
        const module = join(root, "preview/src", name)
        if (isFile(module)) open(`src/${name}`, module)
        else unresolved.push(`src/${name}`)
      }
      if (close && /\/src\/ssr\/[a-z0-9-]*$/.test(text)) {
        const found = [...words].filter((word) => /^[a-z0-9-]+\.tsx$/.test(word) && isFile(join(root, "preview/src/ssr", word)))
        for (const word of found) open(`src/ssr/${word}`, join(root, "preview/src/ssr", word))
        if (found.length === 0) unresolved.push(`${text}\${…}`)
      }
      for (const [name] of text.matchAll(/\bssr(?:-[a-z]+)?\.html\b/g)) if (isFile(join(root, "preview", name))) open(name, htmlEntry(name))
      if (/^(?:\.\.?\/|(?:docs|site|skills|scripts)\/)[\w./-]+$/.test(text)) {
        const target = resolve(text.startsWith(".") ? tests : root, text)
        if (isFile(target)) opened.set(text, new Set([path(target)]))
        else if (existsSync(target) && target !== root) opened.set(text, new Set(filesBelow(target).map(path)))
      }
    }
    return { opened, pages: count, unresolved: [...new Set(unresolved)] }
  }

  /**
   * What the site loads from preview/ and registry/: file of the site, or page of the catalogs → repository paths.
   * - the imports of each file in site/src/ and site/tests/, and the files and directories that one of their strings names
   * - @import and @source of its style sheets (Tailwind CSS reads the class names of every file below an @source)
   * - every page of the catalogs: site/scripts/build-preview-bundle.mjs builds one frame script for each
   */
  function readSite() {
    const loaded = new Map()
    const add = (name, files) => {
      const paths = [...files].map(path).filter((item) => /^(?:preview|registry)\//.test(item))
      if (paths.length > 0) loaded.set(name, new Set([...(loaded.get(name) ?? []), ...paths]))
    }
    const addTarget = (name, target) => { if (existsSync(target)) add(name, isFile(target) ? [target] : filesBelow(target)) }
    for (const file of ["site/src", "site/tests"].flatMap((directory) => filesBelow(join(root, directory)))) {
      if (file.endsWith(".css")) {
        for (const [, target] of readFileSync(file, "utf8").matchAll(/@(?:import|source)\s+"(\.[^"]+)"/g)) addTarget(path(file), resolve(dirname(file), target))
      }
      if (!CODE.test(file)) continue
      add(path(file), closure(file))
      for (const { text } of parse(file).strings) {
        const named = /^(?:(?:\.\.)?\/)*((?:preview|registry)\/[\w./-]+)$/.exec(text)
        if (named) addTarget(path(file), join(root, named[1]))
      }
    }
    for (const [id, file] of pages) add(`the page ${id}`, closure(file))
    return loaded
  }

  return { read, readSite, pages, problems }
}

const firstOf = (files) => `${files.slice(0, 3).join(", ")}${files.length > 3 ? ` and ${files.length - 3} more files` : ""}`

/**
 * Compares what each spec opens with the plan. groups: the ledger. groupsFor(path): the Preview groups that a change to path selects.
 * withoutPage: spec → reason, for a spec that opens no page.
 * allowed: "<spec> <path or address>" → reason, for a file that does not select the spec, or an address without a file, on purpose.
 * Returns one line for each problem, also for what the reader could not follow.
 */
export function specSelectionProblems({ reader, groups, groupsFor, withoutPage = {}, allowed = {} }) {
  const selected = new Map()
  const problems = []
  const used = new Set()
  const specs = new Set()
  const exempt = (key) => { if (!Object.hasOwn(allowed, key)) return false; used.add(key); return true }
  for (const [group, list] of Object.entries(groups)) for (const spec of list) {
    specs.add(spec)
    const result = reader.read(spec)
    if (result === null) { problems.push(`${spec}: is in preview/test-ledger.json, but preview/tests/ has no such file; correct the ledger`); continue }
    const { opened, pages, unresolved } = result
    const unknown = unresolved.filter((address) => !exempt(`${spec} ${address}`))
    if (unknown.length > 0) problems.push(`${spec}: cannot find the page of ${unknown.join(", ")}`)
    if (pages === 0 && unknown.length === 0 && !withoutPage[spec]) problems.push(`${spec}: opens no page that this check finds; add the spec to the list with a reason`)
    if (pages > 0 && withoutPage[spec]) problems.push(`${spec}: is in the list of specs without a page, but opens ${[...opened.keys()].filter((name) => name !== "import").join(", ")}`)
    for (const [name, files] of opened) {
      const missed = []
      for (const file of files) {
        if (!selected.has(file)) selected.set(file, new Set(groupsFor(file)))
        if (selected.get(file).has(group)) continue
        if (!exempt(`${spec} ${file}`)) missed.push(file)
      }
      const place = missed.some((file) => !/^(?:preview|registry)\//.test(file)) ? "add the file to documentsReadBySpecs in plan.mjs" : "correct classifyPreviewGroups in plan.mjs"
      if (missed.length > 0) problems.push(`${spec} (${group}) opens ${name}, but a change to ${firstOf(missed)} does not select ${group}; ${place}`)
    }
  }
  for (const spec of Object.keys(withoutPage)) if (!specs.has(spec)) problems.push(`${spec}: is in the list of specs without a page, but not in the ledger`)
  for (const key of Object.keys(allowed)) if (!used.has(key)) problems.push(`${key}: the exception is not needed`)
  return [...reader.problems, ...problems]
}

/** Compares what the site loads from preview/ and registry/ with the plan. selectsSite(path): whether a change to path selects the site. */
export function siteSelectionProblems({ reader, selectsSite }) {
  const selected = new Map()
  const problems = []
  for (const [name, files] of reader.readSite()) {
    for (const file of files) if (!selected.has(file)) selected.set(file, selectsSite(file))
    const missed = [...files].filter((file) => !selected.get(file))
    if (missed.length > 0) problems.push(`${name} (site) loads ${firstOf(missed)}, but a change there does not select the site; correct classify in plan.mjs`)
  }
  return [...reader.problems, ...problems]
}
