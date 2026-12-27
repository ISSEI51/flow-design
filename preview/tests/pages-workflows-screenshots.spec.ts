import { join } from "node:path"

import { expect, test, type Page, type TestInfo } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { clickAccepted, expectMappingChosen, revealOption } from "./helpers"
import { collectPageErrors } from "./page-errors"

// Workflows の Pages のスクリーンショット。保存した画像は、目視で確かめる（preview/screenshots/<project>/。Git の管理外）。
// 範囲：Desktop 1280（既定）と 1440、幅 320px、Pixel 7、WebKit（デスクトップと iPhone 15）。
// 状態：契約の登録（契約の内容、上限を超えた席数、確認、結果が不明、権限なし、顧客の選択）、
//       取り込み（ファイル、対応付け、検証、確認、処理中、成功、一部失敗、結果が不明、開始の結果が不明、通知から開いた結果）。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const widths = (isMobile: boolean) => (isMobile ? [null] : [null, 1440, 320])

function shooter(page: Page, info: TestInfo) {
  const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
  return async (name: string, { full = true }: { full?: boolean } = {}) => {
    await page.screenshot({ path: `${dir}/pages-workflows-${name}.png`, fullPage: full })
  }
}

/** 幅を変えて撮る（モバイルの project は、その端末の幅だけ） */
async function atWidths(page: Page, isMobile: boolean, shot: (name: string) => Promise<void>, name: string, ready: () => Promise<void>) {
  const initial = page.viewportSize()!
  for (const width of widths(isMobile)) {
    if (width) await page.setViewportSize({ width, height: 900 })
    await ready()
    await shot(width ? `${name}-${width}` : name)
  }
  await page.setViewportSize(initial)
}

