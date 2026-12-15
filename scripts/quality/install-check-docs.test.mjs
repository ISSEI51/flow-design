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
})
