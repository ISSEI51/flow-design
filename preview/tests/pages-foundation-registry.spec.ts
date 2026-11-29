import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test } from "@playwright/test"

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

/** import と export の指定（from "..."、import("...")） */
function specifiersOf(source: string): string[] {
  const out: string[] = []
  for (const m of source.matchAll(/\b(?:import|export)\b[^"']*?\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|\bimport\s*["']([^"']+)["']/g)) out.push(m[1] ?? m[2] ?? m[3])
  return out
}

const rel = (path: string) => relative(registryDir, path).split(sep).join("/")

test.describe("registry boundaries", () => {
  test("no file under registry/ imports from preview/ or from outside the registry", () => {
    const files = filesIn(registryDir)
    // 走査が働いていること（Components と Patterns だけで 100 ファイル以上ある）
    expect(files.length).toBeGreaterThan(100)
    const violations: string[] = []
    for (const file of files) {
      for (const spec of specifiersOf(readFileSync(file, "utf8"))) {
        // "@/..." は registry/ を指す。相対の指定は、registry/ の中に解決されること
        if (spec.startsWith("@/")) continue
        if (spec.startsWith(".")) {
          const target = resolve(dirname(file), spec)
          if (!`${target}${sep}`.startsWith(registryDir)) violations.push(`${rel(file)} → ${spec}`)
          continue
        }
        if (/(^|\/)preview(\/|$)|src\/reference/.test(spec)) violations.push(`${rel(file)} → ${spec}`)
      }
    }
    expect(violations).toEqual([])
  })

  test("components and patterns do not depend on pages", () => {
    const violations: string[] = []
    for (const file of [...filesIn(join(registryDir, "components")), ...filesIn(join(registryDir, "patterns")), ...filesIn(join(registryDir, "lib")), ...filesIn(join(registryDir, "hooks"))]) {
      for (const spec of specifiersOf(readFileSync(file, "utf8"))) {
        const target = spec.startsWith("@/") ? join(registryDir, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(file), spec) : null
        if (target && `${target}${sep}`.startsWith(`${pagesDir}${sep}`)) violations.push(`${rel(file)} → ${spec}`)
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
    expect(specifiersOf('import { x } from "../../preview/src/reference"\nexport * from "@/pages/a"\nconst y = await import("./z")\nimport "./side-effect"')).toEqual(["../../preview/src/reference", "@/pages/a", "./z", "./side-effect"])
    expect(`${resolve(join(registryDir, "pages/dashboard"), "../../../preview/src/reference")}${sep}`.startsWith(registryDir)).toBe(false)
    expect(`${resolve(join(registryDir, "pages/dashboard"), "../../patterns/metric")}${sep}`.startsWith(registryDir)).toBe(true)
  })
})
