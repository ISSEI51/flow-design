/** Verify a runtime skip against a direct, checked-in test or beforeEach declaration. */
import { readFileSync } from "node:fs"
import { basename, isAbsolute, join, resolve } from "node:path"
import { parse } from "@babel/parser"

const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
const named = (node, name) => node?.type === "Identifier" && node.name === name
const member = (node, property) => node?.type === "MemberExpression" && !node.computed && named(node.property, property)
const call = (node, target, method) => node?.type === "CallExpression" &&
  (method ? member(node.callee, method) && named(node.callee.object, target) : named(node.callee, target))
const string = (node) => node?.type === "StringLiteral" ? node.value : null
const callbackOf = (node) => node?.arguments?.at(-1)?.type === "ArrowFunctionExpression" ||
  node?.arguments?.at(-1)?.type === "FunctionExpression" ? node.arguments.at(-1) : null
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// The last parsed source. The callers ask about many tests of one file in a row, and the index is only read.
let lastIndex = null

export function sourceIndex(source, file) {
  if (lastIndex?.source === source && lastIndex.file === file) return lastIndex.index
  const index = parseIndex(source, file)
  lastIndex = { source, file, index }
  return index
}

function parseIndex(source, file) {
  let ast
  try { ast = parse(source, { sourceType: "module", sourceFilename: file, plugins: ["typescript", "jsx"] }) }
  catch { return null }
  if (ast.errors?.length) return null
  const parent = new WeakMap()
  const calls = []
  const nodes = []
  const visit = (node, owner = null) => {
    if (!object(node) || typeof node.type !== "string") return
    if (owner) parent.set(node, owner)
    nodes.push(node)
    if (node.type === "CallExpression") calls.push(node)
    for (const [key, value] of Object.entries(node)) {
      if (["loc", "extra", "leadingComments", "trailingComments", "innerComments", "comments", "tokens", "errors"].includes(key)) continue
      if (Array.isArray(value)) for (const child of value) visit(child, node)
      else visit(value, node)
    }
  }
  visit(ast)
  const direct = (node) => {
    const statement = parent.get(node)
    if (statement?.type !== "ExpressionStatement" || statement.expression !== node) return false
    const owner = parent.get(statement)
    if (owner?.type === "Program") return true
    if (owner?.type !== "BlockStatement") return false
    const callback = parent.get(owner)
    const registration = parent.get(callback)
    return callbackOf(registration) === callback && callback.body === owner && call(registration, "test", "describe")
  }
  const scopes = (node) => {
    const result = []
    let current = node
    while (current) {
      const outer = parent.get(current)
      if (call(outer, "test", "describe") && callbackOf(outer) === current) {
        if (!direct(outer) || string(outer.arguments[0]) === null) return null
        result.push({ title: string(outer.arguments[0]), line: outer.loc.start.line })
      }
      current = outer
    }
    return result.reverse()
  }
  const directStatement = (statement) => {
    const owner = parent.get(statement)
    if (owner?.type === "Program") return true
    if (owner?.type !== "BlockStatement") return false
    const callback = parent.get(owner)
    const registration = parent.get(callback)
    return callbackOf(registration) === callback && callback.body === owner && call(registration, "test", "describe")
  }
  return { calls, nodes, parent, direct, directStatement, scopes }
}

function reportDeclaration(report, test) {
  const found = []
  const walk = (suites, path = [], root = true) => {
    for (const suite of suites ?? []) {
      const next = root ? [] : [...path, { title: suite.title, line: suite.line }]
      for (const spec of suite.specs ?? []) {
        if (spec.file === test.file && spec.id === test.playwrightId && spec.title === test.titles?.at(-1) &&
            spec.tests?.some((item) => item.projectName === test.project) &&
            same(next.map((entry) => entry.title), test.titles.slice(0, -1))) found.push({ spec, scopes: next })
      }
      walk(suite.suites, next, false)
    }
  }
  walk(report?.suites)
  return found.length === 1 && Number.isSafeInteger(found[0].spec.line) ? found[0] : null
}

