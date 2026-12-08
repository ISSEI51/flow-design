import { strict as assert } from "node:assert"
import { resolve } from "node:path"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"
import react from "@vitejs/plugin-react"

const vite = await createServer({
  configFile: false,
  root: process.cwd(),
  plugins: [react()],
  resolve: { alias: { "@": resolve("registry") } },
  server: { middlewareMode: true, hmr: false, ws: false },
})

try {
  const { creatableCategoryOptions } = await vite.ssrLoadModule("/preview/src/pages/advanced/combobox-page.tsx")
  const { ExtraFilterFields, hiddenAppliedFilters } = await vite.ssrLoadModule("/preview/src/pages/data-browsing/company-parts.tsx")
  const { PreviewLocaleProvider } = await vite.ssrLoadModule("/preview/src/preview-locale.tsx")
  const tags = [
    { value: "t-1", label: "重要顧客" },
    { value: "t-2", label: "新規" },
    { value: "t-3", label: "休眠" },
  ]

  for (const locale of ["ja", "en"]) {
    for (const name of ["重要顧客", "Important customer", "新規", "New", "休眠", "Dormant"]) {
      const options = creatableCategoryOptions(tags, name, locale)
      assert.deepEqual(options.map((item) => item.value), ["t-1", "t-2", "t-3"])
      assert.equal(options.some((item) => item.create), false, `${locale}: ${name} must match an existing category`)
    }
    const options = creatableCategoryOptions(tags, "  Partner success  ", locale)
    assert.deepEqual(options.map((item) => item.value), ["t-1", "t-2", "t-3", "create:Partner success"])
    assert.deepEqual(options.at(-1), { value: "create:Partner success", label: "Partner success", create: true })
    assert.equal(creatableCategoryOptions([...tags, { value: "t-4", label: "Partner success" }], "Partner success", locale).some((item) => item.create), false)
  }
  assert.equal(creatableCategoryOptions(tags, "", "en").length, 3)
  assert.equal(creatableCategoryOptions(tags, "重要顧客", "en")[0].label, "Important customer")
  assert.equal(creatableCategoryOptions(tags, "Important customer", "ja")[0].label, "重要顧客")

  const filters = { status: "active", owner: null, regions: ["関東"], feeMin: 1000, feeMax: 2000, renewalFrom: "2026-12-01", renewalTo: "2026-12-31" }
  const updates = []
  const update = (patch) => updates.push(patch)
  const japaneseFilters = hiddenAppliedFilters(filters, update, { includeFrequent: true })
  const englishFilters = hiddenAppliedFilters(filters, update, { includeFrequent: true, locale: "en" })
  assert.deepEqual(japaneseFilters.map((item) => item.label), ["契約状況", "地域", "月額", "更新日"])
  assert.deepEqual(englishFilters.map((item) => item.label), ["Contract status", "Region", "Monthly fee", "Renewal date"])
  assert.deepEqual(englishFilters.map((item) => item.value), ["Active", "Kanto", "JPY 1,000–2,000", "12/1/2026–12/31/2026"])
  assert.deepEqual(englishFilters.map((item) => item.id), japaneseFilters.map((item) => item.id))
  englishFilters.find((item) => item.id === "region-関東").onRemove()
  englishFilters.find((item) => item.id === "renewal").onRemove()
  assert.deepEqual(updates, [{ regions: [] }, { renewalFrom: null, renewalTo: null }])

  const render = (locale) => renderToStaticMarkup(React.createElement(PreviewLocaleProvider, {
    locale,
    children: React.createElement(ExtraFilterFields, { value: filters, onChange() {} }),
  }))
  const japaneseEditor = render("ja")
  const englishEditor = render("en")
  assert.match(japaneseEditor, />更新日</)
  assert.match(japaneseEditor, /更新日の開始/)
  assert.match(englishEditor, />Renewal date</)
  assert.match(englishEditor, /Renewal start date/)
  assert.match(englishEditor, /Renewal end date/)
  assert.doesNotMatch(englishEditor, />Date updated</)

  console.log(JSON.stringify({ node: process.version, categoryNames: 12, newCategoryLocales: 2, filterLabels: 2, filterRemoval: 2, dateEditorLocales: 2 }))
} finally {
  await vite.close()
}
