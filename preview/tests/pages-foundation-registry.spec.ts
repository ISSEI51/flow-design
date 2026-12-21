import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test } from "@playwright/test"
import { parseAst } from "vite"

import { translatePageText } from "@/pages/authentication/page-locale"
import { pageText as dataManagementText } from "@/pages/data-management/locale"
import { pageText as workflowsText } from "@/pages/workflows/locale"

// Registry と preview の責務の分離の検品（Pages の全担当に共通の規則）。ブラウザを使わず Node.js で実行する。
// - registry/ のファイルは、preview/ のファイルを import しない（Registry から preview への依存をなくす）。
// - registry/components と registry/patterns は、registry/pages を import しない（下の層が、上の層に依存しない）。
// - registry/pages の .tsx は、hook、Context、関数の props を使う場合に "use client" を宣言し、使わない場合は宣言しない
//   （Components と Patterns と同じ規則。ssr-core.spec.ts、ssr-app-structure.spec.ts）。
// - registry/pages は、プレビュー専用の模擬のバックエンド（preview/src/reference）と、その名前を参照しない。
// registry/pages は、各担当が追加する。ファイルがまだない間は、Components と Patterns の依存だけを確かめる。
// - registry/pages の必須の項目（useFormState の項目の設定で、label と required を持つもの）は、requiredMessage を持ち、
//   その文はページの翻訳の関数（usePageText、pageText、translatePageText）を通り、英語の文になる。requiredMessage がない場合の
//   既定の文（form-state の「〈label〉を入力してください」）は日本語の文で、英語の画面に日本語が混ざる（Item 50 PR B）。
//   spread と計算したキーも読み、読めない項目の設定は違反にする。useFormState の呼び出しは locale を渡す（既定の文の言語）。

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Node.js の単体の検品。desktop の project だけで実行する")
})

const registryDir = fileURLToPath(new URL("../../registry/", import.meta.url))
const pagesDir = join(registryDir, "pages")

function filesIn(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesIn(path) : /\.tsx?$/.test(name) ? [path] : []
  })
}

type Loads = { specifiers: string[]; dynamic: string[] }

/**
 * ファイルが読み込むモジュールの指定（import、import type、export … from、import()、require()）を、構文解析で取り出す
 * （Vite の parseAst。正規表現では、コメントの中の引用符などで取りこぼすため使わない）。
 * dynamic は、文字列ではない指定（テンプレート文字列、変数）の import() と require()。指定を確かめられないため、違反として扱う
 */
function loadsOf(source: string, fileName: string): Loads {
  const program = parseAst(source, { lang: fileName.endsWith(".tsx") ? "tsx" : "ts" })
  const out: Loads = { specifiers: [], dynamic: [] }
  const literal = (node: unknown): string | null => {
    const n = node as { type?: string; value?: unknown } | null
    return n?.type === "Literal" && typeof n.value === "string" ? n.value : null
  }
  const visit = (node: unknown): void => {
    if (!node || typeof node !== "object") return
    if (Array.isArray(node)) return node.forEach(visit)
    const n = node as {
      type?: string
      source?: unknown
      argument?: { type?: string; literal?: unknown }
      moduleReference?: { type?: string; expression?: unknown }
      callee?: { type?: string; name?: string; object?: { type?: string }; property?: { name?: string } }
      arguments?: unknown[]
      start?: number
      end?: number
    }
    const text = () => source.slice(n.start ?? 0, n.end ?? 0).slice(0, 80)
    if (n.type === "ImportDeclaration" || n.type === "ExportAllDeclaration" || (n.type === "ExportNamedDeclaration" && n.source)) {
      const spec = literal(n.source)
      if (spec !== null) out.specifiers.push(spec)
    } else if (n.type === "ImportExpression" || (n.type === "CallExpression" && n.callee?.type === "Identifier" && n.callee.name === "require")) {
      const spec = literal(n.type === "ImportExpression" ? n.source : n.arguments?.length === 1 ? n.arguments[0] : null)
      if (spec !== null) out.specifiers.push(spec)
      else out.dynamic.push(text())
    } else if (n.type === "TSImportType") {
      // 型の import("…")（type T = import("…").X、typeof import("…")）
      const spec = literal(n.source) ?? literal(n.argument?.type === "TSLiteralType" ? n.argument.literal : n.argument)
      if (spec !== null) out.specifiers.push(spec)
      else out.dynamic.push(text())
    } else if (n.type === "TSImportEqualsDeclaration" && n.moduleReference?.type === "TSExternalModuleReference") {
      // import x = require("…")
      const spec = literal(n.moduleReference.expression)
      if (spec !== null) out.specifiers.push(spec)
      else out.dynamic.push(text())
    } else if (n.type === "CallExpression" && n.callee?.type === "MemberExpression" && n.callee.object?.type === "MetaProperty" && n.callee.property?.name === "glob") {
      // import.meta.glob("…")（Vite）：指定は 1 つのファイルに解決されないため、使わない
      out.dynamic.push(text())
    }
    for (const [key, value] of Object.entries(node)) if (key !== "type") visit(value)
  }
  visit(program)
  return out
}

