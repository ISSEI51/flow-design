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

function sourceIndex(source, file) {
  let ast
  try { ast = parse(source, { sourceType: "module", sourceFilename: file, plugins: ["typescript", "jsx"] }) }
  catch { return null }
  if (ast.errors?.length) return null
  const parent = new WeakMap()
  const calls = []
  const visit = (node, owner = null) => {
    if (!object(node) || typeof node.type !== "string") return
    if (owner) parent.set(node, owner)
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
  return { calls, parent, direct, scopes }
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
function stableBindings(callback, expression) {
  const names = new Set()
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
function condition(node, callback, project) {
  const mobile = project === "mobile" || project === "webkit-mobile"
  const browser = project === "webkit" || project === "webkit-mobile" ? "webkit" : "chromium"
  if (named(node, "isMobile") && fixture(callback, "isMobile")) return mobile
  if (node?.type === "ArrowFunctionExpression" && node.body?.type !== "BlockStatement")
    return condition(node.body, node, project)
  if (node?.type === "UnaryExpression" && node.operator === "!") {
    const value = condition(node.argument, callback, project)
    return value === null ? null : !value
  }
  if (node?.type === "LogicalExpression" && ["&&", "||"].includes(node.operator)) {
    const left = condition(node.left, callback, project)
    const right = condition(node.right, callback, project)
    return left === null || right === null ? null : node.operator === "&&" ? left && right : left || right
  }
  if (node?.type === "BinaryExpression" && ["===", "!=="].includes(node.operator)) {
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

/** Accept only a skip whose declaration, lexical scope, literal reason and project condition are proven. */
export function checkedInRuntimeSkip(test, annotation, runnerCli, report, repo) {
  if (!object(annotation) || Object.keys(annotation).sort().join() !== "description,location,type" ||
      annotation.type !== "skip" || typeof annotation.description !== "string" || !annotation.description ||
      !object(annotation.location) || Object.keys(annotation.location).sort().join() !== "column,file,line" ||
      !Number.isSafeInteger(annotation.location.line) || annotation.location.line < 1 ||
      !Number.isSafeInteger(annotation.location.column) || annotation.location.column < 1 ||
      typeof test?.file !== "string" || basename(test.file) !== test.file || !test.file.endsWith(".spec.ts") ||
      !isAbsolute(runnerCli ?? "") || !runnerCli.endsWith("/node_modules/playwright/cli.js") ||
      annotation.location.file !== join(resolve(runnerCli, "../../.."), "preview/tests", test.file)) return false
  let source
  try { source = readFileSync(join(repo, "preview/tests", test.file), "utf8") } catch { return false }
  const index = sourceIndex(source, test.file)
  const declared = reportDeclaration(report, test)
  if (!index || !declared) return false
  const testCalls = index.calls.filter((node) => call(node, "test") && index.direct(node) &&
    node.loc.start.line === declared.spec.line && string(node.arguments[0]) === declared.spec.title &&
    same(index.scopes(node), declared.scopes))
  if (testCalls.length !== 1) return false
  const testCall = testCalls[0]
  const skipCalls = index.calls.filter((node) => call(node, "test", "skip") &&
    node.callee.property.loc.start.line === annotation.location.line &&
    node.callee.property.loc.start.column + 1 === annotation.location.column &&
    node.arguments.length === 2 && string(node.arguments[1]) === annotation.description)
  if (skipCalls.length !== 1) return false
  const skip = skipCalls[0]
  let callback = index.parent.get(skip)
  while (callback && !["ArrowFunctionExpression", "FunctionExpression"].includes(callback.type)) callback = index.parent.get(callback)
  const registration = index.parent.get(callback)
  if (registration === testCall && callbackOf(testCall) === callback && directSkip(callback, skip, false))
    return stableBindings(callback, skip.arguments[0]) && condition(skip.arguments[0], callback, test.project) === true
  if (call(registration, "test", "describe") && index.direct(skip) &&
      skip.arguments[0]?.type === "ArrowFunctionExpression" && skip.arguments[0].body?.type !== "BlockStatement") {
    const predicate = skip.arguments[0]
    const modifierScopes = index.scopes(skip)
    const testScopes = index.scopes(testCall)
    return !!modifierScopes?.length && !!testScopes &&
      same(modifierScopes, testScopes.slice(0, modifierScopes.length)) &&
      stableBindings(predicate, predicate.body) &&
      condition(predicate.body, predicate, test.project) === true
  }
  if (!call(registration, "test", "beforeEach") || callbackOf(registration) !== callback ||
      !index.direct(registration) || !directSkip(callback, skip, true)) return false
  const hookScopes = index.scopes(registration)
  const testScopes = index.scopes(testCall)
  if (!hookScopes || !testScopes || !same(hookScopes, testScopes.slice(0, hookScopes.length))) return false
  return stableBindings(callback, skip.arguments[0]) && condition(skip.arguments[0], callback, test.project) === true
}
