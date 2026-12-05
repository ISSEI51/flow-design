import { join } from "node:path"

import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { markFoundationCueFailure, saveFoundationCueFailure } from "./foundation-cue-failure-record"
import { collectPageErrors } from "./page-errors"

// Pages の共通の基盤の、ブラウザでの検品。検証画面（#/pages-foundation）で、個別のプレビューの枠（ReferencePreview）、
// ルーター、スコープの切り替え、検証用の操作、模擬のバックエンドの接続を確かめる。
// 模擬のバックエンドは、ページの中の window.__fdReference から操作する（応答の順序は、保留と解放で決める）。

// 捕捉されなかった例外と、製品のコードから出たコンソールのエラーを失敗にする（page-errors.ts）。
collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const HQ = "ws_hq"
const KYUSHU = "ws_kyushu"

async function open(page: Page, hash = "#/pages-foundation") {
  await page.goto(`/${hash}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}

async function openHome(page: Page) {
  await open(page)
  await expect(page.getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
  await expect(page.getByTestId("foundation-mrr")).not.toHaveText("")
}

/**
 * 模擬のバックエンドのデータから求めた、組織の値（画面の表示と照合する）。
 * restricted：閲覧を限った顧客を、顧客の件数に含めるか（customers.view-restricted の権限がある利用者だけが、一覧で閲覧できる）。
 * 集計値（契約企業数、契約数、MRR）は、権限にかかわらず、閲覧を限った顧客の契約を含む
 */
const expected = (page: Page, workspaceId: string, restricted = true) =>
  page.evaluate(
    ([ws, includeRestricted]) => {
      const data = window.__fdReference!.control.data()
      const today = "2026-11-25"
      const active = data.contracts.filter((k) => k.workspaceId === ws && k.startDate <= today && (k.endDate === null || k.endDate > today))
      const fee = (k: (typeof active)[number]) => k.segments.filter((s) => s.from <= today).at(-1)!.fee
      return {
        customers: data.customers.filter((c) => c.workspaceId === ws && c.status === "active" && (includeRestricted || !c.restricted)).length,
        activeCustomers: new Set(active.map((k) => k.customerId)).size,
        activeContracts: active.length,
        mrr: active.reduce((n, k) => n + fee(k), 0),
      }
    },
    [workspaceId, restricted] as const
  )

const count = (n: number, unit: string) => `${n.toLocaleString("ja-JP")}${unit}`

async function expectSummary(page: Page, workspaceId: string, restricted = true) {
  const v = await expected(page, workspaceId, restricted)
  await expect(page.getByTestId("foundation-customers")).toHaveText(count(v.customers, "件"))
  await expect(page.getByTestId("foundation-active-customers")).toHaveText(count(v.activeCustomers, "社"))
  await expect(page.getByTestId("foundation-active-contracts")).toHaveText(count(v.activeContracts, "件"))
  await expect(page.getByTestId("foundation-mrr")).toHaveText(count(v.mrr, "円"))
  return v
}

async function openVerify(page: Page) {
  const panel = page.getByTestId("reference-verify")
  if (!(await panel.evaluate((el) => (el as HTMLDetailsElement).open))) await panel.locator("summary").click()
  return panel
}

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

// 移動先の表の右の影（横にスクロールできることの表示）を、実際の横スクロールの余地と照合する（screenshots › capture）。
// - 余地は、製品の計算（scrollWidth − clientWidth と scrollLeft）を使わずに測る：表の実幅の右端（getBoundingClientRect の小数）と、
//   コンテナの内側の右端（枠線と縦のスクロールバーを除く）の差。スクロールした量も、この差に含まれる（この画面は左から右）。
// - 余地と、影の状態（data-scroll-end）と、影の計算上の opacity を、同じ evaluate で読む。
// - 横の位置（コンテナの scrollLeft）も同じ evaluate で読む。位置が変わっていないことの確認だけに使い、影の判定には使わない。
type EndCueSample = { room: number; left: number; scrollEnd: boolean | null; opacity: string }

function measureEndCue(cue: Element): EndCueSample {
  const area = cue.closest('[data-slot="table-scroll-area"]')
  const container = area?.querySelector<HTMLElement>('[data-slot="table-container"]') ?? null
  const table = container?.querySelector<HTMLElement>('[data-slot="table"]') ?? null
  let room = Number.NaN
  if (container && table) {
    const style = getComputedStyle(container)
    const borderLeft = parseFloat(style.borderLeftWidth) || 0
    const borderRight = parseFloat(style.borderRightWidth) || 0
    const scrollbar = Math.max(0, container.offsetWidth - container.clientWidth - borderLeft - borderRight)
    room = table.getBoundingClientRect().right - (container.getBoundingClientRect().right - borderRight - scrollbar)
  }
  return { room, left: container ? container.scrollLeft : Number.NaN, scrollEnd: area ? area.hasAttribute("data-scroll-end") : null, opacity: getComputedStyle(cue).opacity }
}

const readEndCue = (page: Page) => page.locator('[data-slot="table-scroll-cue"][data-edge="end"]').evaluate(measureEndCue)

// 閾値の出典は製品の実装（registry/patterns/table-scroll-area.tsx の useScrollEdges）：max = scrollWidth − clientWidth が 1 を超え、
// かつ scrollLeft が max − 1 より小さいときだけ、右の影を示す（右へスクロールできる余地が 1px を超えるとき）。docs/web/patterns/list-and-detail.md
// 「Table の横スクロール」は「スクロールできる方向にだけ示し、端に着いたら消す」と定め、1px の値は定めていない。
// 製品は整数に丸めた scrollWidth で測るため、余地が 1px より大きく 2px より小さい間は、どちらの状態も許す（opacity は状態と一致すること）。
// 不一致を文で返す（一致していれば空の配列）。
function endCueMismatches({ room, scrollEnd, opacity }: EndCueSample): string[] {
  if (!Number.isFinite(room) || scrollEnd === null) return [`表の幅か影の状態を読めない（余地 ${room}、data-scroll-end ${scrollEnd}）`]
  const shown = room >= 2 ? true : room <= 1 ? false : scrollEnd
  const mismatches: string[] = []
  if (scrollEnd !== shown) mismatches.push(`余地 ${room.toFixed(3)}px で data-scroll-end は${shown ? "ある" : "ない"}はず（実際は${scrollEnd ? "ある" : "ない"}）`)
  if (opacity !== (shown ? "1" : "0")) mismatches.push(`余地 ${room.toFixed(3)}px で右の影の opacity は ${shown ? "1" : "0"} のはず（実際は ${opacity}）`)
  return mismatches
}

// 狭い状態（幅 320px）：表は、フォントによらずコンテナを超える（1 列目と 4 列目の最小幅だけで 400px、コンテナは 288px）。
// 右の影と状態があること。復帰の後の「影が消える」の検品の前提になる。
function narrowEndCueMismatches(sample: EndCueSample): string[] {
  return [...(sample.room >= 2 ? [] : [`幅 320px で表がコンテナを超えていない（余地 ${sample.room}px）`]), ...endCueMismatches(sample)]
}

// 幅だけの変化への追従：横の位置を一度も動かさずに、幅だけを変えて、320px の右の影と状態が消えることを確かめる。
// - 1280px のコンテナ（912px）は、フォントによって表より狭い（例：Linux の CI で表 920.609px）。そこでは影が残るのが正しい。
// - そのため、320px の撮影と超過の確認の後、移動先の表を囲む本文の幅の上限（max-width）だけを一時的に外してから 1280px に戻す。
//   320px では上限に届かないので、外しても配置は変わらない。1280px ではコンテナが表より広くなり、フォントによらず表が収まる。
// - 横の位置は変わらないので、位置の変化による scroll の通知は起きない。影が消えるには、製品が幅の変化で測り直す必要がある。
// - 上限は、次の撮影の前に元の値へ戻す。
const contentCap = (page: Page) => page.locator('section[aria-labelledby="foundation-routes"]').locator("xpath=..")

// 横の位置が、上限を外す前に記録した値のままであること。
const leftMismatches = (sample: EndCueSample, left: number) => (sample.left === left ? [] : [`横の位置が変わった（${left} から ${sample.left}）`])

// 上限を外した 1280px：表がコンテナに収まり（余地 1px 以下）、横の位置が変わらず、右の影と状態が消えていること。
function widthOnlyClearedMismatches(sample: EndCueSample, left: number): string[] {
  return [...(sample.room <= 1 ? [] : [`幅の上限を外した 1280px で表がコンテナに収まっていない（余地 ${sample.room}px）`]), ...leftMismatches(sample, left), ...endCueMismatches(sample)]
}

// 上限を戻した 1280px（自然な配置）：横の位置が変わらず、右の影と状態が実際の余地と一致すること。
function naturalEndCueMismatches(sample: EndCueSample, left: number): string[] {
  return [...leftMismatches(sample, left), ...endCueMismatches(sample)]
}

test.describe("foundation verification screen", { tag: "@webkit" }, () => {
  test("shows the shared data of the signed-in organization, computed from the mock backend", async ({ page }) => {
    await openHome(page)
    await expect(page.getByTestId("foundation-context")).toHaveText("本社営業部、2026/11/25時点")
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_sato@ws_hq")
    // 画面の内容は、main の landmark の中にある（検証用の操作は、その外）
    await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
    await expect(page.getByRole("main").getByTestId("reference-verify")).toHaveCount(0)
    const v = await expectSummary(page, HQ)
    // 契約数と契約企業数は別の値（1 つの顧客が複数の契約を持つ）
    expect(v.activeContracts).toBeGreaterThan(v.activeCustomers)
    expect(await noHorizontalScroll(page)).toBe(true)
  })

  test("lists the 20 destinations; the catalog has a Pages group", async ({ page }) => {
    await openHome(page)
    const rows = page.getByTestId("foundation-routes").locator("tbody tr")
    await expect(rows).toHaveCount(20)
    await expect(rows.first()).toHaveAttribute("data-route", "dashboard.strategic")
    await expect(rows.last()).toHaveAttribute("data-route", "admin.roles")
    // プレビューの一覧（ほかのページの上部）に、Pages の分類とリンクがある
    await page.goto("/#/button")
    await expect(page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "共通の基盤の検証画面" })).toHaveAttribute("href", "#/pages-foundation")
  })
})

test.describe("shared data stays consistent", () => {
  test("registering a customer does not change MRR; registering a contract does", async ({ page }) => {
    await openHome(page)
    const before = await expectSummary(page, HQ)
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("検証用の顧客 1を登録しました。契約がないため、MRR は変わりません。")
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(before.customers + 1, "件"))
    await expect(page.getByTestId("foundation-mrr")).toHaveText(count(before.mrr, "円"))
    await expect(page.getByTestId("foundation-active-customers")).toHaveText(count(before.activeCustomers, "社"))
    await page.getByTestId("foundation-create-contract").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("検証用の顧客 1の契約（スタンダード、月額 79,800円）を登録しました。")
    await expect(page.getByTestId("foundation-mrr")).toHaveText(count(before.mrr + 79_800, "円"))
    await expect(page.getByTestId("foundation-active-customers")).toHaveText(count(before.activeCustomers + 1, "社"))
    await expect(page.getByTestId("foundation-active-contracts")).toHaveText(count(before.activeContracts + 1, "件"))
    // 画面の値は、模擬のバックエンドのデータから求めた値と一致する
    await expectSummary(page, HQ)
  })

  test("an operation the role does not allow is disabled with its reason, stays focusable, and sends nothing", async ({ page }) => {
    await openHome(page)
    const before = await expected(page, HQ)
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-user").selectOption("usr_tanaka")
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_tanaka@ws_hq")
    await expect(page.getByTestId("foundation-mrr")).not.toHaveText("")
    const button = page.getByTestId("foundation-create-customer")
    // 無効にした操作は、フォーカスでき、理由が関連付けられている（押しても、要求を送らない）
    await expect(button).toHaveAttribute("aria-disabled", "true")
    await expect(button).toHaveAccessibleDescription("この操作には「顧客を登録」の権限が必要です")
    await button.focus()
    await expect(button).toBeFocused()
    await button.click({ force: true })
    expect(await page.evaluate(() => window.__fdReference!.control.requests("customers.create").length)).toBe(0)
    expect((await expected(page, HQ)).customers).toBe(before.customers)
  })

  test("the role changed after the screen was shown: the latest authorization is checked right before sending", async ({ page }) => {
    await openHome(page)
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_takahashi"))
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_takahashi@ws_hq")
    const button = page.getByTestId("foundation-create-customer")
    await expect(button).toBeEnabled()
    // 認可の取得し直しの応答を保留したまま、ほかの管理者が権限を外す
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("access.get")
      c.setMemberRole("ws_hq", "usr_takahashi", "rol_hq_viewer")
    })
    // 再確認中は、操作を無効にする（前の権限で送らない）
    await expect(button).toHaveAttribute("aria-disabled", "true")
    await expect(button).toHaveAccessibleDescription("最新の権限を確認しています")
    await button.click({ force: true })
    expect(await page.evaluate(() => window.__fdReference!.control.requests("customers.create").length)).toBe(0)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("access.get")
      await c.release({ kind: "access.get" })
    })
    await expect(button).toHaveAccessibleDescription("この操作には「顧客を登録」の権限が必要です")
  })

  test("keyboard: the focus stays on the button while and after registering", async ({ page }) => {
    await openHome(page)
    const before = await expected(page, HQ)
    const button = page.getByTestId("foundation-create-customer")
    await button.focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("foundation-notice")).toHaveText("検証用の顧客 1を登録しました。契約がないため、MRR は変わりません。")
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(before.customers + 1, "件"))
    // 登録と、その後の取得し直しの間も、フォーカスはボタンに残る（body に移らない）
    await expect(button).toBeFocused()
    // 集計の取得に失敗しても、顧客の登録は続けられ、フォーカスは移らない
    await page.evaluate(() => window.__fdReference!.control.setServiceHealth("analytics", "outage"))
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("foundation-notice")).toContainText("検証用の顧客 2を登録しました。")
    await expect(page.getByTestId("foundation-error")).toBeVisible()
    await expect(button).toBeFocused()
    await expect(button).toBeEnabled()
  })

  test("a lost response is unknown, not a failure: nothing is resent until the status is checked with the same operation ID", async ({ page }) => {
    await openHome(page)
    const before = await expected(page, HQ)
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.create", "network-after"))
    const button = page.getByTestId("foundation-create-customer")
    await button.click()
    // 結果が不明：失敗（destructive）としてではなく、確かめる操作のある注意（warning）の Alert で示す。次の登録は、確認するまで止める
    const unknown = page.getByTestId("foundation-unknown")
    await expect(unknown).toContainText("登録されたかを確認できていません")
    await expect(unknown).toContainText("「登録されたかを確認」で確かめてください。")
    await expect(unknown).toHaveAttribute("data-variant", "warning")
    await expect(unknown).toHaveAttribute("role", "alert")
    await expect(page.getByTestId("foundation-alert")).toHaveText("")
    await expect(page.getByTestId("foundation-notice")).toHaveText("")
    // 操作の後も、フォーカスは押したボタンに残る
    await expect(button).toBeFocused()
    await expect(button).toHaveAttribute("aria-disabled", "true")
    await expect(button).toHaveAccessibleDescription("登録されたかを確認するまで、次の登録はできません")
    await button.click({ force: true })
    expect(await page.evaluate(() => window.__fdReference!.control.requests("customers.create").length)).toBe(1)
    // 照会にも失敗した場合は、不明のまま
    await page.evaluate(() => window.__fdReference!.control.failNext("operations.status", "network-before"))
    await page.getByTestId("foundation-check-unknown").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("確認できませんでした。時間をおいて、もう一度確認してください。")
    await expect(unknown).toBeVisible()
    await expect(button).toHaveAttribute("aria-disabled", "true")
    // 同じ operationId で照会する：サーバーでは処理されていた
    await page.getByTestId("foundation-check-unknown").focus()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("foundation-notice")).toHaveText("検証用の顧客 1は、登録されていました。")
    await expect(page.getByTestId("foundation-check-unknown")).toHaveCount(0)
    await expect(button).toBeEnabled()
    // 「登録されたかを確認」のボタンはなくなる。フォーカスを、次の操作へ移す（body に残さない）
    await expect(button).toBeFocused()
    const log = await page.evaluate(() => {
      const c = window.__fdReference!.control
      return { create: c.requests("customers.create").map((r) => r.operationId), status: c.requests("operations.status").map((r) => r.key) }
    })
    expect(log.create.length).toBe(1)
    expect(log.status).toEqual([log.create[0], log.create[0]])
    expect((await expected(page, HQ)).customers).toBe(before.customers + 1)
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(before.customers + 1, "件"))
    // 登録されていた顧客に、契約を登録できる（照会の結果を、画面の状態に反映している）
    await page.getByTestId("foundation-create-contract").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("検証用の顧客 1の契約（スタンダード、月額 79,800円）を登録しました。")
  })

  test("a request that never reached the server is found not processed and can be registered again", async ({ page }) => {
    await openHome(page)
    const before = await expected(page, HQ)
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.create", "network-before"))
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-unknown")).toBeVisible()
    await page.getByTestId("foundation-check-unknown").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("登録されていませんでした。もう一度登録できます。")
    await expect(page.getByTestId("foundation-create-customer")).toBeFocused()
    expect((await expected(page, HQ)).customers).toBe(before.customers)
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-notice")).toHaveText("検証用の顧客 1を登録しました。契約がないため、MRR は変わりません。")
    expect((await expected(page, HQ)).customers).toBe(before.customers + 1)
    // 届いていなかった要求の送り直しは、同じ内容を、同じ operationId で送る（新しい要求にしない）
    const ids = await page.evaluate(() => window.__fdReference!.control.requests("customers.create").map((r) => r.operationId))
    expect(ids.length).toBe(2)
    expect(ids[1]).toBe(ids[0])
    // 結果が確定した後の登録は、別の要求（新しい operationId）
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-notice")).toContainText("検証用の顧客 2を登録しました。")
    const next = await page.evaluate(() => window.__fdReference!.control.requests("customers.create").map((r) => r.operationId))
    expect(next[2]).not.toBe(ids[0])
  })
})

test.describe("scope changes", () => {
  test("switching the organization shows only that organization's data", async ({ page }) => {
    await openHome(page)
    const hq = await expectSummary(page, HQ)
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-workspace").selectOption(KYUSHU)
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await expect(page.getByTestId("foundation-context")).toHaveText("九州支店、2026/11/25時点")
    // 佐藤は、九州支店では閲覧者：閲覧を限った顧客は、顧客の件数に含まれない（集計値には含まれる）
    const kyushu = await expectSummary(page, KYUSHU, false)
    expect((await expected(page, KYUSHU)).customers).toBeGreaterThan(kyushu.customers)
    expect(kyushu.mrr).not.toBe(hq.mrr)
    expect(kyushu.customers).toBeLessThan(hq.customers)
  })

  test("A → B → A: late responses of the first A and of B are not shown", async ({ page }) => {
    await openHome(page)
    const hq = await expected(page, HQ)
    const panel = await openVerify(page)
    const held = (ws: string) => page.evaluate((w) => window.__fdReference!.control.held().filter((h) => h.workspaceId === w).length, ws)
    // 集計の応答を保留してから、本社（取得し直し）→ 九州 → 本社と切り替える
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("analytics.values")
      // 本社営業部のデータを変えて、最初の A の取得し直しを始めさせる（この応答は、変更の前の MRR を持つ）
      c.updateCustomer("cus_0002", { note: "取得し直しのきっかけ" })
    })
    await expect.poll(() => held(HQ)).toBe(1)
    await panel.getByTestId("reference-verify-workspace").selectOption(KYUSHU)
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await expect.poll(() => held(KYUSHU)).toBe(1)
    // 九州支店を表示している間に、本社営業部の契約中の顧客が 1 件なくなる（最初の A の応答と、最後の A の応答で、MRR が異なる）
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      const data = c.data()
      const target = data.contracts.find((k) => k.workspaceId === "ws_hq" && k.endDate === null && k.startDate <= "2026-11-25")!
      c.deleteCustomer(target.customerId)
    })
    const final = await expected(page, HQ)
    expect(final.mrr).toBeLessThan(hq.mrr)
    // 取得中は、前のスコープの値を表示しない。読み込み中であることを、支援技術に伝える
    await expect(page.getByTestId("foundation-mrr")).not.toContainText("円")
    await expect(page.getByTestId("foundation-summary")).toHaveAttribute("aria-busy", "true")
    await expect(page.getByTestId("foundation-data").getByText("読み込み中")).toBeAttached()
    await panel.getByTestId("reference-verify-workspace").selectOption(HQ)
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_sato@ws_hq")
    await expect.poll(() => held(HQ)).toBe(2)
    // 最初の A、B の順に解放する。どちらも、現在の画面（2 回目の A）には反映されない
    const [first, second] = await page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.workspaceId === "ws_hq").map((h) => h.seq))
    await page.evaluate(async (seq) => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({ seq })
      await c.release({ workspaceId: "ws_kyushu" })
    }, first)
    await expect(page.getByTestId("foundation-mrr")).not.toContainText("円")
    await expect(page.getByTestId("foundation-context")).toHaveText("本社営業部")
    await page.evaluate((seq) => window.__fdReference!.control.release({ seq }), second)
    await expect(page.getByTestId("foundation-mrr")).toHaveText(count(final.mrr, "円"))
    await expect(page.getByTestId("foundation-context")).toHaveText("本社営業部、2026/11/25時点")
  })

  test("losing the session hides the data at once; signing in again shows it", async ({ page }) => {
    await openHome(page)
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-expire").click()
    await expect(page.getByTestId("foundation-signed-out")).toContainText("ログインしていません。")
    await expect(page.getByTestId("foundation-data")).toHaveCount(0)
    // 前の利用者の組織の名前と値を、画面に残さない（検証用の操作の選択肢を除く）
    await expect(page.getByTestId("reference-home")).not.toContainText("本社営業部")
    await expect(page.getByTestId("reference-home")).not.toContainText("円")
    await panel.getByTestId("reference-verify-user").selectOption("usr_watanabe")
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_watanabe@ws_kyushu")
    await expectSummary(page, KYUSHU)
    // 組織に所属していない利用者
    await panel.getByTestId("reference-verify-user").selectOption("usr_nakamura")
    await expect(page.getByTestId("foundation-signed-out")).toContainText("この利用者は、組織に所属していません。")
  })

  test("losing the selected organization is shown as such, with the organizations that can be chosen", async ({ page }) => {
    await openHome(page)
    await page.evaluate(() => window.__fdReference!.control.setMemberStatus("ws_hq", "usr_sato", "deactivated"))
    // 佐藤は、九州支店には所属している。「組織に所属していません」とは表示しない
    const notice = page.getByTestId("reference-workspace-lost")
    await expect(notice.getByRole("heading", { level: 1 })).toHaveText("この組織を利用できなくなりました")
    await expect(page.getByTestId("foundation-signed-out")).toHaveCount(0)
    await expect(page.getByTestId("foundation-data")).toHaveCount(0)
    await notice.getByRole("button", { name: "九州支店に切り替える" }).click()
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await expectSummary(page, KYUSHU, false)
  })

  test("an authorization change by another administrator is picked up without a reload", async ({ page }) => {
    await openHome(page)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.signInAs("usr_takahashi")
    })
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_takahashi@ws_hq")
    await expect(page.getByTestId("foundation-mrr")).not.toHaveText("")
    // ほかの管理者が、分析の閲覧の権限のないロールに変えた：集計は、新しい認可で取得し直して拒否される
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.setRolePermissions("rol_hq_member", ["customers.view"])
    })
    await expect(page.getByTestId("foundation-error")).toBeVisible()
    await expect(page.getByTestId("foundation-mrr")).toHaveCount(0)
  })
})

test.describe("typed destinations and the router", () => {
  test("an unconnected destination is shown as a verification notice with its route and conditions", async ({ page }) => {
    await openHome(page)
    await page.getByTestId("foundation-routes").getByRole("link", { name: "Drill-down Detail" }).click()
    const notice = page.getByTestId("reference-unconnected")
    await expect(notice).toHaveAttribute("data-route", "analytics.drill-down")
    await expect(notice.getByRole("heading", { level: 1 })).toHaveText("「明細」の画面は、このプレビューに接続していません")
    await expect(notice.getByRole("heading", { level: 1 })).toBeFocused()
    await expect(notice).toContainText("Drill-down Detail（analytics.drill-down）")
    await expect(page.getByTestId("reference-unconnected-params")).toHaveText("metricchurned-contractsfrom2026-10-01to2026-10-31planslightsourceanalytics.overview")
    expect(new URL(page.url()).hash).toBe("#/pages-foundation?route=analytics.drill-down&metric=churned-contracts&from=2026-10-01&to=2026-10-31&plans=light&source=analytics.overview")
    // 前の画面に戻る：開いたリンクにフォーカスを戻す（一覧への復帰）
    const link = page.getByTestId("foundation-routes").getByRole("link", { name: "Drill-down Detail" })
    await page.getByTestId("reference-unconnected-back").click()
    await expect(page.getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
    expect(new URL(page.url()).hash).toBe("#/pages-foundation")
    await expect(link).toBeFocused()
    // ブラウザの進む・戻る
    await page.goForward()
    await expect(notice).toHaveAttribute("data-route", "analytics.drill-down")
    await page.goBack()
    await expect(page.getByTestId("foundation-routes")).toBeVisible()
    await expect(link).toBeFocused()
  })

  test("a destination opened directly is parsed from the URL; unknown values are dropped", async ({ page }) => {
    await open(page, "#/pages-foundation?route=data.detail&customerId=cus_0042&tab=contracts&password=secret")
    const notice = page.getByTestId("reference-unconnected")
    await expect(notice).toHaveAttribute("data-route", "data.detail")
    await expect(page.getByTestId("reference-unconnected-params")).toHaveText("customerIdcus_0042tabcontracts")
    await expect(notice).not.toContainText("secret")
    // 直接開いた画面からの「前の画面に戻る」は、このプレビューの最初の画面へ移動する
    await page.getByTestId("reference-unconnected-back").click()
    await expect(page.getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
  })

  test("a URL that is not a defined destination is reported, not silently replaced", async ({ page }) => {
    await open(page, "#/pages-foundation?route=data.detail")
    await expect(page.getByTestId("reference-invalid-destination")).toBeVisible()
    await expect(page.getByTestId("reference-invalid-destination").getByRole("heading", { level: 1 })).toHaveText("この URL は、定義された移動先ではありません")
    await page.getByRole("button", { name: "最初の画面を開く" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
  })

  test("a signed-in destination opened without a session leads to the sign-in destination with a return target", async ({ page }) => {
    await open(page, "#/pages-foundation?route=data.edit&customerId=cus_0001")
    await expect(page.getByTestId("reference-unconnected")).toHaveAttribute("data-route", "data.edit")
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    const notice = page.getByTestId("reference-unconnected")
    await expect(notice).toHaveAttribute("data-route", "auth.sign-in")
    // 要求した画面を置き換えた理由と、次にできる操作を示す。戻る操作と、同じ表示に戻るだけの操作は置かない
    await expect(page.getByTestId("reference-unconnected-reason")).toHaveText("ログインの有効期限が切れたため、ログインの画面を移動先にしました。")
    await expect(page.getByTestId("reference-unconnected-guidance")).toHaveText("下の「検証用の操作」で利用者を選ぶと、ログインした状態になります。")
    await expect(page.getByTestId("reference-unconnected-back")).toHaveCount(0)
    await expect(page.getByTestId("reference-unconnected-start")).toHaveCount(0)
    await expect(page.getByTestId("reference-unconnected-params")).toHaveText("returnToroute=data.edit&customerId=cus_0001reasonexpired")
    // ログインし直すと、元の移動先に戻る
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato"))
    await expect(page.getByTestId("reference-unconnected")).toHaveAttribute("data-route", "data.edit")
  })
})

test.describe("verification controls", () => {
  test("the mock clock is fixed and moves only when advanced", async ({ page }) => {
    await openHome(page)
    const panel = await openVerify(page)
    await expect(panel.getByTestId("reference-verify-now")).toHaveText("2026/11/25 10:00:00（日本時間）")
    await panel.getByTestId("reference-verify-minute").click()
    await expect(panel.getByTestId("reference-verify-now")).toHaveText("2026/11/25 10:01:00（日本時間）")
    // 実時間が経っても、進まない
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(panel.getByTestId("reference-verify-now")).toHaveText("2026/11/25 10:01:00（日本時間）")
  })

  test("a partial outage fails only that feature and recovers after a retry", async ({ page }) => {
    await openHome(page)
    const hq = await expected(page, HQ)
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-component").selectOption("analytics")
    await panel.getByTestId("reference-verify-health").selectOption("outage")
    // 取得し直すきっかけ（顧客の登録）：顧客の登録は成功し、集計の取得だけが失敗する
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-notice")).toContainText("検証用の顧客 1を登録しました。")
    await expect(page.getByTestId("foundation-error")).toBeVisible()
    // 無関係な機能（顧客の登録）は、使えるまま
    await expect(page.getByTestId("foundation-create-customer")).toBeEnabled()
    await panel.getByTestId("reference-verify-health").selectOption("operational")
    await page.getByTestId("foundation-error").getByRole("button", { name: "再試行" }).click()
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(hq.customers + 1, "件"))
  })

  test("offline: the request is not delivered and nothing is registered; reset restores the seeded data", async ({ page }) => {
    await openHome(page)
    const before = await expectSummary(page, HQ)
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(before.customers + 1, "件"))
    const panel = await openVerify(page)
    await panel.getByTestId("reference-verify-offline").check()
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-unknown")).toBeVisible()
    expect((await expected(page, HQ)).customers).toBe(before.customers + 1)
    await panel.getByTestId("reference-verify-offline").uncheck()
    await panel.getByTestId("reference-verify-reset").click()
    await expectSummary(page, HQ)
    await expect(page.getByTestId("foundation-customers")).toHaveText(count(before.customers, "件"))
    await expect(panel.getByTestId("reference-verify-offline")).not.toBeChecked()
  })
})

test.describe("layout", () => {
  test("no horizontal page scroll at 320px; the route table scrolls inside its own area", async ({ page, isMobile }) => {
    test.skip(isMobile, "幅 320px の検品は、desktop の project で viewport を変えて行う")
    await page.setViewportSize({ width: 320, height: 700 })
    await openHome(page)
    expect(await noHorizontalScroll(page)).toBe(true)
    await openVerify(page)
    expect(await noHorizontalScroll(page)).toBe(true)
    await page.getByTestId("foundation-routes").getByRole("link", { name: "Record Detail" }).click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    expect(await noHorizontalScroll(page)).toBe(true)
  })
})

// ------------------------------------------------------------------ スクリーンショット
// 範囲：Desktop 1280（既定）と 1440、幅 320px、Pixel 7、WebKit（デスクトップと iPhone 15）。
// 状態：初期の表示、検証用の操作、権限のない利用者、読み込み中、結果が不明、接続していない移動先、ログインしていない状態、
// 枠の状態（組織を利用できなくなった、再認証）。保存した画像は、目視で確かめる（preview/screenshots/。Git の管理外）
test.describe("screenshots", { tag: "@webkit" }, () => {
  // capture の幅を戻した後の断言が失敗したときだけ、失敗の後の寸法と影の状態を結果のディレクトリへ保存する（本体とは別の時間枠）
  test.afterEach(async ({ page }, info) => saveFoundationCueFailure(page, info))
  test("capture", async ({ page, isMobile }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await page.emulateMedia({ reducedMotion: "reduce" })
    const shot = async (name: string) => page.screenshot({ path: `${dir}/pages-foundation-${name}.png`, fullPage: true })
    await openHome(page)
    await shot("home")
    // 幅の違い（データを変える前に撮る）
    const initial = page.viewportSize()!
    if (!isMobile) {
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 900 })
        await expect(page.getByTestId("foundation-mrr")).toBeVisible()
        await shot(`home-${width}`)
        // 狭い状態では、表がコンテナを超え、右の影と状態があること（撮影の後に確かめる。撮影の時点は変えない）
        if (width === 320) await expect.poll(async () => narrowEndCueMismatches(await readEndCue(page)), { timeout: 5000 }).toEqual([])
      }
      // 幅だけの変化への追従（contentCap の説明を参照）：320px のまま横の位置を記録し、本文の幅の上限だけを外す。
      const left = (await readEndCue(page)).left
      const cap = await contentCap(page).evaluate((el) => {
        const original = { style: el.getAttribute("style"), maxWidth: getComputedStyle(el).maxWidth }
        el.style.maxWidth = "none"
        return original
      })
      expect(cap.maxWidth).not.toBe("none")
      await page.setViewportSize(initial)
      // 幅を戻した後（上限なし）：表が収まり、横の位置が変わらず、320px の右の影と状態が消えること（元の回帰の保証）。
      // 計算上の opacity だけが期待と同じでも、影の状態が違えば撮影へ進まない。
      await expect.poll(async () => widthOnlyClearedMismatches(await readEndCue(page), left), { timeout: 5000 }).toEqual([])
        // 失敗したときだけ印を残し、元の失敗をすぐに投げる（記録は下の afterEach で行う）
        .catch((error: unknown) => markFoundationCueFailure(info, error))
      // 本文の幅の上限を元の値へ戻す（次の撮影の配置を変えない）。戻した後の自然な 1280px で、右の影と状態が、同じ evaluate で測った
      // 実際の余地と一致すること。
      // - 表がコンテナに収まる（余地 1px 以下）：影と状態はない。
      // - 表がフォントの幅でコンテナを超える（余地 2px 以上。例：Linux の CI で 8.609px）：影と状態がある（これも、横の位置を変えない幅だけの変化）。
      expect(await contentCap(page).evaluate((el, style) => {
        if (style === null) el.removeAttribute("style")
        else el.setAttribute("style", style)
        return { style: el.getAttribute("style"), maxWidth: getComputedStyle(el).maxWidth }
      }, cap.style)).toEqual(cap)
      await expect.poll(async () => naturalEndCueMismatches(await readEndCue(page), left), { timeout: 5000 }).toEqual([])
        .catch((error: unknown) => markFoundationCueFailure(info, error))
    }
    const panel = await openVerify(page)
    await shot("verify-open")
    // 権限のない利用者（閲覧者）：操作は、理由つきの無効の表示。権限の確認と、値の取得が終わってから撮る
    await panel.getByTestId("reference-verify-user").selectOption("usr_tanaka")
    await expect(page.getByTestId("foundation-data")).toHaveAttribute("data-scope", "usr_tanaka@ws_hq")
    await expect(page.getByTestId("foundation-create-customer")).toHaveAccessibleDescription("この操作には「顧客を登録」の権限が必要です")
    await expect(page.getByTestId("foundation-mrr")).not.toHaveText("")
    await shot("restricted")
    // 読み込み中：集計の応答を保留して、利用者を切り替える
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await panel.getByTestId("reference-verify-user").selectOption("usr_sato")
    await expect(page.getByTestId("foundation-summary").locator('[data-slot="skeleton"]').first()).toBeVisible()
    await shot("loading")
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({ kind: "analytics.values" })
    })
    await expect(page.getByTestId("foundation-mrr")).not.toHaveText("")
    // 結果が不明
    await page.evaluate(() => window.__fdReference!.control.failNext("customers.create", "network-after"))
    await page.getByTestId("foundation-create-customer").click()
    await expect(page.getByTestId("foundation-unknown")).toBeVisible()
    await shot("unknown")
    // 接続していない移動先
    await page.getByTestId("foundation-routes").getByRole("link", { name: "Drill-down Detail" }).click()
    await expect(page.getByTestId("reference-unconnected")).toBeVisible()
    await shot("unconnected")
    if (isMobile) return
    // ログインしていない状態（幅 320px）
    await page.setViewportSize({ width: 320, height: 900 })
    await page.goBack()
    await expect(page.getByRole("heading", { level: 1, name: "Pages の共通の基盤" })).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await expect(page.getByTestId("foundation-signed-out")).toBeVisible()
    await shot("signed-out-320")
  })

  test("capture the frame states", async ({ page }, info) => {
    const dir = join(info.project.testDir, "..", "screenshots", info.project.name)
    await page.emulateMedia({ reducedMotion: "reduce" })
    const shot = async (name: string) => page.screenshot({ path: `${dir}/pages-foundation-${name}.png`, fullPage: true })
    await open(page, "#/pages-foundation-harness")
    await page.getByTestId("harness-open-edit").click()
    await page.getByTestId("harness-input").fill("未保存の入力")
    await page.getByTestId("harness-to-list").click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    // 開く動き（不透明度）が終わってから撮る。Alert Dialog は表示領域に固定されるため、ページ全体ではなく、表示領域を撮る
    await expect(page.getByRole("alertdialog")).toHaveCSS("opacity", "1")
    await page.screenshot({ path: `${dir}/pages-foundation-frame-confirm.png` })
    await page.getByRole("alertdialog").getByRole("button", { name: "編集を続ける" }).click()
    // セッションを失った：再認証の画面
    await page.evaluate(() => window.__fdReference!.control.expireSession())
    await expect(page.getByTestId("harness-reauth")).toBeVisible()
    await shot("frame-reauth")
    await page.getByTestId("harness-reauth-submit").click()
    await expect(page.getByTestId("harness-edit")).toBeVisible()
    // 選んでいる組織の所属を失った
    await page.evaluate(() => window.__fdReference!.control.setMemberStatus("ws_hq", "usr_sato", "deactivated"))
    await expect(page.getByTestId("reference-workspace-lost")).toBeVisible()
    await shot("frame-workspace-lost")
  })
})
