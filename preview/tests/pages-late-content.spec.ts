import { expect, test, type Locator, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { acceptsPointer, openedOverlay } from "./helpers"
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
    __fdFirst?: { text: string; height: number } | null
  }
}

type Locale = "ja" | "en"
const LOCALES: Locale[] = ["ja", "en"]
/** ロールを閲覧する権限がない人に示す文 */
const NO_PERMISSION = { ja: "ロールを表示する権限がありません。必要な場合は、組織の管理者に依頼してください。", en: "You do not have permission to view roles. If you need it, ask your organization's administrator." }
const SIZES = [
  { width: 390, height: 844, text: "100%" },
  { width: 390, height: 844, text: "200%" },
  { width: 1440, height: 900, text: "100%" },
]
const setSize = async (page: Page, size: (typeof SIZES)[number]) => {
  await page.setViewportSize({ width: size.width, height: size.height })
  await page.evaluate((text) => (document.documentElement.style.fontSize = text), size.text)
  // 幅で配置が変わる部分（一覧の行など）を描画し直すまで待つ
  await frames(page)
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
const ITO = "daisuke.ito@example.com"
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

/** kind のほかの要求がすべて終わるまで待つ */
const settledExcept = async (page: Page, kind: string) => {
  await expect.poll(() => page.evaluate((k) => window.__fdReference!.control.requests().filter((r) => !r.settled && !r.aborted && r.kind !== k).length, kind)).toBe(0)
  await frames(page)
}

/** x と y は、位置の比較のための丸めた値。point は、hit を調べた点そのもの（丸めると、画面の端の要素では、点が画面の外に出る場合がある） */
type Place = { name: string; x: number; y: number; point: [number, number]; hit: boolean }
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
        ? { name: "popup", x: Math.round(b.height), y: Math.round(b.y), point: [x, y], hit: e.isConnected }
        : { name, x: Math.round(x), y: Math.round(y), point: [x, y], hit: e.isConnected && at !== null && at !== popup && popup.contains(at) && (e.contains(at) || at.contains(e) || e.closest("label,[data-slot=field-item]")?.contains(at) === true) }
    })
  )
/** 前の位置を押すと届く、ほかの操作（ない場合は空） */
const otherControls = (page: Page, before: Place[]) =>
  page.evaluate((list) => {
    const controls = window.__fdControls!
    return list.flatMap((p, i) => {
      if (i === 0 || !p.hit) return []
      const at = document.elementFromPoint(p.point[0], p.point[1])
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

    test(`${locale}: when the permission to view roles is removed while it is open, the reason replaces the roles in the same place`, async ({ page }) => {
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
      await expect(dialog.getByText(NO_PERMISSION[locale]).first()).toBeVisible()
      // 失敗ではないため、エラーとして示さない
      await expect(dialog.getByRole("alert")).toHaveCount(0)
      await expectSamePlaces(page, before, "no permission to view roles", { covered: true })
      // 「管理者」は、理由の文にも含まれる
      await expectNotShown(dialog, roleNames.filter((name) => !NO_PERMISSION[locale].includes(name)), "no permission to view roles")
      await expect(dialog.getByRole("radio")).toHaveCount(0)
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
          await expectNotShown(popup, c.hidden, label(size, "after the check, before the other answers"))
          await release(page, ...c.later)
          await expect(c.shown(popup)).toBeVisible()
          await expectSamePlaces(page, before, label(size, "after the check"))
          if (c.focus) await expect(c.focus(popup)).toBeFocused()
        }
      })
  }
})

// 変更する内容を読めない間は、実行もできない。隠した状態は、内容か、読める理由か、エラーで必ず終わる
const requested = (page: Page, kind: string) => page.evaluate((k) => window.__fdReference!.control.requests(k).length, kind)
/** 権限の変更。role の人から、権限を外す（最新の権限を確認し直す） */
const removePermission = (page: Page, permission: string) =>
  page.evaluate((id) => {
    const c = window.__fdReference!.control
    c.setRolePermissions("rol_hq_admin", c.data().roles.find((r) => r.id === "rol_hq_admin")!.permissions.filter((p) => p !== id))
  }, permission)
const failAlways = (page: Page, kind: string) => page.evaluate((k) => window.__fdReference!.control.failAlways(k, "unavailable"), kind)
const checkEnded = (page: Page) => expect(page.getByTestId("members-access-pending")).toHaveCount(0)
/** 止まっている。押しても、要求を送らない */
async function expectStopped(page: Page, action: Locator, kind: string, label: string) {
  await expect(action, label).toHaveAttribute("aria-disabled", "true")
  // 確認の Dialog が開いてから 0.5 秒の間は、押下がボタンに届かない。届かない押下では、止まることを確かめられない
  await acceptsPointer(action)
  await action.click({ force: true })
  await frames(page)
  expect(await requested(page, kind), `${label}: requests`).toBe(0)
}

test.describe("an action is available only while its effect can be read", { tag: "@webkit" }, () => {
  for (const locale of LOCALES) {
    const text = (ja: string, en: string) => (locale === "en" ? en : ja)
    const checkFailed = text("最新の権限を確認できませんでした", "Could not check latest permissions")
    const rolesFailed = text("ロールの一覧を取得できませんでした", "Could not load the roles")
    const noPermission = NO_PERMISSION[locale]

    test.describe(`${locale}: bulk change of roles`, () => {
      const openBulk = async (page: Page) => {
        await open(page, locale, { user: "usr_suzuki" })
        // この Dialog は、名前を登録のまま示す
        const names = ["高橋 健", "田中 美咲"]
        await row(page, TAKAHASHI).getByRole("checkbox").click()
        await row(page, TANAKA).getByRole("checkbox").click()
        await page.getByTestId("members-bulk-role").first().click()
        await page.locator("[data-testid^=members-bulk-role-rol_hq_lead]").click()
        const popup = page.getByTestId("members-bulk-confirm")
        for (const name of names) await expect(popup).toContainText(name)
        await openedOverlay(popup)
        const action = popup.locator("[data-slot=alert-dialog-footer] button").last()
        await expect(action).not.toHaveAttribute("aria-disabled", "true")
        await watch(popup)
        return { popup, action, names, before: await places(page) }
      }
      const KIND = "members.bulk-change-role"

      test("while the roles are loading after a check", async ({ page }) => {
        const { popup, action, names, before } = await openBulk(page)
        await hold(page, "roles.list")
        await recheckAccess(page)
        await expect.poll(() => heldCount(page, "roles.list")).toBeGreaterThan(0)
        await checkEnded(page)
        await expectStopped(page, action, KIND, "roles are loading")
        // 押した人には、止めた理由を示す
        await expect(page.locator("[data-slot=blocked-press-reason]")).toBeVisible()
        await release(page, "roles.list")
        for (const name of names) await expect(popup.getByTestId("members-bulk-targets")).toContainText(name)
        await expect(action).not.toHaveAttribute("aria-disabled", "true")
        await expectSamePlaces(page, before, "the roles arrive")
      })
      for (const [name, act, reason, isError] of [
        ["when the check ends without the permission to view roles", (page: Page) => removePermission(page, "roles.view"), noPermission, false],
        ["when the roles cannot be loaded after a check", async (page: Page) => (await failAlways(page, "roles.list"), recheckAccess(page)), rolesFailed, true],
      ] as const)
        test(name, async ({ page }) => {
          const { popup, action, before } = await openBulk(page)
          await act(page)
          await expect(popup.locator("p").filter({ hasText: reason }).first()).toBeVisible()
          await expect(popup.getByRole("alert")).toHaveCount(isError ? 1 : 0)
          await checkEnded(page)
          // WebKit は、scroll したページが短くなった直後に、固定した要素の位置を、前の scroll の位置で計算することがある。描画の後に測る
          await frames(page)
          await expectSamePlaces(page, before, name, { covered: true })
          await expectStopped(page, action, KIND, name)
          await expect(action).toHaveAccessibleDescription(reason)
        })
      test("when the check fails", async ({ page }) => {
        const { popup, action, before } = await openBulk(page)
        await failAlways(page, "access.get")
        await recheckAccess(page)
        await expect(popup.getByRole("alert").filter({ hasText: checkFailed })).toBeVisible()
        // 確認中の文を残さない
        await expect(popup).not.toContainText(text("最新の権限を確認しています", "Checking current permissions"))
        // WebKit は、scroll したページが短くなった直後に、固定した要素の位置を、前の scroll の位置で計算することがある。描画の後に測る
        await frames(page)
        await expectSamePlaces(page, before, "the check fails", { covered: true })
        await expectStopped(page, action, KIND, "the check fails")
      })
      test("when the check ends without the permission to manage members", async ({ page }) => {
        const { popup, action, names } = await openBulk(page)
        await removePermission(page, "members.manage")
        for (const name of names) await expect(popup.getByTestId("members-bulk-targets")).toContainText(name)
        await expect(popup.locator("[data-slot=confirm-action-blocked]")).toBeVisible()
        await expectStopped(page, action, KIND, "no permission to manage members")
      })
    })

    test.describe(`${locale}: removal`, () => {
      const openRemoval = async (page: Page) => {
        await open(page, locale, { user: "usr_suzuki" })
        await fromMenu(page, TAKAHASHI, "members-menu-remove")
        const popup = page.getByTestId("members-confirm")
        await expect(popup).toContainText("149")
        await openedOverlay(popup)
        const action = popup.locator("[data-slot=alert-dialog-footer] button").last()
        await watch(popup)
        return { popup, action, before: await places(page) }
      }
      const sentence = text("アカウントは削除されません", "account")
      const KIND = "members.remove"

      test("while the effect is loading after a check", async ({ page }) => {
        const { popup, action, before } = await openRemoval(page)
        await hold(page, "members.impact")
        await recheckAccess(page)
        await expect.poll(() => heldCount(page, "members.impact")).toBeGreaterThan(0)
        await checkEnded(page)
        // 件数のない文を、同じ場所に示す
        await expect(popup.getByText(new RegExp(sentence, "i")).last()).toBeVisible()
        await expectNotShown(popup, ["149"], "the effect is loading")
        // WebKit は、scroll したページが短くなった直後に、固定した要素の位置を、前の scroll の位置で計算することがある。描画の後に測る
        await frames(page)
        await expectSamePlaces(page, before, "the effect is loading")
        await expectStopped(page, action, KIND, "the effect is loading")
        await release(page, "members.impact")
        await expect(popup.getByText(/149/)).toBeVisible()
        await expect(action).not.toHaveAttribute("aria-disabled", "true")
        await expectSamePlaces(page, before, "the effect arrives")
      })
      test("when the check ends without the permission to manage members", async ({ page }) => {
        const { popup, action } = await openRemoval(page)
        await removePermission(page, "members.manage")
        await expect(popup.locator("[data-slot=confirm-action-blocked]")).toBeVisible()
        await expect(popup.getByText(new RegExp(sentence, "i"))).toBeVisible()
        await expect(popup).not.toContainText("149")
        await expectStopped(page, action, KIND, "no permission to manage members")
      })
      test("when the check fails", async ({ page }) => {
        const { popup, action, before } = await openRemoval(page)
        await failAlways(page, "access.get")
        await recheckAccess(page)
        await expect(popup.getByRole("alert").filter({ hasText: checkFailed })).toBeVisible()
        // WebKit は、scroll したページが短くなった直後に、固定した要素の位置を、前の scroll の位置で計算することがある。描画の後に測る
        await frames(page)
        await expectSamePlaces(page, before, "the check fails", { covered: true })
        await expectNotShown(popup, ["149"], "the check fails")
        await expectStopped(page, action, KIND, "the check fails")
      })
    })

    test(`${locale}: change of role: the error of a check that fails replaces the content`, async ({ page }) => {
      await open(page, locale, { user: "usr_suzuki" })
      await fromMenu(page, TAKAHASHI, "members-menu-role")
      const popup = page.getByTestId("members-role-dialog")
      await popup.getByTestId("members-role-option-rol_hq_viewer").getByRole("radio").click()
      await failAlways(page, "access.get")
      await recheckAccess(page)
      await expect(popup.getByRole("alert").filter({ hasText: checkFailed })).toBeVisible()
      await expectStopped(page, popup.getByTestId("members-role-submit"), "members.change-role", "the check fails")
    })
  }
})

