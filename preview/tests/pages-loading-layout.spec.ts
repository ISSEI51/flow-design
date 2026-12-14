import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { collectPageErrors } from "./page-errors"

// item 45（v0.1.2）：読み込み中に見えて押せる操作が、読み込みの後に動かないこと。
//
// 方法：ページの最初の取得の前に、読み取りの要求をすべて保留する（初期化のスクリプトで、模擬のバックエンドが作られた時点に hold する）。
// 保留した要求を、受け付けた順に 1 種類ずつ解放する（item 45 の測定と同じ順序）。各段階で、見えて押せる操作の位置を記録し、
// 最初に見えた位置と、すべての取得が終わった後の位置を比べる。許すのは 1px 以下（小数の丸め）だけ。
// 位置は文書の座標（スクロールの位置を足す）。検証用の操作（reference-verify。プレビュー専用）は対象にしない。
//
// 修正の前（main の bf79aab2 と fd0b7926）では、各ページで次の操作が動いた（evidence: flow-design-evidence/item45-loading-layout）。
// - Profile Settings：「パスワードを変更」（1280px で 117.7px、393px で 248.2px）
// - Analysis Overview、Comparison Report：期間などの条件の操作（見出しの条件の文が後から入る）、推移の操作、内訳
// - Strategic Dashboard：「プラン」の絞り込み（地域の絞り込みが後から入る）、推移の操作、内訳の行
// - Operational Dashboard：承認と却下（対応が必要な事項が後から増える）、「自動で更新」と「最新の情報に更新」（更新の時刻が後から入る）
// - Data List：列の見出しの並べ替え（列の幅、一覧の取得中の理由の行）
// - Member Management：「状態」の絞り込み（ロールの絞り込みが後から入る）、列の見出しと行の操作（選択の列が後から入る）
// - Record Create：キャンセルと登録（権限の確認中の理由の行）
// 修正の前の製品（main の 919e036c の製品のファイル）では、この spec の 60 件のうち 56 件が失敗した
// （通るのは、取得の失敗で理由を見える行に示す Data List の検品の 4 件。修正の前から示していた動作）

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
  }
}

const READ_KINDS = [
  "access.get", "analytics.values", "analytics.targets", "analytics.series", "analytics.operations", "analytics.details", "analytics.context",
  "analytics.bridge", "analytics.breakdown", "applications.list", "contracts.list", "customers.activity", "customers.get",
  "customers.list", "customers.owners", "customers.states", "imports.get", "jobs.get", "jobs.list", "members.list", "notifications.list",
  "onboarding.checklist", "roles.get", "roles.list", "settings.notifications.get", "settings.organization.get", "settings.preferences.get",
  "settings.profile.get", "system.status",
]

// 模擬のバックエンドが window に置かれた時点で（ページの最初の取得より前に）、要求を保留し、失敗を予約する
function controlOnCreate(setup: { hold?: string[]; failNext?: [string, string][]; hiddenChecklists?: string[] }) {
  let value: unknown
  Object.defineProperty(window, "__fdReference", {
    configurable: true,
    get: () => value,
    set: (
      v: {
        control: { hold: (kind: string) => void; failNext: (kind: string, mode: string) => void; data: () => { checklists: Record<string, { visibility: string; version: number }> } }
      } & { __held?: boolean }
    ) => {
      value = v
      if (v && !v.__held) {
        v.__held = true
        for (const k of setup.hold ?? []) v.control.hold(k)
        for (const [k, mode] of setup.failNext ?? []) v.control.failNext(k, mode)
        // 利用開始の準備の Checklist を閉じた状態にする（鍵は「利用者@組織」）
        for (const key of setup.hiddenChecklists ?? []) v.control.data().checklists[key] = { visibility: "hidden", version: 1 }
      }
    },
  })
}

type Box = { x: number; y: number }

