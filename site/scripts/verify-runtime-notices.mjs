import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import { resolve } from "node:path"
import { renderRuntimeNotices } from "./runtime-notices.mjs"

export async function verifyRuntimeNotices(dist) {
  const repository = resolve(import.meta.dirname, "../..")
  const manifest = JSON.parse(await readFile(resolve(dist, "third-party-packages.json"), "utf8"))
  const notices = await readFile(resolve(dist, "THIRD_PARTY_NOTICES.txt"), "utf8")
  const measured = JSON.parse(await readFile(resolve(dist, "bundle-runtime-packages.json"), "utf8"))
  for (const group of ["siteJs", "previewJs"]) {
    assert.ok(Array.isArray(measured[group]) && measured[group].every((name) => typeof name === "string"), `Missing bundled package measurement: ${group}`)
  }
  const cssPackages = new Set()
  for (const path of ["site/src/preview-theme.css", "site/src/style.css", "preview/src/app.css"]) {
    const css = await readFile(resolve(repository, path), "utf8")
    for (const [, specifier] of css.matchAll(/^@import\s+["']([^"']+)["']/gm)) {
      if (specifier.startsWith(".") || specifier.startsWith("/")) continue
      const parts = specifier.split("/")
      cssPackages.add(parts[0].startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0])
    }
  }
  const expectedNames = [...new Set([...measured.siteJs, ...measured.previewJs, ...cssPackages])].sort()
  assert.deepEqual(manifest.packages.map((item) => item.name).sort(), expectedNames, "Public runtime inventory differs from rendered JS and imported CSS packages")
  assert.ok(manifest.packages.length > 0, "Public runtime package inventory is empty")
  assert.equal(new Set(manifest.packages.map((item) => item.name)).size, manifest.packages.length)
  assert.ok(manifest.packages.some((item) => item.name === "tailwindcss"), "Generated Tailwind CSS license is missing")
  assert.ok(manifest.packages.some((item) => item.name === "shadcn"), "Generated shadcn CSS license is missing")
  const expectedMarkers = []
  for (const item of manifest.packages) {
    const directory = resolve(repository, "node_modules", item.name)
    const pkg = JSON.parse(await readFile(resolve(directory, "package.json"), "utf8"))
    assert.equal(pkg.version, item.version, `${item.name} version differs from the npm distribution`)
    assert.equal(pkg.license, item.declaredLicense, `${item.name} license differs from the npm distribution`)
    assert.ok(!pkg.license.includes("MPL"), `Review MPL distribution obligations: ${item.name}`)
    const sourceFiles = (await readdir(directory)).filter((file) => /^(?:LICEN[CS]E|COPYING|NOTICE)(?:[.\-_].*)?$/i.test(file)).sort()
    assert.deepEqual(item.files, sourceFiles, `Missing or extra license/notice filenames: ${item.name}`)
    for (const file of item.files) {
      expectedMarkers.push(`${item.name}@${item.version}/${file}`)
      const source = (await readFile(resolve(directory, file), "utf8")).trimEnd()
      assert.ok(notices.includes(`--- npm:${item.name}@${item.version}/${file} ---\n${source}`), `Missing or changed license/notice text: ${item.name}/${file}`)
    }
  }
  const actualMarkers = [...notices.matchAll(/^--- npm:([^\n]+) ---$/gm)].map((match) => match[1])
  assert.deepEqual(actualMarkers, expectedMarkers, "Notice text sections differ from the package manifest")
  const canonical = await renderRuntimeNotices(expectedNames)
  assert.deepEqual(await readFile(resolve(dist, "THIRD_PARTY_NOTICES.txt")), Buffer.from(canonical.notice), "Npm notice bytes differ from the installed distribution texts")
  assert.deepEqual(await readFile(resolve(dist, "third-party-packages.json")), Buffer.from(canonical.manifest), "Npm package manifest bytes differ from the installed distributions")
  return manifest.packages.length
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  console.log(`runtime-notices verified: ${await verifyRuntimeNotices(resolve("site/dist"))} npm distributions`)
}
