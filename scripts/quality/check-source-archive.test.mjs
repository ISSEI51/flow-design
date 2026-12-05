import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { findUnclearedFiles } from "./check-source-archive.mjs"

test("rejects renamed copies by bytes and allows unrelated same-name files", async () => {
  const original = Buffer.from("uncleared fixture")
  const fingerprints = new Set([createHash("sha256").update(original).digest("hex")])
  const files = new Map([["renamed/asset.bin", original], ["portrait.png", Buffer.from("independent content")]])
  assert.deepEqual(await findUnclearedFiles([...files.keys()], (path) => files.get(path), fingerprints), ["renamed/asset.bin"])
})