// 見えて押せる操作の位置（文書の座標）。鍵は data-testid、名前、要素の種類と、同じ鍵の中の順番
function pressable(page: Page) {
  return page.evaluate(() => {
    const selector = "a[href], button, input, select, textarea, summary, [role=button], [role=combobox], [role=switch], [role=checkbox], [role=radio], [role=tab], [role=link], [role=menuitem], [tabindex]:not([tabindex='-1'])"
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return false
      const s = getComputedStyle(el)
      if (s.visibility !== "visible" || Number(s.opacity) === 0) return false
      if (el.closest("[inert], [hidden], [aria-hidden=true]")) return false
      const details = el.parentElement?.closest("details:not([open])")
      if (details && !(el.tagName === "SUMMARY" && el.parentElement === details)) return false
      return true
    }
    const disabled = (el: Element) => el.matches(":disabled") || el.getAttribute("aria-disabled") === "true"
    const scrollOf = (el: Element) => {
      let x = window.scrollX
      let y = window.scrollY
      // 文書のスクロール（window.scrollX、scrollY）は、scrollingElement の scrollLeft、scrollTop と同じ値のため、重ねて足さない
      for (let p = el.parentElement; p && p !== document.scrollingElement; p = p.parentElement) {
        x += p.scrollLeft
        y += p.scrollTop
      }
      return { x, y }
    }
    const all = [...document.querySelectorAll(selector)].filter((el) => !el.closest("[data-testid^=reference-verify], [data-testid^=reference-frame]"))
    // いちばん外側の操作だけ（操作の中の操作を数えない）
    const outer = all.filter((el) => !all.some((o) => o !== el && o.contains(el)))
    const seen = new Map<string, number>()
    const result: Record<string, Box> = {}
    for (const el of outer) {
      if (!visible(el) || disabled(el)) continue
      const id = el.closest("[data-testid]")?.getAttribute("data-testid") ?? ""
      const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40)
      const base = `${id}|${el.tagName.toLowerCase()}${el.getAttribute("role") ? `[${el.getAttribute("role")}]` : ""}|${name}`
      const n = seen.get(base) ?? 0
      seen.set(base, n + 1)
      const r = el.getBoundingClientRect()
      const s = scrollOf(el)
      result[`${base}#${n}`] = { x: Math.round((r.left + s.x) * 10) / 10, y: Math.round((r.top + s.y) * 10) / 10 }
    }
    return result
  })
}

const held = (page: Page) => page.evaluate(() => window.__fdReference?.control.held() ?? [])
const unsettled = (page: Page) => page.evaluate(() => (window.__fdReference?.control.requests() ?? []).filter((r) => !r.settled).length)

// 保留した要求の件数が 400ms 変わらなくなるまで待つ（ページが最初の取得を送り終える）
async function heldStable(page: Page) {
  let last = -1
  let since = Date.now()
  await expect
    .poll(async () => {
      const n = (await held(page)).length
      if (n !== last) {
        last = n
        since = Date.now()
      }
      return n > 0 && Date.now() - since >= 400
    }, { timeout: 10_000, intervals: [50] })
    .toBe(true)
}

/**
 * 保留した要求を受け付けた順に 1 種類ずつ解放し、見えて押せる操作が、最初に見えた位置から動かないことを確かめる。
 * 戻り値は、確かめた操作の数（0 の場合は、確かめたことにならない）
 */
