#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFile, stat } from "node:fs/promises"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const repo = resolve(root, "../..")
const references = ["philosophy", "design", "registry", "implementation", "review"]
const foundationOnly = process.argv.includes("--foundation-only")
const errors = []
const markdown = new Map()
const bytes = {}
const sourcePaths = new Set()
const sourceCommit = "48d9cdaaa0dd567de38aa4855a76e673c882f67d"
const sourcePrefix = "https://github.com/ISSEI51/flow-design/"
const rawPrefix = "https://raw.githubusercontent.com/ISSEI51/flow-design/"
const registryPrefix = "https://issei51.github.io/flow-design/r/"
const release = "v0.1.0"
const manifestLink = sourcePrefix + "blob/" + sourceCommit + "/registry/releases/manifest.json"
const registryFiles = new Set()

async function check(path, required = true) {
  try {
    const data = await readFile(join(root, path))
    bytes[path] = data.byteLength
    const contents = data.toString("utf8")
    if (!contents.trim()) errors.push(path + ": file is empty")
    if (path.endsWith(".md")) markdown.set(path, contents)
    return contents
  } catch (error) {
    if (required || error.code !== "ENOENT") errors.push(path + ": " + error.message)
    return null
  }
}

const entry = await check("SKILL.md")
await check("LICENSE")
if (entry) {
  const match = entry.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)
  if (!match) {
    errors.push("SKILL.md: YAML frontmatter is missing")
  } else {
    const header = match[1]
    const description = header.match(/^description: ([^\r\n]+)$/m)?.[1]
    bytes.frontmatter = Buffer.byteLength(match[0])
    bytes.body = bytes["SKILL.md"] - bytes.frontmatter
    if (!/^name: flow-design$/m.test(header)) errors.push("SKILL.md: name is not flow-design")
    if (!description?.trim() || [...description].length > 1024) {
      errors.push("SKILL.md: description must have 1–1024 characters")
    }
    if (!/^license: MIT$/m.test(header)) errors.push("SKILL.md: license is not MIT")
    if (!/^  version: "0\.1\.0"$/m.test(header) || !/^  registry-version: "0\.1\.0"$/m.test(header)) {
      errors.push("SKILL.md: Skill and Registry versions must be explicit")
    }
  }
  for (const name of references) {
    if (!entry.includes("](references/" + name + ".md)")) errors.push("SKILL.md: " + name + " link is missing")
  }
  if (!entry.includes("](" + manifestLink + ")")) errors.push("SKILL.md: fixed Registry manifest link is missing")
}
for (const name of references) await check("references/" + name + ".md", !foundationOnly)

for (const [file, contents] of markdown) {
  for (const [url] of contents.matchAll(/https:\/\/[^\s)`"]+/g)) {
    if (url.startsWith(rawPrefix)) {
      const [revision, ...parts] = url.slice(rawPrefix.length).split("/")
      if (revision !== sourceCommit || parts.length === 0) {
        errors.push(file + ": raw source URL must use the fixed commit: " + url)
      } else if (parts[0] !== "<path>") {
        sourcePaths.add(parts.join("/").split("#")[0])
      }
    }
    if (url.startsWith(registryPrefix)) {
      const [version, item, ...extra] = url.slice(registryPrefix.length).split("/")
      if (version !== release || extra.length) {
        errors.push(file + ": Registry URL must use " + release + ": " + url)
      } else if (item && !/[<{}]/.test(item)) {
        registryFiles.add(item)
      }
    }
  }
  for (const [, link] of contents.matchAll(/\]\(([^\s)]+)\)/g)) {
    const path = link.split("#")[0]
    if (path.startsWith(sourcePrefix)) {
      const [, kind, revision, ...parts] = path.slice(sourcePrefix.length - 1).split("/")
      if ((kind !== "blob" && kind !== "tree") || revision !== sourceCommit || parts.length === 0) {
        errors.push(file + ": Flow Design source link must use the fixed commit: " + link)
      } else {
        sourcePaths.add(parts.join("/"))
      }
    } else if (path && !URL.canParse(path)) {
      const target = resolve(root, dirname(file), decodeURIComponent(path))
      const localPath = relative(root, target)
      if (localPath === ".." || localPath.startsWith(".." + sep)) {
        errors.push(file + ": link leaves the Skill package: " + link)
      } else if ((!foundationOnly || !references.some(name => localPath === "references/" + name + ".md")) &&
                 !(await stat(target).catch(() => null))?.isFile()) {
        errors.push(file + ": linked file is missing: " + link)
      }
    }
  }
}

// The verifier is offline. A portable copy may have no source checkout.
let localRegistry = "unavailable"
let fixedPathsChecked = 0
if ((await stat(join(repo, "registry/releases")).catch(() => null))?.isDirectory()) {
  try {
    const manifest = JSON.parse(await readFile(join(repo, "registry/releases/manifest.json"), "utf8"))
    const version = manifest.versions?.[release]
    const files = version?.files
    for (const item of registryFiles) {
      if (!files?.[item] && !version?.packages?.[item]) errors.push("Registry URL is absent from the release manifest: " + item)
    }
    for (const item of ["catalog.json", "button.json"]) {
      const actual = createHash("sha256").update(await readFile(join(repo, "registry/releases", release, item))).digest("hex")
      if (files?.[item] !== actual) errors.push("Registry " + item + " SHA-256 differs from manifest")
    }
    localRegistry = "checked"

    if (await stat(join(repo, ".git")).catch(() => null)) {
      for (const path of sourcePaths) {
        try {
          execFileSync("git", ["-C", repo, "cat-file", "-e", sourceCommit + ":" + path], { stdio: "ignore" })
          fixedPathsChecked++
        } catch {
          errors.push("fixed source path is missing: " + path)
        }
      }
    }
  } catch (error) {
    errors.push("local Registry check failed: " + error.message)
  }
}

const result = { status: errors.length ? "fail" : "pass", foundationOnly, bytes, localRegistry, fixedPathsChecked, errors }
process.stdout.write(JSON.stringify(result, null, 2) + "\n")
process.exitCode = errors.length ? 1 : 0
