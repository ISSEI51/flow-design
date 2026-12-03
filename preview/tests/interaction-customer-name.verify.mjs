import assert from "node:assert/strict"
import { createElement, Fragment } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"

const originalWindow = globalThis.window
globalThis.window = { setTimeout, clearTimeout }
const vite = await createServer({
  configFile: false,
  root: process.cwd(),
  resolve: { alias: { "@": `${process.cwd()}/registry` } },
  server: { middlewareMode: true, hmr: false, ws: false },
})

try {
  const { PreviewLocaleProvider, usePreviewLocale } = await vite.ssrLoadModule("/preview/src/preview-locale.tsx")
  const { useInteractionText } = await vite.ssrLoadModule("/preview/src/pages/interaction-i18n.ts")
  const { PiProvider } = await vite.ssrLoadModule("/preview/src/pages/patterns-integration/pi-context.tsx")
  const { displayCustomerName, customerSelectionLabel, customerSavedTitle, PiBreadcrumb } = await vite.ssrLoadModule("/preview/src/pages/patterns-integration/pi-parts.tsx")
  const { defaultListFilters } = await vite.ssrLoadModule("/preview/src/data/patterns-integration/model.ts")
  const { fetchCustomer, fetchCustomers, importCustomers, login, piControl, saveCustomer, setCustomerStatus } = await vite.ssrLoadModule("/preview/src/data/patterns-integration/server.ts")

  piControl.reset()
  for (const kind of ["login", "save", "import", "detail", "list", "status"]) piControl.config.latency[kind] = 0
  assert.equal((await login("sato@example.com", "flow-design", "u-sato")).ok, true)
  const fixture = piControl.customer("hq", "c01")
  assert.equal(fixture.nameOrigin, "fixture")
  const unchangedName = await saveCustomer("hq", "c01", {
    name: fixture.name, email: fixture.email, phone: fixture.phone, plan: fixture.plan,
    status: fixture.status, note: "Saved note",
  }, fixture.version)
  assert.equal(unchangedName.status, "success")
  assert.equal(unchangedName.nameOrigin, "fixture")
  await setCustomerStatus("hq", "c01", "paused")
  assert.equal(piControl.customer("hq", "c01").nameOrigin, "fixture")

  const second = piControl.customer("hq", "c02")
  const edited = await saveCustomer("hq", "c02", {
    name: "アオバ商事", email: second.email, phone: second.phone, plan: second.plan,
    status: second.status, note: second.note,
  }, second.version)
  assert.equal(edited.status, "success")
  assert.equal(edited.nameOrigin, "input")

  const third = piControl.customer("hq", "c03")
  const sameAsFixture = await saveCustomer("hq", "c03", {
    name: fixture.name, email: third.email, phone: third.phone, plan: third.plan,
    status: third.status, note: third.note,
  }, third.version)
  assert.equal(sameAsFixture.status, "success")
  assert.equal(sameAsFixture.nameOrigin, "input")
  const fourth = piControl.customer("hq", "c04")
  const enteredUnchanged = await saveCustomer("hq", "c04", {
    name: fourth.name, email: fourth.email, phone: fourth.phone, plan: fourth.plan,
    status: fourth.status, note: "Another saved field",
  }, fourth.version, { nameEntered: true })
  assert.equal(enteredUnchanged.status, "success")
  assert.equal(enteredUnchanged.nameOrigin, "input")
  await importCustomers("hq", "matching-name", [
    { name: fixture.name, email: "imported@example.com", plan: "light" },
    { name: "アオバ商事", email: "imported-base@example.com", plan: "light" },
  ])

  const page = await fetchCustomers("hq", {
    search: "", filters: defaultListFilters, sorting: [], pagination: { pageIndex: 0, pageSize: 100 },
  }, new AbortController().signal)
  const restoredPage = structuredClone(page)
  const cases = [
    { id: "c01", name: fixture.name, origin: "fixture", en: "Aoba Trading Co., Ltd." },
    { id: "c02", name: "アオバ商事", origin: "input", en: "アオバ商事" },
    { id: "c03", name: fixture.name, origin: "input", en: fixture.name },
    { id: "c04", name: fourth.name, origin: "input", en: fourth.name },
    { id: "c25", name: fixture.name, origin: "input", en: fixture.name },
    { id: "c26", name: "アオバ商事", origin: "input", en: "アオバ商事" },
  ]
  for (const item of cases) {
    const detail = await fetchCustomer("hq", item.id)
    const row = restoredPage.rows.find((customer) => customer.id === item.id)
    assert.equal(detail.nameOrigin, item.origin, `${item.id} detail provenance`)
    assert.equal(row.nameOrigin, item.origin, `${item.id} restored list provenance`)
    assert.equal(detail.name, item.name, `${item.id} stored name`)
  }

  function NameCase({ customer }) {
    const locale = usePreviewLocale()
    const localize = useInteractionText()
    const name = displayCustomerName(customer, localize)
    return createElement(Fragment, null,
      createElement("span", { "data-testid": "list-name" }, name),
      createElement("span", { "data-testid": "selection-label" }, customerSelectionLabel(customer, locale, localize)),
      createElement("h1", { "data-testid": "detail-heading" }, name),
      createElement(PiBreadcrumb, { items: [{ href: "/customer", label: name, isCustomerName: true }], current: name, currentIsCustomerName: true }),
      createElement("span", { "data-testid": "save-notice" }, customerSavedTitle(customer, locale, localize)),
    )
  }
  const value = (html, testId) => html.match(new RegExp(`data-testid="${testId}">([^<]*)<`))?.[1]
  const context = { nav: { linkProps: (href) => ({ href }) } }
  for (const item of cases) {
    const customer = restoredPage.rows.find((row) => row.id === item.id)
    for (const locale of [null, "ja", "en"]) {
      const expected = locale === "en" ? item.en : item.name
      const scenario = createElement(PiProvider, { value: context }, createElement(NameCase, { customer }))
      const html = renderToStaticMarkup(locale ? createElement(PreviewLocaleProvider, { locale }, scenario) : scenario)
      assert.equal(value(html, "list-name"), expected, `${item.id} ${locale} list`)
      assert.equal(value(html, "selection-label"), locale === "en" ? `Select ${expected}` : `${expected}を選択`, `${item.id} ${locale} selection`)
      assert.equal(value(html, "detail-heading"), expected, `${item.id} ${locale} detail`)
      assert.equal(value(html, "save-notice"), locale === "en" ? `${expected} saved` : `${expected}を保存しました`, `${item.id} ${locale} notice`)
      assert.match(html, new RegExp(`<a[^>]*href="/customer"[^>]*>${expected}<\\/a>`), `${item.id} ${locale} breadcrumb link`)
      assert.match(html, new RegExp(`aria-current="page"[^>]*>${expected}<`), `${item.id} ${locale} breadcrumb current`)
    }
  }
  console.log("interaction-customer-name: fixture and input provenance survives save, import, detail and list snapshots; default/ja/en labels remain distinct")
} finally {
  await vite.close()
  globalThis.window = originalWindow
}
