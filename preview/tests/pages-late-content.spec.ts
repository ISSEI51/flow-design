import { expect, test, type Locator, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { openedOverlay } from "./helpers"
import { collectPageErrors } from "./page-errors"

// 開いた後に届く内容と、開いている間の確認と取得で、Dialog と Sheet の操作が動かないことの検品（Member Management）。
//
// 方法：模擬のバックエンドの応答を保留し、保留の前、保留の間、解放の後に、すべての操作の位置と、前の位置を押すと届く操作を比べる。
// 権限の確認の間は、対象の名前、ロール、影響が、見えず、支援技術の木にもないことも確かめる。
// 修正の前（v0.1.4）：招待の Dialog はロールが届くと 290px（1440px の幅）、255px（390px の幅）高くなり、前の「キャンセル」の位置にロールが来た。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
    __fdControls?: Element[]
  }
}

type Locale = "ja" | "en"
const LOCALES: Locale[] = ["ja", "en"]
const SIZES = [
  { width: 390, height: 844, text: "100%" },
  { width: 390, height: 844, text: "200%" },
  { width: 1440, height: 900, text: "100%" },
]
const setSize = async (page: Page, size: (typeof SIZES)[number]) => {
  await page.setViewportSize({ width: size.width, height: size.height })
  await page.evaluate((text) => (document.documentElement.style.fontSize = text), size.text)
}

async function open(page: Page, locale: Locale, { user, before }: { user?: string; before?: { hold?: string; fail?: string } } = {}) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  if (before)
    await page.addInitScript(({ hold, fail }) => {
      let value: ReferenceBackend | undefined
      Object.defineProperty(window, "__fdReference", {
        configurable: true,
        get: () => value,
        set: (next: ReferenceBackend | undefined) => {
          if (next && !value) {
            if (hold) next.control.hold(hold)
            if (fail) next.control.failAlways(fail, "unavailable")
          }
          value = next
        },
      })
    }, before)
  await page.goto(`/${locale === "en" ? "?locale=en" : ""}#/pages-member-management`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  if (user) await page.evaluate((id) => window.__fdReference!.control.signInAs(id), user)
  await expect(page.getByTestId("members-invite")).toBeVisible()
  if (!before) await expect(row(page, TAKAHASHI)).toBeVisible()
}
// 行は、画面の言語で変わらないメールアドレスで選ぶ
const TAKAHASHI = "ken.takahashi@example.com"
const TANAKA = "misaki.tanaka@example.com"
const SATO = "hanako.sato@example.com"
const row = (page: Page, email: string) => page.getByTestId("members-list").getByRole("row").filter({ hasText: email })
/** 行に示している名前 */
const nameIn = async (page: Page, email: string) => (await row(page, email).innerText()).split(email)[0].trim().split("\n")[0].replace(/[（(].*$/, "").trim()
const fromMenu = async (page: Page, email: string, item: string | number) => {
  await row(page, email).locator("button[aria-haspopup=menu]").click()
  const menu = page.getByRole("menu")
  await (typeof item === "string" ? page.getByTestId(item) : menu.getByRole("menuitem").nth(item)).click()
}

const hold = (page: Page, ...kinds: string[]) => page.evaluate((list) => list.forEach((k) => window.__fdReference!.control.hold(k)), kinds)
const heldCount = (page: Page, kind: string) => page.evaluate((k) => window.__fdReference!.control.held().filter((h) => h.kind === k).length, kind)
/** 保留していた要求を解放し、続く要求がすべて終わるまで待つ */
async function release(page: Page, ...kinds: string[]) {
  for (const kind of kinds)
    await page.evaluate(async (k) => {
      const c = window.__fdReference!.control
      c.unhold(k)
      await c.release({ kind: k })
    }, kind)
  await expect.poll(() => page.evaluate(() => { const c = window.__fdReference!.control; const held = new Set(c.held().map((h) => h.seq)); return c.requests().filter((r) => !r.settled && !r.aborted && !held.has(r.seq)).length })).toBe(0)
  await frames(page)
}
const frames = (page: Page) => page.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r)) })
/** ほかの人が、業務のデータを変えた（ロールの一覧と影響を取得し直す） */
const changeData = (page: Page) => page.evaluate(() => window.__fdReference!.control.setTarget("ws_hq", "revenue", "2026-09", 1))
/** 権限の変更の知らせ（この利用者の権限は変わらない）。最新の権限を確認し直す */
const recheckAccess = (page: Page) =>
  page.evaluate(() => {
    const c = window.__fdReference!.control
    c.setRolePermissions("rol_hq_viewer", [...c.data().roles.find((r) => r.id === "rol_hq_viewer")!.permissions])
  })

