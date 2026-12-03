import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"

import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"

const configFile = fileURLToPath(new URL("../../../vite.config.ts", import.meta.url))
const server = await createServer({ configFile, server: { middlewareMode: true }, appType: "custom" })

try {
  const { PreviewLocaleProvider } = await server.ssrLoadModule("/src/preview-locale.tsx")
  const pages = [
    ["app-shell-page", "AppShellPage", "Choosing a shell", "構造の使い分け"],
    ["navigation-page", "NavigationPatternPage", "Hierarchy", "階層"],
    ["page-header-page", "PageHeaderPatternPage", "Responsive behavior", "レスポンシブ"],
    ["page-layout-page", "PageLayoutPage", "Maximum width", "最大幅"],
    ["section-layout-page", "SectionLayoutPage", "Order of separation", "区切り方の順序"],
  ]

  for (const [file, exportName, english, japanese] of pages) {
    const page = (await server.ssrLoadModule(`/src/pages/app-structure/${file}.tsx`))[exportName]
    const render = (locale) => renderToStaticMarkup(React.createElement(PreviewLocaleProvider, { locale }, React.createElement(page)))
    assert.ok(render("en").includes(english), `${file}: English text`)
    assert.ok(render("ja").includes(japanese), `${file}: Japanese text`)
  }

  const { localizedStructureLabels, localizedStructureNav } = await server.ssrLoadModule("/src/pages/app-structure/structure-copy.ts")
  const { structureNav } = await server.ssrLoadModule("/src/data/app-structure.ts")
  assert.equal(localizedStructureLabels(false, "ja").customers, "顧客")
  assert.equal(localizedStructureLabels(false, "en").customers, "Customers")
  const original = structureNav(false)
  const english = localizedStructureNav(original, "en")
  assert.equal(english[1].items[4].id, original[1].items[4].id)
  assert.equal(english[1].items[4].href, original[1].items[4].href)
  assert.equal(english[1].items[4].childItemsLabel, "Items under Contracts")

  const { shellSource, ShellFrame } = await server.ssrLoadModule("/src/pages/app-structure/parts.tsx")
  globalThis.window = { location: { pathname: "/flow-design/preview-frame/" } }
  const cases = [
    ["#/structure-app?page=customers", { id: "structure-app", page: "customers" }],
    ["#/structure-app?page=login", { id: "structure-app", page: "login" }],
    ["#/shell-examples?type=header", { id: "shell-examples", type: "header" }],
    ["#/shell-examples?type=hybrid&page=customers", { id: "shell-examples", type: "hybrid", page: "customers" }],
    ["#/shell-examples?type=bottom", { id: "shell-examples", type: "bottom" }],
    ["#/shell-examples?type=layout&width=standard", { id: "shell-examples", type: "layout", width: "standard", align: "start" }],
  ]
  for (const [source, expected] of cases) {
    const url = new URL(shellSource(source, "en", "dark"), "https://example.invalid")
    assert.equal(url.pathname, "/flow-design/preview-embed/")
    assert.equal(url.searchParams.get("locale"), "en")
    assert.equal(url.searchParams.get("theme"), "dark")
    for (const [key, value] of Object.entries(expected)) assert.equal(url.searchParams.get(key), value)
  }
  globalThis.document = { documentElement: { classList: { contains: () => false } } }
  const renderShell = (src) => renderToStaticMarkup(React.createElement(PreviewLocaleProvider, { locale: "en" }, React.createElement(ShellFrame, { src, title: "Shell" })))
  const structureFrame = renderShell("#/structure-app?page=customers")
  assert.ok(structureFrame.includes('sandbox="allow-scripts allow-forms"'))
  assert.ok(structureFrame.includes("/flow-design/preview-embed/"))
  const examplesFrame = renderShell("#/shell-examples?type=bottom")
  assert.ok(examplesFrame.includes('sandbox="allow-scripts"'))
  assert.ok(!examplesFrame.includes("allow-forms"))
  delete globalThis.document
  globalThis.window.location.pathname = "/preview/"
  assert.equal(shellSource("#/structure-app?page=customers", "en", "dark"), "#/structure-app?page=customers")
  assert.ok(!renderShell("#/structure-app?page=customers").includes("sandbox="))
  delete globalThis.window

  console.log(`App Structure locale: ${pages.length} pages, ${cases.length} embed routes, Japanese defaults and stable navigation IDs passed`)
} finally {
  await server.close()
}