const specifiersOf = (source: string, fileName = "sample.tsx") => loadsOf(source, fileName).specifiers

/** registry/ の中のパスか。"@/..." は registry/ を基点に、相対の指定は file を基点に解決する（".." で外に出る指定を検出する） */
function resolveInRegistry(file: string, spec: string): { target: string; inside: boolean } | null {
  const target = spec.startsWith("@/") ? resolve(registryDir, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(file), spec) : null
  return target === null ? null : { target, inside: `${target}${sep}`.startsWith(registryDir) }
}

const rel = (path: string) => relative(registryDir, path).split(sep).join("/")

test.describe("registry boundaries", () => {
  test("no file under registry/ imports from preview/ or from outside the registry", () => {
    const files = filesIn(registryDir)
    // 走査が働いていること（Components と Patterns だけで 100 ファイル以上ある）
    expect(files.length).toBeGreaterThan(100)
    const violations: string[] = []
    for (const file of files) {
      const loads = loadsOf(readFileSync(file, "utf8"), file)
      for (const spec of loads.specifiers) {
        // "@/..." と相対の指定は、registry/ の中に解決されること（"@/../preview/..." のように、外に出る指定を含む）
        const resolved = resolveInRegistry(file, spec)
        if (resolved) {
          if (!resolved.inside) violations.push(`${rel(file)} → ${spec}`)
          continue
        }
        if (/(^|\/)preview(\/|$)|src\/reference/.test(spec)) violations.push(`${rel(file)} → ${spec}`)
      }
      // 指定を確かめられない読み込みは、使わない
      for (const load of loads.dynamic) violations.push(`${rel(file)} → ${load}`)
    }
    expect(violations).toEqual([])
  })

  test("components and patterns do not depend on pages", () => {
    const violations: string[] = []
    for (const file of [...filesIn(join(registryDir, "components")), ...filesIn(join(registryDir, "patterns")), ...filesIn(join(registryDir, "lib")), ...filesIn(join(registryDir, "hooks"))]) {
      for (const spec of specifiersOf(readFileSync(file, "utf8"), file)) {
        const resolved = resolveInRegistry(file, spec)
        if (resolved && `${resolved.target}${sep}`.startsWith(`${pagesDir}${sep}`)) violations.push(`${rel(file)} → ${spec}`)
      }
    }
    expect(violations).toEqual([])
  })

  test('pages declare "use client" exactly when they use hooks, contexts or event handlers, and name no preview-only code', () => {
    // Components と同じ判定（ssr-core.spec.ts）
    const needsClient = /\b(?:React\.)?(?:use[A-Z]\w*|createContext)\s*[<(]|\son[A-Z]\w*=\{/
    const missing: string[] = []
    const unneeded: string[] = []
    const previewOnly: string[] = []
    for (const file of filesIn(pagesDir)) {
      const source = readFileSync(file, "utf8")
      if (file.endsWith(".tsx")) {
        const client = source.startsWith('"use client"')
        if (needsClient.test(source) && !client) missing.push(rel(file))
        if (!needsClient.test(source) && client) unneeded.push(rel(file))
      }
      // プレビュー専用の模擬のバックエンドと、検品用の変数を参照しない
      if (/__fdReference|createReferenceBackend|ReferencePreview|useReferenceBackend/.test(source)) previewOnly.push(rel(file))
    }
    expect(missing).toEqual([])
    expect(unneeded).toEqual([])
    expect(previewOnly).toEqual([])
  })

  test("the checks detect a violation (the rules are not vacuous)", () => {
    const sample = [
      'import { x } from "../../preview/src/reference"',
      'export * from "@/pages/a"',
      'const y = await import("./z")',
      'import "./side-effect"',
      "import type { T } from './types'",
      // コメントの中に引用符がある import
      "import {\n  a, // it's the first\n  b,\n} from \"@/../preview/src/reference\"",
      'const legacy = require("../../../preview/x")',
    ].join("\n")
    expect(specifiersOf(sample)).toEqual(["../../preview/src/reference", "@/pages/a", "./z", "./side-effect", "./types", "@/../preview/src/reference", "../../../preview/x"])
    // 文字列ではない指定の読み込みを検出する
    expect(loadsOf("const a = await import(`./${name}`)\nconst b = require(path)\nconst c = await import('./ok')", "sample.ts")).toEqual({ specifiers: ["./ok"], dynamic: ["import(`./${name}`)", "require(path)"] })
    // 型の import、import = require、import.meta.glob も取り出す
    expect(loadsOf('type T = import("../../preview/src/reference").X\nlet u: typeof import("@/../preview/x")\nimport legacy = require("../../../preview/y")\nconst pages = import.meta.glob("../../preview/**/*.tsx")', "sample.ts")).toEqual({
      specifiers: ["../../preview/src/reference", "@/../preview/x", "../../../preview/y"],
      dynamic: ['import.meta.glob("../../preview/**/*.tsx")'],
    })
    // TSX の構文（JSX、型の引数）を含むファイルを解析できる
    expect(specifiersOf('import * as React from "react"\nexport function A<T,>(p: { v: T }) {\n  return <div onClick={() => p.v}>{String(p.v)}</div>\n}')).toEqual(["react"])
    // registry/ の外に出る指定は、相対の指定でも "@/" の指定でも、外として判定する
    const from = join(registryDir, "pages/dashboard/strategic-dashboard.tsx")
    expect(resolveInRegistry(from, "../../../preview/src/reference")?.inside).toBe(false)
    expect(resolveInRegistry(from, "@/../preview/src/reference")?.inside).toBe(false)
    expect(resolveInRegistry(from, "../../patterns/metric")?.inside).toBe(true)
    expect(resolveInRegistry(from, "@/patterns/metric")?.inside).toBe(true)
    expect(resolveInRegistry(from, "react")).toBeNull()
  })
})

// ---------------------------------------------------------------- 必須の項目の文

type AstNode = { type: string; start?: number; end?: number; [key: string]: unknown }
const isNode = (value: unknown): value is AstNode => !!value && typeof value === "object" && typeof (value as { type?: unknown }).type === "string"

/**
 * 必須の項目の設定。message：requiredMessage の日本語の文。undefined はない、null は固定の文に解決できない。
 * translated：requiredMessage が、実行時にページの翻訳の関数を通るか（false の文は、英語の画面でも書いたまま表示される）
 */
type RequiredField = { line: number; label: string | null; message: string | null | undefined; translated: boolean }

/** 項目の設定（の候補）で、この検査が読み取れないもの */
type Unreadable = { line: number; reason: string }

/** 項目の設定にだけある key。読み取れない部分のある object でも、これを持つものは項目の設定として扱う */
const configKeys = new Set(["required", "requiredMessage", "validate", "validateAsync", "normalize", "isEmpty", "asyncDeps", "asyncFailure", "asyncTimeoutMs", "active"])
const translators = new Set(["t", "tr", "pageText", "translatePageText"])

/**
 * ファイルの中の、useFormState の項目の設定と useFormState の呼び出しを読む。
 * - 項目の設定：label と required を持つ object（required: false を除く）。spread（...x）は、同じファイルの object の const に
 *   解決できる場合だけ展開する。計算したキーは、文字列のキーだけ読む。解決できない spread か計算したキーがある object は、項目の設定の
 *   key（required など）を持つ場合と、FormFields の object（useMemo<FormFields<…>> と、FormFields を返す関数）の値である場合に、
 *   読み取れない設定として返す。
 * - requiredMessage の解決：文字列、式のないテンプレート文字列、t("…")・tr("…")、pageText(locale, "…")・translatePageText(locale, "…")、
 *   同じファイルの const（object のプロパティと、object を返す関数を含む）。同じ名前の宣言が複数ある場合と、それ以外の式は解決しない（null）。
 * - 翻訳の関数を通るか：t と tr は、ファイルの中のすべての宣言が usePageText() か、import した pageText・translatePageText を返す関数で
 *   あるもの。pageText と translatePageText は import したもの。
 * - useFormState の呼び出し：locale を渡しているか（既定の文の言語。null は引数を読み取れない。"fixed" は固定の値（"ja" など）で、
 *   画面の言語に従わない）
 */
function fieldRulesOf(source: string, fileName: string) {
  const program = parseAst(source, { lang: fileName.endsWith(".tsx") ? "tsx" : "ts" }) as unknown as AstNode
  const declarations = new Map<string, AstNode[]>()
  const imported = new Set<string>()
  const objects: AstNode[] = []
  const formStateCalls: AstNode[] = []
  const containers: AstNode[] = []
  const isFormFieldsType = (node: unknown) => isNode(node) && JSON.stringify(node).includes('"name":"FormFields"')
  const collect = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(collect)
    if (!isNode(node)) return
    if (node.type === "VariableDeclarator" && (node.id as AstNode).type === "Identifier" && node.init) {
      const name = (node.id as AstNode).name as string
      declarations.set(name, [...(declarations.get(name) ?? []), node.init as AstNode])
    }
    if (node.type === "FunctionDeclaration" && node.id) {
      const name = (node.id as AstNode).name as string
      declarations.set(name, [...(declarations.get(name) ?? []), node])
    }
    if (node.type === "ImportSpecifier") imported.add((node.local as AstNode).name as string)
    if (node.type === "ObjectExpression") objects.push(node)
    if (node.type === "CallExpression") {
      const callee = node.callee as AstNode
      const name = callee.type === "Identifier" ? callee.name : callee.type === "MemberExpression" ? (callee.property as AstNode).name : null
      if (name === "useFormState") formStateCalls.push(node)
      // React.useMemo<FormFields<V>>(() => ({ … }))
      if (name === "useMemo" && isFormFieldsType(node.typeArguments ?? node.typeParameters)) containers.push((node.arguments as AstNode[])[0])
    }
    // function f(): FormFields<V> { return { … } }
    if (["FunctionDeclaration", "ArrowFunctionExpression", "FunctionExpression"].includes(node.type) && isFormFieldsType(node.returnType)) containers.push(node)
    for (const [key, value] of Object.entries(node)) if (key !== "type") collect(value)
  }
  collect(program)
  const returned = (fn: AstNode): AstNode | null => {
    const body = fn.body as AstNode
    if (body.type !== "BlockStatement") return body
    const returns = (body.body as AstNode[]).filter((s) => s.type === "ReturnStatement")
    return returns.length === 1 ? ((returns[0].argument as AstNode | null) ?? null) : null
  }
  const keyOf = (p: AstNode): string | null => {
    const key = p.key as AstNode
    if (!p.computed) return (key.name as string | undefined) ?? (typeof key.value === "string" ? key.value : null)
    if (key.type === "Literal" && typeof key.value === "string") return key.value
    if (key.type === "TemplateLiteral" && (key.expressions as unknown[]).length === 0) return ((key.quasis as AstNode[])[0].value as { cooked: string }).cooked
    return null
  }
  // object の property（spread を展開し、文字列の計算したキーを読む）。後の property が前を上書きする（JavaScript と同じ）
  const propsOf = (object: AstNode, depth = 0): { props: Map<string, AstNode>; unresolved: boolean } => {
    const props = new Map<string, AstNode>()
    let unresolved = false
    for (const p of object.properties as AstNode[]) {
      if (p.type === "SpreadElement") {
        const target = depth < 10 ? deref(p.argument as AstNode, depth + 1) : null
        if (target?.type === "ObjectExpression") {
          const inner = propsOf(target, depth + 1)
          inner.props.forEach((value, key) => props.set(key, value))
          unresolved ||= inner.unresolved
        } else unresolved = true
        continue
      }
      const key = p.type === "Property" ? keyOf(p) : null
      if (key === null) unresolved = true
      else props.set(key, p.value as AstNode)
    }
    return { props, unresolved }
  }
  const deref = (node: AstNode, depth = 0): AstNode => {
    if (depth > 20) return node
    if (["TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "ParenthesizedExpression"].includes(node.type)) return deref(node.expression as AstNode, depth + 1)
    if (node.type === "Identifier") {
      const found = declarations.get(node.name as string)
      return found?.length === 1 ? deref(found[0], depth + 1) : node
    }
    if (node.type === "MemberExpression") {
      const object = deref(node.object as AstNode, depth + 1)
      const property = node.property as AstNode
      const key = !node.computed ? (property.name as string) : typeof property.value === "string" ? property.value : null
      const value = object.type === "ObjectExpression" && key !== null ? propsOf(object, depth + 1).props.get(key) : undefined
      return value ? deref(value, depth + 1) : node
    }
    if (node.type === "CallExpression" && (node.callee as AstNode).type === "Identifier" && !translators.has((node.callee as AstNode).name as string)) {
      const found = declarations.get((node.callee as AstNode).name as string)
      const fn = found?.length === 1 ? found[0] : null
      const result = fn && ["FunctionDeclaration", "ArrowFunctionExpression", "FunctionExpression"].includes(fn.type) ? returned(fn) : null
      return result ? deref(result, depth + 1) : node
    }
    return node
  }
  const calls = (node: AstNode | null, names: string[]) =>
    !!node && node.type === "CallExpression" && (node.callee as AstNode).type === "Identifier" && names.includes((node.callee as AstNode).name as string)
  const pageTranslator = (node: AstNode) =>
    calls(node, ["usePageText"]) ||
    (["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"].includes(node.type) &&
      (() => {
        const result = returned(node)
        return calls(result, ["pageText", "translatePageText"]) && imported.has(((result!.callee as AstNode).name as string))
      })())
  const translates = (name: string) => {
    if (name === "pageText" || name === "translatePageText") return imported.has(name)
    const found = declarations.get(name) ?? []
    return found.length > 0 && found.every(pageTranslator)
  }
  const resolveText = (input: AstNode | undefined, translated = false): { text: string | null; translated: boolean } => {
    if (!input) return { text: null, translated }
    const node = deref(input)
    if (node.type === "Literal") return { text: typeof node.value === "string" ? node.value : null, translated }
    if (node.type === "TemplateLiteral") return { text: (node.expressions as unknown[]).length === 0 ? ((node.quasis as AstNode[])[0].value as { cooked: string }).cooked : null, translated }
    if (node.type === "CallExpression" && (node.callee as AstNode).type === "Identifier") {
      const name = (node.callee as AstNode).name as string
      const args = node.arguments as AstNode[]
      if (name === "t" || name === "tr") return resolveText(args[0], translated || translates(name))
      if (name === "pageText" || name === "translatePageText") return resolveText(args[1], translated || translates(name))
    }
    return { text: null, translated }
  }
  const lineOf = (offset: number) => source.slice(0, offset).split("\n").length
  const fields: RequiredField[] = []
  const unreadable: Unreadable[] = []
  const reported = new Set<AstNode>()
  for (const object of objects) {
    const { props, unresolved } = propsOf(object)
    if (unresolved && [...props.keys()].some((k) => configKeys.has(k))) {
      reported.add(object)
      unreadable.push({ line: lineOf(object.start ?? 0), reason: "a field config with a spread or a computed key that this check cannot read" })
      continue
    }
    const required = props.get("required")
    if (!required || !props.has("label") || (required.type === "Literal" && required.value === false)) continue
    const message = props.get("requiredMessage")
    const resolved = message ? resolveText(message) : { text: undefined, translated: false }
    fields.push({ line: lineOf(object.start ?? 0), label: resolveText(props.get("label")).text, message: resolved.text, translated: resolved.translated })
  }
  // FormFields の object の値は、すべて項目の設定（読み取れない値を、項目の設定ではないものとして見落とさない）
  for (const container of containers) {
    const body = container && ["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"].includes(container.type) ? returned(container) : null
    const object = body ? deref(body) : null
    if (!object || object.type !== "ObjectExpression") {
      unreadable.push({ line: lineOf(container?.start ?? 0), reason: "FormFields that this check cannot read as an object literal" })
      continue
    }
    const { props, unresolved } = propsOf(object)
    if (unresolved) unreadable.push({ line: lineOf(object.start ?? 0), reason: "FormFields with a spread or a computed key that this check cannot read" })
    for (const value of props.values()) {
      const config = deref(value)
      if (config.type !== "ObjectExpression") unreadable.push({ line: lineOf(value.start ?? 0), reason: "a field config that is not an object literal this check can read" })
      else if (!reported.has(config) && propsOf(config).unresolved) {
        reported.add(config)
        unreadable.push({ line: lineOf(config.start ?? 0), reason: "a field config with a spread or a computed key that this check cannot read" })
      }
    }
  }
  const formStates = formStateCalls.map((call) => {
    const options = (call.arguments as AstNode[])[0]
    const object = options ? deref(options) : null
    if (!object || object.type !== "ObjectExpression") return { line: lineOf(call.start ?? 0), locale: null }
    const { props, unresolved } = propsOf(object)
    // 値も確かめる（PR #112 の独立レビュー N5）。キーだけを確かめると、英語の画面を受け取るページの locale: "ja" も通る
    const value = props.get("locale")
    const resolved = value ? deref(value) : null
    const fixed = resolved !== null && ((resolved.type === "Literal" && typeof resolved.value === "string") || (resolved.type === "TemplateLiteral" && (resolved.expressions as unknown[]).length === 0))
    return { line: lineOf(call.start ?? 0), locale: value ? (fixed ? ("fixed" as const) : true) : unresolved ? null : false }
  })
  return { fields, unreadable, formStates }
}

/** 必須の項目の設定（走査の件数の確認に使う） */
const requiredFieldsOf = (source: string, fileName: string) => fieldRulesOf(source, fileName).fields

/** ファイルの文を英語にする関数（usePageText の import 元のモジュール）。どれでもない場合は null */
function englishOf(file: string, source: string): ((text: string) => string) | null {
  const program = parseAst(source, { lang: file.endsWith(".tsx") ? "tsx" : "ts" }) as unknown as AstNode
  const imports = (program.body as AstNode[]).filter((s) => s.type === "ImportDeclaration")
  const from = imports.find((s) => (s.specifiers as AstNode[]).some((x) => x.type === "ImportSpecifier" && ((x.imported as AstNode).name === "usePageText")))
  const target = from ? resolveInRegistry(file, (from.source as AstNode).value as string)?.target.replace(/\.tsx?$/, "") : undefined
  if (target === join(pagesDir, "authentication", "page-locale")) return (text) => translatePageText("en", text)
  if (target === join(pagesDir, "data-management", "locale")) return (text) => dataManagementText("en", text)
  if (target === join(pagesDir, "workflows", "locale")) return (text) => workflowsText("en", text)
  return null
}

const japanese = /[\u3000-\u30ff\u3400-\u9fff\uff01-\uff60]/

/**
 * 項目の規則の違反：
 * - 必須の項目：requiredMessage がない、固定の文に解決できない、ファイルに翻訳の関数がない、翻訳の関数を通らない、英語の文に日本語が残る。
 * - 読み取れない項目の設定（解決できない spread、計算したキー）。
 * - locale を渡さない useFormState の呼び出し（既定の文が、英語の画面で日本語になる。確かめられなかった場合の文、保存の結果が不明の文）
 */
function fieldRuleViolations(file: string, source: string, english = englishOf(file, source)): string[] {
  const { fields, unreadable, formStates } = fieldRulesOf(source, file)
  return [
    ...unreadable.map(({ line, reason }) => `${rel(file)}:${line}: ${reason}`),
    ...fields.flatMap(({ line, label, message, translated }) => {
      const where = `${rel(file)}:${line} (${label ?? "?"})`
      if (message === undefined) return [`${where}: no requiredMessage (the form-state default is Japanese)`]
      if (message === null) return [`${where}: requiredMessage is not a fixed text this check can resolve`]
      if (!english) return [`${where}: the file has no page translator (usePageText)`]
      if (!translated) return [`${where}: requiredMessage does not pass through the page translator (usePageText, pageText or translatePageText), so English screens show it as written`]
      const en = english(message)
      return japanese.test(en) ? [`${where}: the English requiredMessage contains Japanese: ${en}`] : []
    }),
    ...formStates.filter((s) => s.locale !== true).map(({ line, locale }) => `${rel(file)}:${line}: ${locale === null ? "useFormState options that this check cannot read" : locale === "fixed" ? "useFormState with a fixed locale (its default texts would not follow the page locale)" : "useFormState without locale (its default texts would be Japanese on English screens)"}`),
  ]
}

test.describe("page field rules", () => {
  test("every required field in registry/pages has a requiredMessage that the page translates to English; every useFormState call passes locale", () => {
    const files = filesIn(pagesDir).map((file) => ({ file, source: readFileSync(file, "utf8") }))
    const fields = files.flatMap(({ file, source }) => requiredFieldsOf(source, file).map((f) => `${rel(file)}:${f.line}`))
    // 走査が働いていること（Data Management、Workflows、Authentication、Administration の必須の項目と、useFormState の呼び出し）
    expect(fields.length).toBeGreaterThanOrEqual(13)
    const formStates = files.flatMap(({ file, source }) => fieldRulesOf(source, file).formStates)
    expect(formStates.length).toBeGreaterThanOrEqual(6)
    const violations = files.flatMap(({ file, source }) => fieldRuleViolations(file, source))
    expect(violations).toEqual([])
  })

  test("the field rule check detects a violation (the rule is not vacuous)", () => {
    const file = join(pagesDir, "administration", "sample.tsx")
    const head = 'import { pageText, usePageText } from "../authentication/page-locale"\nconst t = usePageText(); const messages = { empty: "メールアドレスを入力してください", other: "未登録の文" }\nconst rules = (locale: string) => ({ required: pageText(locale, "ロールを選んでください") })\n'
    const config = (extra: string) => `${head}const fields = { email: { label: t("メールアドレス"), required: true${extra} } }\n`
    // 必須の項目の違反は「行 (ラベル): 理由」、そのほかの違反は「行: 理由」
    const at = (line: number, text: string) => `pages/administration/sample.tsx:${line}${text.startsWith("(") ? " " : ": "}${text}`
    // requiredMessage がない
    expect(fieldRuleViolations(file, config(""))).toEqual([at(4, "(メールアドレス): no requiredMessage (the form-state default is Japanese)")])
    // 英語の文がない（翻訳されずに日本語が残る）
    expect(fieldRuleViolations(file, config(", requiredMessage: t(messages.other)"))).toEqual([at(4, "(メールアドレス): the English requiredMessage contains Japanese: 未登録の文")])
    // 解決できない式
    expect(fieldRuleViolations(file, config(", requiredMessage: build()"))).toEqual([at(4, "(メールアドレス): requiredMessage is not a fixed text this check can resolve")])
    // 英語になる文（object のプロパティ、object を返す関数、t、pageText）と、required: false、label のない object は違反ではない
    expect(fieldRuleViolations(file, config(", requiredMessage: t(messages.empty)"))).toEqual([])
    expect(fieldRuleViolations(file, config(", requiredMessage: rules(locale).required"))).toEqual([])
    expect(fieldRuleViolations(file, `${head}const a = { label: t("メールアドレス"), required: false }\nconst b = { title: "x", required: true }\n`)).toEqual([])
    // 翻訳の関数を持たないファイル
    expect(fieldRuleViolations(file, 'const f = { label: "名前", required: true, requiredMessage: "名前を入力してください" }\n', null)).toEqual(["pages/administration/sample.tsx:1 (名前): the file has no page translator (usePageText)"])

    // 翻訳の関数を通らない文（独立レビューの L1）：t() のない文字列、入力をそのまま返す t、import していない pageText
    const untranslated = "(メールアドレス): requiredMessage does not pass through the page translator (usePageText, pageText or translatePageText), so English screens show it as written"
    expect(fieldRuleViolations(file, config(', requiredMessage: "メールアドレスを入力してください"'))).toEqual([at(4, untranslated)])
    expect(fieldRuleViolations(file, config(", requiredMessage: messages.empty"))).toEqual([at(4, untranslated)])
    const identity = 'import { usePageText } from "../authentication/page-locale"\nconst t = (s: string) => s\nconst fields = { email: { label: t("メールアドレス"), required: true, requiredMessage: t("メールアドレスを入力してください") } }\n'
    expect(fieldRuleViolations(file, identity)).toEqual([at(3, untranslated)])
    const notImported = 'import { usePageText } from "../authentication/page-locale"\nconst t = usePageText()\nconst fields = { email: { label: t("メールアドレス"), required: true, requiredMessage: pageText("en", "メールアドレスを入力してください") } }\n'
    expect(fieldRuleViolations(file, notImported)).toEqual([at(3, untranslated)])
    // 同じファイルの pageText を返す t は、翻訳の関数（Record Create と Record Edit の項目の定義）
    const local = 'import { pageText, usePageText } from "../authentication/page-locale"\nconst messages = { empty: "メールアドレスを入力してください" }\nexport function f(locale: string) {\n  const t = (s: string) => pageText(locale, s)\n  return { email: { label: t("メールアドレス"), required: true, requiredMessage: t(messages.empty) } }\n}\n'
    expect(fieldRuleViolations(file, local)).toEqual([])

    // spread と計算したキー（独立レビューの L1）：同じファイルの object に解決できる spread と、文字列のキーは読む
    expect(fieldRuleViolations(file, `${head}const req = { required: true }\nconst fields = { email: { label: t("メールアドレス"), ...req } }\n`)).toEqual([at(5, "(メールアドレス): no requiredMessage (the form-state default is Japanese)")])
    expect(fieldRuleViolations(file, `${head}const fields = { email: { label: t("メールアドレス"), ["required"]: true } }\n`)).toEqual([at(4, "(メールアドレス): no requiredMessage (the form-state default is Japanese)")])
    expect(fieldRuleViolations(file, `${head}const base = { label: t("メールアドレス") }\nconst fields = { email: { ...base, required: true } }\n`)).toEqual([at(5, "(メールアドレス): no requiredMessage (the form-state default is Japanese)")])
    // 解決できない spread か計算したキーがあり、項目の設定の key を持つ object は、読み取れない設定（違反）
    const cannotRead = "a field config with a spread or a computed key that this check cannot read"
    expect(fieldRuleViolations(file, `${head}export function f(shared: object) {\n  return { email: { label: t("メールアドレス"), ...shared, validate: check } }\n}\n`)).toEqual([at(5, cannotRead)])
    expect(fieldRuleViolations(file, `${head}const key = "required"\nconst fields = { email: { label: t("メールアドレス"), [key]: true, requiredMessage: t(messages.empty) } }\n`)).toEqual([at(5, cannotRead)])
    // FormFields の値は、項目の設定の key がなくても項目の設定として読む
    expect(fieldRuleViolations(file, `${head}export function f(shared: object): FormFields<V> {\n  return { email: { label: t("メールアドレス"), ...shared } }\n}\n`)).toEqual([at(5, cannotRead)])
    expect(fieldRuleViolations(file, `${head}export function f(make: () => object): FormFields<V> {\n  return { email: make() }\n}\n`)).toEqual([at(5, "a field config that is not an object literal this check can read")])
    // 項目の設定の key がない object は、spread があっても項目の設定ではない（手順の一覧の { ...item, label } など）
    expect(fieldRuleViolations(file, `${head}const items = list.map((item) => ({ ...item, label: t(item.label) }))\n`)).toEqual([])

    // locale を渡さない useFormState（独立レビューの L1）
    const formState = (options: string) => `${head}const form = useFormState({ initialValues, fields: {}${options} })\n`
    expect(fieldRuleViolations(file, formState(""))).toEqual([at(4, "useFormState without locale (its default texts would be Japanese on English screens)")])
    expect(fieldRuleViolations(file, formState(", locale"))).toEqual([])
    expect(fieldRuleViolations(file, formState(", locale: props.locale"))).toEqual([])
    // 固定の値は、画面の言語に従わない（PR #112 の独立レビュー N5。以前は locale のキーだけを確かめ、locale: "ja" も通った）
    const fixedLocale = "useFormState with a fixed locale (its default texts would not follow the page locale)"
    expect(fieldRuleViolations(file, formState(', locale: "ja"'))).toEqual([at(4, fixedLocale)])
    expect(fieldRuleViolations(file, formState(', locale: "en"'))).toEqual([at(4, fixedLocale)])
    expect(fieldRuleViolations(file, formState(", locale: `ja`"))).toEqual([at(4, fixedLocale)])
    expect(fieldRuleViolations(file, `${head}const locale = "ja"\nconst form = useFormState({ initialValues, fields: {}, locale })\n`)).toEqual([at(5, fixedLocale)])
    expect(fieldRuleViolations(file, `${head}const form = useFormState<V>(options)\n`)).toEqual([at(4, "useFormState options that this check cannot read")])
  })
})