// 「変更後の内容を確かめました」は、変更後の内容を読める間だけ押せる。隠している間の押下を、確かめたことにしない
test.describe("the changed details of a confirmation can be reviewed only while they can be read", { tag: "@webkit" }, () => {
  const KIND = "members.bulk-change-role"
  /** 鈴木（管理者）で、高橋と田中のロールを営業リーダーに変える確認を開く。people は、ほかに選ぶ人 */
  const openBulk = async (page: Page, locale: Locale, ...people: string[]) => {
    await open(page, locale, { user: "usr_suzuki" })
    for (const email of [TAKAHASHI, TANAKA, ...people]) await row(page, email).getByRole("checkbox").click()
    await page.getByTestId("members-bulk-role").first().click()
    await page.locator("[data-testid^=members-bulk-role-rol_hq_viewer]").click()
    const popup = page.getByTestId("members-bulk-confirm")
    await openedOverlay(popup)
    return {
      popup,
      targets: popup.getByTestId("members-bulk-targets"),
      review: popup.getByRole("button", { name: locale === "en" ? "I reviewed the updated details" : "変更後の内容を確かめました", exact: true }),
      action: popup.locator("[data-slot=alert-dialog-action]"),
    }
  }
  const setRole = (page: Page, userId: string, roleId: string) =>
    page.evaluate(([user, role]) => window.__fdReference!.control.setMemberRole("ws_hq", user as "usr_tanaka", role as "rol_hq_owner"), [userId, roleId])
  const checking = { ja: "最新の権限を確認しています", en: "Checking current permissions" }
  const sent = (page: Page) => page.evaluate((k) => window.__fdReference!.control.requests(k).length, KIND)
  const roleOf = (page: Page, userId: string) =>
    page.evaluate((id) => window.__fdReference!.control.data().members.find((m) => m.userId === id && m.workspaceId === "ws_hq")!.roleId, userId)
  /** 田中が所有者になり、選択から外れる。権限の確認を保留し、新しい一覧だけを届ける：知らせは現れ、変更後の内容はまだ隠れている */
  const changeWhileHidden = async (page: Page, { review, targets }: Awaited<ReturnType<typeof openBulk>>) => {
    await hold(page, "access.get")
    await setRole(page, "usr_tanaka", "rol_hq_owner")
    await expect(review).toBeVisible()
    await settledExcept(page, "access.get")
    await expect(targets).toBeHidden()
    await acceptsPointer(review)
  }
  /** 位置と大きさ。WebKit の小数の丸めの違いを除く */
  const boxOf = async (target: Locator) => {
    const { x, y, width, height } = (await target.boundingBox())!
    const [left, top, w, h] = [x, y, width, height].map((v) => Math.round(v * 100) / 100)
    return { x: left, y: top, width: w, height: h }
  }

  for (const locale of LOCALES)
    test(`${locale}: a press while they are hidden is not a review, and says why`, async ({ page }) => {
      const parts = await openBulk(page, locale)
      const { popup, targets, review, action } = parts
      await changeWhileHidden(page, parts)
      const reason = page.locator("[data-slot=blocked-press-reason]")
      await expect(review).toHaveAttribute("aria-disabled", "true")
      await expect(review).toHaveAccessibleDescription(checking[locale])
      const [popupBox, reviewBox] = [await boxOf(popup), await boxOf(review)]
      await review.click({ force: true })
      await expect(reason).toHaveText(checking[locale])
      await expect(review).toHaveAttribute("aria-pressed", "false")
      expect([await boxOf(popup), await boxOf(review)]).toEqual([popupBox, reviewBox])
      await release(page, "access.get")
      // 内容が現れたら、確かめるまで実行できない
      await expect(targets).toBeVisible()
      await expect(reason).toHaveCount(0)
      await expect(review).not.toHaveAttribute("aria-disabled", "true")
      await expect(review).toHaveAttribute("aria-pressed", "false")
      await expect(review).toHaveAccessibleDescription("")
      await expect(action).toBeDisabled()
      const after = await boxOf(review)
      expect([after.width, after.height]).toEqual([reviewBox.width, reviewBox.height])
      await acceptsPointer(review)
      await review.click()
      await expect(review).toHaveAttribute("aria-pressed", "true")
      await expect(action).toBeEnabled()
      await acceptsPointer(action)
      await action.click()
      await expect.poll(() => sent(page)).toBe(1)
      await expect.poll(() => roleOf(page, "usr_takahashi")).toBe("rol_hq_viewer")
      expect(await roleOf(page, "usr_tanaka")).toBe("rol_hq_owner")
    })

  test("a press that begins while they are hidden is not a review, also when it ends after they appear", async ({ page }) => {
    const parts = await openBulk(page, "ja")
    const { targets, review, action } = parts
    await changeWhileHidden(page, parts)
    await review.focus()
    await page.keyboard.down("Space")
    await release(page, "access.get")
    await expect(targets).toBeVisible()
    await page.keyboard.up("Space")
    await frames(page)
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await expect(action).toBeDisabled()
  })

  test("the keyboard: the focus stays on the button while it waits, Enter says why, and Enter reviews them when they are shown", async ({ page }) => {
    const parts = await openBulk(page, "ja")
    const { popup, targets, review, action } = parts
    // 内容が見えている間に知らせを出し、ボタンにフォーカスを置いてから、隠す
    await setRole(page, "usr_tanaka", "rol_hq_owner")
    await expect(review).toBeVisible()
    await expect(targets).toBeVisible()
    await expect(review).not.toHaveAttribute("aria-disabled", "true")
    await review.focus()
    const box = await boxOf(review)
    await hold(page, "access.get")
    await recheckAccess(page)
    await expect(targets).toBeHidden()
    await expect(review).toHaveAttribute("aria-disabled", "true")
    await expect(review).toBeFocused()
    expect(await boxOf(review)).toEqual(box)
    await page.keyboard.press("Enter")
    await expect(popup.getByRole("status").filter({ hasText: checking.ja })).toHaveCount(1)
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await expect(review).toBeFocused()
    await release(page, "access.get")
    await expect(targets).toBeVisible()
    await expect(review).toBeFocused()
    await expect(action).toBeDisabled()
    await page.keyboard.press("Enter")
    await expect(review).toHaveAttribute("aria-pressed", "true")
    await expect(action).toBeEnabled()
  })

  test("a review made before they were hidden counts when the same details come back, and not when the targets differ", async ({ page }) => {
    const parts = await openBulk(page, "ja", ITO)
    const { targets, review, action } = parts
    await setRole(page, "usr_tanaka", "rol_hq_owner")
    await expect(review).toBeVisible()
    await expect(targets).toBeVisible()
    await acceptsPointer(review)
    await review.click()
    await expect(action).toBeEnabled()
    // 同じ内容
    await hold(page, "access.get")
    await recheckAccess(page)
    await expect(targets).toBeHidden()
    await expect(action).toBeDisabled()
    await expect(review).toHaveAttribute("aria-pressed", "true")
    await release(page, "access.get")
    await expect(targets).toBeVisible()
    await expect(review).toHaveAttribute("aria-pressed", "true")
    await expect(action).toBeEnabled()
    // 対象が変わった（伊藤も所有者になった）
    await hold(page, "access.get")
    await setRole(page, "usr_ito", "rol_hq_owner")
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await expect(targets).toBeHidden()
    await expect(review).toHaveAttribute("aria-disabled", "true")
    await release(page, "access.get")
    await expect(targets).toBeVisible()
    await expect(targets).not.toContainText("伊藤 大輔")
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await expect(action).toBeDisabled()
  })

  test("the check fails: the button keeps waiting with the reason, and works after a check that succeeds", async ({ page }) => {
    const parts = await openBulk(page, "ja")
    const { targets, review, action } = parts
    await changeWhileHidden(page, parts)
    await failAlways(page, "access.get")
    await release(page, "access.get")
    // 保留していた確認は成功している。次の確認が失敗する
    await expect(targets).toBeVisible()
    await recheckAccess(page)
    await expect(targets).toBeHidden()
    await expect(review).toHaveAccessibleDescription(/^最新の権限を確認できませんでした/)
    await acceptsPointer(review)
    await review.click({ force: true })
    await expect(page.locator("[data-slot=blocked-press-reason]")).toContainText("最新の権限を確認できませんでした")
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await page.evaluate(() => window.__fdReference!.control.clearFailures())
    await recheckAccess(page)
    await expect(targets).toBeVisible()
    await expect(action).toBeDisabled()
    await acceptsPointer(review)
    await review.click()
    await expect(review).toHaveAttribute("aria-pressed", "true")
    await expect(action).toBeEnabled()
  })

  test("a permission that is lost: the button waits with the visible reason, and the review is asked for when the permission is back", async ({ page }) => {
    const parts = await openBulk(page, "ja")
    const { popup, targets, review, action } = parts
    await setRole(page, "usr_tanaka", "rol_hq_owner")
    await expect(review).toBeVisible()
    await expect(targets).toBeVisible()
    const permissions = await page.evaluate(() => window.__fdReference!.control.data().roles.find((r) => r.id === "rol_hq_admin")!.permissions)
    await removePermission(page, "members.manage")
    const reason = popup.locator("[data-slot=confirm-action-blocked]")
    // 確認中の理由（見えない文）ではなく、確認の後の理由
    await expect(reason).toContainText("権限が必要です")
    await expect(reason).toBeVisible()
    await expect(targets).toBeVisible()
    await expect(review).toHaveAttribute("aria-disabled", "true")
    await expect(review).toHaveAccessibleDescription((await reason.innerText()).trim())
    await acceptsPointer(review)
    await review.click({ force: true })
    await frames(page)
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await page.evaluate((list) => window.__fdReference!.control.setRolePermissions("rol_hq_admin", list), permissions)
    await expect(reason).toHaveCount(0)
    await expect(targets).toBeVisible()
    await expect(review).not.toHaveAttribute("aria-disabled", "true")
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await expect(action).toBeDisabled()
  })
})

