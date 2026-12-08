import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean)
const conflicts = []
for (const file of files) {
  if (/\.(png|jpe?g|webp|gif|ico|woff2?|ttf|otf|pdf|drawio)$/.test(file)) continue
  const content = readFileSync(file, "utf8")
  if (/^(<<<<<<< |=======\s*$|>>>>>>> )/m.test(content)) conflicts.push(file)
}
if (conflicts.length) throw new Error(`Merge conflict markers: ${conflicts.join(", ")}`)
console.log(`Source marker check passed: ${files.length} tracked files`)
