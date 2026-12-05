import { expect, type FrameLocator } from "@playwright/test"

export async function createCustomerFromList(frame: FrameLocator) {
  await frame.getByTestId("data-list-create").click()
  await expect(frame.getByTestId("record-create")).toBeVisible()
  await frame.locator("#record-create-name").fill("株式会社プレビュー検品")
  await frame.locator("#record-create-region").click()
  await frame.getByRole("option", { name: "関東" }).click()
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