function directSkip(callback, skip, onlyStatement) {
  if (!callback) return false
  if (callback.body === skip) return true
  const statements = callback.body?.type === "BlockStatement" ? callback.body.body : null
  return !!statements && (!onlyStatement || statements.length === 1) &&
    statements.some((statement) => statement.type === "ExpressionStatement" && statement.expression === skip)
}

function fixture(callback, name) {
  const first = callback?.params?.[0]
  return first?.type === "ObjectPattern" && first.properties.some((property) =>
    property.type === "ObjectProperty" && !property.computed && property.shorthand === true &&
    named(property.key, name) && named(property.value, name))
}

function projectName(node, callback) {
  if (!named(callback?.params?.[1], "info") || !member(node, "name") ||
      !member(node.object, "project") || !named(node.object.object, "info")) return false
  return true
}

const children = (node) => Object.entries(node ?? {}).flatMap(([key, value]) => {
  if (["loc", "extra", "leadingComments", "trailingComments", "innerComments"].includes(key)) return []
  return Array.isArray(value) ? value : [value]
}).filter((value) => object(value) && typeof value.type === "string")

function mentions(node, names) {
  if (node?.type === "Identifier" && names.has(node.name)) return true
  return children(node).some((child) => mentions(child, names))
}

/** Reject callback-local shadows and writes to every project-derived condition binding. */
function stableBindings(callback, expression, loopNames = []) {
  const names = new Set(loopNames)
  const collect = (node) => {
    if (node?.type === "Identifier" && ["isMobile", "browserName", "info"].includes(node.name)) names.add(node.name)
    else for (const child of children(node)) collect(child)
  }
  collect(expression)
  if (!names.size) return false
  const unsafe = (node) => {
    if (!object(node) || typeof node.type !== "string") return false
    if (node.type === "VariableDeclarator" && mentions(node.id, names) ||
        ["FunctionDeclaration", "ClassDeclaration"].includes(node.type) && mentions(node.id, names) ||
        node.type === "CatchClause" && mentions(node.param, names) ||
        ["ArrowFunctionExpression", "FunctionExpression"].includes(node.type) &&
          node.params?.some((param) => mentions(param, names)) ||
        (["AssignmentExpression", "UpdateExpression", "ForInStatement", "ForOfStatement"].includes(node.type) ||
          node.type === "UnaryExpression" && node.operator === "delete") &&
          mentions(node.left ?? node.argument, names) ||
        node.type === "CallExpression" && named(node.callee, "eval")) return true
    return children(node).some(unsafe)
  }
  return !unsafe(callback.body)
}

/** A small expression grammar over fixed Playwright project properties; no source is evaluated. */
function condition(node, callback, project, bindings = new Map()) {
  const mobile = project === "mobile" || project === "webkit-mobile"
  const browser = project === "webkit" || project === "webkit-mobile" ? "webkit" : "chromium"
  if (named(node, "isMobile") && fixture(callback, "isMobile")) return mobile
  if (node?.type === "ArrowFunctionExpression" && node.body?.type !== "BlockStatement")
    return condition(node.body, node, project, bindings)
  if (node?.type === "UnaryExpression" && node.operator === "!") {
    const value = condition(node.argument, callback, project, bindings)
    return value === null ? null : !value
  }
  if (node?.type === "LogicalExpression" && ["&&", "||"].includes(node.operator)) {
    const left = condition(node.left, callback, project, bindings)
    const right = condition(node.right, callback, project, bindings)
    return left === null || right === null ? null : node.operator === "&&" ? left && right : left || right
  }
  if (node?.type === "BinaryExpression" && ["===", "!=="].includes(node.operator)) {
    if (node.left?.type === "Identifier" && bindings.has(node.left.name)) {
      const actual = bindings.get(node.left.name)
      const expected = literal(node.right)
      if ((actual === null || typeof actual === "string" || typeof actual === "number") && expected !== UNKNOWN)
        return node.operator === "===" ? actual === expected : actual !== expected
    }
    const actual = projectName(node.left, callback) ? project :
      named(node.left, "browserName") && fixture(callback, "browserName") ? browser : null
    const expected = string(node.right)
    if (actual === null || expected === null || !["desktop", "mobile", "webkit", "chromium"].includes(expected)) return null
    return node.operator === "===" ? actual === expected : actual !== expected
  }
  if (node?.type === "CallExpression" && member(node.callee, "includes") &&
      projectName(node.callee.object, callback) && node.arguments.length === 1 && string(node.arguments[0]) === "mobile")
    return project.includes("mobile")
  return null
}