// 確認の始めから終わりまでの、すべてのフレーム（応答を保留しない。通常の応答時間）
test.describe("every frame of a check of access", { tag: "@webkit" }, () => {
  const cases: [string, string, (page: Page) => Promise<unknown>, string][] = [
    ["invitation", "members-invite-dialog", (page) => page.getByTestId("members-invite").click(), "閲覧者"],
    ["change of role", "members-role-dialog", (page) => fromMenu(page, TAKAHASHI, "members-menu-role"), "閲覧者"],
    ["removal", "members-confirm", (page) => fromMenu(page, TAKAHASHI, "members-menu-remove"), "149"],
    ["bulk change of roles", "members-bulk-confirm", async (page) => {
      const box = row(page, TAKAHASHI).getByRole("checkbox")
      if (!(await box.isChecked())) await box.click()
      await page.getByTestId("members-bulk-role").first().click()
      await page.locator("[data-testid^=members-bulk-role-rol_hq_lead]").click()
    }, "高橋 健"],
  ]
  for (const [name, testId, openIt, content] of cases)
    test(`${name}: one size and one place of the buttons`, async ({ page }) => {
      await open(page, "ja")
      const popup = page.getByTestId(testId)
      for (const size of [SIZES[0], SIZES[2]]) {
        await setSize(page, size)
        await openIt(page)
        await expect(popup).toContainText(content)
        await openedOverlay(popup)
        const seen = await popup.evaluate(async (d) => {
          const c = window.__fdReference!.control
          const buttons = [...d.querySelectorAll("[data-slot$=dialog-footer] button")]
          const read = () => [d, ...buttons].map((e) => { const b = e.getBoundingClientRect(); return `${Math.round(b.y)}+${Math.round(b.height)}` }).join(" ")
          const values = new Set([read()])
          const started = c.requests("access.get").length
          c.setRolePermissions("rol_hq_viewer", [...c.data().roles.find((r) => r.id === "rol_hq_viewer")!.permissions])
          let checked = false
          for (let quiet = 0; quiet < 20; ) {
            await new Promise((r) => requestAnimationFrame(r))
            values.add(read())
            if (c.requests("access.get").length > started) checked = true
            quiet = checked && c.requests().every((r) => r.settled || r.aborted) ? quiet + 1 : 0
          }
          return { buttons: buttons.length, values: [...values] }
        })
        expect(seen.buttons).toBe(2)
        expect(seen.values, label(size, "all frames")).toHaveLength(1)
        await expect(popup).toContainText(content)
        await page.keyboard.press("Escape")
        await expect(popup).toHaveCount(0)
      }
    })
})

test("member details of the last owner: the reason stays, and the actions stay stopped, while the effect is requested again @webkit", async ({ page }) => {
  await open(page, "ja", { user: "usr_suzuki" })
  await fromMenu(page, SATO, 0)
  const sheet = page.getByTestId("members-sheet")
  const reason = sheet.getByTestId("members-sheet-reason")
  await expect(reason).toBeVisible()
  await openedOverlay(sheet)
  await watch(sheet.locator("[data-slot=sheet-footer]"))
  const before = await places(page)
  for (const change of [changeData, recheckAccess]) {
    await hold(page, "members.impact")
    await change(page)
    await expect.poll(() => heldCount(page, "members.impact")).toBeGreaterThan(0)
    await frames(page)
    await expect(reason).toBeVisible()
    for (const id of ["members-sheet-role", "members-sheet-deactivate", "members-sheet-remove"]) await expect(sheet.getByTestId(id)).toHaveAttribute("aria-disabled", "true")
    if (change === changeData) await expectSamePlaces(page, before, "the effect is requested again")
    await release(page, "members.impact")
    await expect(reason).toBeVisible()
  }
})

