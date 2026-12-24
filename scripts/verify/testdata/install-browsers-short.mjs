// The real install-browsers.mjs with short limits, for the tests: the script itself has no option that changes them.
// TEST_IDLE_MS applies only while the process whose identity is in the file TEST_STARTED runs: a stub writes the file when
// it has started and begins the behaviour under test. Before that, and for every other stub, the limit is 60 s, so a slow
// start of a stub on a loaded computer is not taken for an installation without progress.
import { readFileSync } from "node:fs"
import { main } from "../install-browsers.mjs"

function started() {
  try {
    const pid = Number(readFileSync(process.env.TEST_STARTED, "utf8"))
    return pid > 0 && process.kill(pid, 0)
  } catch { return false }
}

process.exitCode = await main(process.argv.slice(2), {
  limits: { attempts: 2, get idleMs() { return started() ? Number(process.env.TEST_IDLE_MS) : 60_000 }, pollMs: 100, killMs: 10_000 },
  platform: process.env.TEST_PLATFORM ?? process.platform,
  uid: process.env.TEST_UID === undefined ? process.getuid() : Number(process.env.TEST_UID),
})
