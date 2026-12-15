import { expect, test, type Frame, type Page } from "@playwright/test"

import { prepareHomeFrame } from "../scripts/capture-frame-steps.mjs"

// The steps that the capture scripts take inside the managed preview frame (site/scripts/capture-frame-steps.mjs), run against the
// built site. A capture takes its screenshot as soon as these steps return.

async function previewFrame(page: Page, path: string): Promise<Frame> {
  await page.goto(path)
  await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
  const frame = page.frames().find((candidate) => candidate.url().includes("/flow-design/preview-frame/"))
  if (!frame) throw new Error(`No managed preview frame on ${path}`)
  return frame
}

for (const locale of ["ja", "en"] as const) {
  test(`${locale}: the Home capture steps end only after the "Getting started" button is enabled again`, async ({ page }) => {
    const frame = await previewFrame(page, `/flow-design/${locale}/gallery/reference-application/`)
    await frame.waitForFunction(() => (window as any).__fdReference !== undefined)
    // Closing the completion notice saves the checklist's visibility, and the button is disabled (opacity 0.5) until that save ends.
    // The save is held here, so the steps cannot end while the button is disabled.
    await frame.evaluate(() => (window as any).__fdReference.control.hold("onboarding.checklist-visibility"))
    const prepared = prepareHomeFrame(frame, locale)
    await frame.waitForFunction(() => (window as any).__fdReference.control.held().some((request: { kind: string }) => request.kind === "onboarding.checklist-visibility"), null, { timeout: 15_000 })
    const endedWhileSaving = await Promise.race([prepared.then(() => true), new Promise<boolean>((done) => setTimeout(() => done(false), 3_000))])
    await frame.evaluate(() => (window as any).__fdReference.control.release({ kind: "onboarding.checklist-visibility" }))
    const { closedNotice, reopen } = await prepared
    expect(closedNotice, "the completion notice was shown and closed").toBeTruthy()
    expect(endedWhileSaving, "the steps ended while the visibility save was pending").toBe(false)
    expect(reopen).toEqual({ disabled: false, opacity: "1" })
  })
}