test.describe("a press that begins on a stopped control does not act", { tag: "@webkit" }, () => {
  const openInvite = async (page: Page) => {
    await open(page, "ja")
    await page.getByTestId("members-invite").click()
    const dialog = page.getByTestId("members-invite-dialog")
    await openedOverlay(dialog)
    return { dialog, viewer: dialog.getByTestId("members-invite-role-rol_hq_viewer") }
  }
  const stopRoles = async (page: Page) => {
    await hold(page, "roles.list")
    await changeData(page)
    await expect.poll(() => heldCount(page, "roles.list")).toBeGreaterThan(0)
    await frames(page)
  }
  const pressOver = async (page: Page, target: Locator, during: () => Promise<void>) => {
    await target.scrollIntoViewIfNeeded()
    await frames(page)
    const box = (await target.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await during()
    await page.mouse.up()
    await frames(page)
  }

  test("invitation: a role, on the radio button and on its label", async ({ page }) => {
    const { viewer } = await openInvite(page)
    const radio = viewer.getByRole("radio")
    for (const target of [radio, viewer.locator("label")]) {
      await stopRoles(page)
      await pressOver(page, target, async () => {
        await release(page, "roles.list")
        await expect(radio).not.toHaveAttribute("aria-disabled", "true")
      })
      await expect(radio).not.toBeChecked()
    }
    // 次の押下は、すぐに選べる
    await pressOver(page, viewer.locator("label"), async () => {})
    await expect(radio).toBeChecked()
  })

  test("invitation: the button that sends it", async ({ page }) => {
    const { dialog, viewer } = await openInvite(page)
    await dialog.getByTestId("members-invite-email").fill("new.person@example.com")
    await viewer.getByRole("radio").click()
    const submit = dialog.getByTestId("members-invite-submit")
    await expect(submit).not.toHaveAttribute("aria-disabled", "true")
    await stopRoles(page)
    await expect(submit).toHaveAttribute("aria-disabled", "true")
    await pressOver(page, submit, async () => {
      await release(page, "roles.list")
      await expect(submit).not.toHaveAttribute("aria-disabled", "true")
    })
    expect(await requested(page, "members.invite")).toBe(0)
    await submit.click()
    await expect(dialog).toHaveCount(0)
  })
})

// ロールの変更と除外の Dialog は、影響（担当の件数、最後の所有者か）が届くか、取得に失敗してから開く
/** Dialog が最初に描画されたときの文を記録する */
const recordFirst = (page: Page, testId: string) =>
  page.evaluate((id) => {
    window.__fdFirst = null
    new MutationObserver(() => {
      const d = document.querySelector<HTMLElement>(`[data-testid=${id}]`)
      if (d && !window.__fdFirst) window.__fdFirst = { text: d.textContent ?? "", height: d.offsetHeight }
    }).observe(document.body, { childList: true, subtree: true })
  }, testId)
const menuButton = (page: Page, email: string) => row(page, email).locator("button[aria-haspopup=menu]")
const settledImpact = (page: Page) => expect.poll(() => page.evaluate(() => { const r = window.__fdReference!.control.requests("members.impact"); return r.every((x) => x.settled || x.aborted) })).toBe(true)

test.describe("a Dialog opens with the effect of the action", { tag: "@webkit" }, () => {
  for (const locale of LOCALES) {
    const failed = locale === "en" ? "The number of assigned items could not be checked." : "担当の件数を確認できませんでした。"
    const cases = [
      { name: "removal", user: undefined, email: TAKAHASHI, item: "members-menu-remove", popup: "members-confirm", text: /149/ },
      { name: "change of role of the last owner", user: "usr_suzuki", email: SATO, item: "members-menu-role", popup: "members-role-dialog", text: locale === "en" ? /last owner/i : /最後の所有者/ },
    ]
    for (const c of cases)
      test(`${locale}: ${c.name}: the menu button waits for a slow answer, and nothing moves`, async ({ page }) => {
        await open(page, locale, { user: c.user })
        const button = menuButton(page, c.email)
        const popup = page.getByTestId(c.popup)
        for (const size of SIZES) {
          await setSize(page, size)
          await hold(page, "members.impact")
          await button.scrollIntoViewIfNeeded()
          await watch(page.getByTestId("members-list"))
          const list = await places(page)
          // 行のメニューを開いた時点で、影響を取得する
          await button.click()
          await expect.poll(() => heldCount(page, "members.impact")).toBe(1)
          await recordFirst(page, c.popup)
          await page.getByTestId(c.item).click()
          await expect(page.getByRole("menu")).toHaveCount(0)
          await frames(page)
          await expect(popup).toHaveCount(0)
          await expect(button).toHaveAttribute("aria-busy", "true")
          await expect(button).toBeFocused()
          await expectSamePlaces(page, list, label(size, "during the wait"))
          // もう一度押しても、メニューも 2 つ目の Dialog も開かない
          await button.click({ force: true })
          await page.keyboard.press("Enter")
          await frames(page)
          await expect(page.getByRole("menu")).toHaveCount(0)
          await release(page, "members.impact")
          await openedOverlay(popup)
          await expect(popup).toHaveCount(1)
          expect((await page.evaluate(() => window.__fdFirst))!.text, "the first content").toMatch(c.text)
          expect((await page.evaluate(() => window.__fdFirst))!.height).toBe(await popup.evaluate((d) => (d as HTMLElement).offsetHeight))
          expect(await popup.evaluate((d) => d.contains(document.activeElement)), "the focus is in the Dialog").toBe(true)
          await page.keyboard.press("Escape")
          await expect(popup).toHaveCount(0)
          await expect(button).toBeFocused()
          await expect(button).not.toHaveAttribute("aria-busy", "true")
        }
      })

    test(`${locale}: removal: an answer that fails is shown from the first content, in the place of the number`, async ({ page }) => {
      await open(page, locale)
      const popup = page.getByTestId("members-confirm")
      for (const size of SIZES) {
        await setSize(page, size)
        await failAlways(page, "members.impact")
        await recordFirst(page, "members-confirm")
        await fromMenu(page, TAKAHASHI, "members-menu-remove")
        await openedOverlay(popup)
        expect((await page.evaluate(() => window.__fdFirst))!.text).toContain(failed)
        await expect(popup).toContainText(failed)
        expect((await page.evaluate(() => window.__fdFirst))!.height).toBe(await popup.evaluate((d) => (d as HTMLElement).offsetHeight))
        await expect(popup.locator("[data-slot=alert-dialog-footer] button").last()).not.toHaveAttribute("aria-disabled", "true")
        await page.keyboard.press("Escape")
        await expect(popup).toHaveCount(0)
      }
    })

    test(`${locale}: member details: the pressed button waits, and nothing moves`, async ({ page }) => {
      await open(page, locale)
      const sheet = page.getByTestId("members-sheet")
      const popup = page.getByTestId("members-confirm")
      const remove = sheet.getByTestId("members-sheet-remove")
      for (const size of SIZES) {
        await setSize(page, size)
        await hold(page, "members.impact")
        await fromMenu(page, TAKAHASHI, 0)
        await openedOverlay(sheet)
        await expect.poll(() => heldCount(page, "members.impact")).toBeGreaterThan(0)
        await watch(sheet)
        const before = await places(page)
        await recordFirst(page, "members-confirm")
        await remove.click()
        await frames(page)
        await expect(popup).toHaveCount(0)
        await expect(remove).toHaveAttribute("aria-busy", "true")
        await expectSamePlaces(page, before, label(size, "during the wait"))
        await release(page, "members.impact")
        await openedOverlay(popup)
        expect((await page.evaluate(() => window.__fdFirst))!.text).toContain("149")
        await page.keyboard.press("Escape")
        await expect(popup).toHaveCount(0)
        await expect(remove).toBeFocused()
        await expectSamePlaces(page, before, label(size, "after the Dialog"))
        await page.keyboard.press("Escape")
        await expect(sheet).toHaveCount(0)
      }
    })
  }

  test("member details of the last owner: the reason appears instead of the Dialog", async ({ page }) => {
    await open(page, "ja", { user: "usr_suzuki" })
    await hold(page, "members.impact")
    await fromMenu(page, SATO, 0)
    const sheet = page.getByTestId("members-sheet")
    await openedOverlay(sheet)
    const remove = sheet.getByTestId("members-sheet-remove")
    await remove.click()
    await expect(remove).toHaveAttribute("aria-busy", "true")
    await release(page, "members.impact")
    await expect(sheet.getByTestId("members-sheet-reason")).toBeVisible()
    await expect(remove).toHaveAttribute("aria-disabled", "true")
    await expect(remove).toBeFocused()
    await expect(page.getByTestId("members-confirm")).toHaveCount(0)
  })

  // 待っている間に利用者がほかの操作を始めた場合と、対象がなくなった場合は、後から Dialog を開かない
  const others: [string, (page: Page) => Promise<void>][] = [
    ["the menu of another row is opened", async (page) => { await menuButton(page, TANAKA).click(); await expect(menuButton(page, TANAKA)).toHaveAttribute("aria-expanded", "true") }],
    ["the menu of an invitation is opened", async (page) => { const other = page.getByTestId("members-list").getByRole("row").filter({ has: page.locator("[data-status=invited]") }).first().locator("button[aria-haspopup=menu]"); await other.click(); await expect(other).toHaveAttribute("aria-expanded", "true") }],
    ["the details of another row are opened", async (page) => { await fromMenu(page, TANAKA, 0); await expect(page.getByTestId("members-sheet")).toBeVisible() }],
    ["the invitation is opened", async (page) => { await page.getByTestId("members-invite").click(); await expect(page.getByTestId("members-invite-dialog")).toBeVisible() }],
    ["the row disappears", async (page) => { await page.getByTestId("members-search").locator("input").or(page.locator("input[data-testid=members-search]")).first().fill("misaki"); await expect(row(page, TAKAHASHI)).toHaveCount(0) }],
    ["the page is left", async (page) => { await page.evaluate(() => { location.hash = "#/pages-role-management" }); await expect(page.getByTestId("members-list")).toHaveCount(0) }],
    ["access is checked again", async (page) => { await hold(page, "access.get"); await recheckAccess(page); await expect(page.getByTestId("members-access-pending")).toBeAttached(); await release(page, "access.get"); await checkEnded(page) }],
  ]
  for (const [name, act] of others)
    test(`the Dialog does not open later when ${name}`, async ({ page }) => {
      await open(page, "ja")
      await hold(page, "members.impact")
      await fromMenu(page, TAKAHASHI, "members-menu-remove")
      await expect(menuButton(page, TAKAHASHI)).toHaveAttribute("aria-busy", "true")
      await expect(page.getByRole("menu")).toHaveCount(0)
      await act(page)
      await release(page, "members.impact")
      await settledImpact(page)
      await frames(page)
      await expect(page.getByTestId("members-confirm")).toHaveCount(0)
      await expect(page.locator("[aria-haspopup=menu][aria-busy=true]")).toHaveCount(0)
    })

  // 押す前から残っている状態で、押した操作を止めない
  const actions = [["members-sheet-remove", "members-menu-remove", "members-confirm"], ["members-sheet-role", "members-menu-role", "members-role-dialog"]]
  const opensDialog = async (page: Page, press: () => Promise<void>, popup: string) => {
    await press()
    await openedOverlay(page.getByTestId(popup))
    await page.keyboard.press("Escape")
    await expect(page.getByTestId(popup)).toHaveCount(0)
  }
  test("the actions of the details work after an open menu of another row disappeared", async ({ page }) => {
    await open(page, "ja")
    const sheet = page.getByTestId("members-sheet")
    for (const [item, , popup] of actions) {
      await menuButton(page, TAKAHASHI).click()
      await expect(page.getByRole("menu")).toBeVisible()
      await hold(page, "access.get")
      await recheckAccess(page)
      await expect(page.getByTestId("members-access-pending")).toBeAttached()
      await expect(page.getByRole("menu")).toHaveCount(0)
      await release(page, "access.get")
      await checkEnded(page)
      await row(page, TANAKA).getByRole("button", { name: await nameIn(page, TANAKA) }).first().click()
      await openedOverlay(sheet)
      await opensDialog(page, () => sheet.getByTestId(item).click(), popup)
      await page.keyboard.press("Escape")
      await expect(sheet).toHaveCount(0)
    }
  })

  test("the actions work while a dialog of the product that was open before stays open", async ({ page }) => {
    await open(page, "ja")
    await page.evaluate(() => {
      const other = document.createElement("div")
      other.setAttribute("role", "dialog")
      other.setAttribute("aria-label", "view")
      other.setAttribute("data-open", "")
      document.body.append(other)
    })
    const sheet = page.getByTestId("members-sheet")
    for (const [, item, popup] of actions) await opensDialog(page, () => fromMenu(page, TAKAHASHI, item), popup)
    await fromMenu(page, TANAKA, 0)
    await openedOverlay(sheet)
    for (const [item, , popup] of actions) await opensDialog(page, () => sheet.getByTestId(item).click(), popup)
  })

  test("a second action that is pressed during the wait replaces the first", async ({ page }) => {
    await open(page, "ja")
    await hold(page, "members.impact")
    await fromMenu(page, TANAKA, 0)
    const sheet = page.getByTestId("members-sheet")
    await openedOverlay(sheet)
    const [remove, role] = [sheet.getByTestId("members-sheet-remove"), sheet.getByTestId("members-sheet-role")]
    await remove.click()
    await expect(remove).toHaveAttribute("aria-busy", "true")
    await role.click()
    await expect(role).toHaveAttribute("aria-busy", "true")
    await expect(remove).not.toHaveAttribute("aria-busy", "true")
    await release(page, "members.impact")
    await openedOverlay(page.getByTestId("members-role-dialog"))
    await expect(page.getByTestId("members-confirm")).toHaveCount(0)
  })
})

// Data List の条件の Drawer（狭い幅だけで使う）。担当者の候補は、開いた後に届くことがある
test.describe("conditions of the Data List", { tag: "@webkit" }, () => {
  for (const locale of LOCALES)
    test(`${locale}: the owners that arrive after the Drawer opened do not move the other conditions`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" })
      const owner = locale === "en" ? "Owner" : "担当者"
      for (const size of SIZES.filter((s) => s.width === 390)) {
        await page.goto("about:blank")
        await page.setViewportSize({ width: size.width, height: size.height })
        await page.addInitScript(() => {
          let value: ReferenceBackend | undefined
          Object.defineProperty(window, "__fdReference", {
            configurable: true,
            get: () => value,
            set: (next: ReferenceBackend | undefined) => {
              if (next && !value) next.control.hold("customers.owners")
              value = next
            },
          })
        })
        await page.goto(`/${locale === "en" ? "?locale=en" : ""}#/pages-data-list`)
        await page.evaluate((text) => (document.documentElement.style.fontSize = text), size.text)
        await page.getByTestId("data-list-filters-open").click()
        const drawer = page.getByTestId("data-list-filters")
        await openedOverlay(drawer)
        const legends = drawer.locator("[data-slot=field-legend], [data-slot=field-label][for]:not([data-slot=field-item] *)")
        await watch(drawer)
        const before = await places(page)
        const count = await drawer.getByRole("checkbox").count()
        await release(page, "customers.owners")
        await expect.poll(() => drawer.getByRole("checkbox").count()).toBeGreaterThan(count)
        await expectSamePlaces(page, before, label(size, "the owners arrive"))
        await expect(legends.last()).toHaveText(owner)
        // 適用した条件の Chip も、Drawer と同じ順に並ぶ（担当者が最後）
        await drawer.getByRole("checkbox").last().click()
        await drawer.getByRole("checkbox").first().click()
        await drawer.getByTestId("data-list-filters-apply").click()
        await expect(drawer).toHaveCount(0)
        const chips = page.locator("[data-slot=data-table-applied-filters] button")
        await expect(chips.filter({ hasText: owner })).toHaveCount(1)
        const texts = await chips.allInnerTexts()
        const names = texts.filter((t) => /[:：]/.test(t))
        expect(names.at(-1), names.join(" / ")).toContain(owner)
      }
    })
})