type Place = { name: string; x: number; y: number; hit: boolean }
/** 開いた時点の、すべての操作。以後は同じ要素の位置を比べる */
const watch = (popup: Locator) => popup.evaluate((d) => { window.__fdControls = [d, ...d.querySelectorAll("button,a[href],input:not([aria-hidden=true]),[role=radio]")] })
const places = (page: Page): Promise<Place[]> =>
  page.evaluate(() =>
    window.__fdControls!.map((e, i, [popup]) => {
      const b = e.getBoundingClientRect()
      const name = `${i} ${e.getAttribute("data-testid") ?? e.closest("[data-testid]")?.getAttribute("data-testid") ?? ""} ${(e.textContent ?? "").trim().slice(0, 20)}`
      const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
      const at = document.elementFromPoint(x, y)
      return i === 0
        ? { name: "popup", x: Math.round(b.height), y: Math.round(b.y), hit: e.isConnected }
        : { name, x: Math.round(x), y: Math.round(y), hit: e.isConnected && at !== null && at !== popup && popup.contains(at) && (e.contains(at) || at.contains(e) || e.closest("label,[data-slot=field-item]")?.contains(at) === true) }
    })
  )
/** 前の位置を押すと届く、ほかの操作（ない場合は空） */
const otherControls = (page: Page, before: Place[]) =>
  page.evaluate((list) => {
    const controls = window.__fdControls!
    return list.flatMap((p, i) => {
      if (i === 0 || !p.hit) return []
      const at = document.elementFromPoint(p.x, p.y)
      const control = at?.closest("button,a[href],input,[role=radio],[data-slot=field-item]")
      if (!at || !controls[0].contains(at)) return [`${p.name} → outside the popup`]
      return !control || control === controls[i] || control.contains(controls[i]) || controls[i].contains(control) ? [] : [`${p.name} → ${(control.textContent ?? "").trim().slice(0, 20)}`]
    })
  }, before)
async function expectSamePlaces(page: Page, before: Place[], label: string, { covered = false } = {}) {
  const now = await places(page)
  // 1px は、小数の位置の丸め
  const moved = before.flatMap((p, i) => (Math.abs(p.x - now[i].x) > 1 || Math.abs(p.y - now[i].y) > 1 ? [`${p.name}: ${now[i].x - p.x}, ${now[i].y - p.y}`] : []))
  expect(moved, `${label}: moved`).toEqual([])
  expect(await otherControls(page, before), `${label}: other control at an old place`).toEqual([])
  if (!covered) expect(now.filter((p, i) => before[i].hit && !p.hit).map((p) => p.name), `${label}: not reachable`).toEqual([])
}
/** 見える文と、支援技術の木に、texts がない */
async function expectNotShown(popup: Locator, texts: string[], label: string) {
  const visible = await popup.innerText()
  const tree = await popup.ariaSnapshot()
  for (const text of texts) {
    expect(visible, `${label}: visible`).not.toContain(text)
    expect(tree, `${label}: accessibility tree`).not.toContain(text)
  }
}
const label = (size: (typeof SIZES)[number], stage: string) => `${size.width}px ${size.text}, ${stage}`

