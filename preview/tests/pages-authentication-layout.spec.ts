import { join } from "node:path"

import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { collectPageErrors } from "./page-errors"
import { expectNoHorizontalScroll, lastCode, NAKAMURA, openAuth, submitSignIn, SUZUKI, type AuthPreview } from "./pages-authentication-helpers"

// Authentication & Onboarding のレイアウトの検品（幅 320px、低い画面の高さ、Reduced Motion）と、スクリーンショット。
// スクリーンショットは preview/screenshots/<project>/pages-authentication-*.png に保存する（Git の管理外）。撮影だけで完了とせず、目視で確かめる。
collectPageErrors(test)

const previews: { preview: AuthPreview; ready: (page: Page) => Promise<void> }[] = [
  { preview: "sign-in", ready: (p) => expect(p.getByTestId("sign-in-submit")).toBeVisible() },
  { preview: "sign-up", ready: (p) => expect(p.getByTestId("sign-up-submit")).toBeVisible() },
  { preview: "account-recovery", ready: (p) => expect(p.getByTestId("recovery-submit")).toBeVisible() },
]

test.describe("layout", { tag: "@webkit" }, () => {
  test("no horizontal scroll at 320px; the primary button is reachable on a short screen (320 × 480)", async ({ page, isMobile }) => {
    test.skip(isMobile, "幅と高さを指定して確かめる（デスクトップの project）")
    await page.setViewportSize({ width: 320, height: 480 })
    for (const { preview, ready } of previews) {
      await openAuth(page, preview)
      await ready(page)
      await expectNoHorizontalScroll(page)
      // 高さが足りない：Minimal Shell の main が上から並べてスクロールし、送信のボタンに届く（中央に寄せたまま上を切らない）
      const heading = await page.getByRole("heading", { level: 1 }).boundingBox()
      expect(heading!.y).toBeGreaterThanOrEqual(0)
      const submit = page.locator('main button[type="submit"]').first()
      await submit.scrollIntoViewIfNeeded()
      await expect(submit).toBeInViewport()
    }
    await openAuth(page, "initial-setup")
    await submitSignIn(page, NAKAMURA)
    await expect(page.getByTestId("initial-setup")).toBeVisible()
    await expectNoHorizontalScroll(page)
    await page.getByTestId("initial-setup-next").scrollIntoViewIfNeeded()
    await expect(page.getByTestId("initial-setup-next")).toBeInViewport()
  })

  test("reduced motion: the loading spinner does not rotate", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await openAuth(page, "sign-in")
    await page.evaluate(() => window.__fdReference!.control.hold("auth.sign-in"))
    await submitSignIn(page, "nobody@example.com", "x")
    const spinner = page.getByTestId("sign-in-submit").locator('[data-slot="button-spinner"] svg')
    await expect(spinner).toBeVisible()
    await expect(spinner).toHaveCSS("animation-name", "none")
  })
})

