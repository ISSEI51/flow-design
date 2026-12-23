import { readFile, writeFile, mkdir } from "node:fs/promises"
import { resolve, dirname } from "node:path"
import { parse } from "@babel/parser"

const itemFiles = (markdown) => [...new Set([...markdown.matchAll(/registry\/(?:components|patterns|pages)\/[a-z0-9./-]+\.tsx?/g)].map((match) => match[0]))]

function apiFromFile(path, source) {
  const statements = parse(source, { sourceType: "module", plugins: ["typescript", "jsx"] }).program.body
  const declarations = new Map()
  const symbols = []
  const functions = []
  for (const statement of statements) {
    const declaration = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement
    if (declaration?.type === "TSTypeAliasDeclaration" || declaration?.type === "TSInterfaceDeclaration") declarations.set(declaration.id.name, declaration)
    if (declaration?.type === "FunctionDeclaration" && declaration.id) functions.push({ name: declaration.id.name, params: declaration.params })
    if (declaration?.type === "VariableDeclaration") for (const item of declaration.declarations) {
      if (item.id.type === "Identifier" && (item.init?.type === "ArrowFunctionExpression" || item.init?.type === "FunctionExpression")) functions.push({ name: item.id.name, params: item.init.params })
    }
    if (statement.type !== "ExportNamedDeclaration") continue
    if (declaration?.id?.name) symbols.push({ name: declaration.id.name, kind: declaration.type })
    if (declaration?.type === "VariableDeclaration") for (const item of declaration.declarations) if (item.id.type === "Identifier") symbols.push({ name: item.id.name, kind: "Variable" })
    for (const item of statement.specifiers) {
      const name = item.exported.name ?? item.exported.value
      symbols.push({ name, kind: statement.exportKind === "type" ? "Type" : "Export" })
    }
  }
  const props = []
  function collect(node, seen) {
    if (!node) return
    if (node.type === "TSTypeLiteral" || node.type === "TSInterfaceBody") {
      for (const member of node.members ?? node.body) {
        if (member.type !== "TSPropertySignature" && member.type !== "TSMethodSignature") continue
        const name = member.key.name ?? member.key.value
        if (name !== undefined) props.push({ name: String(name), signature: source.slice(member.start, member.end) })
      }
    } else if (node.type === "TSIntersectionType" || node.type === "TSUnionType") {
      for (const part of node.types) collect(part, seen)
    } else if (node.type === "TSParenthesizedType") collect(node.typeAnnotation, seen)
    else if (node.type === "TSTypeReference" && node.typeName.type === "Identifier" && !seen.has(node.typeName.name)) {
      const declaration = declarations.get(node.typeName.name)
      if (declaration) { seen.add(node.typeName.name); collect(declaration.typeAnnotation ?? declaration.body, seen) }
    }
  }
  for (const symbol of symbols.filter((entry) => entry.name.endsWith("Props"))) {
    const declaration = declarations.get(symbol.name)
    if (declaration) collect(declaration.typeAnnotation ?? declaration.body, new Set([symbol.name]))
  }
  const exported = new Set(symbols.map((entry) => entry.name))
  const defaults = []
  for (const candidate of functions.filter((entry) => exported.has(entry.name))) {
    const first = candidate.params[0]
    if (first?.type !== "ObjectPattern") continue
    for (const property of first.properties) {
      if (property.type !== "ObjectProperty" || property.value.type !== "AssignmentPattern") continue
      const name = property.key.name ?? property.key.value
      if (name === undefined) continue
      defaults.push({ symbol: candidate.name, name: String(name), expression: source.slice(property.value.right.start, property.value.right.end) })
    }
  }
  return { symbols: [...new Map(symbols.map((entry) => [entry.name, entry])).values()], props: [...new Map(props.map((entry) => [entry.signature, entry])).values()], defaults }
}

const records = new Map()
/** The public API of the Registry files that a Docs item's source document names. */
export function docsApi(page) {
  if (!records.has(page.id)) records.set(page.id, readDocsApi(page))
  return records.get(page.id)
}

async function readDocsApi(page) {
  const markdown = await readFile(page.source, "utf8")
  const files = itemFiles(markdown)
  if (!files.length) throw new Error(`No Registry source in ${page.source}`)
  const symbols = []
  const props = []
  const defaults = []
  for (const path of files) {
    const source = await readFile(path, "utf8")
    const api = apiFromFile(path, source)
    symbols.push(...api.symbols.map((entry) => ({ ...entry, file: path })))
    props.push(...api.props.map((entry) => ({ ...entry, file: path })))
    defaults.push(...api.defaults.map((entry) => ({ ...entry, file: path })))
  }
  return { source: page.source, files, symbols, props, defaults }
}

export async function writeDocsApi(pages, dist) {
  const result = {}
  for (const page of pages.filter((entry) => entry.docs)) {
    const data = await docsApi(page)
    const { files, symbols, props, defaults } = data
    const output = resolve(dist, "docs-api", `${page.id}.json`)
    await mkdir(dirname(output), { recursive: true })
    await writeFile(output, JSON.stringify(data))
    result[page.id] = { files: files.length, symbols: symbols.length, props: props.length, defaults: defaults.length }
  }
  return result
}
