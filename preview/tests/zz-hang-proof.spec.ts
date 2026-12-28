import { execFileSync } from "node:child_process"
import { expect, test, type Page } from "@playwright/test"
import { collectPageErrors } from "./page-errors"

// Proof only (never merged): pages that stop responding and web processes that end, on purpose.
collectPageErrors(test)

async function button(page: Page, kind: string) {
  await page.goto("/#/button")
  await page.locator("h1").first().waitFor()
  await page.evaluate((kind) => {
    const b = document.createElement("button")
    b.textContent = "proof"
    b.id = "proof"
    b.style.cssText = "position:fixed;top:0;left:0;z-index:99999;width:120px;height:40px"
    const w = window as unknown as Record<string, unknown>
    const handlers: Record<string, () => void> = {
      loop: function flowProofEndlessLoop() { let n = 0; for (;;) n = (n + 1) % 1000 },
      alloc: function flowProofAllocatingLoop() { for (;;) w.last = { a: [Math.random()], b: String(Math.random()) } },
      layout: function flowProofLayoutLoop() { let n = 0; for (;;) { document.body.style.paddingTop = `${(n = (n + 1) % 7)}px`; w.h = document.body.offsetHeight } },
      mutation: function flowProofMutationLoop() {
        const o = new MutationObserver(() => { b.dataset.n = String(Number(b.dataset.n ?? 0) + 1) })
        o.observe(b, { attributes: true }); b.dataset.n = "0"
      },
      none: () => {},
    }
    b.addEventListener("click", handlers[kind.replace("2", "")])
    document.body.append(b)
  }, kind)
}
const webProcesses = () => execFileSync("ps", ["-eo", "pid=,ppid=,etimes=,comm="], { encoding: "utf8" }).split("\n").filter((l) => /WebProc|WebKitWeb/.test(l))

/** The MiniBrowser of this worker: this process → pw_run.sh → MiniBrowser */
function browserOf() {
  const rows = execFileSync("ps", ["-eo", "pid=,ppid=,comm="], { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().split(/\s+/))
  const below = new Set([String(process.pid)])
  for (let i = 0; i < 6; i++) for (const [pid, ppid] of rows) if (below.has(ppid)) below.add(pid)
  return rows.find(([pid, , comm]) => below.has(pid) && comm === "MiniBrowser")?.[0]
}
for (const kind of ["loop", "layout", "loop2"])
  test(`hang ${kind}`, { tag: "@webkit" }, async ({ page }) => {
    await button(page, kind)
    console.log(`PROOF ${kind} pressed ${new Date().toISOString()} ${JSON.stringify(webProcesses())}`)
    await page.locator("#proof").click()
    console.log(`PROOF ${kind} click returned ${new Date().toISOString()}`)
    await expect(page.locator("#proof")).toHaveText("never")
  })
for (const signal of ["ABRT", "ILL"])
  test(`crash ${signal}`, { tag: "@webkit" }, async ({ page }) => {
    await button(page, "none")
    const own = webProcesses().map((l) => l.trim().split(/\s+/)).filter((l) => String(l[1]) === String(browserOf())).sort((a, b) => Number(a[2]) - Number(b[2]))[0]
    const start = Date.now()
    console.log(`PROOF ${signal} to ${own} ${new Date().toISOString()}`)
    execFileSync("kill", [`-${signal.replace("2", "")}`, own[0]])
    const error = await page.locator("#proof").click().catch((e: Error) => e)
    console.log(`PROOF ${signal} answered after ${Date.now() - start} ms: ${String(error).split("\n")[0]}`)
    throw error
  })
test("control passes", { tag: "@webkit" }, async ({ page }) => {
  await button(page, "none")
  await page.locator("#proof").click()
})