test.describe("screenshots", { tag: "@webkit" }, () => {
  // 画面の流れごとに 1 つの test にする（Sign In、Sign Up、Account Recovery、Initial Setup）。
  // 1 つの test で 4 つの流れを撮影すると、CI の WebKit で 30 秒の期限の 85–88% に達したため（docs/quality/ci-verification.md）。
  // 各流れは、分ける前も openAuth で文書を読み込み直して始めていた（模擬のバックエンドは初期の状態。保存の仕組みはない）。
  const camera = async (page: Page, isMobile: boolean, info: TestInfo) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await page.emulateMedia({ reducedMotion: "reduce" })
    const shot = async (name: string) => page.screenshot({ path: `${dir}/pages-authentication-${name}.png` })
    const widths = async (name: string) => {
      if (isMobile) return
      const initial = page.viewportSize()!
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 900 })
        await shot(`${name}-${width}`)
      }
      await page.setViewportSize(initial)
    }
    return { shot, widths }
  }

  test("capture: Sign In (initial, authentication failure, multi-factor)", async ({ page, isMobile }, info) => {
    const { shot, widths } = await camera(page, isMobile, info)
    await openAuth(page, "sign-in")
    await expect(page.getByTestId("sign-in-submit")).toBeVisible()
    await shot("sign-in")
    await widths("sign-in")
    await submitSignIn(page, "nobody@example.com", "wrong")
    await expect(page.getByTestId("sign-in-error")).toContainText("正しくありません")
    await shot("sign-in-error")
    await submitSignIn(page, SUZUKI)
    await expect(page.getByTestId("sign-in-mfa")).toBeVisible()
    await page.getByTestId("sign-in-mfa-resend").click()
    await expect(page.getByTestId("sign-in-mfa-resend-wait")).not.toHaveText("")
    await shot("sign-in-mfa")
    await widths("sign-in-mfa")
  })

  test("capture: Sign Up (input, errors on submit, email verification, invitation)", async ({ page, isMobile }, info) => {
    const { shot, widths } = await camera(page, isMobile, info)
    await openAuth(page, "sign-up")
    await expect(page.getByTestId("sign-up-submit")).toBeVisible()
    await shot("sign-up")
    await widths("sign-up")
    await page.getByTestId("sign-up-submit").click()
    await expect(page.getByTestId("sign-up-form")).toContainText("氏名を入力してください")
    await shot("sign-up-errors")
    await page.getByTestId("sign-up-name").fill("山田 太郎")
    await page.getByTestId("sign-up-email").fill("taro.yamada@example.com")
    await page.getByTestId("sign-up-password").fill("new-pass-2026")
    await page.getByTestId("sign-up-terms").click()
    await page.getByTestId("sign-up-submit").click()
    await expect(page.getByTestId("sign-up")).toHaveAttribute("data-step", "verify")
    await shot("sign-up-verify")
    await widths("sign-up-verify")
    await page.getByTestId("auth-demo-invitation").first().click()
    await expect(page.getByTestId("sign-up")).toHaveAttribute("data-invited", "yes")
    await shot("sign-up-invited")
    await page.getByTestId("auth-demo-invitation").nth(1).click()
    await expect(page.getByTestId("sign-up")).toHaveAttribute("data-step", "invitation-invalid")
    await shot("sign-up-invitation-expired")
  })

  test("capture: Account Recovery (request, verification code, new password, unknown result)", async ({ page, isMobile }, info) => {
    const { shot, widths } = await camera(page, isMobile, info)
    await openAuth(page, "account-recovery")
    await expect(page.getByTestId("recovery-submit")).toBeVisible()
    await shot("recovery")
    await page.getByTestId("recovery-email").fill("misaki.tanaka@example.com")
    await page.getByTestId("recovery-submit").click()
    await expect(page.getByTestId("recovery")).toHaveAttribute("data-step", "code")
    await shot("recovery-code")
    await widths("recovery-code")
    await page.getByTestId("recovery-code").fill((await lastCode(page, "misaki.tanaka@example.com"))!)
    await page.getByTestId("recovery-verify").click()
    await expect(page.getByTestId("recovery")).toHaveAttribute("data-step", "password")
    await page.getByTestId("recovery-password").fill("renewed-pass-2026")
    await page.evaluate(() => window.__fdReference!.control.failNext("auth.reset-password", "network-after"))
    await page.getByTestId("recovery-reset").click()
    await expect(page.getByTestId("recovery-unknown")).toBeVisible()
    await shot("recovery-unknown")
    await widths("recovery-unknown")
  })

  test("capture: Initial Setup (required and optional steps, unknown result, Checklist, re-authentication)", async ({ page, isMobile }, info) => {
    const { shot, widths } = await camera(page, isMobile, info)
    await openAuth(page, "initial-setup")
    await submitSignIn(page, NAKAMURA)
    await expect(page.getByTestId("initial-setup")).toBeVisible()
    await shot("initial-setup")
    await widths("initial-setup")
    await page.getByTestId("initial-setup-name").fill("中村デザイン事務所")
    await page.getByTestId("initial-setup-next").click()
    await expect(page.getByTestId("initial-setup")).toHaveAttribute("data-step", "region")
    await shot("initial-setup-region")
    await widths("initial-setup-region")
    await page.evaluate(() => window.__fdReference!.control.failNext("onboarding.create-workspace", "network-after"))
    await page.getByTestId("initial-setup-create").click()
    await expect(page.getByTestId("initial-setup-unknown")).toBeVisible()
    await shot("initial-setup-unknown")
    await widths("initial-setup-unknown")
    await page.getByTestId("initial-setup-confirm").click()
    await expect(page.getByTestId("getting-started-checklist")).toBeVisible()
    await shot("checklist")
    await widths("checklist")
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await expect(page.getByTestId("reauth")).toBeVisible()
    await shot("reauth")
  })
})