const UNKNOWN = Symbol("unknown literal")
const unwrap = (node) => node?.type === "TSAsExpression" ? unwrap(node.expression) : node
const literal = (node) => {
  node = unwrap(node)
  if (node?.type === "StringLiteral" || node?.type === "NumericLiteral") return node.value
  return node?.type === "NullLiteral" ? null : UNKNOWN
}

/** Only the four checked-in registration shapes use these literal values. */
function arrayValues(node) {
  node = unwrap(node)
  if (node?.type !== "ArrayExpression" || !node.elements.length || node.elements.length > 20) return null
  const values = []
  for (const element of node.elements) {
    const value = literal(element)
    if (value !== UNKNOWN) { values.push(value); continue }
    const tuple = unwrap(element)
    if (tuple?.type === "ArrayExpression" && tuple.elements.length === 2) {
      const pair = tuple.elements.map(literal)
      if (pair.every((entry) => entry !== UNKNOWN)) { values.push(pair); continue }
    }
    if (tuple?.type === "ObjectExpression" && tuple.properties.length === 3) {
      const entries = new Map()
      for (const property of tuple.properties) {
        if (property.type !== "ObjectProperty" || property.computed || property.shorthand ||
            property.key.type !== "Identifier" || entries.has(property.key.name)) return null
        entries.set(property.key.name, property.value)
      }
      if (entries.size === 3 && string(entries.get("name")) !== null &&
          entries.get("modal")?.type === "BooleanLiteral" &&
          entries.get("setup")?.type === "ArrowFunctionExpression") {
        values.push({ name: string(entries.get("name")) }); continue
      }
    }
    return null
  }
  return values
}

function titleValue(node, bindings) {
  const value = literal(node)
  if (value !== UNKNOWN) return value
  node = unwrap(node)
  if (node?.type === "Identifier") return bindings.has(node.name) ? bindings.get(node.name) : UNKNOWN
  if (member(node, "name") && node.object?.type === "Identifier") {
    const entry = bindings.get(node.object.name)
    return object(entry) && typeof entry.name === "string" ? entry.name : UNKNOWN
  }
  if (node?.type === "ConditionalExpression") {
    const test = titleValue(node.test, bindings)
    if (test !== null && typeof test !== "number") return UNKNOWN
    return titleValue(test ? node.consequent : node.alternate, bindings)
  }
  if (node?.type === "TemplateLiteral" && node.quasis.length === node.expressions.length + 1) {
    let result = node.quasis[0].value.cooked
    if (typeof result !== "string") return UNKNOWN
    for (let i = 0; i < node.expressions.length; i++) {
      const part = titleValue(node.expressions[i], bindings)
      const next = node.quasis[i + 1].value.cooked
      if (part === UNKNOWN || typeof next !== "string") return UNKNOWN
      result += String(part) + next
    }
    return result
  }
  return UNKNOWN
}

