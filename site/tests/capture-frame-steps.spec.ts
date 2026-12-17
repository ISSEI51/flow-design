import { expect, test, type Frame, type Page } from "@playwright/test"

import { prepareGalleryItem, prepareHomeFrame, shownDate } from "../scripts/capture-frame-steps.mjs"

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

for (const locale of ["ja", "en"] as const) {
  test(`${locale}: the Gallery capture shows Multi-step Registration at its contract step, opened from a customer`, async ({ page }) => {
    const frame = await previewFrame(page, `/flow-design/${locale}/gallery/multi-step-registration/`)
    const state = await prepareGalleryItem(frame, "pages-contract-registration")
    const heading = frame.getByTestId("registration-heading")
    await expect(heading).toHaveText(locale === "ja" ? "契約の内容" : "Contract details")
    expect(state).toEqual({ step: (await heading.innerText()).trim(), customer: (await frame.getByTestId("registration-customer-name").innerText()).trim() })
    // The 4 fields of the step, and no customer search.
    await expect(frame.locator('[data-testid^="registration-planId-"]').first()).toBeVisible()
    await expect(frame.getByTestId("registration-extraSeats")).toBeVisible()
    await expect(frame.locator('[data-testid^="registration-termId-"]').first()).toBeVisible()
    await expect(frame.getByTestId("registration-startDate")).toBeVisible()
    await expect(frame.getByTestId("registration-customer")).toHaveCount(0)
  })
}

for (const locale of ["ja", "en"] as const) {
  test(`${locale}: the Gallery capture shows Record Create with its contacts and notes open`, async ({ page }) => {
    const frame = await previewFrame(page, `/flow-design/${locale}/gallery/record-create/`)
    const state = await prepareGalleryItem(frame, "pages-record-create")
    const details = frame.getByTestId("record-create-details")
    await expect(details).toBeVisible()
    await expect(details.locator('[data-slot="field-legend"]')).toHaveText(locale === "ja" ? "連絡先とメモ" : /^contacts and notes$/i)
    expect(state).toEqual({ details: (await details.locator('[data-slot="field-legend"]').innerText()).trim() })
    await expect(frame.getByTestId("record-create-show-details")).toHaveCount(0)
    // The image shows no focus ring and no field error: the fields are empty and untouched.
    expect(await frame.evaluate(() => document.activeElement === document.body)).toBe(true)
    await expect(frame.locator('[data-slot="field-error"]')).toHaveCount(0)
  })

  test(`${locale}: the Gallery capture shows Import at its column mapping step, with the sample file`, async ({ page }) => {
    const frame = await previewFrame(page, `/flow-design/${locale}/gallery/import/`)
    const state = await prepareGalleryItem(frame, "pages-import")
    const heading = frame.getByTestId("import-heading")
    await expect(heading).toHaveText(locale === "ja" ? "項目の対応付け" : "Map columns")
    const rows = frame.locator('[data-slot="column-mapping"] > li')
    await expect(rows.first()).toBeVisible()
    expect(state).toEqual({ step: (await heading.innerText()).trim(), columns: await rows.count() })
    // The file step (its drop area and sample button) is gone.
    await expect(frame.getByTestId("import-sample")).toHaveCount(0)
    expect(await frame.evaluate(() => document.activeElement === document.body)).toBe(true)
  })
}

test("the capture reads a date field as the browser draws it", async ({ page }) => {
  // The field's value is 2026-11-25 in every language; the drawn text depends on the browser (capture-frame-steps.mjs). The
  // Gallery capture checks it with assertDateFieldFormat; this test checks that the reader finds the drawn text in the frame.
  const frame = await previewFrame(page, "/flow-design/ja/gallery/multi-step-registration/")
  await prepareGalleryItem(frame, "pages-contract-registration")
  await expect(frame.getByTestId("registration-startDate")).toHaveValue("2026-11-25")
  expect((await shownDate(page, frame, "registration-startDate")).replace(/[\u200e\u200f\s]/g, "")).toMatch(/^(2026\/11\/25|11\/25\/2026)$/)
})