async function expectNoMoves(page: Page, url: string, setup?: (page: Page) => Promise<void>, options: { hiddenChecklists?: string[] } = {}) {
  await page.addInitScript(controlOnCreate, { hold: READ_KINDS, hiddenChecklists: options.hiddenChecklists })
  await page.goto(url)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  if (setup) await setup(page)
  await heldStable(page)
  const first = new Map<string, Box>()
  const record = async () => {
    for (const [key, box] of Object.entries(await pressable(page))) if (!first.has(key)) first.set(key, box)
  }
  await record()
  for (let step = 0; step < 40; step++) {
    const next = (await held(page))[0]?.kind
    if (!next) break
    await page.evaluate(async (kind) => {
      const c = window.__fdReference!.control
      c.unhold(kind)
      await c.release({ kind })
    }, next)
    // 解放した応答の後の再取得（保留していない種類）が終わるまで待ってから、位置を記録する
    await expect.poll(() => unsettled(page).then(async (n) => n - (await held(page)).length), { timeout: 10_000 }).toBe(0)
    await record()
  }
  await page.evaluate(() => window.__fdReference!.control.unhold())
  await quiet(page)
  const last = await pressable(page)
  expect(movedBetween(first, last), "操作が、最初に見えた位置から動いた").toEqual([])
  return Object.keys(last).length
}

// すべての取得が終わり、読み込み中の領域がない状態が 600ms 続くまで待つ（入力の確認のように、400ms 待ってから送る要求を含めて終わる）
async function quiet(page: Page) {
  let quietSince = 0
  await expect
    .poll(async () => {
      const n = (await held(page)).length + (await unsettled(page)) + (await page.locator("[aria-busy=true]").count())
      if (n > 0) quietSince = 0
      else if (quietSince === 0) quietSince = Date.now()
      return quietSince > 0 && Date.now() - quietSince >= 600
    }, { timeout: 15_000, intervals: [50] })
    .toBe(true)
}

// 両方の時点で見えて押せる操作のうち、1px を超えて動いたもの
function movedBetween(first: Map<string, Box> | Record<string, Box>, last: Record<string, Box>) {
  return [...(first instanceof Map ? first : Object.entries(first))]
    .filter(([key]) => key in last)
    .map(([key, box]) => ({ key, dx: Math.round((last[key].x - box.x) * 10) / 10, dy: Math.round((last[key].y - box.y) * 10) / 10 }))
    .filter((m) => Math.abs(m.dx) > 1 || Math.abs(m.dy) > 1)
}

