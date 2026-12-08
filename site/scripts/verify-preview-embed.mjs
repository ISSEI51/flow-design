import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { runInNewContext } from "node:vm"

const html = await readFile("site/dist/preview-embed/index.html", "utf8")
const bundle = await readFile("site/dist/preview-frame-app.js", "utf8")
const code = html.match(/<script>\s*([\s\S]*?)\s*<\/script>/)?.[1]
assert.ok(code, "Embedded example bootstrap is missing")
assert.match(html, /form-action 'none'/)
assert.match(html, /name="robots" content="noindex"/)
assert.match(bundle, /new Map\(/)
assert.ok(!bundle.includes("pages-foundation-harness"))

function load(search, scriptOutcome = "load") {
  const attributes = new Map([["aria-hidden", "true"]])
  const output = { textContent: "Ready", removeAttribute: (name) => attributes.delete(name), setAttribute: (name, value) => attributes.set(name, value) }
  const scripts = []
  const requests = []
  const documentListeners = new Map()
  const window = { location: { search, hash: "" }, __fdPreviewRender: (request) => requests.push(request) }
  const document = {
    getElementById: (id) => id === "preview-status" ? output : null,
    addEventListener: (name, handler, options) => documentListeners.set(name, { handler, options }),
    createElement: (tag) => {
      assert.equal(tag, "script")
      const listeners = {}
      return { src: "", listeners, addEventListener: (name, handler) => { listeners[name] = handler } }
    },
    head: { append: (script) => scripts.push(script) },
  }
  runInNewContext(code, { window, document, URLSearchParams, Set })
  for (const script of scripts) script.listeners[scriptOutcome]()
  return { output: output.textContent, attributes, scripts, requests, documentListeners, hash: window.location.hash }
}

for (const [search, id, locale, theme, initialHash = ""] of [
  ["?id=structure-app&page=customers&locale=en&theme=dark", "structure-app", "en", "dark"],
  ["?id=structure-app&page=login&locale=ja&theme=light", "structure-app", "ja", "light"],
  ["?id=shell-examples&type=header&locale=en&theme=light", "shell-examples", "en", "light"],
  ["?id=shell-examples&type=hybrid&page=customers&locale=en&theme=light", "shell-examples", "en", "light"],
  ["?id=shell-examples&type=minimal&locale=en&theme=light", "shell-examples", "en", "light"],
  ["?id=shell-examples&type=bottom&locale=en&theme=light", "shell-examples", "en", "light"],
  ["?id=shell-examples&type=layout&width=standard&align=start&locale=en&theme=light", "shell-examples", "en", "light"],
  ["?id=forms-app&page=customers&locale=en&theme=light", "forms-app", "en", "light"],
  ["?id=forms-app&page=customer-new&locale=en&theme=light", "forms-app", "en", "light"],
  ["?id=forms-app&page=customer&record=cu-1&locale=ja&theme=dark", "forms-app", "ja", "dark"],
  ["?id=forms-app&page=settings&locale=en&theme=light", "forms-app", "en", "light"],
  ["?id=forms-app&page=contract-new&locale=en&theme=light", "forms-app", "en", "light"],
  ["?id=forms-app&page=import&locale=en&theme=light", "forms-app", "en", "light"],
  ["?id=browsing-app&page=customers&locale=en&theme=light", "browsing-app", "en", "light", "#/browsing-app?page=customers"],
  ["?id=browsing-app&page=customers&view=board&locale=ja&theme=dark", "browsing-app", "ja", "dark", "#/browsing-app?page=customers&view=board"],
  ["?id=analysis-app&page=business&locale=en&theme=light", "analysis-app", "en", "light", "#/analysis-app?page=business"],
  ["?id=analysis-app&page=retention&locale=ja&theme=dark", "analysis-app", "ja", "dark", "#/analysis-app?page=retention"],
  ["?id=analysis-app&page=operations&locale=en&theme=light", "analysis-app", "en", "light", "#/analysis-app?page=operations"],
  ["?id=app&page=customers&locale=en&theme=dark", "app", "en", "dark", "#/app?page=customers"],
  ["?id=app&page=home&locale=ja&theme=light", "app", "ja", "light", "#/app?page=home"],
]) {
  const result = load(search)
  assert.equal(result.scripts.length, 1, search)
  assert.equal(result.scripts[0].src, "/flow-design/preview-frame-app.js", search)
  assert.equal(result.requests.length, 1, search)
  assert.deepEqual([result.requests[0].id, result.requests[0].locale, result.requests[0].theme], [id, locale, theme], search)
  assert.equal(result.hash, initialHash, search)
  assert.equal(result.attributes.get("aria-hidden"), "true", search)
  let nativeStopped = false
  result.documentListeners.get("submit").handler({ preventDefault: () => { nativeStopped = true } })
  assert.equal(result.documentListeners.get("submit").options.capture, true)
  assert.equal(nativeStopped, true)
}

for (const search of [
  "?id=pages-foundation-harness&locale=en&theme=light",
  "?id=forms-checks&locale=en&theme=light",
  "?id=badge&locale=en&theme=light",
  "?id=structure-app&page=unknown&locale=en&theme=light",
  "?id=shell-examples&type=unknown&locale=en&theme=light",
  "?id=shell-examples&type=layout&width=unknown&locale=en&theme=light",
  "?id=shell-examples&type=header&page=unknown&locale=en&theme=light",
  "?id=structure-app&page=customers&locale=en&locale=ja&theme=light",
  "?id=structure-app&page=customers&locale=en&theme=light&src=https://example.invalid/",
  "?id=forms-app&page=unknown&locale=en&theme=light",
  "?id=forms-app&page=customer&record=cu-2&locale=en&theme=light",
  "?id=forms-app&page=customer&locale=en&theme=light",
  "?id=forms-app&page=import&record=cu-1&locale=en&theme=light",
  "?id=forms-app&locale=en&theme=light",
  "?id=forms-app&page=customers&page=import&locale=en&theme=light",
  "?id=analysis-app&page=unknown&locale=en&theme=light",
  "?id=analysis-app&page=business&view=board&locale=en&theme=light",
  "?id=analysis-app&page=business&page=retention&locale=en&theme=light",
  "?id=browsing-app&page=customers&view=unknown&locale=en&theme=light",
  "?id=browsing-app&page=customer&locale=en&theme=light",
  "?id=browsing-app&page=customers&record=cu-1&locale=en&theme=light",
  "?id=browsing-app&page=customers&view=board&view=list&locale=en&theme=light",
  "?id=structure-app&page=customers&view=board&locale=en&theme=light",
  "?id=app&locale=en&theme=light",
  "?id=app&page=customer&locale=en&theme=light",
  "?id=app&page=settings&locale=en&theme=light",
  "?id=app&page=customers&record=cu-1&locale=en&theme=light",
  "?id=app&page=customers&view=board&locale=en&theme=light",
  "?id=app&page=customers&page=home&locale=en&theme=light",
]) {
  const result = load(search)
  assert.equal(result.scripts.length, 0, search)
  assert.equal(result.requests.length, 0, search)
  assert.equal(result.output, "Preview unavailable", search)
  assert.equal(result.attributes.get("role"), "alert", search)
  assert.equal(result.attributes.get("data-error"), "true", search)
  assert.equal(result.attributes.has("aria-hidden"), false, search)
  assert.equal(result.hash, "", search)
}
assert.equal(load("?id=unknown&locale=ja&theme=light").output, "プレビューを表示できません")
const failedScript = load("?id=structure-app&page=login&locale=en&theme=light", "error")
assert.equal(failedScript.output, "Preview unavailable")
assert.equal(failedScript.attributes.get("role"), "alert")
assert.equal(failedScript.requests.length, 0)
console.log("preview-embed: 20 public cases and 29 rejected cases passed")
