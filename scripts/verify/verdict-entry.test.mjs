import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

test("verdict CLI runs directly and through a symlink, but import never writes a verdict", () => {
  const dir = mkdtempSync(join(tmpdir(), "flow-verdict-entry-"))
  const script = fileURLToPath(new URL("./verdict.mjs", import.meta.url))
  const link = join(dir, "verdict-link.mjs")
  try {
    symlinkSync(script, link)
    writeFileSync(join(dir, "summary.jsonl"), JSON.stringify({ run: 1, step: "typecheck", exit: 1, detail: {} }) + "\n")
    writeFileSync(join(dir, "runs.jsonl"), JSON.stringify({ run: 1, sameHead: true, dirty: 0 }) + "\n")
    // The direct invocation deliberately fails on empty records but must write its result.
    const direct = spawnSync(process.execPath, [script, dir, "1"], { encoding: "utf8" })
    assert.equal(direct.status, 1)
    assert.equal(JSON.parse(readFileSync(join(dir, "verdict.json"), "utf8")).verdict, "fail")
    writeFileSync(join(dir, "verdict.json"), "sentinel")
    const viaLink = spawnSync(process.execPath, [link, dir, "1"], { encoding: "utf8" })
    assert.equal(viaLink.status, 1)
    assert.equal(JSON.parse(readFileSync(join(dir, "verdict.json"), "utf8")).verdict, "fail")
    writeFileSync(join(dir, "verdict.json"), "sentinel")
    const imported = spawnSync(process.execPath, ["-e", `process.argv[1] = ${JSON.stringify(script)}; await import(${JSON.stringify(script)})`, dir, "1"], { encoding: "utf8" })
    assert.equal(imported.status, 0, imported.stderr)
    assert.equal(readFileSync(join(dir, "verdict.json"), "utf8"), "sentinel")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
