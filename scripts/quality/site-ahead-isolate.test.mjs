import assert from "node:assert/strict"
import { test } from "node:test"
import { archiveCommands } from "./site-ahead-isolate.mjs"
import { legacyPages, releaseCommit } from "./site-ahead-gate.mjs"

test("isolation combines reviewed site, official Registry, and published Preview", () => {
  assert.deepEqual(archiveCommands("a".repeat(40)), [
    ["a".repeat(40), ".", ":(exclude)registry", ":(exclude)preview"],
    [releaseCommit, "registry"],
    [legacyPages.sha, "preview"],
  ])
})
