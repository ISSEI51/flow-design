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
  const { PreviewLocaleProvider } = await vite.ssrLoadModule("/preview/src/preview-locale.tsx")
  const { useInteractionText } = await vite.ssrLoadModule("/preview/src/pages/interaction-i18n.ts")
  const { Facts, ContactRecords } = await vite.ssrLoadModule("/preview/src/pages/patterns-integration/pi-parts.tsx")
  const { statusLabel } = await vite.ssrLoadModule("/preview/src/data/patterns-integration/model.ts")
  const { addContact, login, piControl, saveCustomer } = await vite.ssrLoadModule("/preview/src/data/patterns-integration/server.ts")

  piControl.reset()
  piControl.config.latency.login = 0
  piControl.config.latency.contact = 0
  piControl.config.latency.save = 0
  assert.equal((await login("sato@example.com", "flow-design", "u-sato")).ok, true)
  const before = piControl.customer("hq", "c01")
  assert.deepEqual(before.contacts, [])
  assert.equal(before.note, "")
  await addContact("hq", "c01", "商談中")
  const saved = await saveCustomer("hq", "c01", {
    name: before.name, email: before.email, phone: before.phone, plan: before.plan,
    status: before.status, note: "2026-12-03",
  }, before.version)
  assert.equal(saved.status, "success")
  const customer = piControl.customer("hq", "c01")
  assert.deepEqual(customer.contacts, ["商談中"])
  assert.equal(customer.note, "2026-12-03")
  assert.equal(customer.status, before.status)

  function Scenario() {
    const text = useInteractionText()
    return createElement(Fragment, null,
      createElement(Facts, { items: [
        { label: "社内のメモ", value: customer.note, testId: "detail-note" },
        { label: "状態", value: text(statusLabel[customer.status]), testId: "detail-status" },
      ] }),
      createElement(ContactRecords, { contacts: customer.contacts }),
      createElement("span", { "data-testid": "fixed-status" }, text("商談中")),
      createElement("span", { "data-testid": "fixed-date" }, text("2026-12-03")),
    )
  }
  const value = (html, testId) => html.match(new RegExp(`data-testid="${testId}">([^<]*)<`))?.[1]
  for (const [locale, expectedStatus, expectedFixedStatus, expectedFixedDate] of [
    [null, "契約中", "商談中", "2026-12-03"],
    ["ja", "契約中", "商談中", "2026-12-03"],
    ["en", "Active", "In negotiation", "Dec 3, 2026"],
  ]) {
    const html = renderToStaticMarkup(locale ? createElement(PreviewLocaleProvider, { locale }, createElement(Scenario)) : createElement(Scenario))
    assert.equal(value(html, "detail-note"), "2026-12-03", `${locale} saved note`)
    assert.equal(value(html, "detail-status"), expectedStatus, `${locale} contract status`)
    assert.equal(value(html, "fixed-status"), expectedFixedStatus, `${locale} fixed status label`)
    assert.equal(value(html, "fixed-date"), expectedFixedDate, `${locale} fixed date`)
    assert.match(html, /data-testid="contact-list"><li[^>]*>商談中<\/li>/, `${locale} saved contact`)
  }
  console.log("interaction-user-text: saved note and contact remain verbatim; fixed labels and dates follow default/ja/en locale")
} finally {
  await vite.close()
  globalThis.window = originalWindow
}