test.describe("loading does not move pressable controls @webkit", () => {
  test.describe.configure({ timeout: 90_000 })

  const pages: { name: string; url: string; control: string }[] = [
    { name: "Profile Settings", url: "/#/pages-profile-settings", control: "password-open" },
    { name: "Analysis Overview", url: "/#/pages-analysis-overview", control: "analytics-conditions" },
    { name: "Comparison Report", url: "/#/pages-comparison-report", control: "analytics-conditions" },
    { name: "Strategic Dashboard", url: "/#/pages-strategic-dashboard", control: "strategic-plan-filter" },
    { name: "Operational Dashboard", url: "/#/pages-operational-dashboard", control: "ops-refresh" },
    { name: "Data List", url: "/#/pages-data-list", control: "data-list-export" },
    { name: "Member Management", url: "/#/pages-member-management", control: "members-filter-status" },
    { name: "Record Create", url: "/#/pages-record-create", control: "record-create-cancel" },
    // Record Edit は対象にしない：読み込んだ会社名の確認中の行（SaveBlockerNotice の「会社名を確認しています」）が、確認の後に消え、
    // 393px でキャンセルと保存を 21px 動かす。入力の確認の表示の課題（item 43、PR #86 の残り）で扱う
  ]
  for (const p of pages) {
    test(`${p.name}: controls stay where they were first shown`, async ({ page }) => {
      const count = await expectNoMoves(page, p.url)
      // 確かめた操作がある（ページの主な操作が、読み込みの後に見えている）
      expect(count).toBeGreaterThan(0)
      await expect(page.getByTestId(p.control).first()).toBeVisible()
    })
  }

  test("Analysis Overview in English: controls stay where they were first shown", async ({ page }) => {
    await expectNoMoves(page, "/?locale=en#/pages-analysis-overview")
  })

  test("Reference Application, Profile: controls stay where they were first shown", async ({ page }) => {
    await expectNoMoves(page, "/#/reference-app?route=settings.profile", (p) => p.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never)))
    await expect(page.getByTestId("password-open")).toBeVisible()
  })

  // ホームの上の利用開始の準備（Checklist）は、置くかが取得の後に決まる。決まるまでは、ページを押せない読み込み中の状態にする（app-shell.tsx の LayoutPending）。
  // 修正の前は、Checklist（「利用開始の準備が完了しました」）が入ると、期間、比較、プランが 1280px で 109px、393px で 127px 下へ動いた
  const signInSato = (p: Page) => p.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never))
  test("Reference Application, home with the Getting Started card: nothing pressable moves when the card arrives", async ({ page }) => {
    await expectNoMoves(page, "/#/reference-app?route=dashboard.strategic", signInSato)
    await expect(page.getByTestId("getting-started")).toBeVisible()
    await expect(page.getByTestId("strategic-plan-filter")).toBeVisible()
    await expect(page.getByTestId("app-main")).not.toHaveAttribute("aria-busy", "true")
  })

  test("Reference Application, home without the Getting Started card: nothing pressable moves when the checklist state arrives", async ({ page }) => {
    await expectNoMoves(page, "/#/reference-app?route=dashboard.strategic", signInSato, { hiddenChecklists: ["usr_sato@ws_hq"] })
    await expect(page.getByTestId("getting-started")).toHaveCount(0)
    await expect(page.getByTestId("strategic-plan-filter")).toBeVisible()
    await expect(page.getByTestId("app-main")).not.toHaveAttribute("aria-busy", "true")
  })

  test("Reference Application, home: while the Getting Started state is unknown, the page shows its loading state with nothing pressable", async ({ page }) => {
    await page.addInitScript(controlOnCreate, { hold: ["onboarding.checklist"] })
    await page.goto("/#/reference-app?route=dashboard.strategic")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await signInSato(page)
    await expect.poll(async () => (await held(page)).some((h) => h.kind === "onboarding.checklist")).toBe(true)
    const main = page.getByTestId("app-main")
    await expect(main).toHaveAttribute("aria-busy", "true")
    await expect(page.locator("[data-layout-pending]")).toHaveAttribute("inert", "")
    // ページは描画したまま（見出しが見える）。押せる要素は Skeleton の見た目（文字を隠す）で、押せない
    await expect(page.getByRole("heading", { level: 1, name: "事業の状況" })).toBeAttached()
    const plan = page.getByTestId("strategic-plan-filter")
    await expect(plan).toBeAttached()
    expect(await plan.evaluate((el) => getComputedStyle(el).color)).toBe("rgba(0, 0, 0, 0)")
    expect(Object.keys(await pressable(page)).filter((k) => k.startsWith("strategic"))).toEqual([])
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("onboarding.checklist")
      await c.release({ kind: "onboarding.checklist" })
    })
    await expect(main).not.toHaveAttribute("aria-busy", "true")
    await expect(page.getByTestId("getting-started")).toBeVisible()
    await expect(plan).toBeEnabled()
    // 文字の色は、透明から色の遷移（transition-colors）で戻る。遷移の最初のフレームは透明のため、戻るまで待つ
    await expect.poll(() => plan.evaluate((el) => getComputedStyle(el).color)).not.toBe("rgba(0, 0, 0, 0)")
  })

  test("Reference Application, Operational Dashboard: controls stay where they were first shown", async ({ page }) => {
    await expectNoMoves(page, "/#/reference-app?route=dashboard.operational", (p) => p.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never)))
    await expect(page.getByTestId("ops-refresh")).toBeVisible()
  })
})

