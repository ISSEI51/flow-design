import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { spawnSync } from "node:child_process"

const source = resolve("docs/web/registry-gallery/information-architecture.drawio")
const output = resolve("docs/web/registry-gallery")
const cli = process.env.DRAWIO_CLI || "/Applications/draw.io.app/Contents/MacOS/draw.io"
const temp = await mkdtemp(join(tmpdir(), "flow-design-ia-"))
try {
  const light = await readFile(source, "utf8")
  const dark = light.replaceAll("#202020", "#eeeeee").replaceAll("#ffffff", "#191919").replaceAll("#f5f5f5", "#272727").replaceAll("#8a8a8a", "#999999")
  const darkFile = join(temp, "dark.drawio")
  await writeFile(darkFile, dark)
  for (const [name, input] of [["light", source], ["dark", darkFile]]) {
    const result = spawnSync(cli, ["-x", "-f", "svg", "-e", "-b", "10", "-o", join(output, `information-architecture-${name}.svg`), input], { encoding: "utf8" })
    if (result.status !== 0) throw new Error(result.stderr || result.stdout || `draw.io exited ${result.status}`)
  }
} finally { await rm(temp, { recursive: true, force: true }) }
