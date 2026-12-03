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

function load(search) {
  const output = { textContent: "Ready" }
  const scripts = []
  const requests = []
  const window = { location: { search }, __fdPreviewRender: (request) => requests.push(request) }
  const document = {
    getElementById: (id) => id === "preview-status" ? output : null,
    createElement: (tag) => {
      assert.equal(tag, "script")
      const listeners = {}
      return { src: "", listeners, addEventListener: (name, handler) => { listeners[name] = handler } }
    },
    head: { append: (script) => scripts.push(script) },
  }
  runInNewContext(code, { window, document, URLSearchParams, Set })
  for (const script of scripts) script.listeners.load()
  return { output: output.textContent, scripts, requests }
}

for (const [search, id, locale, theme] of [
  ["?id=structure-app&page=customers&locale=en&theme=dark", "structure-app", "en", "dark"],
  ["?id=structure-app&page=login&locale=ja&theme=light", "structure-app", "ja", "light"],
  ["?id=shell-examples&type=header&locale=en&theme=light", "shell-examples", "en", "light"],
  ["?id=shell-examples&type=hybrid&page=customers&locale=en&theme=light", "shell-examples", "en", "light"],
  ["?id=shell-examples&type=minimal&locale=en&theme=light", "shell-examples", "en", "light"],
  ["?id=shell-examples&type=bottom&locale=en&theme=light", "shell-examples", "en", "light"],
  ["?id=shell-examples&type=layout&width=standard&align=start&locale=en&theme=light", "shell-examples", "en", "light"],
]) {
  const result = load(search)
  assert.equal(result.scripts.length, 1, search)
  assert.equal(result.scripts[0].src, "/flow-design/preview-frame-app.js", search)
  assert.equal(result.requests.length, 1, search)
  assert.deepEqual([result.requests[0].id, result.requests[0].locale, result.requests[0].theme], [id, locale, theme], search)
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
]) {
  const result = load(search)
  assert.equal(result.scripts.length, 0, search)
  assert.equal(result.requests.length, 0, search)
  assert.equal(result.output, "Preview unavailable", search)
}
console.log("preview-embed: 7 public cases and 9 rejected cases passed")
