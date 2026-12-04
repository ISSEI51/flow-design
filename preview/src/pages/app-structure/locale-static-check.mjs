import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"

import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"

const configFile = fileURLToPath(new URL("../../../vite.config.ts", import.meta.url))
const server = await createServer({ configFile, server: { middlewareMode: true, ws: false }, appType: "custom" })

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
    ["#/shell-examples?type=header&page=staff", { id: "shell-examples", type: "header", page: "staff" }],
    ["#/shell-examples?type=hybrid&page=customers", { id: "shell-examples", type: "hybrid", page: "customers" }],
    ["#/shell-examples?type=hybrid&page=deals", { id: "shell-examples", type: "hybrid", page: "deals" }],
    ["#/shell-examples?type=bottom", { id: "shell-examples", type: "bottom" }],
    ["#/shell-examples?type=bottom&page=account", { id: "shell-examples", type: "bottom", page: "account" }],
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
  assert.ok(!structureFrame.includes("Open full screen"))
  const examplesFrame = renderShell("#/shell-examples?type=bottom")
  assert.ok(examplesFrame.includes('sandbox="allow-scripts"'))
  assert.ok(!examplesFrame.includes("allow-forms"))
  assert.ok(!examplesFrame.includes("Open full screen"))
  const { ShellExamples } = await server.ssrLoadModule("/src/pages/app-structure/shell-examples.tsx")
  const { StructureApp } = await server.ssrLoadModule("/src/pages/app-structure/structure-app.tsx")
  const { ToastProvider } = await server.ssrLoadModule("@/components/ui/toast")
  const renderDemo = (Component, search, hash = "") => {
    globalThis.window.location = { pathname: "/flow-design/preview-embed/", search, hash }
    return renderToStaticMarkup(React.createElement(PreviewLocaleProvider, { locale: "en" }, React.createElement(ToastProvider, null, React.createElement(Component))))
  }
  for (const [type, page, label] of [["header", "staff", "Staff"], ["hybrid", "deals", "Deals"], ["bottom", "account", "My account"]]) {
    const markup = renderDemo(ShellExamples, `?type=${type}&page=${page}`)
    assert.ok(markup.includes(`data-slot="page-header-title"`) && new RegExp(`<h1[^>]*data-slot="page-header-title"[^>]*>${label}</h1>`).test(markup), `${type}/${page}: selected page title`)
    assert.ok(markup.includes("Skip to main content"), `${type}/${page}: English skip link`)
    assert.ok(!markup.includes("メインコンテンツへ移動"), `${type}/${page}: Japanese skip link`)
  }
  for (const type of ["minimal", "layout"]) assert.ok(renderDemo(ShellExamples, `?type=${type}`).includes("Skip to main content"), `${type}: English skip link`)
  assert.match(renderDemo(ShellExamples, "?type=bottom&page=account", "#/shell-examples?type=bottom&page=home"), /<h1[^>]*data-slot="page-header-title"[^>]*>Home<\/h1>/, "hash route takes priority")
  for (const page of ["login", "customers"]) assert.ok(renderDemo(StructureApp, `?page=${page}`).includes("Skip to main content"), `structure-app/${page}: English skip link`)
  delete globalThis.document
  globalThis.window.location.pathname = "/preview/"
  assert.equal(shellSource("#/structure-app?page=customers", "en", "dark"), "#/structure-app?page=customers")
  assert.ok(!renderShell("#/structure-app?page=customers").includes("sandbox="))
  assert.ok(renderShell("#/structure-app?page=customers").includes("Open full screen"))
  delete globalThis.window

  console.log(`App Structure locale: ${pages.length} pages, ${cases.length} embed routes, Japanese defaults and stable navigation IDs passed`)
} finally {
  await server.close()
}
