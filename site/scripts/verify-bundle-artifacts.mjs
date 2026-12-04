import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import { relative, resolve, sep } from "node:path"

async function listedCodeFiles(directory, root) {
  const files = []
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, item.name)
    if (item.isDirectory()) files.push(...await listedCodeFiles(path, root))
    else if (item.isFile() && /\.(?:js|css)$/.test(item.name)) files.push(relative(root, path).split(sep).join("/"))
  }
  return files
}

export async function verifyBundleArtifacts(dist) {
  const root = resolve(dist)
  const evidence = JSON.parse(await readFile(resolve(root, "bundle-artifacts.json"), "utf8"))
  assert.ok(Array.isArray(evidence.files) && evidence.files.length > 0, "Bundle output evidence is empty")
  const paths = evidence.files.map((entry) => entry.path)
  assert.equal(new Set(paths).size, paths.length, "Duplicate bundle output evidence")
  const codePaths = paths.filter((path) => /\.(?:js|css)$/.test(path)).sort()
  assert.deepEqual(codePaths, (await listedCodeFiles(root, root)).sort(), "Distributed JS/CSS files differ from the Vite and preview build outputs")
  assert.ok(paths.includes("bundle-runtime-packages.json"), "Bundled package measurement is not bound to the output evidence")
  for (const entry of evidence.files) {
    assert.ok(typeof entry.path === "string" && entry.path.split("/").every((part) => part && part !== "." && part !== ".."), "Invalid bundle output path")
    assert.match(entry.sha256, /^[0-9a-f]{64}$/, `Invalid bundle output hash: ${entry.path}`)
    const actual = await readFile(resolve(root, entry.path))
    assert.equal(createHash("sha256").update(actual).digest("hex"), entry.sha256, `Changed bundle output: ${entry.path}`)
  }
  return codePaths.length
}