test.describe("invitation", { tag: "@webkit" }, () => {
  for (const locale of LOCALES) {
    const roleNames = locale === "en" ? ["Owner", "Administrator", "Viewer"] : ["所有者", "管理者", "閲覧者"]

    test(`${locale}: the button waits for the first roles, and the Dialog opens with them`, async ({ page }) => {
      await open(page, locale, { before: { hold: "roles.list" } })
      const button = page.getByTestId("members-invite")
      const dialog = page.getByTestId("members-invite-dialog")
      await expect.poll(() => heldCount(page, "roles.list")).toBeGreaterThan(0)
      const box = await button.boundingBox()
      // ロールが届く前に押しても、操作の位置が後から変わる Dialog は開かない
      await button.click({ force: true })
      if (await dialog.count()) {
        await openedOverlay(dialog)
        await watch(dialog)
        const before = await places(page)
        await release(page, "roles.list")
        await expectSamePlaces(page, before, "roles arrive")
      }
      await expect(button).toHaveAttribute("aria-busy", "true")
      await release(page, "roles.list")
      await expect(button).not.toHaveAttribute("aria-busy", "true")
      expect(await button.boundingBox()).toEqual(box)
      for (const size of SIZES) {
        await setSize(page, size)
        await button.click()
        await openedOverlay(dialog)
        for (const name of roleNames) await expect(dialog.getByRole("radio", { name: new RegExp(`^${name}`) })).toHaveCount(1)
        await page.keyboard.press("Escape")
        await expect(dialog).toHaveCount(0)
      }
    })

    test(`${locale}: roles requested again while it is open keep every control in its place, also when they cannot be loaded`, async ({ page }) => {
      await open(page, locale)
      await page.getByTestId("members-invite").click()
      const dialog = page.getByTestId("members-invite-dialog")
      await openedOverlay(dialog)
      const viewer = dialog.getByTestId("members-invite-role-rol_hq_viewer").getByRole("radio")
      for (const size of SIZES) {
        await setSize(page, size)
        await viewer.click()
        await viewer.focus()
        await frames(page)
        await watch(dialog)
        const before = await places(page)
        await hold(page, "roles.list")
        await changeData(page)
        await expect.poll(() => heldCount(page, "roles.list")).toBeGreaterThan(0)
        await frames(page)
        await expectSamePlaces(page, before, label(size, "during the request"))
        // 前の一覧は残り、選べない
        await expect(viewer).toBeVisible()
        await expect(viewer).toHaveAttribute("aria-disabled", "true")
        await release(page, "roles.list")
        await expect(viewer).not.toHaveAttribute("aria-disabled", "true")
        await expect(viewer).toBeChecked()
        await expect(viewer).toBeFocused()
        await expectSamePlaces(page, before, label(size, "after the request"))
      }
      const before = await places(page)
      await page.evaluate(() => window.__fdReference!.control.failAlways("roles.list", "unavailable"))
      await changeData(page)
      await expect(dialog.getByRole("alert").filter({ hasText: locale === "en" ? "Could not load the roles" : "ロールの一覧を取得できませんでした" })).toBeVisible()
      await expectSamePlaces(page, before, "the roles cannot be loaded", { covered: true })
      await expectNotShown(dialog, roleNames, "the roles cannot be loaded")
      await page.evaluate(() => window.__fdReference!.control.clearFailures())
      await changeData(page)
      await expect(viewer).toBeVisible()
      await expectSamePlaces(page, before, "the roles are loaded again")
    })

    test(`${locale}: a check of access while it is open keeps every control in its place and does not show the roles`, async ({ page }) => {
      await open(page, locale)
      await page.getByTestId("members-invite").click()
      const dialog = page.getByTestId("members-invite-dialog")
      await openedOverlay(dialog)
      const viewer = dialog.getByTestId("members-invite-role-rol_hq_viewer").getByRole("radio")
      await dialog.getByTestId("members-invite-email").fill("new.person@example.com")
      for (const size of SIZES) {
        await setSize(page, size)
        await viewer.click()
        await viewer.focus()
        await frames(page)
        await watch(dialog)
        const before = await places(page)
        await hold(page, "access.get", "roles.list")
        await recheckAccess(page)
        await expect(page.getByTestId("members-access-pending")).toBeAttached()
        await frames(page)
        await expectSamePlaces(page, before, label(size, "during the check"), { covered: true })
        await expectNotShown(dialog, roleNames, label(size, "during the check"))
        expect(await dialog.evaluate((d) => d.contains(document.activeElement)), "the focus stays in the Dialog").toBe(true)
        await release(page, "access.get")
        await expect(page.getByTestId("members-access-pending")).toHaveCount(0)
        await expect.poll(() => heldCount(page, "roles.list")).toBeGreaterThan(0)
        await frames(page)
        await expectSamePlaces(page, before, label(size, "after the check, before the roles"), { covered: true })
        await release(page, "roles.list")
        await expect(viewer).toBeVisible()
        await expectSamePlaces(page, before, label(size, "after the check"))
        await expect(viewer).toBeChecked()
        await expect(viewer).toBeFocused()
      }
      await expect(dialog.getByTestId("members-invite-email")).toHaveValue("new.person@example.com")
    })

    test(`${locale}: roles that cannot be loaded do not hold the Dialog back, and the Dialog shows the error`, async ({ page }) => {
      await open(page, locale, { before: { fail: "roles.list" } })
      await page.getByTestId("members-invite").click()
      const dialog = page.getByTestId("members-invite-dialog")
      await expect(dialog.getByRole("alert").filter({ hasText: locale === "en" ? "Could not load the roles" : "ロールの一覧を取得できませんでした" })).toBeVisible()
      await expect(dialog).not.toContainText(locale === "en" ? "loading role" : "ロールを読み込んでいます")
      await expect(dialog.getByTestId("members-invite-submit")).toHaveAttribute("aria-disabled", "true")
      await page.evaluate(() => window.__fdReference!.control.clearFailures())
      await changeData(page)
      await expect(dialog.getByTestId("members-invite-role-rol_hq_viewer")).toBeVisible()
      await expect(dialog.getByRole("alert").filter({ hasText: /Could not load|取得できませんでした/ })).toHaveCount(0)
    })

    test(`${locale}: when the permission to view roles is removed while it is open, the error replaces the roles in the same place`, async ({ page }) => {
      await open(page, locale, { user: "usr_suzuki" })
      await page.getByTestId("members-invite").click()
      const dialog = page.getByTestId("members-invite-dialog")
      await openedOverlay(dialog)
      await watch(dialog)
      const before = await places(page)
      await page.evaluate(() => {
        const c = window.__fdReference!.control
        c.setRolePermissions("rol_hq_admin", c.data().roles.find((r) => r.id === "rol_hq_admin")!.permissions.filter((p) => p !== "roles.view"))
      })
      await expect(dialog.getByRole("alert").filter({ hasText: locale === "en" ? "Could not load the roles" : "ロールの一覧を取得できませんでした" })).toBeVisible()
      await expectSamePlaces(page, before, "no permission to view roles", { covered: true })
      await expectNotShown(dialog, roleNames, "no permission to view roles")
    })
  }
})

