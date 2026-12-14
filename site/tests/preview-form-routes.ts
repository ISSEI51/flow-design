import { expect, type FrameLocator } from "@playwright/test"

import { revealOption } from "./reveal-option"

export async function createCustomerFromList(frame: FrameLocator) {
  await frame.getByTestId("data-list-create").click()
  await expect(frame.getByTestId("record-create")).toBeVisible()
  await frame.locator("#record-create-name").fill("株式会社プレビュー検品")
  const region = frame.locator("#record-create-region")
  await region.click()
  // The open Select locks document scroll, so the option is pressed without scrolling (Issue #67, rule 6). The frame
  // (1280 × 900) is taller than the page viewport; revealOption scrolls the page, not the frame's document.
  const option = frame.getByRole("option", { name: "関東" })
  await revealOption(option)
  await option.click({ scroll: "none" })
  await expect(region).toContainText("関東")
  await frame.getByTestId("record-create-submit").click()
  await expect(frame.getByTestId("record-detail-title")).toHaveText("株式会社プレビュー検品")
}

export async function editCustomerFromDetail(frame: FrameLocator) {
  await expect(frame.getByTestId("record-detail")).toBeVisible()
  await frame.getByTestId("record-detail-edit").click()
  await frame.locator("#record-edit-note").fill("プレビューから保存済み")
  await frame.getByTestId("record-edit-submit").click()
  await expect(frame.getByTestId("record-detail-basics")).toContainText("プレビューから保存済み")
}