function safeArrayReferences(index, name, declaration, loop) {
  const references = index.nodes.filter((entry) => named(entry, name))
  if (!references.includes(declaration.id) || !references.includes(loop.right)) return false
  for (const reference of references) {
    if (reference === declaration.id || reference === loop.right) continue
    // One later, read-only lookup in a test callback is used by the overlay tests.
    const method = index.parent.get(reference)
    const lookup = index.parent.get(method)
    if (!member(method, "find") || method.object !== reference || lookup?.type !== "CallExpression" ||
        lookup.callee !== method || lookup.start <= loop.end || lookup.arguments.length !== 1) return false
    const predicate = lookup.arguments[0]
    if (predicate.type !== "ArrowFunctionExpression" || predicate.params.length !== 1 ||
        predicate.params[0].type !== "Identifier" || predicate.body?.type !== "BinaryExpression" ||
        predicate.body.operator !== "===" || !member(predicate.body.left, "name") ||
        !named(predicate.body.left.object, predicate.params[0].name) || string(predicate.body.right) === null) return false
    const nonNull = index.parent.get(lookup)
    const alias = index.parent.get(nonNull?.type === "TSNonNullExpression" ? nonNull : lookup)
    if (alias?.type !== "VariableDeclarator" || alias.id?.type !== "Identifier" ||
        alias.init !== (nonNull?.type === "TSNonNullExpression" ? nonNull : lookup)) return false
    let callback = index.parent.get(alias)
    while (callback && !["ArrowFunctionExpression", "FunctionExpression"].includes(callback.type))
      callback = index.parent.get(callback)
    if (!callback || callback.start <= loop.start || !index.calls.some((entry) =>
      call(entry, "test") && callbackOf(entry) === callback)) return false
    const aliases = []
    const scan = (entry) => {
      if (named(entry, alias.id.name)) aliases.push(entry)
      for (const child of children(entry)) scan(child)
    }
    scan(callback.body)
    if (aliases.length !== 2 || !aliases.includes(alias.id)) return false
    const use = aliases.find((entry) => entry !== alias.id)
    const setup = index.parent.get(use)
    const invoked = index.parent.get(setup)
    if (!member(setup, "setup") || setup.object !== use || invoked?.type !== "CallExpression" || invoked.callee !== setup) return false
  }
  return true
}

/** Bind a direct registration or one entry of a literal for-of registration. */
function registrations(index, node) {
  if (index.direct(node)) return string(node.arguments[0]) === null ? null :
    [{ title: string(node.arguments[0]), bindings: new Map() }]
  const statement = index.parent.get(node)
  const body = index.parent.get(statement)
  const loop = index.parent.get(body)
  if (statement?.type !== "ExpressionStatement" || statement.expression !== node ||
      body?.type !== "BlockStatement" || loop?.type !== "ForOfStatement" || loop.body !== body ||
      !index.directStatement(loop) || loop.await || loop.left?.type !== "VariableDeclaration" ||
      loop.left.kind !== "const" || loop.left.declarations.length !== 1 ||
      !body.body.length || body.body.some((entry) => entry.type !== "ExpressionStatement" || !call(entry.expression, "test"))) return null
  const pattern = loop.left.declarations[0].id
  const names = pattern.type === "Identifier" ? [pattern.name] : pattern.type === "ArrayPattern" &&
    pattern.elements.length === 2 && pattern.elements.every((entry) => entry?.type === "Identifier") ?
    pattern.elements.map((entry) => entry.name) : null
  if (!names || new Set(names).size !== names.length || loop.left.declarations[0].init) return null
  let right = loop.right
  if (right.type === "Identifier") {
    const owner = index.parent.get(loop)
    const earlier = owner.body.slice(0, owner.body.indexOf(loop)).filter((entry) =>
      entry.type === "VariableDeclaration" && entry.declarations.some((decl) => named(decl.id, right.name)))
    if (earlier.length !== 1 || earlier[0].kind !== "const" || earlier[0].declarations.length !== 1) return null
    const declaration = earlier[0].declarations[0]
    // Exactly one declaration and one use: the array cannot escape or be mutated.
    if (!safeArrayReferences(index, right.name, declaration, loop)) return null
    right = declaration.init
  }
  const values = arrayValues(right)
  if (!values) return null
  if (values.some(object)) {
    if (names.length !== 1 || values.some((value) => !object(value))) return null
    const references = []
    const scan = (entry) => {
      if (named(entry, names[0])) references.push(entry)
      for (const child of children(entry)) scan(child)
    }
    scan(body)
    if (references.some((entry) => {
      const access = index.parent.get(entry)
      return access?.type !== "MemberExpression" || access.object !== entry || access.computed ||
        !["name", "modal", "setup"].includes(access.property.name)
    })) return null
  }
  const output = []
  for (const value of values) {
    const entries = names.length === 1 ? [value] : Array.isArray(value) && value.length === 2 ? value : null
    if (!entries) return null
    const bindings = new Map(names.map((name, i) => [name, entries[i]]))
    // Reject writes and shadows in every registered callback in this loop.
    if (!stableBindings({ body }, null, names)) return null
    const title = titleValue(node.arguments[0], bindings)
    if (typeof title !== "string") return null
    output.push({ title, bindings })
  }
  if (new Set(output.map((entry) => entry.title)).size !== output.length) return null
  return output
}

