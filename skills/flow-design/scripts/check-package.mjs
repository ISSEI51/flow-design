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
const sourcePrefix = "https://github.com/ISSEI51/flow-design/"
const rawPrefix = "https://raw.githubusercontent.com/ISSEI51/flow-design/"
const registryPrefix = "https://issei51.github.io/flow-design/r/"
const manifestPath = "registry/releases/manifest.json"
// The Registry pin is one statement in SKILL.md; the frontmatter registry-version must match it.
// Every Flow Design source link uses the release commit named in the pin, so each document matches its Registry version.
const pinPattern = /^This Skill version uses Flow Design Registry `(v\d+\.\d+\.\d+)`; later Registry versions are not validated with it\. `<registry>` in this Skill means `https:\/\/issei51\.github\.io\/flow-design\/r\/(v\d+\.\d+\.\d+)`\. The authoritative SHA-256 list is \[the release manifest\]\(https:\/\/github\.com\/ISSEI51\/flow-design\/blob\/([0-9a-f]{40})\/registry\/releases\/manifest\.json\)\./gm
let release = null
let releaseCommit = null
let registryUrls = 0
let versionedPaths = 0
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
    const registryVersion = header.match(/^  registry-version: "(\d+\.\d+\.\d+)"$/m)?.[1]
    if (!/^  version: "0\.1\.1"$/m.test(header) || !registryVersion) {
      errors.push("SKILL.md: Skill and Registry versions must be explicit")
    }
    const pins = [...entry.matchAll(pinPattern)]
    if (pins.length !== 1) {
      errors.push("SKILL.md: the Registry pin statement must appear exactly once")
    } else {
      const [, used, base, commit] = pins[0]
      release = used
      releaseCommit = commit
      if (base !== used) errors.push("SKILL.md: <registry> must use the pinned Registry version " + used)
      if (registryVersion && "v" + registryVersion !== used) errors.push("SKILL.md: registry-version differs from the Registry pin")
    }
  }
  for (const name of references) {
    if (!entry.includes("](references/" + name + ".md)")) errors.push("SKILL.md: " + name + " link is missing")
  }
}
for (const name of references) await check("references/" + name + ".md", !foundationOnly)

for (const [file, contents] of markdown) {
  for (const [url] of contents.matchAll(/https:\/\/[^\s)`"]+/g)) {
    if (url.startsWith(rawPrefix)) {
      const [revision, ...parts] = url.slice(rawPrefix.length).split("/")
      if (!releaseCommit || revision !== releaseCommit || parts.length === 0) {
        errors.push(file + ": raw source URL must use the release commit of the Registry pin: " + url)
      } else if (parts[0] !== "<path>") {
        sourcePaths.add(releaseCommit + ":" + parts.join("/").split("#")[0])
      }
    }
    if (url.startsWith(registryPrefix)) {
      registryUrls++
      if (file !== "SKILL.md" || !release || url !== registryPrefix + release) {
        errors.push(file + ": write a Registry URL as `<registry>/...` from the Registry pin: " + url)
      }
    }
  }
  versionedPaths += (contents.match(/(?:\/r|releases)\/v\d+\.\d+\.\d+/g) ?? []).length
  for (const [, item] of contents.matchAll(/`<registry>\/([^`\/]+)`/g)) {
    if (!/[<{}]/.test(item)) registryFiles.add(item)
  }
  for (const [, link] of contents.matchAll(/\]\(([^\s)]+)\)/g)) {
    const path = link.split("#")[0]
    if (path.startsWith(sourcePrefix)) {
      const [, kind, revision, ...parts] = path.slice(sourcePrefix.length - 1).split("/")
      if ((kind !== "blob" && kind !== "tree") || !releaseCommit || revision !== releaseCommit || parts.length === 0) {
        errors.push(file + ": Flow Design source link must use the release commit of the Registry pin: " + link)
      } else {
        sourcePaths.add(revision + ":" + parts.join("/"))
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

if (registryUrls !== 1 || versionedPaths !== 1) {
  errors.push("Registry version must appear only in the Registry pin: " + registryUrls + " Registry URLs, " + versionedPaths + " versioned paths")
}

// The verifier is offline. A portable copy may have no source checkout.
let localRegistry = "unavailable"
let fixedPathsChecked = 0
if (release && (await stat(join(repo, "registry/releases")).catch(() => null))?.isDirectory()) {
  try {
    const manifest = JSON.parse(await readFile(join(repo, manifestPath), "utf8"))
    const version = manifest.versions?.[release]
    const files = version?.files
    if (version?.status !== "released") errors.push("Registry pin " + release + " is not a released version in the manifest")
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
          execFileSync("git", ["-C", repo, "cat-file", "-e", path], { stdio: "ignore" })
          fixedPathsChecked++
        } catch {
          errors.push("fixed source path is missing: " + path)
        }
      }
      try {
        const linked = JSON.parse(execFileSync("git", ["-C", repo, "show", releaseCommit + ":" + manifestPath], { encoding: "utf8" }))
        if (linked.versions?.[release]?.files?.["catalog.json"] !== files?.["catalog.json"]) {
          errors.push("the linked release manifest does not record " + release + " as the local manifest does")
        }
      } catch (error) {
        errors.push("linked release manifest cannot be read: " + error.message.split("\n")[0])
      }
    }
  } catch (error) {
    errors.push("local Registry check failed: " + error.message)
  }
}

const result = { status: errors.length ? "fail" : "pass", foundationOnly, registryPin: { release, releaseCommit }, bytes, localRegistry, fixedPathsChecked, errors }
process.stdout.write(JSON.stringify(result, null, 2) + "\n")
process.exitCode = errors.length ? 1 : 0