// 再取得が 200ms を超えると、AnalysisRegion は見出しの右の確保した場所に「更新中」を示す。表示中の結果の条件（staleLabel）は、
// 「更新中」を押して開く Popover と、領域の aria-describedby で示し、見出しの行に並べない。
// 修正の前は、条件の文が見出しの行に加わり、393px では見出しが 26〜30px 高くなり、下の操作が動いた
// （Reference Application の業務の状況のシステムの処理の一覧で 82px。evidence: flow-design-evidence/item45-loading-layout/diag-ops2、refresh-before）
test.describe("refreshing does not move pressable controls @webkit", () => {
  test.use({ viewport: { width: 393, height: 659 } })

  test("AnalysisRegion at 393 px: a refresh longer than 200 ms moves nothing; the shown result's conditions open from 更新中", async ({ page }) => {
    // Gallery の業務の状況（模擬の時計は実時間に合わせて進まない。ジョブの進行で、一覧の行の高さが変わらない）
    await page.goto("/#/pages-operational-dashboard")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("ops-job-list")).toBeVisible()
    await quiet(page)
    const before = await pressable(page)
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      for (const kind of ["analytics.operations", "applications.list", "jobs.list"]) c.hold(kind)
    })
    await page.getByTestId("ops-refresh").click()
    // 3 つの領域が再取得中で、200ms の後に「更新中」を示す
    await expect(page.locator("[data-slot=analysis-region-stale][data-visible]")).toHaveCount(3)
    expect(movedBetween(before, await pressable(page)), "更新中の表示で、操作が動いた").toEqual([])

    const jobs = page.getByTestId("ops-jobs")
    const trigger = jobs.locator("[data-slot=analysis-region-stale-trigger]")
    await expect(trigger).toHaveText("更新中")
    // 表示中の結果の条件は、見出しの行に見えない。領域と「更新中」の説明として関連付ける
    const label = jobs.locator("[data-slot=analysis-region-stale] [id^=analysis-region-stale-]")
    await expect(label).toHaveText(/^表示中：.+時点の結果$/)
    const text = await label.textContent()
    const id = await label.getAttribute("id")
    expect(await label.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(1)
    expect((await jobs.getAttribute("aria-describedby"))?.split(" ")).toContain(id)
    await expect(trigger).toHaveAttribute("aria-describedby", id!)
    await expect(trigger).not.toHaveAttribute("title")

    // 押すと、全文を Popover で示す（タッチ、キーボード）。開いても、操作は動かない
    await trigger.click()
    const detail = page.locator("[data-slot=analysis-region-stale-detail]")
    await expect(detail).toBeVisible()
    await expect(detail).toHaveText(text!)
    expect(movedBetween(before, await pressable(page)), "条件の Popover を開いて、操作が動いた").toEqual([])
    await page.keyboard.press("Escape")
    await expect(detail).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(detail).toHaveText(text!)

    // 再取得が終わると、Popover を閉じ、「更新中」を隠す。操作は、再取得の前の位置のまま
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold()
      await c.release({})
    })
    await expect(detail).toHaveCount(0)
    await expect(page.locator("[data-slot=analysis-region-stale][data-visible]")).toHaveCount(0)
    await quiet(page)
    expect(movedBetween(before, await pressable(page)), "再取得の後に、操作が動いた").toEqual([])
  })
})