test.describe("screenshots", { tag: "@webkit" }, () => {
  test.use({ timezoneId: "Asia/Tokyo" })

  test("multi-step registration", async ({ page, isMobile }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    const shot = shooter(page, info)
    // 顧客を選ぶ（顧客を示さずに開いた）。入力を始める前に、顧客を示した移動先へ移る
    await page.goto("/#/pages-contract-registration?route=workflow.contract-registration")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("registration-heading")).toHaveText("顧客")
    await page.getByTestId("registration-customer").click()
    await page.getByRole("combobox", { name: "顧客を検索" }).fill("印刷")
    await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible()
    await shot("registration-customer-search", { full: false })
    await page.keyboard.press("Escape")
    await page.goto("/#/pages-contract-registration?route=workflow.contract-registration&customerId=cus_0002")
    await expect(page.getByTestId("registration-heading")).toHaveText("契約の内容")
    await atWidths(page, isMobile, shot, "registration-terms", async () => expect(page.getByTestId("registration-customer-name")).toBeVisible())
    await page.getByTestId("registration-planId-light").click()
    await page.getByTestId("registration-extraSeats").fill("8")
    await page.getByTestId("registration-termId-annual").click()
    await expect(page.getByTestId("registration-extraSeats-error")).toBeVisible()
    await atWidths(page, isMobile, shot, "registration-seats-error", async () => expect(page.getByTestId("registration-extraSeats-error")).toBeVisible())
    await page.getByTestId("registration-planId-standard").click()
    await page.getByTestId("registration-next").click()
    await expect(page.getByTestId("registration-review")).toBeVisible()
    await atWidths(page, isMobile, shot, "registration-review", async () => expect(page.getByTestId("registration-review")).toBeVisible())
    await page.evaluate(() => window.__fdReference!.control.failNext("contracts.create", "network-after"))
    await page.getByTestId("registration-submit").click()
    await expect(page.getByTestId("registration-unknown")).toBeVisible()
    await atWidths(page, isMobile, shot, "registration-unknown", async () => expect(page.getByTestId("registration-unknown")).toBeVisible())
    // 権限を失った（入力は隠す）
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_sato", "rol_hq_viewer"))
    await expect(page.getByTestId("registration-forbidden")).toBeVisible()
    await shot("registration-forbidden")
  })

  test("import", async ({ page, isMobile }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.clock.setFixedTime(new Date("2026-11-25T10:00:00+09:00"))
    const shot = shooter(page, info)
    const advance = (steps = 1) => page.evaluate((ms) => window.__fdReference!.clock.advance(ms), steps * 2000)
    await page.goto("/#/pages-import?route=workflow.import")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    await page.getByTestId("import-sample").click()
    await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
    await atWidths(page, isMobile, shot, "import-file", async () => expect(page.getByTestId("import-file")).toBeVisible())
    await page.getByTestId("import-next").click()
    await atWidths(page, isMobile, shot, "import-mapping", async () => expect(page.locator('[data-slot="column-mapping"]')).toBeVisible())
    for (const [col, label] of [["col-6", "メモ"], ["col-7", "取り込まない"]] as const) {
      await page.getByTestId(`mapping-${col}`).click()
      // 登録先の一覧は、狭い画面では枠の中で scroll する。押す候補を、文書を動かさずに枠の中に表示する（helpers.ts の revealOption）
      const option = page.getByRole("listbox").getByRole("option", { name: label, exact: true })
      await revealOption(option)
      await option.click({ scroll: "none" })
      await expect(page.getByRole("listbox")).toHaveCount(0)
      await expectMappingChosen(page, col, label)
    }
    await page.getByTestId("import-next").click()
    await expect(page.locator('[data-slot="import-validation-summary"]')).toBeVisible()
    await atWidths(page, isMobile, shot, "import-validation", async () => expect(page.locator('[data-slot="import-issue-table"]')).toBeVisible())
    await page.getByTestId("import-next").click()
    await atWidths(page, isMobile, shot, "import-confirm", async () => expect(page.getByTestId("import-confirm")).toBeVisible())
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await advance()
    await expect(page.getByTestId("import-job").getByRole("progressbar")).toBeVisible()
    await atWidths(page, isMobile, shot, "import-running", async () => expect(page.getByTestId("import-job")).toBeVisible())
    await advance()
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "partial")
    await atWidths(page, isMobile, shot, "import-partial", async () => expect(page.getByTestId("import-failed")).toBeVisible())
    await clickAccepted(page.locator('[data-slot="import-result"]').getByRole("button", { name: /再処理/ }))
    await advance()
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "success")
    await shot("import-retried")

    // 結果が不明の行と、開始の結果が不明
    await page.goto("/#/pages-import?route=workflow.import")
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    await page.locator('input[type="file"]').setInputFiles({ name: "two.csv", mimeType: "text/csv", buffer: Buffer.from("会社名\n株式会社ゆうぐれ\n株式会社あさやけ\n") })
    await page.getByTestId("import-next").click()
    await page.getByTestId("import-next").click()
    await expect(page.locator('[data-slot="import-validation-summary"]')).toBeVisible()
    await page.getByTestId("import-next").click()
    await page.evaluate(() => window.__fdReference!.control.failNext("imports.start", "network-after"))
    await clickAccepted(page.getByTestId("import-run"))
    await expect(page.getByTestId("import-start-unknown")).toBeVisible()
    await atWidths(page, isMobile, shot, "import-start-unknown", async () => expect(page.getByTestId("import-start-unknown")).toBeVisible())
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "unknown"))
    await page.getByTestId("import-check-start").click()
    await advance()
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "unknown")
    await clickAccepted(page.locator('[data-slot="import-result"]').getByRole("button", { name: "状態を確認" }))
    await expect(page.getByTestId("import-status-result")).toBeVisible()
    await atWidths(page, isMobile, shot, "import-unknown", async () => expect(page.getByTestId("import-status-result")).toBeVisible())

    // 通知から開いた結果（種付きの一部失敗の取り込み）
    await page.goto("/#/pages-import?route=workflow.import&jobId=job_0001")
    await expect(page.getByTestId("import-standalone")).toBeVisible()
    await expect(page.locator('[data-slot="import-result"]')).toBeVisible()
    await atWidths(page, isMobile, shot, "import-standalone", async () => expect(page.getByTestId("import-failed")).toBeVisible())
  })
})