test.describe("confirmation of the role editor", { tag: "@webkit" }, () => {
  for (const locale of LOCALES)
    test(`${locale}: the effect that is requested again keeps every control in its place`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.goto(`/${locale === "en" ? "?locale=en" : ""}#/pages-role-management?route=admin.roles&roleId=rol_hq_lead&mode=edit`)
      await page.getByTestId("roles-editor-perm-check-audit.view").click()
      const dialog = page.getByTestId("roles-impact-dialog")
      const action = dialog.locator("[data-slot=alert-dialog-footer] button").last()
      for (const size of SIZES) {
        await setSize(page, size)
        await page.getByTestId("roles-editor-save").click()
        await openedOverlay(dialog)
        await expect(action).not.toHaveAttribute("aria-disabled", "true")
        await watch(dialog)
        const before = await places(page)
        await hold(page, "roles.impact")
        // ほかの人の変更：影響を取得し直す
        await recheckAccess(page)
        await expect.poll(() => heldCount(page, "roles.impact")).toBeGreaterThan(0)
        await settledExcept(page, "roles.impact")
        await expectSamePlaces(page, before, label(size, "the effect is requested again"))
        await expect(action).toHaveAttribute("aria-disabled", "true")
        await expect(action).toHaveAccessibleDescription(locale === "en" ? "Checking the impact" : "影響を確認しています")
        await release(page, "roles.impact")
        await expect(action).not.toHaveAttribute("aria-disabled", "true")
        await expectSamePlaces(page, before, label(size, "the effect arrives"))
        await page.keyboard.press("Escape")
        await expect(dialog).toHaveCount(0)
      }
    })

  test("the changed members cannot be reviewed while a check of access hides them", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/#/pages-role-management?route=admin.roles&roleId=rol_hq_lead&mode=edit")
    await page.getByTestId("roles-editor-perm-check-audit.view").click()
    await page.getByTestId("roles-editor-save").click()
    const dialog = page.getByTestId("roles-impact-dialog")
    await openedOverlay(dialog)
    const names = dialog.getByTestId("roles-impact-members")
    const review = dialog.getByRole("button", { name: "変更後の内容を確かめました" })
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_takahashi", "rol_hq_lead"))
    await expect(names).toContainText("高橋 健")
    await expect(review).not.toHaveAttribute("aria-disabled", "true")
    await hold(page, "access.get")
    await recheckAccess(page)
    await expect(names).toBeHidden()
    await expect(review).toHaveAttribute("aria-disabled", "true")
    await acceptsPointer(review)
    await review.click({ force: true })
    await expect(page.locator("[data-slot=blocked-press-reason]")).toContainText("最新の権限を確認しています")
    await release(page, "access.get")
    await expect(names).toBeVisible()
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await expect(dialog.locator("[data-slot=alert-dialog-action]")).toBeDisabled()
    await acceptsPointer(review)
    await review.click()
    await expect(dialog.locator("[data-slot=alert-dialog-action]")).toBeEnabled()
  })

  for (const locale of LOCALES)
    test(`${locale}: a check of access hides the members, says why and moves nothing`, async ({ page }) => {
      const text = (ja: string, en: string) => (locale === "en" ? en : ja)
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.goto(`/${locale === "en" ? "?locale=en" : ""}#/pages-role-management?route=admin.roles&roleId=rol_hq_lead&mode=edit`)
      await page.getByTestId("roles-editor-perm-check-audit.view").click()
      const dialog = page.getByTestId("roles-impact-dialog")
      const action = dialog.locator("[data-slot=alert-dialog-footer] button").last()
      const names = dialog.getByTestId("roles-impact-members")
      for (const size of SIZES) {
        await setSize(page, size)
        await page.getByTestId("roles-editor-save").click()
        await openedOverlay(dialog)
        await expect(names).toBeVisible()
        await watch(dialog)
        const before = await places(page)
        await hold(page, "access.get")
        await recheckAccess(page)
        await expect(dialog.getByText(text("最新の権限を確認しています", "Checking current permissions")).first()).toBeVisible()
        await expect(names).toBeHidden()
        // WebKit は、scroll したページが短くなった直後に、固定した要素の位置を、前の scroll の位置で計算することがある。描画の後に測る
        await frames(page)
        await expectSamePlaces(page, before, label(size, "access is checked"))
        await expectStopped(page, action, "roles.update", label(size, "access is checked"))
        await expect(page.locator("[data-slot=blocked-press-reason]")).toContainText(text("最新の権限を確認しています", "Checking current permissions"))
        await release(page, "access.get")
        await expect(names).toBeVisible()
        await expectSamePlaces(page, before, label(size, "the check ends"))
        await expect(action).not.toHaveAttribute("aria-disabled", "true")
        await page.keyboard.press("Escape")
        await expect(dialog).toHaveCount(0)
      }
      await page.getByTestId("roles-editor-save").click()
      await openedOverlay(dialog)
      await watch(dialog)
      const before = await places(page)
      await failAlways(page, "access.get")
      await recheckAccess(page)
      await expect(dialog.getByRole("alert").filter({ hasText: text("最新の権限を確認できませんでした", "Could not check latest permissions") })).toBeVisible()
      await expect(names).toBeHidden()
      // WebKit は、scroll したページが短くなった直後に、固定した要素の位置を、前の scroll の位置で計算することがある。描画の後に測る
      await frames(page)
      await expectSamePlaces(page, before, "the check fails")
      await expectStopped(page, action, "roles.update", "the check fails")
    })
})

