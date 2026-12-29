import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { parseAst } from "vite"

// What each Preview spec opens, read from the source text without running a test. plan.test.mjs compares it with the groups
// that plan.mjs selects for a change to these files.
//
// Read for a spec:
// - the files it imports (static import, export from, import()), and the files these import
// - the pages it opens: "#/<id>" in a string of the spec or of a helper in preview/tests/ that it imports, with the component of
//   that id in the Preview catalog. For an address with a computed id (`#/${id}`, "#/pages-" + name) every string of the
//   spec or helper that completes a known id counts, also one with another purpose: the result can be too large, not too small
// - ssr.html and ssr-advanced.html (their entry script), and the harnesses of preview/src/ssr/ that replace this script
// - files and directories of the repository that a string of the spec names relative to preview/tests/, for example for readFileSync
// Not read: an id or a file name that the spec builds from several computed parts, and what the Preview shell loads for every
// page (preview/src/app.tsx, catalog.ts), whose change selects every check.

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
  const reachable = new Map()
  const tests = join(root, "preview/tests")
  const path = (file) => relative(root, file).replaceAll("\\", "/")

  const moduleFile = (from, name) => {
    const base = name.startsWith("@/") ? join(root, "registry", name.slice(2))
      : name.startsWith("/src/") ? join(root, "preview", name)
      : name.startsWith(".") ? resolve(dirname(from), name) : null
    if (base === null) return null // a package
    const found = [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`, `${base}.mjs`, `${base}/index.ts`, `${base}/index.tsx`].find(isFile)
    if (!found) throw new Error(`${path(from)} imports ${name}, which is not a file`)
    return found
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
        if (!from) throw new Error(`${path(catalog)}: the component of the page ${id.value} is not an imported name`)
        pages.set(id.value, from.file)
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
   */
  function readSpec(spec) {
    const file = join(tests, spec)
    const opened = new Map([["import", new Set([...closure(file)].filter((item) => !item.startsWith(`${tests}/`)).map(path))]])
    const unresolved = []
    let count = 0
    const open = (name, entry) => {
      if (opened.has(name)) return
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
      if (/^\.\.\/[\w./-]+$/.test(text)) {
        const target = resolve(tests, text)
        if (isFile(target)) opened.set(text, new Set([path(target)]))
        else if (existsSync(target) && target !== root) opened.set(text, new Set(filesBelow(target).map(path)))
      }
    }
    return { opened, pages: count, unresolved: [...new Set(unresolved)] }
  }

  return { read, pages }
}

/**
 * Compares what each spec opens with the plan. groups: the ledger. groupsFor(path): the Preview groups that a change to path selects.
 * withoutPage: spec → reason, for a spec that opens no page.
 * allowed: "<spec> <path or address>" → reason, for a file that does not select the spec, or an address without a file, on purpose.
 * Returns one line for each problem.
 */
export function specSelectionProblems({ reader, groups, groupsFor, withoutPage = {}, allowed = {} }) {
  const selected = new Map()
  const problems = []
  const used = new Set()
  const specs = new Set()
  const exempt = (key) => { if (!Object.hasOwn(allowed, key)) return false; used.add(key); return true }
  for (const [group, list] of Object.entries(groups)) for (const spec of list) {
    specs.add(spec)
    const { opened, pages, unresolved } = reader.read(spec)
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
      if (missed.length > 0) problems.push(`${spec} (${group}) opens ${name}, but a change to ${missed.slice(0, 3).join(", ")}${missed.length > 3 ? ` and ${missed.length - 3} more files` : ""} does not select ${group}`)
    }
  }
  for (const spec of Object.keys(withoutPage)) if (!specs.has(spec)) problems.push(`${spec}: is in the list of specs without a page, but not in the ledger`)
  for (const key of Object.keys(allowed)) if (!used.has(key)) problems.push(`${key}: the exception is not needed`)
  return problems
}