// 読み込みと権限の確認の間だけの理由は、見える行に置かない（終わると消え、下の操作を動かすため）。理由を見せない間は、止めた操作の中に
// 読み込みの表示（loading、aria-busy）を置く。確定した理由（権限がない、取得の失敗）は、見える行に示す
test.describe("a reason that lasts only while loading is for assistive technology only, with a busy control; a final reason is visible @webkit", () => {
  const releaseAll = (page: Page, kind: string) =>
    page.evaluate(async (k) => {
      const c = window.__fdReference!.control
      c.unhold(k)
      await c.release({ kind: k })
    }, kind)

  test("Record Create: while access is checked, Create is busy and the reason is not a visible line", async ({ page }) => {
    await page.addInitScript(controlOnCreate, { hold: ["access.get"] })
    await page.goto("/#/pages-record-create")
    await expect.poll(async () => (await held(page)).some((h) => h.kind === "access.get")).toBe(true)
    const submit = page.getByTestId("record-create-submit")
    const blocked = page.getByTestId("record-create-blocked")
    await expect(blocked).toHaveText("権限を確認しています")
    await expect(blocked).toHaveClass(/sr-only/)
    await expect(submit).toHaveAttribute("aria-busy", "true")
    await expect(submit).toHaveAttribute("aria-describedby", /record-create-blocked/)
    const before = await submit.boundingBox()
    await releaseAll(page, "access.get")
    await expect(blocked).toHaveCount(0)
    await expect(submit).not.toHaveAttribute("aria-busy", "true")
    // 確認の後に、登録のボタンが動かない（理由の行が消えても）
    const after = await submit.boundingBox()
    expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(after!.x - before!.x)).toBeLessThanOrEqual(1)
  })

  test("Record Create: after the recheck, a missing permission is a visible reason", async ({ page }) => {
    await page.goto("/#/pages-record-create")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    const submit = page.getByTestId("record-create-submit")
    await expect(submit).toBeVisible()
    // 入力を始めた後に権限が変わった場合は、フォームを残す（入力を始める前は、ページが「権限がない」に変わる）
    await page.getByTestId("record-create-name").fill("検証用の会社")
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("access.get")
      c.setRolePermissions("rol_hq_owner", ["customers.view", "contracts.view"])
    })
    await expect.poll(async () => (await held(page)).some((h) => h.kind === "access.get")).toBe(true)
    const blocked = page.getByTestId("record-create-blocked")
    // 権限の変更の後の確認（loading または refreshing。どちらも確認が終わると消える理由）
    await expect(blocked).toHaveText(/^(最新の)?権限を確認しています$/)
    await expect(blocked).toHaveClass(/sr-only/)
    await expect(submit).toHaveAttribute("aria-busy", "true")
    await releaseAll(page, "access.get")
    await expect(blocked).toBeVisible()
    await expect(blocked).not.toHaveClass(/sr-only/)
    await expect(blocked).toContainText("権限が必要です")
    await expect(submit).not.toHaveAttribute("aria-busy", "true")
    await expect(submit).toHaveAttribute("aria-describedby", /record-create-blocked/)
  })

  test("Data List: while the list loads, Export is busy and its reason is not a visible line", async ({ page }) => {
    await page.addInitScript(controlOnCreate, { hold: ["customers.list"] })
    await page.goto("/#/pages-data-list")
    await expect.poll(async () => (await held(page)).some((h) => h.kind === "customers.list")).toBe(true)
    const exportButton = page.getByTestId("data-list-export")
    const pending = page.getByTestId("data-list-pending-reason")
    await expect(exportButton).toHaveAttribute("aria-busy", "true")
    await expect(pending).toHaveText("一覧を取得し終えるまで、エクスポートできません")
    await expect(pending).toHaveClass(/sr-only/)
    const id = await pending.getAttribute("id")
    await expect(exportButton).toHaveAttribute("aria-describedby", id!)
    await expect(page.getByTestId("data-list-restrictions")).toHaveCount(0)
    await releaseAll(page, "customers.list")
    await expect(exportButton).not.toHaveAttribute("aria-busy", "true")
    await expect(exportButton).toBeEnabled()
    await expect(pending).toHaveCount(0)
  })

  test("Data List: when the list cannot be loaded, the Export reason is a visible line", async ({ page }) => {
    await page.addInitScript(controlOnCreate, { failNext: [["customers.list", "unavailable"] as [string, string]] })
    await page.goto("/#/pages-data-list")
    await expect(page.getByTestId("data-list").locator("[data-fetch-status=error]")).toBeVisible()
    const exportButton = page.getByTestId("data-list-export")
    await expect(page.getByTestId("data-list-restrictions")).toContainText("一覧を取得し終えるまで、エクスポートできません")
    await expect(page.getByTestId("data-list-pending-reason")).toHaveCount(0)
    await expect(exportButton).not.toHaveAttribute("aria-busy", "true")
  })
})
