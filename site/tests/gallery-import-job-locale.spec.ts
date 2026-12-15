import { expect, test } from "@playwright/test"

import { revealOption } from "./reveal-option"

for (const locale of ["ja", "en"] as const) {
  test(`${locale}: Gallery import announces job progress and cancellation in the selected language`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-11-25T10:00:00+09:00"))
    await page.goto(`/flow-design/${locale}/gallery/import/`)
    await expect(page.locator(".managed-preview")).toHaveAttribute("data-status", "ready")
    const frame = page.frameLocator(".managed-preview iframe")
    await expect(frame.getByTestId("import")).toBeVisible()
    await frame.getByTestId("import-sample").click()
    await frame.getByTestId("import-next").click()
    for (const [column, label] of [["col-6", locale === "en" ? "Notes" : "メモ"], ["col-7", locale === "en" ? "Do not import" : "取り込まない"]] as const) {
      const row = frame.locator(`[data-slot="column-mapping"] > li[data-column="${column}"]`)
      await row.getByTestId(`mapping-${column}`).click()
      // The open Select locks document scroll, so the option is pressed without scrolling (Issue #67;
      // docs/web/pages/verification-stability.md, section 6, rule 6). The list is clipped by the frame and scrolls inside
      // itself; revealOption scrolls only the list.
      const option = frame.getByRole("listbox").getByRole("option", { name: label, exact: true })
      await revealOption(option)
      await option.click({ scroll: "none" })
      await expect(frame.getByRole("listbox")).toHaveCount(0)
      // col-7 matches several destinations, so it shows "Do not import" before a choice as well. A choice removes the
      // row's ambiguity notice (rule 7: the check after a choice must not hold without the choice).
      await expect(row.getByTestId(`mapping-${column}`)).toHaveText(label)
      await expect(row).not.toContainText(locale === "en" ? "Multiple matches found" : "候補が複数あります")
    }
    await frame.getByTestId("import-next").click()
    await expect(frame.locator('[data-slot="import-validation-summary"]')).toBeVisible()
    await frame.getByTestId("import-next").click()
    await expect(frame.getByTestId("import-confirm")).toBeVisible()
    await frame.getByTestId("import-run").click()

    const job = frame.getByTestId("import-job")
    const state = job.locator('[data-slot="job-state"]')
    const live = frame.locator('[data-slot="job-status-live"]')
    await expect(state).toHaveText(locale === "en" ? "Queued" : "待機中")
    await expect(live).toHaveText("")
    await frame.locator("html").evaluate(() => (window as any).__fdReference.clock.advance(2_000))
    await expect(state).toHaveText(locale === "en" ? "Running" : "処理中")
    await expect(job.locator('[data-slot="progress-label"]')).toContainText(locale === "en" ? "progress" : "の進捗")
    await job.getByRole("button", { name: locale === "en" ? "Cancel import" : "取り込みをキャンセル" }).click()
    await expect(state).toHaveText(locale === "en" ? "Cancellation requested" : "キャンセルを要求しました")
    await frame.locator("html").evaluate(() => (window as any).__fdReference.clock.advance(2_000))
    await expect(state).toHaveText(locale === "en" ? "Cancelled" : "キャンセルしました")
    await expect(live).toContainText(locale === "en" ? ": Cancelled" : "をキャンセルしました")
    if (locale === "en") await expect(live).not.toContainText(/[ぁ-んァ-ン一-龯]/)
  })
}
