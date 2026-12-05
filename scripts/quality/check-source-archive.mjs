/** Reject uncleared source-image bytes from GitHub's tag/Release source archive. */
import { readFile } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
const uncleared = new Set([
  "359cf01c26c793c5edca5edcae5dc3df6d1371fb87de3ced7216ad320b5eef4c", // portrait.png
  "15abca6e2ab18abf426912b32b647525b6325d8813e76edc70797f20c2955e46", // landscape.png
])

export async function findUnclearedFiles(paths, read, fingerprints = uncleared) {
  const matches = []
  for (const path of paths) {
    const bytes = await read(path)
    if (fingerprints.has(createHash("sha256").update(bytes).digest("hex"))) matches.push(path)
  }
  return matches
}

async function run() {
  const paths = execFileSync("git", ["ls-files", "-z"], { cwd: root }).toString("utf8").split("\0").filter(Boolean)
  const matches = await findUnclearedFiles(paths, (path) => readFile(resolve(root, path)))
  if (matches.length) throw new Error(`Uncleared images remain in the Release source archive: ${matches.join(", ")}`)
  console.log(`Source archive image check passed: ${paths.length} tracked files`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