test.describe("member details", { tag: "@webkit" }, () => {
  for (const locale of LOCALES)
    test(`${locale}: the reason of the last owner does not move the actions and can be read completely`, async ({ page }) => {
      await open(page, locale, { user: "usr_suzuki" })
      const sheet = page.getByTestId("members-sheet")
      const remove = sheet.getByTestId("members-sheet-remove")
      const reason = sheet.getByTestId("members-sheet-reason")
      for (const size of SIZES) {
        await setSize(page, size)
        await hold(page, "members.impact")
        await fromMenu(page, SATO, 0)
        await openedOverlay(sheet)
        await expect.poll(() => heldCount(page, "members.impact")).toBeGreaterThan(0)
        await expect(remove).toBeVisible()
        await frames(page)
        await watch(sheet)
        const before = await places(page)
        await release(page, "members.impact")
        await expect(reason).toHaveCount(1)
        await expect(remove).toHaveAttribute("aria-disabled", "true")
        await expectSamePlaces(page, before, label(size, "the impact arrives"))
        await expect(remove).toHaveAccessibleDescription((await reason.textContent())!.trim())
        // 理由の文が、左右とも Sheet の中にある
        await reason.scrollIntoViewIfNeeded()
        await expect(reason).toBeInViewport()
        // 200% の文字では、内容の領域をスクロールして、最後の行まで読める
        const end = await reason.evaluate((e) => {
          const body = e.closest("[data-slot=sheet-body]")!
          body.scrollTop = body.scrollHeight
          return body.getBoundingClientRect().bottom - e.getBoundingClientRect().bottom
        })
        expect(end, label(size, "end of the reason")).toBeGreaterThanOrEqual(0)
        const outside = await reason.evaluate((e) => { const range = document.createRange(); range.selectNodeContents(e); return [...range.getClientRects()].filter((r) => r.left < 0 || r.right > document.documentElement.clientWidth).length })
        expect(outside, label(size, "text outside the screen")).toBe(0)
        await page.keyboard.press("Escape")
        await expect(sheet).toHaveCount(0)
      }
    })
})

