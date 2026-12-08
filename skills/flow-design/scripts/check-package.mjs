#!/usr/bin/env node
import { createHash } from "node:crypto"
import { readFile, stat } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const references = ["philosophy", "design", "registry", "implementation", "review"]
const foundationOnly = process.argv.includes("--foundation-only")
const errors = []
const bytes = {}

async function check(path, required = true) {
  try {
    const data = await readFile(join(root, path))
    bytes[path] = data.byteLength
    return data.toString("utf8")
  } catch (error) {
    if (required) errors.push(`${path}: ${error.message}`)
    return null
  }
}

const entry = await check("SKILL.md")
await check("LICENSE")
if (entry) {
  const match = entry.match(/^---\n([\s\S]*?)\n---\n/)
  if (!match) errors.push("SKILL.md: YAML frontmatter is missing")
  else {
    bytes.frontmatter = Buffer.byteLength(match[0])
    if (!/^name: flow-design$/m.test(match[1])) errors.push("SKILL.md: name is not flow-design")
    if (!/^description: .+$/m.test(match[1])) errors.push("SKILL.md: description is missing")
  }
  for (const name of references) {
    if (!entry.includes(`references/${name}.md`)) errors.push(`SKILL.md: ${name} link is missing`)
  }
}
for (const name of references) await check(`references/${name}.md`, !foundationOnly)

// The verifier is offline and never downloads or changes published Registry files.
const repo = resolve(root, "../..")
try {
  const manifest = JSON.parse(await readFile(join(repo, "registry/releases/manifest.json"), "utf8"))
  const files = manifest.versions?.["v0.1.0"]?.files
  if (!files || typeof files !== "object") errors.push("release manifest has no v0.1.0 file map")
  else {
    const item = "button.json"
    const actual = createHash("sha256").update(await readFile(join(repo, `registry/releases/v0.1.0/${item}`))).digest("hex")
    if (files[item] !== actual) errors.push(`Registry ${item} SHA-256 differs from manifest`)
  }
} catch (error) {
  // A copied skill in another repository has no local Registry. This is an explicit state.
  bytes.localRegistry = "unavailable"
  if ((await stat(join(repo, "registry/releases")).catch(() => null)) !== null) {
    errors.push(`local Registry check failed: ${error.message}`)
  }
}

const result = { status: errors.length ? "fail" : "pass", foundationOnly, bytes, errors }
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
process.exitCode = errors.length ? 1 : 0