/**
 * The value of the condition of a checked-in skip for the project of the test: true (skipped) or false (runs).
 * null if the declaration, lexical scope, literal reason or project condition cannot be proven from the source.
 */
export function runtimeSkipCondition(test, annotation, runnerCli, report, repo) {
  if (!object(annotation) || Object.keys(annotation).sort().join() !== "description,location,type" ||
      annotation.type !== "skip" || typeof annotation.description !== "string" || !annotation.description ||
      !object(annotation.location) || Object.keys(annotation.location).sort().join() !== "column,file,line" ||
      !Number.isSafeInteger(annotation.location.line) || annotation.location.line < 1 ||
      !Number.isSafeInteger(annotation.location.column) || annotation.location.column < 1 ||
      typeof test?.file !== "string" || basename(test.file) !== test.file || !test.file.endsWith(".spec.ts") ||
      !isAbsolute(runnerCli ?? "") || !runnerCli.endsWith("/node_modules/playwright/cli.js") ||
      annotation.location.file !== join(resolve(runnerCli, "../../.."), "preview/tests", test.file)) return null
  let source
  try { source = readFileSync(join(repo, "preview/tests", test.file), "utf8") } catch { return null }
  const index = sourceIndex(source, test.file)
  const declared = reportDeclaration(report, test)
  if (!index || !declared) return null
  const testCalls = index.calls.filter((node) => call(node, "test") &&
    node.loc.start.line === declared.spec.line && same(index.scopes(node), declared.scopes))
    .flatMap((node) => (registrations(index, node) ?? [])
      .filter((entry) => entry.title === declared.spec.title)
      .map((entry) => ({ node, bindings: entry.bindings })))
  if (testCalls.length !== 1) return null
  const testCall = testCalls[0].node
  const bindings = testCalls[0].bindings
  const skipCalls = index.calls.filter((node) => call(node, "test", "skip") &&
    node.callee.property.loc.start.line === annotation.location.line &&
    node.callee.property.loc.start.column + 1 === annotation.location.column &&
    node.arguments.length === 2 && string(node.arguments[1]) === annotation.description)
  if (skipCalls.length !== 1) return null
  const skip = skipCalls[0]
  let callback = index.parent.get(skip)
  while (callback && !["ArrowFunctionExpression", "FunctionExpression"].includes(callback.type)) callback = index.parent.get(callback)
  const registration = index.parent.get(callback)
  if (registration === testCall && callbackOf(testCall) === callback && directSkip(callback, skip, false))
    return stableBindings(callback, skip.arguments[0], bindings.keys())
      ? condition(skip.arguments[0], callback, test.project, bindings) : null
  if (call(registration, "test", "describe") && index.direct(skip) &&
      skip.arguments[0]?.type === "ArrowFunctionExpression" && skip.arguments[0].body?.type !== "BlockStatement") {
    const predicate = skip.arguments[0]
    const modifierScopes = index.scopes(skip)
    const testScopes = index.scopes(testCall)
    return !!modifierScopes?.length && !!testScopes &&
      same(modifierScopes, testScopes.slice(0, modifierScopes.length)) &&
      stableBindings(predicate, predicate.body)
      ? condition(predicate.body, predicate, test.project) : null
  }
  if (!call(registration, "test", "beforeEach") || callbackOf(registration) !== callback ||
      !index.direct(registration) || !directSkip(callback, skip, true)) return null
  const hookScopes = index.scopes(registration)
  const testScopes = index.scopes(testCall)
  if (!hookScopes || !testScopes || !same(hookScopes, testScopes.slice(0, hookScopes.length))) return null
  return stableBindings(callback, skip.arguments[0]) ? condition(skip.arguments[0], callback, test.project) : null
}

/** Accept only a skip whose declaration, lexical scope, literal reason and project condition are proven. */
export function checkedInRuntimeSkip(test, annotation, runnerCli, report, repo) {
  return runtimeSkipCondition(test, annotation, runnerCli, report, repo) === true
}
