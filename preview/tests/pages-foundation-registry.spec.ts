import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test } from "@playwright/test"
import { parseAst } from "vite"

// Registry と preview の責務の分離の検品（Pages の全担当に共通の規則）。ブラウザを使わず Node.js で実行する。
// - registry/ のファイルは、preview/ のファイルを import しない（Registry から preview への依存をなくす）。
// - registry/components と registry/patterns は、registry/pages を import しない（下の層が、上の層に依存しない）。
// - registry/pages の .tsx は、hook、Context、関数の props を使う場合に "use client" を宣言し、使わない場合は宣言しない
//   （Components と Patterns と同じ規則。ssr-core.spec.ts、ssr-app-structure.spec.ts）。
// - registry/pages は、プレビュー専用の模擬のバックエンド（preview/src/reference）と、その名前を参照しない。
// registry/pages は、各担当が追加する。ファイルがまだない間は、Components と Patterns の依存だけを確かめる。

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
