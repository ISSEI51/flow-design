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
//   その文はページの翻訳（usePageText の import 元）で英語の文になる。requiredMessage がない場合の既定の文
//   （form-state の「〈label〉を入力してください」）は日本語の文で、英語の画面に日本語が混ざる（Item 50 PR B）。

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

/** 必須の項目の設定。message：requiredMessage の日本語の文。undefined はない、null は固定の文に解決できない */
type RequiredField = { line: number; label: string | null; message: string | null | undefined }

/**
 * ファイルの中の、useFormState の項目の設定（label と required を持つ object。required: false を除く）を取り出し、
 * requiredMessage を日本語の文に解決する。解決は、文字列、式のないテンプレート文字列、t("…")・tr("…")、
 * pageText(locale, "…")・translatePageText(locale, "…")、同じファイルの const（object のプロパティと、object を返す関数を含む）。
 * 同じ名前の宣言が複数ある場合と、それ以外の式は解決しない（null。違反として扱う）
 */
function requiredFieldsOf(source: string, fileName: string): RequiredField[] {
  const program = parseAst(source, { lang: fileName.endsWith(".tsx") ? "tsx" : "ts" }) as unknown as AstNode
  const declarations = new Map<string, AstNode[]>()
  const configs: AstNode[] = []
  const propOf = (object: AstNode, name: string): AstNode | undefined =>
    (object.properties as AstNode[]).find((p) => p.type === "Property" && !p.computed && ((p.key as AstNode).name === name || (p.key as AstNode).value === name))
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
    if (node.type === "ObjectExpression") {
      const required = propOf(node, "required")
      const value = required?.value as AstNode | undefined
      if (required && propOf(node, "label") && !(value?.type === "Literal" && value.value === false)) configs.push(node)
    }
    for (const [key, value] of Object.entries(node)) if (key !== "type") collect(value)
  }
  collect(program)
  const translators = new Set(["t", "tr", "pageText", "translatePageText"])
  const returned = (fn: AstNode): AstNode | null => {
    const body = fn.body as AstNode
    if (body.type !== "BlockStatement") return body
    const returns = (body.body as AstNode[]).filter((s) => s.type === "ReturnStatement")
    return returns.length === 1 ? ((returns[0].argument as AstNode | null) ?? null) : null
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
      const prop = object.type === "ObjectExpression" && key !== null ? propOf(object, key) : undefined
      return prop ? deref(prop.value as AstNode, depth + 1) : node
    }
    if (node.type === "CallExpression" && (node.callee as AstNode).type === "Identifier" && !translators.has((node.callee as AstNode).name as string)) {
      const found = declarations.get((node.callee as AstNode).name as string)
      const fn = found?.length === 1 ? found[0] : null
      const result = fn && ["FunctionDeclaration", "ArrowFunctionExpression", "FunctionExpression"].includes(fn.type) ? returned(fn) : null
      return result ? deref(result, depth + 1) : node
    }
    return node
  }
  const text = (input: AstNode | undefined): string | null => {
    if (!input) return null
    const node = deref(input)
    if (node.type === "Literal") return typeof node.value === "string" ? node.value : null
    if (node.type === "TemplateLiteral") return (node.expressions as unknown[]).length === 0 ? ((node.quasis as AstNode[])[0].value as { cooked: string }).cooked : null
    if (node.type === "CallExpression" && (node.callee as AstNode).type === "Identifier") {
      const name = (node.callee as AstNode).name as string
      const args = node.arguments as AstNode[]
      if (name === "t" || name === "tr") return text(args[0])
      if (name === "pageText" || name === "translatePageText") return text(args[1])
    }
    return null
  }
  const lineOf = (offset: number) => source.slice(0, offset).split("\n").length
  return configs.map((config) => {
    const message = propOf(config, "requiredMessage")
    return { line: lineOf(config.start ?? 0), label: text(propOf(config, "label")?.value as AstNode), message: message ? text(message.value as AstNode) : undefined }
  })
}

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

/** 必須の項目ごとの違反（requiredMessage がない、固定の文に解決できない、英語の文に日本語が残る） */
function requiredMessageViolations(file: string, source: string, english = englishOf(file, source)): string[] {
  return requiredFieldsOf(source, file).flatMap(({ line, label, message }) => {
    const where = `${rel(file)}:${line} (${label ?? "?"})`
    if (message === undefined) return [`${where}: no requiredMessage (the form-state default is Japanese)`]
    if (message === null) return [`${where}: requiredMessage is not a fixed text this check can resolve`]
    if (!english) return [`${where}: the file has no page translator (usePageText)`]
    const en = english(message)
    return japanese.test(en) ? [`${where}: the English requiredMessage contains Japanese: ${en}`] : []
  })
}

test.describe("page field rules", () => {
  test("every required field in registry/pages has a requiredMessage that the page translates to English", () => {
    const fields = filesIn(pagesDir).flatMap((file) => {
      const source = readFileSync(file, "utf8")
      return requiredFieldsOf(source, file).map((f) => `${rel(file)}:${f.line}`)
    })
    // 走査が働いていること（Data Management、Workflows、Authentication、Administration の必須の項目）
    expect(fields.length).toBeGreaterThanOrEqual(13)
    const violations = filesIn(pagesDir).flatMap((file) => requiredMessageViolations(file, readFileSync(file, "utf8")))
    expect(violations).toEqual([])
  })

  test("the required-message check detects a violation (the rule is not vacuous)", () => {
    const file = join(pagesDir, "administration", "sample.tsx")
    const head = 'import { usePageText } from "../authentication/page-locale"\nconst messages = { empty: "メールアドレスを入力してください", other: "未登録の文" }\nconst rules = (locale: string) => ({ required: pageText(locale, "ロールを選んでください") })\n'
    const config = (extra: string) => `${head}const fields = { email: { label: t("メールアドレス"), required: true${extra} } }\n`
    // requiredMessage がない
    expect(requiredMessageViolations(file, config(""))).toEqual(["pages/administration/sample.tsx:4 (メールアドレス): no requiredMessage (the form-state default is Japanese)"])
    // 英語の文がない（翻訳されずに日本語が残る）
    expect(requiredMessageViolations(file, config(', requiredMessage: t(messages.other)'))).toEqual(["pages/administration/sample.tsx:4 (メールアドレス): the English requiredMessage contains Japanese: 未登録の文"])
    // 解決できない式
    expect(requiredMessageViolations(file, config(", requiredMessage: build()"))).toEqual(["pages/administration/sample.tsx:4 (メールアドレス): requiredMessage is not a fixed text this check can resolve"])
    // 英語になる文（object のプロパティ、object を返す関数、t、pageText）と、required: false、label のない object は違反ではない
    expect(requiredMessageViolations(file, config(", requiredMessage: t(messages.empty)"))).toEqual([])
    expect(requiredMessageViolations(file, config(", requiredMessage: rules(locale).required"))).toEqual([])
    expect(requiredMessageViolations(file, `${head}const a = { label: t("メールアドレス"), required: false }\nconst b = { title: "x", required: true }\n`)).toEqual([])
    // 翻訳の関数を持たないファイル
    expect(requiredMessageViolations(file, 'const f = { label: "名前", required: true, requiredMessage: "名前を入力してください" }\n', null)).toEqual(["pages/administration/sample.tsx:1 (名前): the file has no page translator (usePageText)"])
  })
})
