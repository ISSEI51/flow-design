// The real install-browsers.mjs with short limits, for the tests: the script itself has no option that changes them.
import { main } from "../install-browsers.mjs"

process.exitCode = await main(process.argv.slice(2), {
  limits: { attempts: 2, idleMs: Number(process.env.TEST_IDLE_MS ?? 30_000), pollMs: 100, killMs: 10_000 },
  platform: process.env.TEST_PLATFORM ?? process.platform,
  uid: process.env.TEST_UID === undefined ? process.getuid() : Number(process.env.TEST_UID),
})