test.describe("dialogs during a check of access", { tag: "@webkit" }, () => {
  for (const locale of LOCALES) {
    const cases: { name: string; open: (page: Page) => Promise<Locator>; user?: string; later: string[]; people: string[]; hidden: string[]; shown: (popup: Locator) => Locator; focus?: (popup: Locator) => Locator }[] = [
      {
        name: "change of role",
        open: async (page) => (await fromMenu(page, TAKAHASHI, "members-menu-role"), page.getByTestId("members-role-dialog")),
        later: ["roles.list"],
        people: [TAKAHASHI], hidden: [...(locale === "en" ? ["Owner", "Viewer"] : ["所有者", "閲覧者"])],
        shown: (popup) => popup.getByTestId("members-role-option-rol_hq_viewer"),
        focus: (popup) => popup.getByRole("radio", { checked: true }),
      },
      {
        name: "change of role of the last owner",
        user: "usr_suzuki",
        open: async (page) => {
          await fromMenu(page, SATO, "members-menu-role")
          await expect(page.getByTestId("members-role-last-owner")).toBeVisible()
          return page.getByTestId("members-role-dialog")
        },
        later: ["roles.list", "members.impact"],
        people: [SATO], hidden: [...(locale === "en" ? ["Viewer"] : ["閲覧者", "最後の所有者"])],
        shown: (popup) => popup.getByTestId("members-role-last-owner"),
      },
      {
        name: "removal",
        open: async (page) => {
          await fromMenu(page, TAKAHASHI, "members-menu-remove")
          await expect(page.getByTestId("members-confirm")).toContainText("149")
          return page.getByTestId("members-confirm")
        },
        later: ["members.impact"],
        people: [TAKAHASHI], hidden: ["149"],
        shown: (popup) => popup.getByText(/149/),
      },
      {
        name: "bulk change of roles",
        open: async (page) => {
          await row(page, TAKAHASHI).getByRole("checkbox").click()
          await row(page, TANAKA).getByRole("checkbox").click()
          await page.getByTestId("members-bulk-role").first().click()
          await page.locator("[data-testid^=members-bulk-role-rol_hq_lead]").click()
          return page.getByTestId("members-bulk-confirm")
        },
        later: ["roles.list", "members.list"],
        people: [], hidden: ["高橋 健", "田中 美咲"],
        shown: (popup) => popup.getByTestId("members-bulk-targets"),
      },
    ]
    for (const c of cases)
      test(`${locale}: ${c.name}: the content keeps its place and is not shown`, async ({ page }) => {
        await open(page, locale, { user: c.user })
        const people = await Promise.all(c.people.map((email) => nameIn(page, email)))
        for (const name of people) expect(name).not.toBe("")
        const popup = await c.open(page)
        for (const text of [...people, ...c.hidden]) await expect(popup).toContainText(text)
        await openedOverlay(popup)
        for (const size of SIZES) {
          await setSize(page, size)
          await c.focus?.(popup).focus()
          await frames(page)
          await watch(popup)
          const before = await places(page)
          await hold(page, "access.get", ...c.later)
          await recheckAccess(page)
          await expect(page.getByTestId("members-access-pending")).toBeAttached()
          await frames(page)
          await expectSamePlaces(page, before, label(size, "during the check"), { covered: true })
          await expectNotShown(popup, [...people, ...c.hidden], label(size, "during the check"))
          await expect(popup.getByText(locale === "en" ? "Checking current permissions" : "最新の権限を確認しています", { exact: true }).first()).toBeVisible()
          expect(await popup.evaluate((d) => d.contains(document.activeElement)), "the focus stays in the Dialog").toBe(true)
          await release(page, "access.get")
          await expect(page.getByTestId("members-access-pending")).toHaveCount(0)
          for (const kind of c.later) await expect.poll(() => heldCount(page, kind)).toBeGreaterThan(0)
          await frames(page)
          await expectSamePlaces(page, before, label(size, "after the check, before the other answers"), { covered: true })
          await release(page, ...c.later)
          await expect(c.shown(popup)).toBeVisible()
          await expectSamePlaces(page, before, label(size, "after the check"))
          if (c.focus) await expect(c.focus(popup)).toBeFocused()
        }
      })
  }
})
