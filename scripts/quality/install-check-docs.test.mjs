import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { GUARDED_ENV, MAIN_PACKAGES } from "./shadcn-pin.mjs"

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")

test("the documented published-mode command names the release that the manifest publishes", () => {
  // install-candidate.mjs uses v0.1.0 without QUALITY_RELEASE_VERSION and stops when the manifest's latest differs.
  const manifest = JSON.parse(read("registry/releases/manifest.json"))
  assert.notEqual(manifest.latest, "v0.1.0")
  const commands = read("docs/web/registry-gallery/release-preparation.md").match(/`QUALITY_INSTALL_MODE=published [^`]*`/g) ?? []
  assert.equal(commands.length, 1, "release-preparation.md must give one published-mode command")
  assert.match(commands[0], /\bQUALITY_RELEASE_VERSION=\S+/)
  assert.match(commands[0], /npm run quality:install-candidate`$/)
})

test("ci-verification.md states the pinned set that the job uses: the refused variables and the compared packages", () => {
  const section = read("docs/quality/ci-verification.md").split("### Registryの導入の検品（registry-install）\n", 2)[1].split("\n### ", 1)[0]
  for (const name of GUARDED_ENV) assert.ok(section.includes(`\`${name}\``), name)
  for (const name of MAIN_PACKAGES) assert.ok(section.includes(`\`${name}\``), name)
  assert.ok(section.includes("scripts/quality/shadcn-pin/"))
  assert.ok(!section.includes("shadcn-template.json"), "the template pin is part of scripts/quality/shadcn-pin/")
  // Coordinator condition (3): what is not pinned.
  assert.match(section, /tarballは、実行の時点のnpmの登録/)
  assert.match(section, /取り消される（unpublish）と、jobは失敗する/)
  // PR #91 delta review, finding 2: next build reads Google Fonts at run time.
  assert.match(section, /固定しないもの：[^\n]*`next\/font\/google`[^\n]*実行の時点のGoogle Fontsから取得する。[^\n]*jobが失敗する/)
  // Finding 1: the template commit is checked against the time the recording read it.
  assert.match(section, /committerの時刻が、記録がtemplateを読んだ時刻（`templateRead`）より後なら失敗する/)
  // PR #102 review, Minor 1: the cloned templates/ tree is compared with the recorded tree.
  assert.match(section, /cloneした `templates\/` のtreeが記録した `template\.tree` と違えば失敗する/)
  assert.match(section, /commitとtreeを一緒に変えた記録は検出せず、記録の更新のreviewで確かめる。/)
  assert.ok(!section.includes("前のcommitに変えた記録は検出せず"), "an earlier commit with another templates/ tree is detected")
})

test("the recorded shadcn/ui responses carry the MIT notice of shadcn/ui (PR #91 delta review, finding 3)", () => {
  const notice = read("scripts/quality/shadcn-pin/THIRD_PARTY_NOTICES.md")
  const registry = read("registry/THIRD_PARTY_NOTICES.md")
  const mit = registry.slice(registry.indexOf("MIT License\n\nCopyright (c) 2023 shadcn\n"), registry.indexOf("\n\nOther dependencies remain under their own licenses"))
  assert.match(mit, /^MIT License\n\nCopyright \(c\) 2023 shadcn\n\nPermission is hereby granted[\s\S]*OTHER DEALINGS IN THE SOFTWARE\.$/)
  assert.ok(notice.includes(`\n\n${mit}\n`), "the notice has the same MIT text as registry/THIRD_PARTY_NOTICES.md")
  assert.match(notice, /The `\*\.body` files in this directory are verbatim copies of HTTP response bodies from https:\/\/ui\.shadcn\.com/)
  // PR #102 review, nit 2: the 404 body also holds code that is not shadcn/ui's.
  assert.match(notice, /Other content in these bodies, for example the scripts of the HTML 404 page of https:\/\/ui\.shadcn\.com, remains under its own license\./)
  assert.ok(read("README.md").includes("(scripts/quality/shadcn-pin/THIRD_PARTY_NOTICES.md)"))
})
