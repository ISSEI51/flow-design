import { readFile, readdir, writeFile } from "node:fs/promises"
import { resolve } from "node:path"

const repository = resolve(import.meta.dirname, "../..")

export function packageNameFromModule(id) {
  const normalized = id.replaceAll("\\", "/")
  const offset = normalized.lastIndexOf("/node_modules/")
  if (offset < 0) return null
  const parts = normalized.slice(offset + "/node_modules/".length).split("/")
  if (!parts[0] || parts[0].startsWith(".")) return null
  return parts[0].startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0]
}

export async function renderRuntimeNotices(packageNames) {
  // These packages supply CSS to both public stylesheets, outside the JS chunk module lists.
  const names = [...new Set([...packageNames, "shadcn", "tailwindcss"])].sort()
  const entries = []
  for (const name of names) {
    if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(name)) throw new Error(`Invalid npm package name: ${name}`)
    const directory = resolve(repository, "node_modules", name)
    const pkg = JSON.parse(await readFile(resolve(directory, "package.json"), "utf8"))
    if (pkg.name !== name || !pkg.version || !pkg.license) throw new Error(`Incomplete npm package metadata: ${name}`)
    if (pkg.license.includes("MPL")) throw new Error(`Review MPL source-availability obligations before distributing ${name}`)
    const files = (await readdir(directory)).filter((file) => /^(?:LICEN[CS]E|COPYING|NOTICE)(?:[.\-_].*)?$/i.test(file)).sort()
    if (!files.some((file) => /^(?:LICEN[CS]E|COPYING)/i.test(file))) throw new Error(`Missing distributed license text: ${name}@${pkg.version}`)
    entries.push({ name, version: pkg.version, declaredLicense: pkg.license, files })
  }
  const blocks = ["Flow Design public site: bundled npm license and notice texts", "Sources: installed npm distributions at the package-lock.json versions.", "Includes Tailwind CSS and shadcn stylesheet source because their generated CSS is distributed."]
  for (const entry of entries) {
    blocks.push(`\n${"=".repeat(72)}\n${entry.name}@${entry.version} (${entry.declaredLicense})`)
    for (const file of entry.files) {
      const body = await readFile(resolve(repository, "node_modules", entry.name, file), "utf8")
      blocks.push(`\n--- npm:${entry.name}@${entry.version}/${file} ---\n${body.trimEnd()}`)
    }
  }
  return {
    entries,
    notice: `${blocks.join("\n")}\n`,
    manifest: `${JSON.stringify({ sources: ["site JS chunks", "preview-frame/page JS chunks", "Tailwind and shadcn generated CSS"], packages: entries }, null, 2)}\n`,
  }
}

export async function writeRuntimeNotices(dist, packageNames) {
  const rendered = await renderRuntimeNotices(packageNames)
  await writeFile(resolve(dist, "THIRD_PARTY_NOTICES.txt"), rendered.notice)
  await writeFile(resolve(dist, "third-party-packages.json"), rendered.manifest)
  return rendered.entries
}