// 確認が示している値が、対象を変えずに変わった場合。targetKey が等しいのは、示しているものがすべて等しい場合だけ。
// 修正の前（b4ad53cb）は、対象の ID と版だけを比べていたため、知らせがなく、内容が変わったまま実行できた。
test.describe("a value that a confirmation shows changes while it is open", { tag: "@webkit" }, () => {
  type Parts = { popup: Locator; review: Locator; action: Locator }
  const partsOf = (popup: Locator, locale: Locale = "ja"): Parts => ({
    popup,
    review: popup.getByRole("button", { name: locale === "en" ? "I reviewed the updated details" : "変更後の内容を確かめました", exact: true }),
    action: popup.locator("[data-slot$=dialog-footer] button").last(),
  })
  const requestsEnd = async (page: Page) => {
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.requests().filter((r) => !r.settled && !r.aborted).length)).toBe(0)
    await frames(page)
  }
  /** 変更後の内容 text を示し、確かめるまで実行できず、確かめると実行できる */
  const expectReviewed = async (page: Page, { popup, review, action }: Parts, text: string | RegExp) => {
    await expect(popup).toContainText(text)
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await expect(action).toBeDisabled()
    await requestsEnd(page)
    await expect(review).not.toHaveAttribute("aria-disabled", "true")
    await acceptsPointer(review)
    await review.click()
    await expect(review).toHaveAttribute("aria-pressed", "true")
    await expect(action).toBeEnabled()
  }
  /** 取得し直しても、知らせを示さず、実行できる */
  const expectUnchanged = async (page: Page, { review, action }: Parts) => {
    await requestsEnd(page)
    await expect(action).toBeEnabled()
    await expect(review).toHaveCount(0)
  }
  /** 模擬のデータを直接変え、業務のデータの変更として知らせる（権限の確認は始まらない）。access では、権限の変更として知らせる */
  const changeAnd = async (page: Page, change: (data: ReturnType<ReferenceBackend["control"]["data"]>) => void, kind: string, access = false) => {
    const before = await requested(page, kind)
    await page.evaluate(`(${change})(window.__fdReference.control.data())`)
    await (access ? recheckAccess(page) : changeData(page))
    await expect.poll(() => requested(page, kind)).toBeGreaterThan(before)
    await requestsEnd(page)
  }
  /** 等しい値が届き直す：すべてのロールの権限を逆の順にし、一覧とロールと影響を取得し直す（権限の確認も行う） */
  const sameValues = async (page: Page) => {
    const before = await requested(page, "roles.list")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      for (const r of c.data().roles) r.permissions.reverse()
      c.setRolePermissions("rol_hq_viewer", c.data().roles.find((r) => r.id === "rol_hq_viewer")!.permissions)
    })
    await expect.poll(() => requested(page, "roles.list")).toBeGreaterThan(before)
  }
  const setMember = (page: Page, userId: string, roleId: string) =>
    page.evaluate(([user, role]) => window.__fdReference!.control.setMemberRole("ws_hq", user as "usr_tanaka", role as "rol_hq_owner"), [userId, roleId])
  const addPermission = (page: Page, roleId: string, permission: string) =>
    page.evaluate(([id, p]) => {
      const c = window.__fdReference!.control
      c.setRolePermissions(id as "rol_hq_viewer", [...c.data().roles.find((r) => r.id === id)!.permissions, p as "audit.view"])
    }, [roleId, permission])

  const openBulk = async (page: Page, locale: Locale = "ja") => {
    await open(page, locale, { user: "usr_suzuki" })
    for (const email of [TAKAHASHI, TANAKA]) await row(page, email).getByRole("checkbox").click()
    await page.getByTestId("members-bulk-role").first().click()
    await page.locator("[data-testid^=members-bulk-role-rol_hq_viewer]").click()
    const popup = page.getByTestId("members-bulk-confirm")
    await openedOverlay(popup)
    return partsOf(popup, locale)
  }
  for (const locale of LOCALES)
    test(`${locale}: bulk change of roles: the current role of a target changes while the content is hidden`, async ({ page }) => {
      const parts = await openBulk(page, locale)
      await hold(page, "access.get")
      await setMember(page, "usr_takahashi", "rol_hq_lead")
      await expect(parts.popup.getByTestId("members-bulk-targets")).toBeHidden()
      await release(page, "access.get")
      await expect(parts.popup.getByTestId("members-bulk-targets")).toBeVisible()
      await expectReviewed(page, parts, "営業リーダー")
    })
  test("bulk change of roles: the confirmation shows the current permissions of the new role", async ({ page }) => {
    const parts = await openBulk(page)
    await expect(parts.popup).not.toContainText("監査ログを閲覧")
    await addPermission(page, "rol_hq_viewer", "audit.view")
    await expectReviewed(page, parts, "監査ログを閲覧")
  })
  test("bulk change of roles: equal values in another order are not a change", async ({ page }) => {
    const parts = await openBulk(page)
    await sameValues(page)
    await expectUnchanged(page, parts)
  })

  const openRemove = async (page: Page) => {
    await open(page, "ja")
    await fromMenu(page, TAKAHASHI, "members-menu-remove")
    const popup = page.getByTestId("members-confirm")
    await openedOverlay(popup)
    await expect(popup).toContainText("149")
    return partsOf(popup)
  }
  test("removal: the number of customers changes while the content is hidden", async ({ page }) => {
    const parts = await openRemove(page)
    await hold(page, "access.get")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.data().customers.find((x) => x.workspaceId === "ws_hq" && x.ownerId === "usr_takahashi" && x.status === "active")!.ownerId = "usr_ito"
    })
    await recheckAccess(page)
    await expect(parts.popup.getByText(/149/)).toBeHidden()
    await release(page, "access.get")
    await expectReviewed(page, parts, "148")
  })
  test("removal: the same number that arrives again is not a change", async ({ page }) => {
    const parts = await openRemove(page)
    await sameValues(page)
    await expectUnchanged(page, parts)
    await changeAnd(page, () => {}, "members.impact")
    await expectUnchanged(page, parts)
  })
  test("reactivation: the name of the role changes", async ({ page }) => {
    await open(page, "ja")
    await page.evaluate(() => window.__fdReference!.control.setMemberStatus("ws_hq", "usr_takahashi", "deactivated"))
    await requestsEnd(page)
    await row(page, TAKAHASHI).locator("button[aria-haspopup=menu]").click()
    await page.getByRole("menuitem", { name: /再開/ }).click()
    const parts = partsOf(page.getByTestId("members-confirm"))
    await openedOverlay(parts.popup)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      const role = c.data().roles.find((r) => r.id === "rol_hq_member")!
      Object.assign(role, { name: "改名したロール", kind: "custom" })
      c.setRolePermissions(role.id, [...role.permissions])
    })
    await expectReviewed(page, parts, "改名したロール")
  })

  // ロールの変更は、確認の Dialog と同じ知らせとボタンを使う
  const openRole = async (page: Page, { locale = "ja", choose = "rol_hq_lead" }: { locale?: Locale; choose?: string | null } = {}) => {
    await open(page, locale)
    await fromMenu(page, TAKAHASHI, "members-menu-role")
    const popup = page.getByTestId("members-role-dialog")
    await openedOverlay(popup)
    if (choose) await popup.getByTestId(`members-role-option-${choose}`).getByRole("radio").click()
    return { ...partsOf(popup, locale), action: popup.getByTestId("members-role-submit"), cancel: popup.locator("[data-confirm-control=cancel]"), impact: popup.getByTestId("members-role-impact") }
  }
  const changeRole = (page: Page) => requested(page, "members.change-role")
  const boxOf = (target: Locator) => target.evaluate((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) })

  for (const locale of LOCALES)
    test(`${locale}: change of role: the permissions of the new role change; the action waits for the review, and the buttons keep their places`, async ({ page }) => {
      const parts = await openRole(page, { locale })
      const { popup, review, action, cancel, impact } = parts
      const audit = locale === "en" ? "View audit log" : "監査ログを閲覧"
      for (const size of SIZES) {
        await setSize(page, size)
        await expect(impact).toContainText(audit)
        // 画面より高い Dialog では、下のボタンが見える位置までスクロールしておく（知らせが現れると、この位置へ移る）
        await popup.evaluate((e) => (e.scrollTop = e.scrollHeight))
        const before = [await boxOf(action), await boxOf(cancel)]
        await page.evaluate(() => { const c = window.__fdReference!.control; c.setRolePermissions("rol_hq_lead", c.data().roles.find((r) => r.id === "rol_hq_lead")!.permissions.filter((p) => p !== "audit.view")) })
        await expect(impact).not.toContainText(audit)
        await requestsEnd(page)
        await expect(review).toHaveAttribute("aria-pressed", "false")
        expect([await boxOf(action), await boxOf(cancel)], label(size, "the notice appears")).toEqual(before)
        // 変わった影響は、スクロールせずに読める
        if (size.text === "100%") await expect(impact).toBeInViewport({ ratio: 0.95 })
        // 知らせと 2 つのボタンは、画面の中にある（文字が 200% の場合、知らせは画面より高くなることがある）
        const view = page.viewportSize()!
        if (size.text === "100%") expect([await boxOf(review), ...before].filter((b) => b[0] < 0 || b[1] < 0 || b[0] + b[2] > view.width || b[1] + b[3] > view.height), label(size, "outside the window")).toEqual([])
        await expect(action).toHaveAttribute("aria-disabled", "true")
        await action.click({ force: true })
        await frames(page)
        expect(await changeRole(page)).toBe(0)
        await acceptsPointer(review)
        const noticeBox = await boxOf(review)
        await review.click()
        await expect(review).toHaveAttribute("aria-pressed", "true")
        await expect(action).not.toHaveAttribute("aria-disabled", "true")
        // 画面より高い知らせのボタンを押すと、Playwright がスクロールする
        await popup.evaluate((e) => (e.scrollTop = e.scrollHeight))
        expect([await boxOf(action), await boxOf(cancel), await boxOf(review)], label(size, "reviewed")).toEqual([...before, noticeBox])
        // 次の大きさは、開き直して調べる
        await page.keyboard.press("Escape")
        await expect(popup).toHaveCount(0)
        await addPermission(page, "rol_hq_lead", "audit.view")
        await requestsEnd(page)
        await fromMenu(page, TAKAHASHI, "members-menu-role")
        await openedOverlay(popup)
        await expect(review).toHaveCount(0)
        await popup.getByTestId("members-role-option-rol_hq_lead").getByRole("radio").click()
      }
      await acceptsPointer(action)
      await action.click()
      await expect.poll(() => changeRole(page)).toBe(1)
    })
  test("change of role: the current role of the member changes while the content is hidden", async ({ page }) => {
    const parts = await openRole(page, { choose: "rol_hq_viewer" })
    const { popup, review, action, impact } = parts
    await expect(impact).toContainText("メンバーから閲覧者に変わると")
    await hold(page, "access.get")
    await setMember(page, "usr_takahashi", "rol_hq_lead")
    await expect(impact).toBeHidden()
    await settledExcept(page, "access.get")
    // 隠している間に現れた知らせは、内容が見えるまで確かめられない
    if (await review.count()) await expect(review).toHaveAttribute("aria-disabled", "true")
    await expect(action).toHaveAttribute("aria-disabled", "true")
    await release(page, "access.get")
    await expect(impact).toContainText("営業リーダーから閲覧者に変わると")
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await expect(action).toHaveAttribute("aria-disabled", "true")
    // キーボードでも、確かめてから変更する
    await popup.getByTestId("members-role-option-rol_hq_viewer").getByRole("radio").focus()
    await page.keyboard.press("Enter")
    await frames(page)
    expect(await changeRole(page)).toBe(0)
    await review.focus()
    await page.keyboard.press("Enter")
    await expect(review).toHaveAttribute("aria-pressed", "true")
    await expect(review).toBeFocused()
    await action.focus()
    await page.keyboard.press("Enter")
    await expect.poll(() => changeRole(page)).toBe(1)
  })
  test("change of role: before a role is chosen, another person changes the role; the effect that appears is reviewed first", async ({ page }) => {
    const { review, action, impact } = await openRole(page, { choose: null })
    await expect(impact).toHaveCount(0)
    await setMember(page, "usr_takahashi", "rol_hq_lead")
    await expect(impact).toContainText("営業リーダーからメンバーに変わると")
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await expect(action).toHaveAttribute("aria-disabled", "true")
  })
  test("change of role: a choice of another role and equal values are not a change", async ({ page }) => {
    const { popup, review, action } = await openRole(page)
    await popup.getByTestId("members-role-option-rol_hq_viewer").getByRole("radio").click()
    await expect(action).not.toHaveAttribute("aria-disabled", "true")
    await expect(review).toHaveCount(0)
    await sameValues(page)
    await requestsEnd(page)
    await expect(action).not.toHaveAttribute("aria-disabled", "true")
    await expect(review).toHaveCount(0)
    await action.click()
    await expect(popup).toHaveCount(0)
    expect(await changeRole(page)).toBe(1)
  })
  test("change of role: the own request waits for its answer, and the list already has the new role: no notice of a change", async ({ page }) => {
    const { popup, review, action } = await openRole(page)
    // 処理は終わり、応答だけが届いていない
    await hold(page, "members.change-role")
    await action.click()
    await expect(page.getByTestId("members-list").locator("tr", { hasText: TAKAHASHI })).toContainText("営業リーダー")
    await settledExcept(page, "members.change-role")
    await expect(popup).toBeVisible()
    await expect(review).toHaveCount(0)
    await release(page, "members.change-role")
    await expect(popup).toHaveCount(0)
  })
  test("change of role: the name of the member changes", async ({ page }) => {
    const parts = await openRole(page)
    await changeAnd(page, (d) => { d.users.find((u) => u.id === "usr_takahashi")!.name = "高橋 改名" }, "members.list")
    await expectReviewed(page, parts, "高橋 改名のロールを変更")
  })
  test("change of role: a notice that is shown cannot be reviewed while a check of access hides the effect", async ({ page }) => {
    const { review, action, impact } = await openRole(page, { choose: "rol_hq_viewer" })
    await setMember(page, "usr_takahashi", "rol_hq_lead")
    await expect(impact).toContainText("営業リーダーから閲覧者に変わると")
    await requestsEnd(page)
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await hold(page, "access.get")
    await recheckAccess(page)
    await expect(impact).toBeHidden()
    await expect(review).toHaveAttribute("aria-disabled", "true")
    await expect(review).toHaveAccessibleDescription("最新の権限を確認しています")
    await review.focus()
    await page.keyboard.press("Enter")
    await frames(page)
    await expect(review).toHaveAttribute("aria-pressed", "false")
    await release(page, "access.get")
    await expect(impact).toBeVisible()
    await expect(review).not.toHaveAttribute("aria-disabled", "true")
    await review.focus()
    await page.keyboard.press("Enter")
    await expect(review).toHaveAttribute("aria-pressed", "true")
    await expect(action).not.toHaveAttribute("aria-disabled", "true")
  })
  test("change of role: another person has already given the chosen role; the stopped button is described by the notice and then by the current role", async ({ page }) => {
    const { review, action, impact } = await openRole(page)
    await setMember(page, "usr_takahashi", "rol_hq_lead")
    await expect(impact).toHaveCount(0)
    await requestsEnd(page)
    await expect(action).toHaveAttribute("aria-disabled", "true")
    await expect(action).toHaveAccessibleDescription("表示している間に、対象か内容が変わりました。変更後の内容を確かめてください。 営業リーダー（現在のロール）")
    await acceptsPointer(review)
    await review.click()
    await expect(review).toHaveAttribute("aria-pressed", "true")
    await expect(action).toHaveAttribute("aria-disabled", "true")
    await expect(action).toHaveAccessibleDescription("営業リーダー（現在のロール）")
  })

  test("change of role: the result of the own request is unknown, and the list already has the new role: no notice of a change", async ({ page }) => {
    const { popup, review, action } = await openRole(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("members.change-role", "network-after"))
    await action.click()
    await expect(popup.getByTestId("members-role-unknown")).toBeVisible()
    await requestsEnd(page)
    // Dialog の後ろの一覧は、支援技術の木にない（getByRole で選べない）
    await expect(page.getByTestId("members-list").locator("tr", { hasText: TAKAHASHI })).toContainText("営業リーダー")
    await expect(review).toHaveCount(0)
  })

  test("en: change of role: the current role is separated from its name by a space, in the row and in the description of the stopped button", async ({ page }) => {
    const { popup, action } = await openRole(page, { locale: "en", choose: null })
    await expect(popup.getByTestId("members-role-option-rol_hq_member")).toContainText("Member (current role)")
    await expect(action).toHaveAccessibleDescription("Member (current role)")
  })

  const openStop = async (page: Page, locale: Locale = "ja") => {
    await open(page, locale)
    await fromMenu(page, TAKAHASHI, "members-menu-deactivate")
    const parts = partsOf(page.getByTestId("members-confirm"), locale)
    await openedOverlay(parts.popup)
    await expect(parts.action).toBeEnabled()
    return parts
  }
  test("stop of a member: the name changes; after the member has left the list, the name that was read last stays", async ({ page }) => {
    const parts = await openStop(page)
    await expect(parts.popup).toContainText("高橋 健の利用を停止しますか？")
    await changeAnd(page, (d) => { d.users.find((u) => u.id === "usr_takahashi")!.name = "高橋 改名" }, "members.list")
    await expectReviewed(page, parts, "高橋 改名の利用を停止しますか？")
    await changeAnd(page, (d) => { d.members.splice(d.members.findIndex((m) => m.userId === "usr_takahashi" && m.workspaceId === "ws_hq"), 1) }, "members.list")
    await expect(page.getByTestId("members-list").locator("tr", { hasText: TAKAHASHI })).toHaveCount(0)
    await expect(parts.popup).toContainText("高橋 改名の利用を停止しますか？")
    await expect(parts.review).toHaveAttribute("aria-pressed", "true")
  })
  const memberOf = (page: Page) => page.evaluate(() => { const m = window.__fdReference!.control.data().members.find((m) => m.userId === "usr_takahashi" && m.workspaceId === "ws_hq"); return m && [m.status, m.roleId as string] })
  /** 確認が示していないロールを変え、一覧が届くまで待つ */
  const roleChanges = async (page: Page, roleId: string) => {
    const before = await requested(page, "members.list")
    await setMember(page, "usr_takahashi", roleId)
    await expect.poll(() => requested(page, "members.list")).toBeGreaterThan(before)
    await requestsEnd(page)
  }
  for (const [name, item] of [["stop", "members-menu-deactivate"], ["remove", "members-menu-remove"]] as const)
    test(`${name} a member who has become an owner, which the confirmation does not show: no notice, the server refuses the old version, and the member is unchanged`, async ({ page }) => {
      await open(page, "ja")
      await fromMenu(page, TAKAHASHI, item)
      const parts = partsOf(page.getByTestId("members-confirm"))
      await openedOverlay(parts.popup)
      await roleChanges(page, "rol_hq_owner")
      await expectUnchanged(page, parts)
      await acceptsPointer(parts.action)
      await parts.action.click()
      await expect(page.getByTestId("members-alert")).toContainText("ほかの場所で変更されていたため")
      await expect(parts.popup).toHaveCount(0)
      expect(await memberOf(page)).toEqual(["active", "rol_hq_owner"])
    })
  test("stop of a member: the name and then the role change; after the review, the version of that moment is sent, and the stop works", async ({ page }) => {
    const parts = await openStop(page)
    await changeAnd(page, (d) => { d.users.find((u) => u.id === "usr_takahashi")!.name = "高橋 改名" }, "members.list")
    await expect(parts.review).toHaveAttribute("aria-pressed", "false")
    await roleChanges(page, "rol_hq_lead")
    await expectReviewed(page, parts, "高橋 改名の利用を停止しますか？")
    await acceptsPointer(parts.action)
    await parts.action.click()
    await expect(parts.popup).toHaveCount(0)
    await expect.poll(() => memberOf(page)).toEqual(["deactivated", "rol_hq_lead"])
  })

  const openDelete = async (page: Page) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/#/pages-role-management?route=admin.roles&roleId=rol_hq_lead")
    await page.getByTestId("roles-delete").click()
    const parts = partsOf(page.getByTestId("roles-delete-dialog"))
    await openedOverlay(parts.popup)
    const choose = async (name: string) => {
      await parts.popup.getByTestId("roles-reassign").click()
      await page.getByRole("option", { name, exact: true }).click({ scroll: "none" })
    }
    await choose("メンバー")
    await expect(parts.action).toBeEnabled()
    return { ...parts, choose }
  }
  test("deletion of a role: the permissions of the replacing role change", async ({ page }) => {
    const parts = await openDelete(page)
    await expect(parts.popup).not.toContainText("顧客を編集")
    await changeAnd(page, (d) => { d.roles.find((r) => r.id === "rol_hq_member")!.permissions = ["customers.view"] }, "roles.list")
    await expectReviewed(page, parts, "顧客を編集")
  })
  test("deletion of a role: a choice of another role and equal values are not a change", async ({ page }) => {
    const parts = await openDelete(page)
    await parts.choose("閲覧者")
    await expectUnchanged(page, parts)
    // 権限の確認では、この Dialog は閉じる
    await changeAnd(page, (d) => { for (const r of d.roles) r.permissions.reverse() }, "roles.list")
    await expectUnchanged(page, parts)
    // 説明だけの変更：版は進むが、確認が示しているものは変わらない。いまの版を送るため、削除できる
    await changeAnd(page, (d) => { const r = d.roles.find((r) => r.id === "rol_hq_lead")!; Object.assign(r, { description: "変更後の説明", version: r.version + 1 }) }, "roles.list")
    await expectUnchanged(page, parts)
    await acceptsPointer(parts.action)
    await parts.action.click()
    await expect(parts.popup).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.data().roles.some((r) => r.id === "rol_hq_lead"))).toBe(false)
  })

  const openImpact = async (page: Page) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/#/pages-role-management?route=admin.roles&roleId=rol_hq_lead&mode=edit")
    await expect(page.getByTestId("roles-editor-save")).toBeVisible()
    // 順の違いを作れるように、2 人にする
    await setMember(page, "usr_takahashi", "rol_hq_lead")
    await requestsEnd(page)
    await page.getByTestId("roles-editor-perm-check-audit.view").click()
    await page.getByTestId("roles-editor-save").click()
    const parts = partsOf(page.getByTestId("roles-impact-dialog"))
    await openedOverlay(parts.popup)
    await expect(parts.action).toBeEnabled()
    await expect(parts.popup.getByTestId("roles-impact-members")).toContainText("高橋 健")
    return parts
  }
  test("change of a role: the name of a member changes", async ({ page }) => {
    const parts = await openImpact(page)
    await changeAnd(page, (d) => { d.users.find((u) => u.id === "usr_ito")!.name = "伊藤 改名" }, "roles.impact", true)
    await expectReviewed(page, parts, "伊藤 改名")
  })
  test("change of a role: the same members in another order are not a change", async ({ page }) => {
    const parts = await openImpact(page)
    await changeAnd(page, (d) => { d.members.reverse(); d.users.reverse() }, "roles.impact", true)
    await expectUnchanged(page, parts)
  })

  test("change of a role: only its description changes: no notice, and the old version is refused", async ({ page }) => {
    const parts = await openImpact(page)
    await changeAnd(page, (d) => { const r = d.roles.find((r) => r.id === "rol_hq_lead")!; Object.assign(r, { description: "変更後の説明", version: r.version + 1 }) }, "roles.impact", true)
    await expectUnchanged(page, parts)
    await acceptsPointer(parts.action)
    await parts.action.click()
    // 要求は、編集を始めたときの版を送る。サーバーが拒否し、ほかの人の変更を上書きしない
    await expect(parts.popup.locator("[data-slot=confirm-action-error]")).toBeVisible()
    expect(await page.evaluate(() => window.__fdReference!.control.data().roles.find((r) => r.id === "rol_hq_lead")!.permissions.includes("audit.view"))).toBe(true)
  })
  test("change of a role: after a check found that an unknown request was not processed, the action is available again", async ({ page }) => {
    const parts = await openImpact(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("roles.update", "network-before"))
    await acceptsPointer(parts.action)
    await parts.action.click()
    await expect(parts.popup.locator("[data-slot=confirm-action-unknown]")).toBeVisible()
    await parts.popup.getByRole("button", { name: "閉じる" }).click()
    await expect(parts.popup).toHaveCount(0)
    await page.getByTestId("roles-editor-check").click()
    await expect(page.getByTestId("roles-editor-check-result")).toContainText("保存されていませんでした")
    await page.getByTestId("roles-editor-save").click()
    await openedOverlay(parts.popup)
    await expect(parts.popup.locator("[data-slot=confirm-action-unknown]")).toHaveCount(0)
    await expect(parts.popup.getByRole("button", { name: "保存する" })).toBeEnabled()
  })

  const openList = async (page: Page) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto("/#/pages-data-list")
    const rows = page.locator("[data-slot=data-table] tbody tr[data-row-id]")
    await expect(rows.first()).toBeVisible()
    await requestsEnd(page)
    return rows
  }
  const changeCustomer = async (page: Page, id: string, patch: { name?: string; status?: "archived"; note?: string }) => {
    const before = await requested(page, "customers.list")
    await page.evaluate(([customer, values]) => window.__fdReference!.control.updateCustomer(customer as "cus_0001", values as { name: string }), [id, patch] as const)
    await expect.poll(() => requested(page, "customers.list")).toBeGreaterThan(before)
    await requestsEnd(page)
  }
  test("Data List, bulk archive: the name of a customer changes; an equal name that arrives again is not a change", async ({ page }) => {
    const rows = await openList(page)
    const id = (await rows.first().getAttribute("data-row-id"))!
    for (const i of [0, 1]) await rows.nth(i).getByRole("checkbox").click()
    await page.getByTestId("data-list-bulk-archive").click()
    const parts = partsOf(page.getByTestId("data-list-bulk-confirm"))
    await openedOverlay(parts.popup)
    await changeCustomer(page, id, { note: "名前は同じ" })
    await expectUnchanged(page, parts)
    await changeCustomer(page, id, { name: "変更後の会社" })
    await expectReviewed(page, parts, "変更後の会社")
  })
  test("Data List, export of the results: the number changes; an equal number that arrives again is not a change", async ({ page }) => {
    const rows = await openList(page)
    const id = (await rows.first().getAttribute("data-row-id"))!
    await page.getByTestId("data-list-view-options").click()
    await openedOverlay(page.locator("[data-slot=popover-content]"))
    await page.getByRole("checkbox", { name: "メールアドレス" }).click()
    await page.keyboard.press("Escape")
    await page.getByTestId("data-list-export").click()
    await page.getByTestId("data-list-export-results").click({ scroll: "none" })
    const parts = partsOf(page.getByTestId("data-list-export-confirm"))
    await openedOverlay(parts.popup)
    const total = Number((await parts.popup.getByRole("heading").innerText()).match(/([\d,]+)件/)![1].replace(",", ""))
    await changeCustomer(page, id, { note: "件数は同じ" })
    await expectUnchanged(page, parts)
    await changeCustomer(page, id, { status: "archived" })
    await expectReviewed(page, parts, `（${(total - 1).toLocaleString("ja-JP")}件）`)
  })
  // 削除の影響は、確認を開いたときに 1 回だけ取得する。開いている間に影響が変わる経路はない
  test("Record Detail, deletion: only the note changes: no notice, and the deletion works; a changed name is a change", async ({ page }) => {
    await openList(page)
    const id = await page.evaluate(() => {
      const d = window.__fdReference!.control.data()
      return d.customers.find((c) => c.workspaceId === "ws_hq" && !c.restricted && c.status === "active" && !d.contracts.some((k) => k.customerId === c.id))!.id
    })
    await page.goto("about:blank")
    await page.goto(`/#/pages-record-detail?route=data.detail&customerId=${id}`)
    const parts = partsOf(page.getByTestId("record-detail-delete-confirm"))
    const openConfirm = async () => {
      await page.getByTestId("record-detail-more").click()
      await page.getByTestId("record-detail-delete").click({ scroll: "none" })
      await openedOverlay(parts.popup)
      await expect(parts.action).toBeEnabled()
    }
    const change = async (patch: { name?: string; note?: string }) => {
      const before = await requested(page, "customers.get")
      await page.evaluate(([customer, values]) => window.__fdReference!.control.updateCustomer(customer as "cus_0001", values as { name: string }), [id, patch] as const)
      await expect.poll(() => requested(page, "customers.get")).toBeGreaterThan(before)
      await requestsEnd(page)
    }
    await openConfirm()
    await change({ name: "変更後の会社" })
    await expect(page.getByTestId("record-detail-title")).toHaveText("変更後の会社")
    await expectReviewed(page, parts, "元に戻せません")
    await parts.popup.getByRole("button", { name: "キャンセル" }).click()
    await expect(parts.popup).toHaveCount(0)

    await openConfirm()
    // メモだけの変更：版は進むが、確認が示しているものは変わらない。いまの版を送るため、削除できる
    await change({ note: "変更後のメモ" })
    await expectUnchanged(page, parts)
    await acceptsPointer(parts.action)
    await parts.action.click()
    await expect(parts.popup).toHaveCount(0)
    await expect.poll(() => page.evaluate((c) => window.__fdReference!.control.data().customers.some((r) => r.id === c), id)).toBe(false)
  })
})
