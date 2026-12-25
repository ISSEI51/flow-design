import { expect, test, type Locator, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { brokenWords, expectHeaderButtonsFixed, HEADER_CASES, openedOverlay, recordHeaderButtons, replaceText, visibleText } from "./helpers"
import { collectPageErrors } from "./page-errors"
import { expectSamePosition } from "./refetch-layout"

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
function controlOnCreate(setup: { hold?: string[]; failNext?: [string, string][]; failAlways?: [string, string][]; hiddenChecklists?: string[]; removePermissions?: [string, string][] }) {
  let value: unknown
  Object.defineProperty(window, "__fdReference", {
    configurable: true,
    get: () => value,
    set: (
      v: {
        control: {
          hold: (kind: string) => void
          failNext: (kind: string, mode: string) => void
          failAlways: (kind: string, mode: string) => void
          setRolePermissions: (roleId: string, permissions: string[]) => void
          data: () => { checklists: Record<string, { visibility: string; version: number }>; roles: { id: string; permissions: string[] }[] }
        }
      } & { __held?: boolean }
    ) => {
      value = v
      if (v && !v.__held) {
        v.__held = true
        for (const k of setup.hold ?? []) v.control.hold(k)
        for (const [k, mode] of setup.failNext ?? []) v.control.failNext(k, mode)
        for (const [k, mode] of setup.failAlways ?? []) v.control.failAlways(k, mode)
        // 利用開始の準備の Checklist を閉じた状態にする（鍵は「利用者@組織」）
        for (const key of setup.hiddenChecklists ?? []) v.control.data().checklists[key] = { visibility: "hidden", version: 1 }
        // ロールから権限を外す（[ロール, 権限]）
        for (const [roleId, permission] of setup.removePermissions ?? []) {
          const role = v.control.data().roles.find((r) => r.id === roleId)
          if (role) v.control.setRolePermissions(roleId, role.permissions.filter((p) => p !== permission))
        }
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

/** Comparison Report を、今月と期間の指定（2026/09/01〜2026/09/30）で比べる条件。見出しの下の行と、見出しの条件の文（集計の時刻）に文がある */
const CUSTOM_COMPARISON = "/#/pages-comparison-report?route=analytics.comparison&period=this-month&comparison=custom&compareFrom=2026-09-01&compareTo=2026-09-30"
/** Analysis Overview を、今日を含む期間（今月）で開く条件。見出しの条件の文に、集計の時刻がある（既定の条件では、見出しの条件の文がない） */
const OVERVIEW_THIS_MONTH = "/#/pages-analysis-overview?route=analytics.overview&period=this-month&comparison=previous-month"
/** Comparison Report を、今日を含む期間（今月）と前月で開く条件。見出しの条件の文に、集計の時刻がある */
const COMPARISON_THIS_MONTH = "/#/pages-comparison-report?route=analytics.comparison&period=this-month&comparison=previous-month"
/** Drill-down Detail を、今日を含む期間（2026/11/01〜2026/11/25）で開く条件。見出しに集計の時刻がある */
const DRILL_THIS_MONTH = "/#/pages-drill-down-detail?route=analytics.drill-down&metric=churned-customers&from=2026-11-01&to=2026-11-25"

/**
 * 保留した要求を受け付けた順に 1 種類ずつ解放し、見えて押せる操作が、最初に見えた位置から動かないことを確かめる。
 * failAlways の種類は、解放した後に失敗する（最初の取得の失敗）。releaseLast の種類は、ほかの種類をすべて解放した後に解放する。
 * 戻り値は、確かめた操作の数（0 の場合は、確かめたことにならない）
 */
async function expectNoMoves(
  page: Page,
  url: string,
  setup?: (page: Page) => Promise<void>,
  options: { hiddenChecklists?: string[]; failAlways?: [string, string][]; releaseLast?: string[] } = {}
) {
  await page.addInitScript(controlOnCreate, { hold: READ_KINDS, hiddenChecklists: options.hiddenChecklists, failAlways: options.failAlways })
  await page.goto(url)
  await page.waitForFunction(() => window.__fdReference !== undefined)
  if (setup) await setup(page)
  await heldStable(page)
  return releaseExpectingNoMoves(page, options.releaseLast)
}

/** 保留している要求を 1 種類ずつ解放し、見えて押せる操作が、解放を始める前か最初に見えた位置から動かないことを確かめる */
async function releaseExpectingNoMoves(page: Page, releaseLast: string[] = []) {
  const first = new Map<string, Box>()
  const record = async () => {
    for (const [key, box] of Object.entries(await pressable(page))) if (!first.has(key)) first.set(key, box)
  }
  await record()
  for (let step = 0; step < 40; step++) {
    const kinds = (await held(page)).map((h) => h.kind)
    const next = kinds.find((k) => !releaseLast.includes(k)) ?? kinds[0]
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

  // 見出しの下の行（比較の方式、時点の指標の比較の日、公平でない理由のうち、選択の下に示していないもの）は、表示中の結果が選択と同じでも、
  // 期間の指定と比べる場合に文を持つ（今月と 9/1〜9/30）。最初の取得の前は、要求した条件の結果として求めた行で場所を確保する。
  // 既定の条件（先月と前月）では、この行に文がない（PR #72）
  test("Comparison Report with a custom comparison (the line under the title has text): controls stay where they were first shown", async ({ page }) => {
    const shown = await expectNoMoves(page, CUSTOM_COMPARISON)
    expect(shown).toBeGreaterThan(0)
    await expect(page.getByTestId("comparison-periods")).toBeVisible()
    await expect(page.getByTestId("comparison-applied")).toContainText("時点の集計")
  })

  // 今日を含む期間の結果は、見出しに集計の時刻（「… 時点の集計」）を示す。時刻は結果と一緒に届くため、最初の結果が届く前は、
  // 要求した期間が今日を含む場合に、時刻の文の場所を Skeleton で確保する（pendingFreshness）。修正の前は、結果が届いた後に時刻の文が加わり、
  // 期間と比較の選択（Analysis Overview、Comparison Report）と、明細の検索欄（Drill-down Detail）が下へ動いた
  test("Analysis Overview for a period that includes today (the header shows the data time): controls stay where they were first shown", async ({ page }) => {
    const shown = await expectNoMoves(page, OVERVIEW_THIS_MONTH)
    expect(shown).toBeGreaterThan(0)
    await expect(page.getByTestId("overview-applied")).toContainText("時点の集計")
  })

  test("Drill-down Detail for a period that includes today (the header shows the data time): controls stay where they were first shown", async ({ page }) => {
    const shown = await expectNoMoves(page, DRILL_THIS_MONTH)
    expect(shown).toBeGreaterThan(0)
    await expect(page.getByTestId("drill-conditions")).toContainText("時点の集計")
    await expect(page.getByTestId("drill-search")).toBeVisible()
  })

  // 文字の幅が広いフォント（CI の Linux の WebKit）では、ロールの絞り込みの「すべてのロール」が 2 行に折り返し、絞り込みが高くなる。
  // 読み込み中の Skeleton が 1 行の高さだと、ロールの一覧が届いた後に、同じ行で縦の中央にそろえた検索と「状態」が 12.2px 下へ動いた
  // （CI run 49435138833 の pages-webkit）。ここではロールの絞り込みの文字の間隔だけを広げて、どの環境でも同じ状態（ロールだけが折り返し、
  // 「すべての状態」は 1 行）を作る
  test("Member Management with wider text (the role filter label wraps): controls stay where they were first shown", async ({ page }) => {
    const shown = await expectNoMoves(page, "/#/pages-member-management", (p) =>
      p.addStyleTag({ content: "[data-testid=members-filter-role], [data-testid=members-filter-role-placeholder] { letter-spacing: 0.5em }" }).then(() => undefined)
    )
    expect(shown).toBeGreaterThan(0)
    // 幅 640px 以上（絞り込みの幅が 11rem）では、文字が折り返している（確かめたい状態になっている）。狭い画面では、絞り込みは行の幅になる
    // （1 行の「状態」の絞り込みより、ロールの絞り込みが高い）
    if (page.viewportSize()!.width >= 640) {
      const height = (testId: string) => page.getByTestId(testId).evaluate((el) => el.getBoundingClientRect().height)
      expect(await height("members-filter-role"), "「すべてのロール」が折り返していない").toBeGreaterThan((await height("members-filter-status")) + 8)
    }
  })

  test("Reference Application, Profile: controls stay where they were first shown", async ({ page }) => {
    await expectNoMoves(page, "/#/reference-app?route=settings.profile", (p) => p.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never)))
    await expect(page.getByTestId("password-open")).toBeVisible()
  })

  // 最初のプロフィールの取得に失敗した場合も、Section は読み込みの間と同じ大きさの場所を残し、その中にエラーを示す（独立したレビューの H4）。
  // 修正の前は、エラーの文が Skeleton より低く、下の「パスワードを変更」が 1280px で 124.4px、390px で 103.4px 上へ動いた
  test("Profile Settings, when the first profile request fails: the sections below stay where they were first shown", async ({ page }) => {
    const count = await expectNoMoves(page, "/#/pages-profile-settings", undefined, { failAlways: [["settings.profile.get", "unavailable"]] })
    expect(count).toBeGreaterThan(0)
    await expect(page.getByText("プロフィールを取得できませんでした")).toBeVisible()
    await expect(page.getByTestId("password-open")).toBeVisible()
    // 場所を保つ読み込みの間の部品（押せない入力欄）は見せない（差分のレビューの N7、D12）。エラーの枠は、その場所の高さまで伸ばし、
    // 残る余白を枠の外に空けない（文は足さない。差分のレビューの N3。修正の前は、エラーの下に 103〜124px の空いた場所があった）
    const failedSection = page.getByTestId("settings-error").first()
    await expect(failedSection.locator(":scope > [inert]")).toBeHidden()
    await expect(failedSection.getByRole("textbox")).toHaveCount(0)
    const sectionBox = (await failedSection.boundingBox())!
    const alertBox = (await failedSection.getByRole("alert").boundingBox())!
    expect(Math.abs(alertBox.y - sectionBox.y), "エラーの枠が、場所の上にない").toBeLessThanOrEqual(1)
    expect(Math.abs(alertBox.height - sectionBox.height), `エラーの枠の下に、空いた場所がある: ${alertBox.height} / ${sectionBox.height}`).toBeLessThanOrEqual(1)
  })

  // 地域の絞り込みは、地域が 2 つ以上ある組織だけに置く。置くかは選択肢の取得の後に決まるため、「プラン」の後（行の最後）に置き、
  // 決まるまでは下の領域を出さない（filtersPending。独立したレビューの H1）。修正の前は、地域の絞り込みの Skeleton が「プラン」の前にあり、
  // 地域が 1 つの組織（九州支店）と選択肢の取得の失敗で Skeleton が消えると、「プラン」が 1280px で左へ 200px、390px で上へ 78px 動いた。
  // 地域の選択肢（analytics.breakdown）は、ほかの種類をすべて解放した後に解放する（選択肢が決まる前に、ほかの領域の結果が届く順序）
  test("Strategic Dashboard, a workspace with one region (九州支店): プラン and the controls below stay where they were first shown", async ({ page }) => {
    // 組織を切り替える操作（検証用の操作）は、Reference Application にだけある
    await page.goto("/#/reference-app?route=dashboard.strategic")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never))
    await expect(page.getByTestId("strategic-region-filter")).toBeVisible()
    await quiet(page)
    await page.evaluate((kinds) => {
      const c = window.__fdReference!.control
      for (const k of kinds) c.hold(k)
    }, READ_KINDS)
    await page.getByTestId("reference-verify").evaluate((el) => {
      ;(el as HTMLDetailsElement).open = true
    })
    await page.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect(page.getByTestId("reference-page")).toHaveAttribute("data-scope", "usr_sato@ws_kyushu")
    await heldStable(page)
    const count = await releaseExpectingNoMoves(page, ["analytics.breakdown"])
    expect(count).toBeGreaterThan(0)
    await expect(page.getByTestId("strategic-region-filter")).toHaveCount(0)
    await expect(page.getByTestId("strategic-plan-filter")).toBeVisible()
    await expect(page.getByTestId("strategic-overview")).toHaveAttribute("data-status", "ready")
  })

  test("Strategic Dashboard, when the region options cannot be loaded: プラン and the controls below stay where they were first shown", async ({ page }) => {
    const count = await expectNoMoves(page, "/#/pages-strategic-dashboard", undefined, { failAlways: [["analytics.breakdown", "unavailable"]], releaseLast: ["analytics.breakdown"] })
    expect(count).toBeGreaterThan(0)
    await expect(page.getByTestId("strategic-region-filter")).toHaveCount(0)
    await expect(page.getByTestId("strategic-plan-filter")).toBeVisible()
    await expect(page.getByTestId("strategic-overview")).toHaveAttribute("data-status", "ready")
  })

  // 地域が 2 つ以上ある組織では、地域の選択肢を取得している間、地域の絞り込みと同じ大きさの Skeleton が行の最後の場所を持つ。
  // 選択肢が届くと、絞り込みがその場所に入り、下の領域は動かない。絞り込みは行の最後にあるため、Skeleton がなくても押せる操作は動かず、
  // 押せる操作だけを比べるテストでは Skeleton の有無が分からない（独立したレビューの mutant M20 が、修正の後に残った）
  test("Strategic Dashboard, when the region options arrive last: the region filter takes the place of its Skeleton and the regions below do not move", async ({ page }) => {
    await page.addInitScript(controlOnCreate, { hold: READ_KINDS })
    await page.goto("/#/pages-strategic-dashboard")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await heldStable(page)
    // 地域の選択肢（analytics.breakdown）のほかを、1 種類ずつ解放する
    for (let step = 0; step < 40; step++) {
      const next = (await held(page)).map((h) => h.kind).find((k) => k !== "analytics.breakdown")
      if (!next) break
      await page.evaluate(async (kind) => {
        const c = window.__fdReference!.control
        c.unhold(kind)
        await c.release({ kind })
      }, next)
      await expect.poll(() => unsettled(page).then(async (n) => n - (await held(page)).length), { timeout: 10_000 }).toBe(0)
    }
    expect((await held(page)).map((h) => h.kind)).toContain("analytics.breakdown")
    const pendingFilter = page.getByTestId("strategic-region-filter-pending")
    await expect(pendingFilter).toBeAttached()
    const overview = page.getByTestId("strategic-overview")
    const before = { filter: (await pendingFilter.boundingBox())!, overview: (await overview.boundingBox())! }
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold()
      await c.release({ kind: "analytics.breakdown" })
    })
    const filter = page.getByTestId("strategic-region-filter")
    await expect(filter).toBeVisible()
    await expect(pendingFilter).toHaveCount(0)
    await quiet(page)
    const after = { filter: (await filter.boundingBox())!, overview: (await overview.boundingBox())! }
    for (const k of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(after.filter[k] - before.filter[k]), `地域の絞り込みの ${k} が、Skeleton と異なる: ${before.filter[k]} → ${after.filter[k]}`).toBeLessThanOrEqual(1)
    }
    expect(Math.abs(after.overview.y - before.overview.y), `下の領域（主な指標）が動いた: ${before.overview.y} → ${after.overview.y}`).toBeLessThanOrEqual(1)
  })

  // ホームの上の利用開始の準備（Checklist）は、置くかが取得の後に決まる。決まるまでは、ページを押せない読み込み中の状態にする（app-shell.tsx の LayoutPending）。
  // 修正の前は、Checklist（「利用開始の準備が完了しました」）が入ると、期間、比較、プランが 1280px で 109px、393px で 127px 下へ動いた
  const signInSato = (p: Page) => p.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never))
  // サイドバーの項目で移動する。モバイルは、メニューの Sheet を開き（開き終わるまで待つ）、その中の項目を押す。Sheet が閉じるまで待つ
  const navigateWithSidebar = async (p: Page, isMobile: boolean, name: string) => {
    if (isMobile) {
      await p.getByTestId("app-sidebar-trigger").click()
      const sheet = p.locator("[data-slot=sidebar][data-mobile=true]")
      await openedOverlay(sheet)
      await sheet.getByRole("link", { name, exact: true }).click()
      await expect(sheet).toHaveCount(0)
    } else {
      await p.getByTestId("app-sidebar").getByRole("link", { name, exact: true }).click()
    }
  }
  // 保留をやめ、保留中の要求を解放する（解放の後、描画が終わるまで待つ）
  const releaseHeld = (p: Page, kind: string) =>
    p.evaluate(async (k) => {
      const c = window.__fdReference!.control
      c.unhold(k)
      await c.release({ kind: k })
    }, kind)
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

  // 枠とページは、それぞれ権限を取得する。どの応答が最後に届いても、操作は動かない。
  // 修正の前は、枠の応答が、利用開始の準備の応答より遅いと、枠がホームを決める前にページが押せる状態になった。その後に Checklist が入って、
  // 事業の状況の操作が下へ動いた。プロフィールでは、ホームとして先に示した Checklist が外れて、操作が上へ動いた（1280px で 98px）
  for (const [name, route] of [["home", "dashboard.strategic"], ["Profile", "settings.profile"]] as const)
    for (const fromEnd of [1, 2])
      test(`Reference Application, ${name}: nothing pressable moves when the access request ${fromEnd === 1 ? "sent last" : "sent second to last"} is answered after everything else`, async ({ page }) => {
        await page.addInitScript(controlOnCreate, { hold: ["access.get"] })
        await page.goto(`/#/reference-app?route=${route}`)
        await page.waitForFunction(() => window.__fdReference !== undefined)
        await signInSato(page)
        await heldStable(page)
        const first = new Map<string, Box>()
        const record = async () => {
          for (const [key, box] of Object.entries(await pressable(page))) if (!first.has(key)) first.set(key, box)
        }
        const release = (seq: number) => page.evaluate((seq) => window.__fdReference!.control.release({ seq }), seq)
        // 開発用サーバーでは、React の StrictMode が effect を 2 回実行し、ページは 1 回目の要求を中止する。中止した要求も保留に残る。
        // 最後に答える要求は、中止していない要求から選ぶ。中止した要求も、ほかの要求と一緒に先に解放する
        const access = await page.evaluate(() => {
          const c = window.__fdReference!.control
          c.unhold("access.get")
          const aborted = c.requests("access.get").filter((r) => r.aborted).map((r) => r.seq)
          return c.held().map((h) => ({ seq: h.seq, aborted: aborted.includes(h.seq) }))
        })
        const waiting = access.filter((r) => !r.aborted).map((r) => r.seq)
        expect(waiting.length).toBeGreaterThanOrEqual(2)
        const late = waiting[waiting.length - fromEnd]
        for (const { seq } of access) if (seq !== late) await release(seq)
        expect((await held(page)).map((h) => h.seq), "最後に答える要求だけが残る").toEqual([late])
        await expect.poll(() => unsettled(page).then(async (n) => n - (await held(page)).length)).toBe(0)
        await record()
        await release(late)
        await quiet(page)
        const last = await pressable(page)
        expect(movedBetween(first, last), "操作が、最初に見えた位置から動いた").toEqual([])
        expect(Object.keys(last).length).toBeGreaterThan(0)
        await expect(page.getByTestId("getting-started")).toHaveCount(name === "home" ? 1 : 0)
        await expect(page.getByTestId("app-main")).not.toHaveAttribute("aria-busy", "true")
      })

  // 修正の前は、枠の権限の取得が終わるまで、「ホーム」がプロフィールへ移動した
  test("Reference Application: the Home entry never leads to another screen while the access of the frame is unknown", async ({ page, isMobile }) => {
    await page.addInitScript(controlOnCreate, { hold: ["access.get"] })
    await page.goto("/#/reference-app?route=data.list")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await signInSato(page)
    await heldStable(page)
    if (isMobile) {
      await page.getByTestId("app-sidebar-trigger").click()
      await openedOverlay(page.locator("[data-slot=sidebar][data-mobile=true]"))
    }
    const sidebar = page.locator(isMobile ? "[data-slot=sidebar][data-mobile=true]" : "[data-testid=app-sidebar]")
    // ほかの操作は、待つ間も示す
    await expect(sidebar.getByRole("link", { name: "設定", exact: true })).toBeVisible()
    const home = sidebar.getByRole("link", { name: "ホーム", exact: true })
    const targets = () => home.evaluateAll((all) => all.map((a) => new URL((a as HTMLAnchorElement).href).hash.match(/route=([^&]+)/)?.[1]))
    expect(await targets()).toEqual([])
    await releaseHeld(page, "access.get")
    await expect.poll(targets).toEqual(["dashboard.strategic"])
    await home.click()
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible()
  })

  // 権限を取得できない間も、「ホーム」は、どの利用者も開ける画面へ移動できる
  test("Reference Application: when the access of the frame cannot be loaded, the Home entry leads to the profile", async ({ page, isMobile }) => {
    const failAlways: [string, string][] = [["access.get", "unavailable"]]
    await page.addInitScript(controlOnCreate, { failAlways })
    await page.goto("/#/reference-app?route=data.list")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await signInSato(page)
    await expect(page.getByTestId("data-list-access-error")).toBeVisible()
    await navigateWithSidebar(page, isMobile, "ホーム")
    await expect.poll(() => new URL(page.url()).hash).toContain("route=settings.profile")
  })

  // CI run 51308658462（[mobile]）の順序：未読の件数の後に、閉じた Checklist の状態が届き、再表示の入口が現れてヘッダーの幅を超え、
  // お知らせのボタンが右へ 28px 動いて画面からはみ出した。応答の順を、保留と解放で決める
  // item 75：文字が 200% の幅 768px では、Sidebar の横のヘッダーが複数の行になる
  for (const size of [...HEADER_CASES, { width: 768, text: "200%" }])
    test(`Reference Application, home (${size.width ?? "project"} px, text ${size.text}): the menu and notifications buttons keep one place when the unread count, the Getting Started entry and the banner arrive`, async ({ page }) => {
      await recordHeaderButtons(page, size)
      await page.addInitScript(controlOnCreate, { hold: ["access.get", "notifications.list", "onboarding.checklist"], hiddenChecklists: ["usr_sato@ws_hq"] })
      await page.goto("/#/reference-app?route=dashboard.strategic")
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await signInSato(page)
      const bell = page.getByTestId("app-notifications-trigger")
      const banner = page.getByTestId("app-banner")
      await expect(bell).toHaveAttribute("aria-label", "お知らせ")
      await releaseHeld(page, "access.get")
      await expect(page.getByTestId("app-shell")).toHaveAttribute("data-access", "verified")
      await releaseHeld(page, "notifications.list")
      await expect(bell).toHaveAttribute("aria-label", "お知らせ、未読 2 件")
      await replaceText(page.locator("[data-slot=app-shell-header]").getByText("本社営業部", { exact: true }), "東日本エンタープライズ営業本部 首都圏第一営業部")
      const before = (await banner.boundingBox())!
      await releaseHeld(page, "onboarding.checklist")
      const reopen = page.getByTestId("getting-started-reopen")
      await expect(reopen).toHaveAccessibleName(/利用開始の準備\s*4\/4/)
      // アイコンだけを示す場合は、キーボードのフォーカスとポインターで、名前を Tooltip で示す。文字が見える場合は重ねない
      const iconOnly = (await reopen.locator("span", { hasText: /^利用開始の準備$/ }).boundingBox())!.width <= 1
      await page.getByTestId("app-notifications-trigger").focus()
      await reopen.focus()
      await page.keyboard.press("Shift+Tab")
      await page.keyboard.press("Tab")
      if (iconOnly) await expect(page.locator("[data-slot=tooltip-content]")).toHaveText("利用開始の準備")
      else await expect(page.locator("[data-slot=tooltip-content]")).toHaveCount(0)
      await reopen.blur()
      await expect(page.locator("[data-slot=tooltip-content]")).toHaveCount(0)
      await expectHeaderButtonsFixed(page, "再表示の入口が現れた後")
      // Banner の始まりの位置も動かない（押せる表示が左端にある）
      const after = (await banner.boundingBox())!
      expect([after.x, after.y]).toEqual([before.x, before.y])
      await page.evaluate(() => window.__fdReference!.control.setConnection(false))
      await expect(banner.locator("[data-slot=system-banner-item]")).toHaveAttribute("data-condition", "offline")
      // 状態の語が、語の途中で切れずに見える。200% では「オフライン」が 1 行に収まらないため、短い語で示す
      await expect.poll(() => visibleText(banner)).toContain(size.width === 390 && size.text === "200%" ? "未接続" : "オフライン")
      if (size.width !== null) {
        await expect(banner.locator("[data-slot=system-banner-label]")).toBeVisible()
        expect(await brokenWords(banner)).toEqual([])
      }
      await expectHeaderButtonsFixed(page, "Banner が現れた後")
      const box = (await reopen.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
      await page.evaluate(() => window.__fdReference!.control.setConnection(true))
      await expect(banner).toHaveAttribute("data-empty", "true", { timeout: 15_000 })
      await expectHeaderButtonsFixed(page, "Banner が消えた後")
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

  // 読み込み中のページは inert で、h1 もフォーカスを受けない。移動の後のフォーカスは main に置き、押せる状態になったら h1 へ移す。
  // 修正の前は、h1 へのフォーカスが失敗し（inert）、押したサイドバーのリンクに残った。
  // item 60（v0.1.2）：ホームの Strategic Dashboard は、集計の文脈（analytics.context）を取得するまで読み込み中の表示（strategic-loading）
  // を示し、その h1 は、読み込みの後の表示（strategic-dashboard）の h1 とは別の要素である。利用開始の準備の状態（onboarding.checklist）が
  // 先に決まると、focusHeading が読み込み中の表示の h1 にフォーカスを移し、その h1 を読み込みの後の表示が置き換える。
  // 修正の前は、フォーカスが body に移った（CI run 50870009617 の attempt 1、[webkit]。この順序では 4 つの project で毎回）。
  // 2 つの応答の順序は、両方を保留して解放の順で決める（時間に依存しない）。モバイルは、メニューの Sheet の中の項目で移動する
  for (const order of ["checklist-first", "context-first"] as const) {
    const label = order === "checklist-first" ? "the Getting Started state arrives before the analytics context" : "the analytics context arrives before the Getting Started state"
    test(`Reference Application: moving to the home while its Getting Started state is unknown, when ${label}: focus moves to the h1 of the loaded dashboard once the page can be pressed`, async ({ page, isMobile }) => {
      await page.addInitScript(controlOnCreate, { hold: ["onboarding.checklist", "analytics.context"] })
      await page.goto("/#/reference-app?route=data.list")
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await signInSato(page)
      await expect(page.getByTestId("data-list")).toBeVisible()
      await expect.poll(async () => (await held(page)).some((h) => h.kind === "onboarding.checklist")).toBe(true)
      await navigateWithSidebar(page, isMobile, "ホーム")
      const main = page.getByTestId("app-main")
      await expect(page.locator("[data-layout-pending]")).toHaveAttribute("inert", "")
      await expect(main).toBeFocused()
      await expect.poll(async () => (await held(page)).some((h) => h.kind === "analytics.context")).toBe(true)
      await expect(page.getByTestId("strategic-loading")).toBeVisible()
      if (order === "checklist-first") {
        await releaseHeld(page, "onboarding.checklist")
        await expect(main).not.toHaveAttribute("aria-busy", "true")
        // 押せる状態になった：focusHeading が、その時点の h1（読み込み中の表示の h1）へ移す
        await expect(page.getByTestId("strategic-loading").getByRole("heading", { level: 1, name: "事業の状況" })).toBeFocused()
        await releaseHeld(page, "analytics.context")
        await expect(page.getByTestId("strategic-loading")).toHaveCount(0)
      } else {
        await releaseHeld(page, "analytics.context")
        await expect(page.getByTestId("strategic-dashboard")).toBeVisible()
        // まだ押せない（inert）：フォーカスは main のまま
        await expect(main).toBeFocused()
        await releaseHeld(page, "onboarding.checklist")
        await expect(main).not.toHaveAttribute("aria-busy", "true")
      }
      await expect(page.getByTestId("strategic-dashboard").getByRole("heading", { level: 1, name: "事業の状況" })).toBeFocused()
    })
  }

  // item 60（v0.1.2）：利用開始の準備の状態が決まった後にホームへ移動すると、ページは押せる状態のまま描画し、移動の後のフォーカスは
  // 読み込み中の表示の h1 に移る（App Shell の focusOnNavigate）。集計の文脈が届くと、読み込みの後の表示がその h1 を置き換える。
  // 修正の前は、フォーカスが body に移った（4 つの project で毎回。flow-design-evidence/item60-focus-race/survey）
  test("Reference Application: moving to the home after its Getting Started state is known, while the analytics context loads: focus moves from the loading layout's h1 to the loaded dashboard's h1", async ({ page, isMobile }) => {
    await page.goto("/#/reference-app?route=dashboard.strategic")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await signInSato(page)
    await expect(page.getByTestId("strategic-dashboard")).toBeVisible()
    await expect(page.getByTestId("app-main")).not.toHaveAttribute("aria-busy", "true")
    await navigateWithSidebar(page, isMobile, "顧客")
    await expect(page.getByTestId("data-list")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.context"))
    await navigateWithSidebar(page, isMobile, "ホーム")
    await expect.poll(async () => (await held(page)).some((h) => h.kind === "analytics.context")).toBe(true)
    await expect(page.locator("[data-layout-pending]")).toHaveCount(0)
    await expect(page.getByTestId("strategic-loading").getByRole("heading", { level: 1, name: "事業の状況" })).toBeFocused()
    await releaseHeld(page, "analytics.context")
    await expect(page.getByTestId("strategic-loading")).toHaveCount(0)
    await expect(page.getByTestId("strategic-dashboard").getByRole("heading", { level: 1, name: "事業の状況" })).toBeFocused()
  })

  // item 60（v0.1.2）：分析の画面（Analysis Overview、Comparison Report、Drill-down Detail が使う AnalyticsGate）は、集計の文脈を
  // 取得するまで見出しだけの読み込み中の表示（analytics-pending）を示す。移動の後のフォーカスはその h1 に移り、読み込みの後の表示が置き換える。
  // 修正の前は、フォーカスが body に移った（4 つの project で毎回。flow-design-evidence/item60-focus-race/survey）
  test("Reference Application: moving to Analytics while its analysis context loads: focus moves from the loading layout's h1 to the loaded page's h1", async ({ page, isMobile }) => {
    await page.goto("/#/reference-app?route=data.list")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await signInSato(page)
    await expect(page.getByTestId("data-list")).toBeVisible()
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.context"))
    await navigateWithSidebar(page, isMobile, "分析")
    await expect.poll(async () => (await held(page)).some((h) => h.kind === "analytics.context")).toBe(true)
    const pending = page.getByTestId("analytics-pending")
    await expect(pending.getByRole("heading", { level: 1 })).toBeFocused()
    const title = (await pending.getByRole("heading", { level: 1 }).textContent()) ?? ""
    expect(title).not.toBe("")
    await releaseHeld(page, "analytics.context")
    // 以前は、この待ちだけを 30 秒にしていた（分析の文脈を、模擬の時計が 250ms ごとに進むたびに取得し直し、CI の Linux の image の WebKit で
    // 0.7〜23.2 秒かかったため）。item 60 のフォローアップで、時計の変化では組織の日付が変わったときだけ取得し直すようにした（ほかには、
    // 業務データの変更の知らせで取得し直す）。時計が進むだけでは取得し直さないため、既定の待ちに戻した
    await expect(pending).toHaveCount(0)
    await expect(page.getByTestId("analysis-overview").getByRole("heading", { level: 1, name: title, exact: true })).toBeFocused()
  })

  // item 61：読み込み中の表示をスクロールした後に読み込みが終わっても、main のスクロールの位置が変わらないこと。
  // 修正の前は、WebKit の 2 つの project で 40 から 0 に戻り、見出しが 40px 下に動いた（flow-design-evidence/item61-webkit-scroll）
  for (const s of [
    { name: "ホーム", loading: "strategic-loading", loaded: "strategic-dashboard" },
    { name: "分析", loading: "analytics-pending", loaded: "analysis-overview" },
  ]) {
    test(`Reference Application, ${s.name} in a low window: the scroll position stays when the loading layout is replaced`, async ({ page, isMobile }) => {
      await page.goto("/#/reference-app?route=data.list")
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await signInSato(page)
      await expect(page.getByTestId("data-list")).toBeVisible()
      // 「ホーム」の行き先は権限で決まるため、権限を確かめ終わるまで待つ
      await expect(page.getByTestId("app-shell")).toHaveAttribute("data-access", "verified")
      await page.evaluate(() => window.__fdReference!.control.hold("analytics.context"))
      await navigateWithSidebar(page, isMobile, s.name)
      await expect.poll(async () => (await held(page)).some((h) => h.kind === "analytics.context")).toBe(true)
      await expect(page.locator("[data-layout-pending]")).toHaveCount(0)
      await expect(page.getByTestId(s.loading).getByRole("heading", { level: 1 })).toBeFocused()
      // 読み込み中の表示がスクロールできる、低いウィンドウにする（移動の後に行う。低いウィンドウでは Sidebar の項目もスクロールする）
      await page.setViewportSize({ width: isMobile ? 393 : 1280, height: 260 })
      const measure = () => page.getByTestId("app-main").evaluate((el) => ({ top: el.scrollTop, h1: Math.round(el.querySelector("h1")!.getBoundingClientRect().top) }))
      await page.getByTestId("app-main").evaluate((el) => { el.scrollTop = 40 })
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))))
      const before = await measure()
      expect(before.top).toBe(40)
      await releaseHeld(page, "analytics.context")
      await expect(page.getByTestId(s.loaded)).toBeVisible()
      await expect(page.getByTestId(s.loading)).toHaveCount(0)
      await quiet(page)
      expect(await measure()).toEqual(before)
    })
  }

  // ページの末尾まで読んでいる間に、取り込みのジョブの領域が読み込みを終える。修正の前は、WebKit で位置が途中まで戻った（393×400 のウィンドウで 2613 から 506）
  test("Reference Application, Operational Dashboard scrolled to its end: the scroll position does not go back when the job list arrives", async ({ page }) => {
    await page.addInitScript(controlOnCreate, { hold: ["jobs.list"] })
    await page.goto("/#/reference-app?route=dashboard.operational")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await signInSato(page)
    await expect.poll(async () => (await held(page)).length).toBeGreaterThan(0)
    await expect.poll(async () => (await unsettled(page)) - (await held(page)).length).toBe(0)
    const main = page.getByTestId("app-main")
    const top = await main.evaluate((el) => {
      el.scrollTop = el.scrollHeight
      return el.scrollTop
    })
    expect(top).toBeGreaterThan(400)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))))
    await releaseHeld(page, "jobs.list")
    await quiet(page)
    expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(top - 1)
  })

  // 読んでいる途中で、上の領域や見ている領域が読み込みを終える。Chromium では、置き換えた後も残る、見えていた文は動かない。
  // WebKit では、スクロールの位置が戻らない（修正の前は 1 つ目と 2 つ目で戻った）。上の内容の高さが変わると文は動き、位置が先へ進むこともある（docs/web/patterns/app-shell.md の既知の制限）
  for (const s of [
    { name: "Strategic Dashboard at its end, the targets", route: "dashboard.strategic", hold: ["analytics.targets", "analytics.series", "analytics.bridge"], ready: "strategic-dashboard", at: null },
    { name: "Comparison Report in the middle, the values", route: "analytics.comparison", hold: ["analytics.values", "analytics.series"], ready: "comparison-report", at: { desktop: { heading: "解約率の分類別の差", y: 144 }, mobile: { heading: "解約率の推移", y: 262 } } },
    { name: "Record Detail at its end, the customer", route: "data.detail&customerId=cus_0002", hold: ["customers.get", "customers.activity"], ready: "record-detail", at: null },
  ]) {
    test(`Reference Application, ${s.name}: the visible text does not move (in WebKit, the scroll position does not go back) when the read finishes`, async ({ page, isMobile, browserName }) => {
      await page.setViewportSize(isMobile ? { width: 393, height: 400 } : { width: 1280, height: 260 })
      await page.addInitScript(controlOnCreate, { hold: s.hold })
      await page.goto(`/#/reference-app?route=${s.route}`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await signInSato(page)
      await expect(page.getByTestId(s.ready)).toBeVisible()
      await expect.poll(async () => (await held(page)).some((h) => h.kind === s.hold[0])).toBe(true)
      await expect.poll(async () => (await unsettled(page)) - (await held(page)).length).toBe(0)
      const main = page.getByTestId("app-main")
      // 末尾まで、または見出しが main の上端から y の位置に来るまでスクロールする
      await main.evaluate((el, at) => {
        if (!at) return void (el.scrollTop = el.scrollHeight)
        const heading = [...el.querySelectorAll("h2")].find((h) => h.textContent === at.heading)!
        el.scrollTop += Math.round(heading.getBoundingClientRect().top - el.getBoundingClientRect().top - at.y)
      }, s.at && (isMobile ? s.at.mobile : s.at.desktop))
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))))
      const { height, top } = await main.evaluate((el) => ({ height: el.scrollHeight, top: el.scrollTop }))
      // 見えている文の要素と、その上端の位置を覚える
      const seen = await main.evaluateHandle((el) => {
        const box = el.getBoundingClientRect()
        return [...el.querySelectorAll("*")]
          .filter((e) => e.children.length === 0 && e.textContent!.trim() !== "")
          .map((e) => ({ e, rect: e.getBoundingClientRect() }))
          .filter(({ rect }) => rect.height > 0 && rect.top >= box.top && rect.bottom <= box.bottom)
          .map(({ e, rect }) => ({ e, top: rect.top }))
      })
      await releaseHeld(page, s.hold[0])
      await expect.poll(() => main.evaluate((el) => el.scrollHeight)).not.toBe(height)
      await expect.poll(async () => (await unsettled(page)) - (await held(page)).length).toBe(0)
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const moved = await seen.evaluate((list) => list.filter(({ e }) => e.isConnected && e.getBoundingClientRect().height > 0).map(({ e, top }) => Math.abs(e.getBoundingClientRect().top - top)))
      expect(moved.length).toBeGreaterThan(0)
      if (browserName === "webkit") expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(top)
      else expect(Math.max(...moved)).toBeLessThanOrEqual(1)
    })
  }

  // 利用開始の準備の状態が一度決まった後に、権限を確かめ直す（認可の版が進む）間は、ページを読み込み中に戻さない（押せる状態とフォーカスを保つ）。
  // Checklist は、最後に表示した高さの Skeleton で場所を確保する（下の操作を動かさない）。
  // 修正の前は、確かめ直す間ページ全体が inert になり、フォーカスが外れた
  test("Reference Application, home: a permission re-check after the Getting Started state is known keeps the page pressable and focused, and moves nothing", async ({ page }) => {
    await page.goto("/#/reference-app?route=dashboard.strategic")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await signInSato(page)
    await expect(page.getByTestId("getting-started")).toBeVisible()
    await quiet(page)
    const plan = page.getByTestId("strategic-plan-filter")
    await plan.focus()
    await expect(plan).toBeFocused()
    const before = await pressable(page)
    const card = (await page.getByTestId("getting-started").boundingBox())!
    const planBox = (await plan.boundingBox())!
    await page.evaluate(() => {
      const c = window.__fdReference!.control
      c.hold("onboarding.checklist")
      const role = c.data().roles.find((r) => r.id === "rol_hq_owner")!
      c.setRolePermissions("rol_hq_owner", [...role.permissions])
    })
    await expect.poll(async () => (await held(page)).some((h) => h.kind === "onboarding.checklist")).toBe(true)
    const main = page.getByTestId("app-main")
    await expect(main).not.toHaveAttribute("aria-busy", "true")
    await expect(page.locator("[data-layout-pending]")).toHaveCount(0)
    const pending = page.getByTestId("getting-started-pending")
    await expect(pending).toBeVisible()
    expect(Math.abs((await pending.boundingBox())!.height - card.height)).toBeLessThanOrEqual(1)
    expect(Math.abs((await plan.boundingBox())!.y - planBox.y)).toBeLessThanOrEqual(1)
    await expect(plan).toBeFocused()
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("onboarding.checklist")
      await c.release({ kind: "onboarding.checklist" })
    })
    await expect(page.getByTestId("getting-started")).toBeVisible()
    await quiet(page)
    await expect(plan).toBeFocused()
    expect(movedBetween(before, await pressable(page)), "権限を確かめ直した後に、操作が動いた").toEqual([])
  })

  // 最初の取得に失敗した場合は、見出しの条件の文と比較の期間の行の Skeleton を残さない（読み込み中に見せ続けない）。表示する結果がないため、
  // 結果の条件の文は示さず、要求した条件を、結果の条件と読まれない文で示す（「要求した比較：…」「集計の時刻：未取得」。独立したレビューの H3）。
  // 文は、読み込みの間と同じ大きさの場所に収め、下の条件の操作と、領域の失敗の文と再試行を動かさない。
  // 修正の前は、主要な指標（比較の値）の取得に失敗した後も、Skeleton が残った。その後の修正の前は、文のない空いた場所だった
  // 失敗は、主要な指標（比較の値）のすべての要求に起こす（failAlways）。最初の取得の要求は中止されて、もう一度送られる。failNext の 1 回の
  // 失敗は、中止された要求が使い、2 回目の取得が結果を表示した（flow-design-evidence/item45-loading-layout/probe-fail の要求の記録）
  const expectSame = (a: { y: number } | null, b: { y: number } | null, what: string) => expect(Math.abs(b!.y - a!.y), what).toBeLessThanOrEqual(1)
  // 取得していないことを示す文：見えて、読み上げられる（aria-hidden の中にない）。結果の時刻（「時点の集計」）は、見出しに見えない。
  // 見出しの条件の文（AppliedConditionsText）は、見える短い文（aria-hidden）と、支援技術に伝える全文（full。省略時は expected と同じ）に分かれる
  const expectUnloadedText = async (page: Page, text: Locator, expected: string | RegExp, full?: string | RegExp) => {
    await expect(text).toBeVisible()
    const short = text.locator("[data-slot=applied-conditions-unloaded-short]")
    const read = (await short.count()) > 0 ? text.locator("[data-slot=applied-conditions-unloaded-full]") : text
    if ((await short.count()) > 0) {
      await expect(short).toBeVisible()
      await expect(short).toHaveText(expected)
      await expect(read).toHaveText(full ?? expected)
    } else {
      await expect(text).toHaveText(expected)
    }
    expect(await read.evaluate((el) => el.closest("[aria-hidden=true]") === null), "取得していないことを示す文が、読み上げられない").toBe(true)
    expect(await page.locator("[data-slot=page-header]").first().innerText()).not.toMatch(/時点の集計|Data as of/)
  }

  test("Analysis Overview: after the first summary request fails, no Skeleton is left in the header, the data time is shown as not loaded, and nothing moves", async ({ page }) => {
    await page.addInitScript(controlOnCreate, { hold: ["analytics.values"], failAlways: [["analytics.values", "unavailable"] as [string, string]] })
    // 見出しの条件の文がある条件（今日を含む期間。集計の時刻を示す）。既定の条件では、見出しの条件の文がない
    await page.goto(OVERVIEW_THIS_MONTH)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("overview-applied-pending")).toBeAttached()
    const conditions = page.getByTestId("analytics-conditions")
    const region = page.getByTestId("overview-summary")
    const before = [await conditions.boundingBox(), await region.boundingBox()]
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({ kind: "analytics.values" })
    })
    await expect(region.getByText("主要な指標を取得できませんでした")).toBeVisible()
    await expect(region.getByRole("button", { name: "再試行" })).toBeVisible()
    await expect(page.getByTestId("overview-applied-pending")).toHaveCount(0)
    await expect(page.locator("[data-slot=page-header] [data-slot=skeleton]")).toHaveCount(0)
    // 結果の条件の文は示さない。要求した条件を、結果の条件と読まれない文で示す（集計の時刻はない）
    await expect(page.getByTestId("overview-applied")).toHaveCount(0)
    await expectUnloadedText(page, page.getByTestId("overview-applied-failed").locator("[data-slot=applied-conditions-unloaded]"), "集計の時刻：未取得")
    expectSame(before[0], await conditions.boundingBox(), "条件の操作が動いた")
    expectSame(before[1], await region.boundingBox(), "失敗の文と再試行の領域が動いた")
  })

  for (const locale of ["ja", "en"] as const) {
    const en = locale === "en"
    test(`Comparison Report (${locale}): after the first comparison request fails, no Skeleton is left in the header, the requested comparison is shown as not loaded, and nothing moves`, async ({ page }) => {
      await page.addInitScript(controlOnCreate, { hold: ["analytics.values"], failAlways: [["analytics.values", "unavailable"] as [string, string]] })
      // 見出しの下の行に文がある条件（期間の指定と比べる）。既定の条件では、この行に文がない
      await page.goto(en ? CUSTOM_COMPARISON.replace("/#/", "/?locale=en#/") : CUSTOM_COMPARISON)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await expect(page.locator("[data-slot=page-header] [data-slot=skeleton]").first()).toBeAttached()
      const conditions = page.getByTestId("analytics-conditions")
      const region = page.getByTestId("comparison-summary")
      const before = [await conditions.boundingBox(), await region.boundingBox()]
      await page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold("analytics.values")
        await c.release({ kind: "analytics.values" })
      })
      await expect(region.getByText(en ? "Could not load comparison values" : "比較の値を取得できませんでした")).toBeVisible()
      await expect(region.getByRole("button", { name: en ? "Try again" : "再試行" })).toBeVisible()
      await expect(page.locator("[data-slot=page-header] [data-slot=skeleton]")).toHaveCount(0)
      // 結果の期間の行は示さない。要求した比較を、結果の条件と読まれない文で示す（「要求した比較：…」）。集計の時刻はない
      await expect(page.getByTestId("comparison-periods")).toHaveCount(0)
      await expectUnloadedText(page, page.getByTestId("comparison-periods-failed").locator("[data-slot=comparison-periods-unloaded]"), en ? /^Requested: / : /^要求した比較：/)
      await expectUnloadedText(page, page.getByTestId("comparison-applied-failed").locator("[data-slot=applied-conditions-unloaded]"), en ? "Data time: not loaded" : "集計の時刻：未取得")
      expectSame(before[0], await conditions.boundingBox(), "条件の操作が動いた")
      expectSame(before[1], await region.boundingBox(), "失敗の文と再試行の領域が動いた")
    })
  }

  // 過去の期間で絞り込みが多い場合も、失敗の後の文は、読み込みの間の場所に収まる 1 行の短い文にし、場所を広げない（全文は読み上げる）。
  // 全文を重ねた版では、mobile と webkit-mobile で文が 1 行増え（36px から 54px）、条件の操作が 18px 下へ動いた
  // （flow-design-evidence/item45-loading-layout/r2-h3long）。その次の版は、場所より長い部分を印なく見せなかった（差分のレビューの N2）
  const MANY_FILTERS = "&plans=light,standard,enterprise&regions=hokkaido-tohoku,kanto,chubu,kinki,chugoku-shikoku&terms=monthly,annual"
  test("Comparison Report with many filters on a past period: after the first comparison request fails, the requested conditions keep the line's place and nothing moves", async ({ page }) => {
    await page.addInitScript(controlOnCreate, { hold: ["analytics.values"], failAlways: [["analytics.values", "unavailable"] as [string, string]] })
    await page.goto(`/#/pages-comparison-report?route=analytics.comparison&period=last-month&comparison=custom&compareFrom=2026-08-01&compareTo=2026-08-31${MANY_FILTERS}`)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    const pending = page.getByTestId("comparison-applied-pending")
    await expect(pending).toBeAttached()
    const conditions = page.getByTestId("analytics-conditions")
    const region = page.getByTestId("comparison-summary")
    const before = [await conditions.boundingBox(), await region.boundingBox()]
    const pendingHeight = (await pending.boundingBox())!.height
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.values")
      await c.release({ kind: "analytics.values" })
    })
    await expect(region.getByText("比較の値を取得できませんでした")).toBeVisible()
    await expect(pending).toHaveCount(0)
    expectSame(before[0], await conditions.boundingBox(), "条件の操作が動いた")
    expectSame(before[1], await region.boundingBox(), "失敗の文と再試行の領域が動いた")
    const failed = page.getByTestId("comparison-applied-failed")
    expect(Math.abs((await failed.boundingBox())!.height - pendingHeight), "失敗の後の文の場所が、読み込みの間と異なる").toBeLessThanOrEqual(1)
    // 見える文は短い形。全文は読み上げる
    await expectUnloadedText(page, failed.locator("[data-slot=applied-conditions-unloaded]"), "要求した条件：ライト ほか 9 件", "要求した条件：プラン：ライト、スタンダード、エンタープライズ ・ 地域：北海道・東北、関東、中部、近畿、中国・四国 ・ 契約期間：月契約、1年契約")
  })

  // 最初の取得に失敗した後の要求した条件の文は、どの幅でも 1 行に収まる短い形にする（最初の値と、ほかの値の件数）。全文は読み上げる。
  // 修正の前は、全文を場所に重ね、場所より長い部分を印なく見せなかった。390px では絞り込みが 2 つでも「…地域：」で切れた（差分のレビューの N2）
  const UNLOADED_CASES = [
    { name: "0 filters", query: "", ja: "集計の時刻：未取得", en: "Data time: not loaded", fullJa: "集計の時刻：未取得", fullEn: "Data time: not loaded" },
    { name: "1 filter", query: "&plans=light", ja: "要求した条件：ライト", en: "Requested: Light", fullJa: "要求した条件：プラン：ライト　集計の時刻：未取得", fullEn: "Requested: Plan: Light. Data time: not loaded" },
    { name: "2 filters", query: "&plans=light,standard&regions=kanto,kinki", ja: "要求した条件：ライト ほか 3 件", en: "Requested: Light and 3 more", fullJa: "要求した条件：プラン：ライト、スタンダード ・ 地域：関東、近畿　集計の時刻：未取得", fullEn: "Requested: Plan: Light, Standard · Region: Kanto, Kinki. Data time: not loaded" },
    { name: "3 filters", query: MANY_FILTERS, ja: "要求した条件：ライト ほか 9 件", en: "Requested: Light and 9 more", fullJa: /^要求した条件：プラン：ライト、スタンダード、エンタープライズ ・ 地域：北海道・東北、関東、中部、近畿、中国・四国 ・ 契約期間：.+　集計の時刻：未取得$/, fullEn: /^Requested: Plan: Light, Standard, Enterprise · Region: Hokkaido \/ Tohoku, Kanto, Chubu, Kinki, Chugoku \/ Shikoku · .+\. Data time: not loaded$/ },
  ] as const
  // 文の場所の中に、見える文が 1 行で収まり、値が切れていない（省略記号がない）
  const unloadedGeometry = (holder: Locator) =>
    holder.evaluate((h) => {
      const text = h.querySelector<HTMLElement>("[data-slot=applied-conditions-unloaded]")!
      const short = h.querySelector<HTMLElement>("[data-slot=applied-conditions-unloaded-short]")!
      const hb = h.getBoundingClientRect()
      const sb = short.getBoundingClientRect()
      return {
        lineHeight: parseFloat(getComputedStyle(text).lineHeight),
        holder: { bottom: hb.bottom, right: hb.right, height: hb.height },
        short: { bottom: sb.bottom, right: sb.right, height: sb.height },
        overflowX: text.scrollWidth - text.clientWidth,
        overflowY: text.scrollHeight - text.clientHeight,
        cut: [...short.querySelectorAll<HTMLElement>("span")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
      }
    })
  for (const p of [
    { name: "Analysis Overview", base: "/#/pages-analysis-overview?route=analytics.overview&period=this-month&comparison=previous-month", line: "overview-applied", region: "overview-summary" },
    { name: "Comparison Report", base: "/#/pages-comparison-report?route=analytics.comparison&period=this-month&comparison=previous-month", line: "comparison-applied", region: "comparison-summary" },
  ]) {
    for (const locale of ["ja", "en"] as const) {
      test(`${p.name} (${locale}) at 390 px with 0 to 3 filters: after the first request fails, the requested conditions are one short line within the line's place, and all of them are read`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 })
        await page.addInitScript(controlOnCreate, { hold: ["analytics.values"], failAlways: [["analytics.values", "unavailable"] as [string, string]] })
        for (const c of UNLOADED_CASES) {
          const url = `${p.base}${c.query}`
          await page.goto("about:blank")
          await page.goto(locale === "en" ? url.replace("/#/", "/?locale=en#/") : url)
          await page.waitForFunction(() => window.__fdReference !== undefined)
          await expect(page.getByTestId(`${p.line}-pending`)).toBeAttached()
          const conditions = page.getByTestId("analytics-conditions")
          const before = await conditions.boundingBox()
          await page.evaluate(async () => {
            const ctl = window.__fdReference!.control
            ctl.unhold("analytics.values")
            await ctl.release({ kind: "analytics.values" })
          })
          await expect(page.getByTestId(p.region).getByRole("alert")).toBeVisible()
          const holder = page.getByTestId(`${p.line}-failed`)
          await expectUnloadedText(page, holder.locator("[data-slot=applied-conditions-unloaded]"), locale === "en" ? c.en : c.ja, locale === "en" ? c.fullEn : c.fullJa)
          const g = await unloadedGeometry(holder)
          expect(g.short.height, `${c.name}: 見える文が 1 行でない`).toBeLessThanOrEqual(g.lineHeight + 1)
          expect(g.short.bottom, `${c.name}: 見える文が場所の下にはみ出した`).toBeLessThanOrEqual(g.holder.bottom + 0.5)
          expect(g.short.right, `${c.name}: 見える文が場所の右にはみ出した`).toBeLessThanOrEqual(g.holder.right + 0.5)
          expect(g.overflowX, `${c.name}: 文が場所より広い`).toBeLessThanOrEqual(1)
          expect(g.overflowY, `${c.name}: 文が場所より高い`).toBeLessThanOrEqual(1)
          expect(g.cut, `${c.name}: 値が省略された`).toEqual([])
          expectSame(before, await conditions.boundingBox(), `${c.name}: 条件の操作が動いた`)
        }
      })
    }
  }

  // 最初の値が行の幅より長い場合は、値だけを省略記号で切り、「ほか N 件」は見せる。文は場所の外に出ない（切れたことが見える）
  test("Analysis Overview at 260 px: after the first request fails, a first value longer than the line is cut with an ellipsis, and the count stays visible", async ({ page }) => {
    await page.setViewportSize({ width: 260, height: 800 })
    await page.addInitScript(controlOnCreate, { hold: ["analytics.values"], failAlways: [["analytics.values", "unavailable"] as [string, string]] })
    await page.goto("/#/pages-analysis-overview?route=analytics.overview&period=last-month&comparison=previous-month&plans=enterprise&regions=hokkaido-tohoku,kanto,chubu,kinki,chugoku-shikoku&terms=monthly,annual")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("overview-applied-pending")).toBeAttached()
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("analytics.values")
      await ctl.release({ kind: "analytics.values" })
    })
    const holder = page.getByTestId("overview-applied-failed")
    await expectUnloadedText(page, holder.locator("[data-slot=applied-conditions-unloaded]"), "要求した条件：エンタープライズ ほか 7 件", /^要求した条件：プラン：エンタープライズ ・ 地域：北海道・東北、関東、中部、近畿、中国・四国 ・ 契約期間：.+$/)
    const g = await unloadedGeometry(holder)
    expect(g.cut, "最初の値が、省略記号で切れていない").toEqual(["エンタープライズ"])
    expect(await holder.locator("[data-slot=applied-conditions-unloaded-short] > span").last().evaluate((el) => getComputedStyle(el).textOverflow), "件数の文").not.toBe("ellipsis")
    expect(await holder.locator("[data-slot=applied-conditions-unloaded-short] > span").nth(1).evaluate((el) => getComputedStyle(el).textOverflow)).toBe("ellipsis")
    expect(g.short.height, "見える文が 1 行でない").toBeLessThanOrEqual(g.lineHeight + 1)
    expect(g.short.right, "見える文が場所の右にはみ出した").toBeLessThanOrEqual(g.holder.right + 0.5)
    expect(g.overflowX, "文が場所より広い").toBeLessThanOrEqual(1)
  })

  test("Drill-down Detail: after the first request fails, no Skeleton is left in the header, the data time is shown as not loaded, and nothing moves", async ({ page }) => {
    await page.addInitScript(controlOnCreate, { hold: ["analytics.details"], failAlways: [["analytics.details", "unavailable"] as [string, string]] })
    await page.goto(DRILL_THIS_MONTH)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("drill-freshness-pending")).toBeAttached()
    const search = page.getByTestId("drill-search")
    const region = page.getByTestId("drill-results")
    await expect(search).toBeVisible()
    const before = [await search.boundingBox(), await region.boundingBox()]
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold("analytics.details")
      await c.release({ kind: "analytics.details" })
    })
    await expect(region.getByText("明細を取得できませんでした")).toBeVisible()
    await expect(region.getByRole("button", { name: "再試行" })).toBeVisible()
    await expect(page.getByTestId("drill-freshness-pending")).toHaveCount(0)
    await expect(page.locator("[data-slot=page-header] [data-slot=skeleton]")).toHaveCount(0)
    // 結果の時刻は示さない。時刻がないことを、結果の時刻と読まれない文で示す
    await expectUnloadedText(page, page.getByTestId("drill-freshness-failed").locator(":scope > p"), "集計の時刻：未取得")
    expectSame(before[0], await search.boundingBox(), "検索欄が動いた")
    expectSame(before[1], await region.boundingBox(), "失敗の文と再試行の領域が動いた")
  })

  // Reference Application の模擬の時計は、実時間に合わせて進む（followRealTime）。進むと、模擬のジョブが完了し、行の進行の表示と取り消しのボタンが
  // 消えて、下の行の操作が 20px 上へ動く（読み込みの配置ではなく、データの変化。CI の desktop で 1 回起きた）。
  // pages-app-flows.spec.ts と同じく、ページの Date.now を止めて模擬の時計を止め、読み込みの配置だけを確かめる
  test("Reference Application, Operational Dashboard: controls stay where they were first shown", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-11-25T10:00:00+09:00"))
    const mockNow = () => page.evaluate(() => window.__fdReference!.clock.now())
    let started = 0
    await expectNoMoves(page, "/#/reference-app?route=dashboard.operational", async (p) => {
      started = await mockNow()
      await p.evaluate(() => window.__fdReference!.control.signInAs("usr_sato" as never))
    })
    await expect(page.getByTestId("ops-refresh")).toBeVisible()
    // 確かめている間に、模擬の時計が進んでいない（ジョブの状態が変わっていない）
    expect(await mockNow()).toBe(started)
  })
})

// 再取得が 200ms を超えると、AnalysisRegion は見出しの右の確保した場所に「更新中」を示す。表示中の結果の条件（staleLabel）は、
// 「更新中」を押して開く Popover と、領域の aria-describedby で示し、見出しの行に並べない。
// 修正の前は、条件の文が見出しの行に加わり、393px では見出しが 26〜30px 高くなり、下の操作が動いた
// （Reference Application の業務の状況のシステムの処理の一覧で 82px。evidence: flow-design-evidence/item45-loading-layout/diag-ops2、refresh-before）
// エラーの表示は、ほかの部品の状態に依存させない（独立したレビューの H2）。上の領域が読み込み中で位置が決まらない領域（deferred）も、
// 取得の失敗の文（role="alert"）を待たずに示す。再試行は、位置が決まるまで押せる無効（aria-disabled）にし、押すと実行せずに理由を示す
// （Button の「押せる無効」。理由はボタンの説明にもする）。位置が決まると押せる。
// 修正の前は、上の領域の読み込みが終わるまで、失敗した領域が Skeleton のままで、エラーを示さなかった（変異 M30 が残った）
test.describe("a region's error is shown while a region above loads; its retry waits until the region's place is known @webkit", () => {
  // move：上の領域の読み込みが終わったときの、失敗の文と再試行の動き（差分のレビューの N1）。
  // none：上の領域の高さは要求で決まり、読み込み中の場所が読み込みの後と同じ大きさ（Chart の高さ、数値の表を開く行、指標の比較の行と Link の行）。動かない。
  // once：上の領域の高さが応答で決まる（応答に含まれる指標の並び、件数で変わる一覧）。保留した上の領域の読み込みで動くのは 1 回だけで、再試行はそれまで
  // 押せない（dashboard-layout.md の例外。応答で決まる部分を持つ上の領域ごとに 1 回動く。保留していない取得は、記録の前に終えている）。
  // upToOnce：上の領域（above）の高さが、応答の値の文の幅で決まる（比較の文の行数。文の幅はフォントで変わり、macOS では 1280px で
  // 1 つの指標の比較の文が場所より 1 行多く、+20.5px。CI の Linux のフォントでは場所の行数に収まり、高さは変わらない。CI run 50725210343）。
  // 上の領域の高さが変わった場合は、その差だけ 1 回動き、変わらなかった場合は動かない（どちらも dashboard-layout.md の例外の範囲）。
  // keep：位置が決まる前に取得を終えた deferred の領域。位置が決まって内容を示しても、高さが変わらない。
  // reserved：上の領域の読み込み中の場所が確保する、要求で決まる部分（差分のレビュー 2 の V1、V2）。読み込み中（pending）と読み込みの後（loaded）の
  // 各部分の高さが同じ（部分の数も同じ）。応答で決まる部分（1 日の目標の棒、区分ごとの表など）は含めない。
  // 指標の値の行は、読み込み中（Skeleton）と読み込みの後（数値と単位）で、フォントにより 1px まで違う（各指標は「指標の値」で 1px まで確かめる）。
  // metricRows の部分は、その中の指標の行ごとに 1px まで違ってよい（CI run 50761987205、Linux の Chromium の mobile で、指標 2 行の
  // 「システムの処理」が 180 → 182px。各指標は 1px 以内）。見出しや間隔が違う場合は、4px 以上違う。
  // structure：上の領域の読み込み中の場所と読み込みの後で、同じ並びの入れ物（pending と loaded。同じ数）。各入れ物の子の数と、子の間隔
  // （次の子の上端 − 前の子の下端。最初の子の上の余白と、最後の子の下の余白を含む）が同じ（差分のレビュー 3 の V10）。上端が同じ子（格子の
  // 同じ行）は 1 行にまとめ、行の下端はその行の子の下端の最も下にする。子の高さは比べない（応答の文で折り返す行は、高くなってよい）。
  // 間隔は CSS で決まるため、フォントによらず 1px まで同じ
  // failAfterGate：分析の画面の入口（絞り込みの選択肢）も同じ種類の要求を送る。入口の要求は成功させ、領域の要求だけを失敗させる。
  // width：画面の幅。390px では、押した後の理由が再試行の下の行になる（理由の場所を押す前から確保していないと、エラーが高くなる。N5）。
  // 412px では指標が 1 列になり、比較の文は折り返さない（模擬のデータ）。1280px では指標が 4〜5 列になり、比較の文は
  // 折り返す。比較の行の場所は、読み込みの後と同じ部品（評価、比較期間の名前と値）を持つため、同じ行数になる。値の幅で行数が変わる場合だけ動く（once）
  const cases: { name: string; url: string; region: string; fail: string; hold: string; error: string; move: "none" | "once" | "upToOnce"; above?: string; keep?: string; reserved?: { name: string; pending: string; loaded: string; metricRows?: boolean }[]; structure?: { name: string; pending: string; loaded: string }[]; failAfterGate?: boolean; width?: number }[] = [
    { name: "Analysis Overview at 412 px: the trend fails while the summary loads", url: "/#/pages-analysis-overview", region: "overview-trend", fail: "analytics.series", hold: "analytics.values", error: "推移を取得できませんでした", move: "none", width: 412 },
    { name: "Analysis Overview: the breakdown fails while the trend loads (12 months, chart)", url: "/#/pages-analysis-overview?route=analytics.overview&period=last-12-months", region: "overview-breakdown", fail: "analytics.breakdown", hold: "analytics.series", error: "内訳を取得できませんでした", move: "none", failAfterGate: true },
    { name: "Comparison Report at 412 px: the trend fails while the key differences load", url: "/#/pages-comparison-report", region: "comparison-series", fail: "analytics.series", hold: "analytics.values", error: "推移を取得できませんでした", move: "none", width: 412 },
    { name: "Comparison Report: the segment differences fail while the trend loads", url: "/#/pages-comparison-report", region: "comparison-breakdown", fail: "analytics.breakdown", hold: "analytics.series", error: "分類別の差を取得できませんでした", move: "none", failAfterGate: true },
    { name: "Comparison Report at 1280 px: the trend fails while the key differences load (the comparison lines wrap like the loaded lines)", url: "/#/pages-comparison-report", region: "comparison-series", fail: "analytics.series", hold: "analytics.values", error: "推移を取得できませんでした", move: "none", width: 1280 },
    { name: "Analysis Overview at 1440 px: the trend fails while the summary loads (the comparison lines wrap like the loaded lines)", url: "/#/pages-analysis-overview", region: "overview-trend", fail: "analytics.series", hold: "analytics.values", error: "推移を取得できませんでした", move: "none", width: 1440 },
    { name: "Analysis Overview at 1280 px, this month: the trend fails while the summary loads (point metrics compare the same point in time)", url: "/#/pages-analysis-overview?route=analytics.overview&period=this-month&comparison=previous-month", region: "overview-trend", fail: "analytics.series", hold: "analytics.values", error: "推移を取得できませんでした", move: "none", width: 1280 },
    { name: "Strategic Dashboard at 390 px: the bridge fails while the trend loads (the reason wraps under 再試行)", url: "/#/pages-strategic-dashboard", region: "strategic-bridge", fail: "analytics.bridge", hold: "analytics.series", error: "取得できませんでした", move: "none", width: 390 },
    // 推移の読み込み中の場所（グラフ 320px と「数値を表で見る」の行）を、デスクトップの幅でも確かめる（差分のレビュー 2 の V9）
    { name: "Strategic Dashboard at 1280 px: the bridge fails while the trend loads", url: "/#/pages-strategic-dashboard", region: "strategic-bridge", fail: "analytics.bridge", hold: "analytics.series", error: "取得できませんでした", move: "none", width: 1280 },
    { name: "Analysis Overview at 1280 px: the trend fails while the summary loads (a comparison text can take more lines than its place, by the values' width and the font)", url: "/#/pages-analysis-overview", region: "overview-trend", fail: "analytics.series", hold: "analytics.values", error: "推移を取得できませんでした", move: "upToOnce", above: "overview-summary", width: 1280 },
    { name: "Strategic Dashboard: the trend fails while the key metrics load (the metric list comes with the response)", url: "/#/pages-strategic-dashboard", region: "strategic-trend", fail: "analytics.series", hold: "analytics.values", error: "取得できませんでした", move: "once" },
    { name: "Operational Dashboard: the queue fails while the jobs load (the issue list comes with the responses)", url: "/#/pages-operational-dashboard", region: "ops-queue", fail: "applications.list", hold: "jobs.list", error: "取得できませんでした", move: "once", keep: "ops-workload" },
    // 増減の要因の読み込み中の場所は、行の決まった表（期首、新規、増額、減額、解約、期末）を確保する。区分ごとの表は応答で決まり、1 回動く
    // （差分のレビュー 2 の V2。内訳の要求は、地域の選択肢の要求と同じ種類で、同時に送るため、地域の選択肢も失敗する。地域の絞り込みは置かない）
    {
      name: "Strategic Dashboard: the plan breakdown fails while the bridge loads (the total table is reserved; the per-plan table comes with the response)",
      url: "/#/pages-strategic-dashboard",
      region: "strategic-breakdown-plan",
      fail: "analytics.breakdown",
      hold: "analytics.bridge",
      error: "取得できませんでした",
      move: "upToOnce",
      above: "strategic-bridge",
      reserved: [{ name: "期首から期末までの表", pending: "[data-testid=strategic-bridge] [data-part=bridge-total]", loaded: "[data-testid=strategic-bridge-total]" }],
    },
    // 今日の状況の読み込み中の場所は、要求で決まる部分（指標の名前と値の行、確認中の件数の行、業務時間の行とグラフの名前の行（各 1 行）、
    // システムの処理、グラフ、「数値を表で見る」の行、それらの間隔）を確保する。1 日の目標の棒、業務時間の名前、集計の途中の説明は応答で決まる（差分のレビュー 2 の V1。修正の前は、空の 256px の場所で、
    // 処理を待っている申込のエラーと再試行が、1280〜1440px で +371〜+395px、390px で +803.5px 動いた）
    {
      name: "Operational Dashboard: the queue fails while the workload loads (the workload placeholder has the parts that the request fixes)",
      url: "/#/pages-operational-dashboard",
      region: "ops-queue",
      fail: "applications.list",
      hold: "analytics.operations",
      error: "取得できませんでした",
      move: "upToOnce",
      above: "ops-workload",
      reserved: [
        { name: "指標の名前", pending: "[data-part=workload-pending] [data-slot=metric] > dt", loaded: "[data-part=workload-content] [data-slot=metric] > dt" },
        { name: "指標の値", pending: "[data-part=workload-pending] [data-slot=metric-value]", loaded: "[data-part=workload-content] [data-slot=metric-value]" },
        { name: "目標の行のない指標", pending: "[data-part=workload-pending] [data-slot=metric]:not([data-part=workload-processed])", loaded: "[data-part=workload-content] [data-slot=metric]:not([data-part=workload-processed])" },
        { name: "システムの処理", pending: "[data-part=workload-pending] [data-part=workload-jobs]", loaded: "[data-part=workload-content] [data-part=workload-jobs]", metricRows: true },
        { name: "件数のグラフ", pending: "[data-part=workload-pending] [data-part=workload-chart]", loaded: "[data-part=workload-content] [data-slot=chart]" },
        { name: "「数値を表で見る」の行", pending: "[data-part=workload-pending] details", loaded: "[data-part=workload-content] details" },
      ],
      // 部分の間の間隔と部分の数（差分のレビュー 3 の V10。修正の前は、読み込み中の場所の間隔を狭め、業務時間の行、グラフの名前の行、
      // 1 つ目の指標の補足の行を除いても、すべての確認が通り、エラーと再試行が +148〜+174px 動いた）。高さを比べない部分は、応答で決まる
      // 1 つ目の指標（目標の行）、業務時間の行、グラフの名前の行（応答の文が折り返す場合。DejaVu Sans の 393px の英語で 21 → 43px）だけ
      structure: [
        { name: "今日の状況の部分", pending: "[data-part=workload-pending]", loaded: "[data-part=workload-content]" },
        { name: "指標の並び", pending: "[data-part=workload-pending] [data-slot=metric-group]", loaded: "[data-part=workload-content] [data-slot=metric-group]" },
        { name: "指標", pending: "[data-part=workload-pending] [data-slot=metric]", loaded: "[data-part=workload-content] [data-slot=metric]" },
        { name: "指標の値と補足", pending: "[data-part=workload-pending] [data-slot=metric] > dd", loaded: "[data-part=workload-content] [data-slot=metric] > dd" },
        { name: "システムの処理", pending: "[data-part=workload-pending] [data-part=workload-jobs]", loaded: "[data-part=workload-content] [data-part=workload-jobs]" },
        { name: "件数のグラフの部分", pending: "[data-part=workload-pending] > :has([data-part=workload-chart])", loaded: "[data-part=workload-content] [data-testid=ops-daily]" },
      ],
    },
  ]
  const requestsOf = (page: Page, kind: string) => page.evaluate((k) => (window.__fdReference?.control.requests() ?? []).filter((r) => r.kind === k).length, kind)

  // 幅 1280px 以上の case は、webkit-mobile（iPhone 15、device pixel ratio 3）だけ、device pixel ratio を 1 にする。3 のままでは
  // 画面が 3840 × 2700 画素以上になり、CI と同じ Linux の image をエミュレーションで動かした測定では、描画と、trace の画面フレームの
  // 記録が時間の大部分だった。CI（run 51713230618 の EPYC 7763 で、Strategic Dashboard の case が 30 秒の期限のうち 28.3 秒）でも
  // 同じ原因であることは推測である（docs/quality/ci-verification.md）。位置と高さは CSS の px で確かめるため、期待値は変わらない。ほかの project の値
  // （desktop 1、mobile 2.625、webkit 2）と、狭い幅の case は変えない
  const wide = new Set(cases.filter((c) => (c.width ?? 0) >= 1280).map((c) => c.name))
  test.use({
    deviceScaleFactor: ({ deviceScaleFactor, browserName, isMobile }, use, info) => use(browserName === "webkit" && isMobile && wide.has(info.title) ? 1 : deviceScaleFactor),
  })

  for (const c of cases) {
    test(c.name, async ({ page }) => {
      if (c.width) await page.setViewportSize({ width: c.width, height: 900 })
      await page.addInitScript(controlOnCreate, c.failAfterGate ? { hold: [c.hold, c.fail] } : { hold: [c.hold], failAlways: [[c.fail, "unavailable"] as [string, string]] })
      await page.goto(c.url)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      if (c.failAfterGate) {
        // 入口の 2 つの要求（地域と担当者の選択肢）を成功させてから、失敗を設定する。失敗は、要求を作ったときに決まる
        await expect.poll(async () => (await held(page)).filter((h) => h.kind === c.fail).length, { timeout: 10_000 }).toBe(2)
        await page.evaluate(async (kind) => {
          const ctl = window.__fdReference!.control
          ctl.failAlways(kind, "unavailable")
          await ctl.release({ kind })
        }, c.fail)
        // 領域の要求（失敗する）を解放する
        await expect.poll(async () => (await held(page)).filter((h) => h.kind === c.fail).length, { timeout: 10_000 }).toBeGreaterThan(0)
        await page.evaluate(async (kind) => {
          const ctl = window.__fdReference!.control
          ctl.unhold(kind)
          await ctl.release({ kind })
        }, c.fail)
      }
      const region = page.getByTestId(c.region)
      const alert = region.getByRole("alert")
      // 上の領域の要求を保留したまま、失敗の文を示す。読み込み中（aria-busy）にしない（失敗の読み上げを遅らせない）
      await expect(alert).toContainText(c.error)
      expect((await held(page)).map((h) => h.kind)).toContain(c.hold)
      await expect(region).not.toHaveAttribute("aria-busy", "true")
      // 再試行は見えて、押せる無効。説明（aria-describedby）は理由の文
      const retry = alert.getByRole("button", { name: "再試行" })
      await expect(retry).toBeVisible()
      await expect(retry).toHaveAttribute("aria-disabled", "true")
      const reasonId = await retry.getAttribute("aria-describedby")
      const reason = page.locator(`[id="${reasonId}"]`)
      await expect(reason).toHaveText("上の領域の読み込みの後に再試行できます")
      await expect(reason).not.toHaveAttribute("data-visible")
      // 押す前は、理由を画面に見せない（説明として支援技術に伝えるだけ。差分のレビューの N7、D04）
      await expect(reason, "押す前に、理由が見えている").toBeHidden()
      await expect(retry).toHaveAccessibleDescription("上の領域の読み込みの後に再試行できます")
      // 保留していない取得を終えてから押す（ほかの領域の描画が変わる間に押さない。WebKit で、押した後に理由が示されない場合があった）。
      // 保留した上の領域は読み込み中のままで、再試行は押せる無効
      await expect.poll(() => unsettled(page).then(async (n) => n - (await held(page)).length), { timeout: 10_000 }).toBe(0)
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      await expect(retry).toHaveAttribute("aria-disabled", "true")
      // 押すと、実行せずに理由を示す（理由は再試行の後に置き、再試行は動かない）。
      // aria-disabled のボタンは、locator.click が押せるまで待つため、ポインターで押す
      const sent = await requestsOf(page, c.fail)
      await retry.scrollIntoViewIfNeeded()
      const retryBox = (await retry.boundingBox())!
      const alertHeight = (await alert.boundingBox())!.height
      await page.mouse.click(retryBox.x + retryBox.width / 2, retryBox.y + retryBox.height / 2)
      await expect(reason).toHaveAttribute("data-visible", "true")
      await expect(reason).toBeVisible()
      expect(Math.abs((await retry.boundingBox())!.y - retryBox.y), "理由を示して、再試行が動いた").toBeLessThanOrEqual(1)
      // 理由を示しても、エラーの高さは変わらない（理由の場所は押す前から確保している。差分のレビューの N5。修正の前は、390px で理由が
      // 次の行になり、エラーが 26px 高くなった）
      expect(Math.abs((await alert.boundingBox())!.height - alertHeight), "理由を示して、エラーの高さが変わった").toBeLessThanOrEqual(1)
      await expect(alert).toContainText(c.error)
      // 上の領域の読み込みが終わったときの、失敗の文と再試行の動き（差分のレビューの N1）。保留していない取得をすべて終えてから記録する。
      // 修正の前は、上の領域の読み込みが終わると、失敗の文と再試行が 91〜1103px 下へ動いた（上の領域の読み込み中の場所が、読み込みの後より低かった）
      await expect.poll(() => unsettled(page).then(async (n) => n - (await held(page)).length), { timeout: 10_000 }).toBe(0)
      const top = (l: Locator) => l.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
      const alertTop = await top(alert)
      const retryTop = await top(retry)
      const keepHeight = c.keep ? await page.getByTestId(c.keep).evaluate((el) => el.getBoundingClientRect().height) : 0
      const aboveHeight = c.above ? await page.getByTestId(c.above).evaluate((el) => el.getBoundingClientRect().height) : 0
      const heightsOf = (selector: string) => page.locator(selector).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
      const reservedPending: number[][] = []
      for (const r of c.reserved ?? []) reservedPending.push(await heightsOf(r.pending))
      // 入れ物ごとの、子の行の数（行ごとの子の数）と、行の間隔（最初の行の上の余白、行の間、最後の行の下の余白）。
      // 場所を取らない子（display: none、position: absolute / fixed）は数えない
      const structureOf = (selector: string) =>
        page.locator(selector).evaluateAll((els) =>
          els.map((el) => {
            const box = el.getBoundingClientRect()
            const rows: { top: number; bottom: number; count: number }[] = []
            for (const child of el.children) {
              const style = getComputedStyle(child)
              if (style.display === "none" || style.position === "absolute" || style.position === "fixed") continue
              const r = child.getBoundingClientRect()
              const row = rows.find((x) => Math.abs(x.top - r.top) <= 1)
              if (row) {
                row.bottom = Math.max(row.bottom, r.bottom)
                row.count++
              } else rows.push({ top: r.top, bottom: r.bottom, count: 1 })
            }
            rows.sort((a, b) => a.top - b.top)
            const edges = [box.top, ...rows.flatMap((x) => [x.top, x.bottom]), box.bottom]
            return { counts: rows.map((x) => x.count), gaps: edges.flatMap((e, k) => (k % 2 === 0 ? [edges[k + 1] - e] : [])) }
          })
        )
      const structurePending: { counts: number[]; gaps: number[] }[][] = []
      for (const s of c.structure ?? []) structurePending.push(await structureOf(s.pending))
      // 解放から落ち着くまで、毎フレーム、失敗の文と再試行の位置と、再試行を押せるかを記録する
      await page.evaluate((id) => {
        type Sample = { top: number; retryTop: number; disabled: boolean }
        const w = window as unknown as { __n1Samples: Sample[]; __n1Stop: boolean }
        w.__n1Samples = []
        w.__n1Stop = false
        const tick = () => {
          const alert = document.querySelector(`[data-testid="${id}"] [role=alert]`)
          const retry = alert ? [...alert.querySelectorAll("button")].find((b) => b.textContent?.includes("再試行")) : undefined
          if (alert && retry) w.__n1Samples.push({ top: alert.getBoundingClientRect().top + window.scrollY, retryTop: retry.getBoundingClientRect().top + window.scrollY, disabled: retry.getAttribute("aria-disabled") === "true" })
          if (!w.__n1Stop) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }, c.region)
      // 記録が始まってから解放する（最初の記録より前に描画が終わると、その動きを数えられない）
      await expect.poll(() => page.evaluate(() => (window as unknown as { __n1Samples: unknown[] }).__n1Samples.length)).toBeGreaterThan(0)
      // 上の領域の読み込みが終わると、再試行を押せる。理由は閉じる。押せない間に押した回数だけ、要求は送っていない
      await page.evaluate(async (kind) => {
        const ctl = window.__fdReference!.control
        ctl.unhold(kind)
        await ctl.release({ kind })
      }, c.hold)
      await expect(retry).not.toHaveAttribute("aria-disabled")
      await quiet(page)
      const frames = await page.evaluate(() => {
        const w = window as unknown as { __n1Samples: { top: number; retryTop: number; disabled: boolean }[]; __n1Stop: boolean }
        w.__n1Stop = true
        return w.__n1Samples
      })
      // 解放の前に記録した位置を、最初の記録にする
      const samples = [{ top: alertTop, retryTop, disabled: true }, ...frames]
      const final = { top: await top(alert), retryTop: await top(retry) }
      expect(frames.length, "位置を記録できていない").toBeGreaterThan(1)
      const moves = samples.slice(1).filter((s, i) => Math.abs(s.top - samples[i].top) > 1 || Math.abs(s.retryTop - samples[i].retryTop) > 1)
      // 再試行を押せるようになった後は、失敗の文も再試行も動かない（押した場所に別の操作が来ない）
      const enabledElsewhere = samples.filter((s) => !s.disabled && (Math.abs(s.top - final.top) > 1 || Math.abs(s.retryTop - final.retryTop) > 1))
      expect(enabledElsewhere, "再試行を押せるようになった後に、失敗の文か再試行が動いた").toEqual([])
      if (c.move === "none") {
        expect(Math.abs(final.top - alertTop), `上の領域の読み込みの後に、失敗の文が動いた: ${alertTop} → ${final.top}`).toBeLessThanOrEqual(1)
        expect(Math.abs(final.retryTop - retryTop), `上の領域の読み込みの後に、再試行が動いた: ${retryTop} → ${final.retryTop}`).toBeLessThanOrEqual(1)
        expect(moves, "失敗の文か再試行が、途中で動いた").toEqual([])
      } else if (c.move === "once") {
        // 応答で決まる高さ：保留した上の領域の読み込みで、動くのは 1 回だけ（上の確認により、再試行を押せるようになる前）
        expect(moves.length, `失敗の文と再試行の動きが 1 回でない: ${JSON.stringify(moves)}`).toBe(1)
      } else {
        // 上の領域の高さが変わった場合は、その差だけ 1 回動く（再試行を押せるようになる前）。変わらなかった場合は動かない
        const aboveDelta = (await page.getByTestId(c.above!).evaluate((el) => el.getBoundingClientRect().height)) - aboveHeight
        if (Math.abs(aboveDelta) > 1) {
          expect(moves.length, `上の領域の高さが ${aboveDelta}px 変わり、失敗の文と再試行の動きが 1 回でない: ${JSON.stringify(moves)}`).toBe(1)
          expect(Math.abs(final.top - alertTop - aboveDelta), `失敗の文の動き（${final.top - alertTop}px）が、上の領域の高さの差（${aboveDelta}px）と違う`).toBeLessThanOrEqual(1)
          expect(Math.abs(final.retryTop - retryTop - aboveDelta), `再試行の動き（${final.retryTop - retryTop}px）が、上の領域の高さの差（${aboveDelta}px）と違う`).toBeLessThanOrEqual(1)
        } else {
          expect(moves, `上の領域の高さは変わらないが、失敗の文か再試行が動いた（${alertTop} → ${final.top}）`).toEqual([])
          expect(Math.abs(final.top - alertTop), `上の領域の高さは変わらないが、失敗の文が動いた: ${alertTop} → ${final.top}`).toBeLessThanOrEqual(1)
          expect(Math.abs(final.retryTop - retryTop), `上の領域の高さは変わらないが、再試行が動いた: ${retryTop} → ${final.retryTop}`).toBeLessThanOrEqual(1)
        }
      }
      // 読み込み中の場所が確保した部分は、読み込みの後と同じ高さ（部分の数も同じ）
      for (const [i, r] of (c.reserved ?? []).entries()) {
        const loaded = await heightsOf(r.loaded)
        expect(loaded.length, `読み込みの後の「${r.name}」がない`).toBeGreaterThan(0)
        expect(reservedPending[i].length, `読み込み中の場所に「${r.name}」がない: ${JSON.stringify(reservedPending[i])} / ${JSON.stringify(loaded)}`).toBe(loaded.length)
        // 許される差：1px（metricRows の部分は、その中の指標の行の数 × 1px）
        const allowed = r.metricRows
          ? await page.locator(r.loaded).evaluateAll((els) => els.map((el) => Math.max(1, new Set([...el.querySelectorAll("[data-slot=metric]")].map((m) => Math.round(m.getBoundingClientRect().top))).size)))
          : loaded.map(() => 1)
        const over = loaded.map((h, j) => Math.abs(h - reservedPending[i][j]) - allowed[j])
        expect(Math.max(...over), `「${r.name}」の高さが、読み込み中と読み込みの後で違う: ${JSON.stringify(reservedPending[i])} → ${JSON.stringify(loaded)}（許される差 ${JSON.stringify(allowed)}px）`).toBeLessThanOrEqual(0)
      }
      // 読み込み中の場所の部分の数と間隔は、読み込みの後と同じ
      for (const [i, s] of (c.structure ?? []).entries()) {
        const loaded = await structureOf(s.loaded)
        const pending = structurePending[i]
        expect(loaded.length, `読み込みの後の「${s.name}」がない`).toBeGreaterThan(0)
        expect(pending.length, `「${s.name}」の数が、読み込み中と読み込みの後で違う: ${JSON.stringify(pending)} / ${JSON.stringify(loaded)}`).toBe(loaded.length)
        for (const [j, l] of loaded.entries()) {
          expect(pending[j].counts, `${j + 1} 番目の「${s.name}」の部分の数が、読み込み中と読み込みの後で違う: ${JSON.stringify(pending[j])} → ${JSON.stringify(l)}`).toEqual(l.counts)
          const gapDiff = Math.max(...l.gaps.map((g, k) => Math.abs(g - pending[j].gaps[k])))
          expect(gapDiff, `${j + 1} 番目の「${s.name}」の部分の間隔が、読み込み中と読み込みの後で違う: ${JSON.stringify(pending[j].gaps)} → ${JSON.stringify(l.gaps)}`).toBeLessThanOrEqual(1)
        }
      }
      if (c.keep) {
        const after = await page.getByTestId(c.keep).evaluate((el) => el.getBoundingClientRect().height)
        expect(Math.abs(after - keepHeight), `位置が決まる前に取得を終えた ${c.keep} の高さが、内容を示したときに変わった: ${keepHeight} → ${after}`).toBeLessThanOrEqual(1)
      }
      await expect(retry).not.toHaveAttribute("aria-describedby")
      await expect(page.locator("[data-slot=data-region-error-retry-reason]")).toHaveCount(0)
      expect(await requestsOf(page, c.fail), "押せない間の再試行で、要求を送った").toBe(sent)
      await retry.click()
      await expect.poll(() => requestsOf(page, c.fail)).toBeGreaterThan(sent)
    })
  }
})

// 指標ごとの比較の行の場所は、読み込みの後の比較の行と同じ形（増減の ComparisonValue か、比較できない Incomparable）にする（差分のレビューの N1）。
// 場所の比較期間は、指標の種類に合わせる（時点の指標は同じ時点どうし。comparisonFor）。先月（31 日間）を日数の異なる 9/1〜9/30 と比べると、
// 期間の合計と率は比べず（Incomparable）、時点の指標（MRR）は比べる（ComparisonValue）。すべての指標に分析の比較期間を使うと、MRR の場所が
// Incomparable になる（変異 A13。高さは同じため、位置の確認では分からない）
test("Analysis Overview: while the key metrics load, each metric's comparison placeholder has the form of its loaded line (a custom comparison period of another length) @webkit", async ({ page }) => {
  await page.addInitScript(controlOnCreate, { hold: ["analytics.values"] })
  await page.goto("/#/pages-analysis-overview?route=analytics.overview&period=last-month&comparison=custom&compareFrom=2026-09-01&compareTo=2026-09-30")
  await page.waitForFunction(() => window.__fdReference !== undefined)
  await expect.poll(async () => (await held(page)).filter((h) => h.kind === "analytics.values").length, { timeout: 10_000 }).toBeGreaterThan(0)
  const metrics = page.locator("[data-testid^='overview-metric-']")
  const formsOf = (selector: string) => metrics.evaluateAll((els, sel) => els.map((el) => el.querySelector(sel)?.getAttribute("data-slot") ?? "none"), selector)
  const placeholder = "[data-slot=metric-comparison-pending] [data-slot=comparison-value], [data-slot=metric-comparison-pending] [data-slot=incomparable]"
  // 読み込み中は、指標ごとに比較の行の場所がある
  await expect.poll(async () => { const f = await formsOf(placeholder); return f.length > 0 && !f.includes("none") }, { timeout: 10_000 }).toBe(true)
  const pendingForms = await formsOf(placeholder)
  await page.evaluate(async () => {
    const ctl = window.__fdReference!.control
    ctl.unhold("analytics.values")
    await ctl.release({ kind: "analytics.values" })
  })
  await expect(page.getByTestId("overview-summary")).toHaveAttribute("data-status", "ready")
  const loadedForms = await formsOf("[data-testid^='overview-comparison-']")
  // この条件では、2 つの形が両方ある（MRR だけ比べる）
  expect([...new Set(loadedForms)].sort(), `読み込みの後の比較の行の形: ${loadedForms}`).toEqual(["comparison-value", "incomparable"])
  expect(pendingForms, "比較の行の場所の形が、読み込みの後の比較の行と違う").toEqual(loadedForms)
})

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

  // 再取得が終わると「更新中」は見えなくなり、フォーカスを受けられない。「更新中」か Popover にフォーカスがある場合は、領域の見出しへ移す。
  // 修正の前は、フォーカスが body へ移った
  test("AnalysisRegion: when the refresh ends with focus on 更新中 or in its Popover, focus moves to the region heading", async ({ page }) => {
    await page.goto("/#/pages-operational-dashboard")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("ops-job-list")).toBeVisible()
    await quiet(page)
    const jobs = page.getByTestId("ops-jobs")
    const trigger = jobs.locator("[data-slot=analysis-region-stale-trigger]")
    const heading = jobs.locator("[data-slot=section-title]").first()
    const staleShown = jobs.locator("[data-slot=analysis-region-stale][data-visible]")
    const refreshHeld = async () => {
      await page.evaluate(() => {
        const c = window.__fdReference!.control
        for (const kind of ["analytics.operations", "applications.list", "jobs.list"]) c.hold(kind)
      })
      await page.getByTestId("ops-refresh").click()
      await expect(staleShown).toHaveCount(1)
    }
    const releaseHeld = () =>
      page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold()
        await c.release({})
      })

    // 「更新中」にフォーカスがある
    await refreshHeld()
    await trigger.focus()
    await expect(trigger).toBeFocused()
    await releaseHeld()
    await expect(staleShown).toHaveCount(0)
    await expect(heading).toBeFocused()

    // Popover の中にフォーカスがある
    await quiet(page)
    await refreshHeld()
    await trigger.click()
    const detail = page.locator("[data-slot=analysis-region-stale-detail]")
    await expect(detail).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[data-slot=analysis-region-stale-detail]") != null)).toBe(true)
    await releaseHeld()
    await expect(detail).toHaveCount(0)
    await expect(heading).toBeFocused()
  })

  // 再取得が終わると、条件の Popover を閉じる。開いていた状態を残さず、次の再取得で、押していない Popover が開いた状態で現れない
  // （独立したレビューの M2。開いた状態を閉じる処理を外した変異 M27 が、既存の test で残った）
  test("AnalysisRegion: a Popover that was open when a refresh ended does not open again at the next refresh", async ({ page }) => {
    await page.goto("/#/pages-operational-dashboard")
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId("ops-job-list")).toBeVisible()
    await quiet(page)
    const jobs = page.getByTestId("ops-jobs")
    const trigger = jobs.locator("[data-slot=analysis-region-stale-trigger]")
    const staleShown = jobs.locator("[data-slot=analysis-region-stale][data-visible]")
    const detail = page.locator("[data-slot=analysis-region-stale-detail]")
    const refreshHeld = async () => {
      await page.evaluate(() => {
        const c = window.__fdReference!.control
        for (const kind of ["analytics.operations", "applications.list", "jobs.list"]) c.hold(kind)
      })
      await page.getByTestId("ops-refresh").click()
      await expect(staleShown).toHaveCount(1)
    }
    const releaseHeld = () =>
      page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold()
        await c.release({})
      })

    await refreshHeld()
    await trigger.click()
    await expect(detail).toBeVisible()
    await expect(trigger).toHaveAttribute("aria-expanded", "true")
    await releaseHeld()
    await expect(detail).toHaveCount(0)
    await quiet(page)
    // 次の再取得：「更新中」は示すが、Popover は開かない
    await refreshHeld()
    await expect(trigger).toHaveAttribute("aria-expanded", "false")
    await expect(detail).toHaveCount(0)
    await releaseHeld()
    await quiet(page)
  })
})

// 表示中の結果の条件（staleLabel）は、長さにかかわらず見出しの行に置かない。幅 1280px（desktop、webkit）と端末の幅（mobile、webkit-mobile）で、
// 絞り込みを含む長い条件（日本語と英語）でも、更新中の表示で、領域の高さと操作の位置が変わらない。
// 変更の前は、条件の文が見出しの行に加わり、1280px でも、プランを 2 つ選んだ Comparison Report で見出しの下へ折り返して内容が 30px 動き、
// プランを選んだ Strategic Dashboard で左の列が狭くなって内容が 18px 動いた（PR #72 の確認の L1）
test.describe("refreshing with filters changes no region's height at any width @webkit", () => {
  test.describe.configure({ timeout: 60_000 })

  const regionHeights = (page: Page) =>
    page.locator("[data-slot=analysis-region]").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height * 10) / 10))
  const expectSameHeights = (before: number[], after: number[]) => {
    expect(after.length, "領域の数が変わった").toBe(before.length)
    before.forEach((h, i) => expect(Math.abs(after[i] - h), `${i + 1} 番目の領域の高さが変わった`).toBeLessThanOrEqual(1))
  }
  const holdReads = (page: Page, except: string[] = []) =>
    page.evaluate((kinds) => {
      const c = window.__fdReference!.control
      for (const k of kinds) c.hold(k)
    }, READ_KINDS.filter((k) => !except.includes(k)))
  // ほかの利用者の変更（顧客のメモ）。集計の値は変わらず、同じ条件のまま取得し直す
  const changeData = (page: Page) => page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { note: "item 45" }))
  const releaseAll = (page: Page) =>
    page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold()
      await c.release({})
    })
  // 再取得中のすべての領域が「更新中」を示すまで待つ（200ms の後）
  const staleOnEveryRefreshingRegion = (page: Page) =>
    expect
      .poll(async () => {
        const refreshing = await page.locator("[data-slot=analysis-region][data-status=refreshing]").count()
        const shown = await page.locator("[data-slot=analysis-region][data-status=refreshing] [data-slot=analysis-region-stale][data-visible]").count()
        return refreshing > 0 && shown === refreshing
      }, { timeout: 10_000 })
      .toBe(true)
  // 表示中の結果の条件の文。見出しの行に置かない（支援技術のための文で、高さを持たない）
  const expectNotInRow = async (label: Locator) => expect(await label.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(1)

  for (const locale of ["ja", "en"] as const) {
    const en = locale === "en"

    test(`Comparison Report (${locale}) with 2 plans: a refresh changes no region's height and moves nothing`, async ({ page }) => {
      await page.goto(`/${en ? "?locale=en" : ""}#/pages-comparison-report`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await expect(page.getByTestId("comparison-summary")).toHaveAttribute("data-status", "ready")
      await page.getByTestId("analytics-filter-plans-trigger").click()
      const popover = page.getByTestId("analytics-filter-plans-popover")
      const plans = (await popover.locator("label").allTextContents()).map((t) => t.trim()).slice(0, 2)
      await popover.getByRole("checkbox").nth(0).click()
      await popover.getByRole("checkbox").nth(1).click()
      await popover.getByRole("button", { name: en ? "Apply" : "適用する" }).click()
      await expect(popover).toHaveCount(0)
      await quiet(page)
      const before = await pressable(page)
      const heights = await regionHeights(page)
      // 集計の文脈（analytics.context と、選択肢の analytics.breakdown）は保留しない。新しいデータの版で、領域が取得し直す（保留する）
      await holdReads(page, ["analytics.context", "analytics.breakdown"])
      await changeData(page)
      await staleOnEveryRefreshingRegion(page)
      expectSameHeights(heights, await regionHeights(page))
      expect(movedBetween(before, await pressable(page)), "更新中の表示で、操作が動いた").toEqual([])
      const label = page.getByTestId("comparison-summary").locator("[data-slot=analysis-region-stale] [id^=analysis-region-stale-]")
      await expect(label).toHaveText(en ? /^Showing: / : /^表示中：/)
      for (const plan of plans) await expect(label).toContainText(plan)
      await expectNotInRow(label)
      await releaseAll(page)
      await quiet(page)
      expectSameHeights(heights, await regionHeights(page))
      expect(movedBetween(before, await pressable(page)), "再取得の後に、操作が動いた").toEqual([])
    })

    test(`Strategic Dashboard (${locale}) with a plan: a refresh changes no region's height and moves nothing`, async ({ page }) => {
      await page.goto(`/${en ? "?locale=en" : ""}#/pages-strategic-dashboard`)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      await quiet(page)
      const filter = page.getByTestId("strategic-plan-filter")
      await filter.click()
      const option = page.getByRole("listbox").getByRole("option").nth(1)
      const plan = ((await option.textContent()) ?? "").trim()
      await option.click()
      await expect(page.getByRole("listbox")).toHaveCount(0)
      await expect(filter).toContainText(plan)
      await quiet(page)
      const before = await pressable(page)
      const heights = await regionHeights(page)
      await holdReads(page)
      await changeData(page)
      await staleOnEveryRefreshingRegion(page)
      expectSameHeights(heights, await regionHeights(page))
      expect(movedBetween(before, await pressable(page)), "更新中の表示で、操作が動いた").toEqual([])
      const label = page.locator("[data-slot=analysis-region][data-status=refreshing] [data-slot=analysis-region-stale] [id^=analysis-region-stale-]").first()
      await expect(label).toContainText(plan)
      await expectNotInRow(label)
      await releaseAll(page)
      await quiet(page)
      expectSameHeights(heights, await regionHeights(page))
      expect(movedBetween(before, await pressable(page)), "再取得の後に、操作が動いた").toEqual([])
    })
  }
})

// 今日を含む期間の結果は、見出しに集計の時刻（「… 時点の集計」）を示す。時刻は結果と一緒に届き、Reference Application は、
// 再取得の間（表示中の結果が前の取得の結果の間）に時刻を渡さない。修正の前は、再取得の間に時刻の文の行が消えて、期間と比較の選択
// （Analysis Overview 29px、Comparison Report 26px）と明細の検索欄（Drill-down Detail 22px）が上へ動き、結果が届くと戻った
// （flow-design-evidence/item45-loading-layout/freshness-refresh-probe）。再取得の間は、文を見せず（読み上げない）、要求した条件で
// 大きさを決めた場所を残す。結果が届くと、新しい時刻の文が同じ場所に戻る
test.describe("refreshing a period that includes today keeps the data-time line's place @webkit", () => {
  const TIME = "時点の集計"
  const screens = [
    { name: "Analysis Overview", url: OVERVIEW_THIS_MONTH, region: "overview-summary", kind: "analytics.values", line: "overview-applied", reserved: "overview-applied-refreshing", control: "analytics-conditions" },
    { name: "Comparison Report", url: COMPARISON_THIS_MONTH, region: "comparison-summary", kind: "analytics.values", line: "comparison-applied", reserved: "comparison-applied-refreshing", control: "analytics-conditions" },
    { name: "Drill-down Detail", url: DRILL_THIS_MONTH, region: "drill-results", kind: "analytics.details", line: null, reserved: "drill-freshness-refreshing", control: "drill-search" },
  ] as const
  type Screen = (typeof screens)[number]
  // 時刻の文。Drill-down Detail は、条件の文の下の段落（見えない場所の中の文は、条件の要素の直下にない）
  const timeLine = (page: Page, s: Screen) => (s.line ? page.getByTestId(s.line) : page.getByTestId("drill-conditions").locator(":scope > p", { hasText: TIME }))
  // 操作の位置。ページの見出し（h1）から測る（スクロールに左右されない）
  const position = async (page: Page, s: Screen) => (await page.getByTestId(s.control).first().boundingBox())!.y - (await page.locator("h1").first().boundingBox())!.y
  const open = async (page: Page, s: Screen) => {
    await page.goto(s.url)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "ready")
    await expect(page.locator("[aria-busy=true]")).toHaveCount(0)
    await expect(timeLine(page, s)).toContainText(TIME)
  }
  const hold = (page: Page, s: Screen) => page.evaluate((kind) => window.__fdReference!.control.hold(kind), s.kind)
  const staleShown = (page: Page, s: Screen) => expect(page.getByTestId(s.region).locator("[data-slot=analysis-region-stale][data-visible]")).toHaveCount(1)
  const release = (page: Page, s: Screen) =>
    page.evaluate(async (kind) => {
      const c = window.__fdReference!.control
      c.unhold(kind)
      await c.release({ kind })
    }, s.kind)
  // 再取得の間の見出し：時刻の文は見せず（aria-hidden。前の結果の時刻を読み上げない）、同じ大きさの場所を残す。
  // 再取得の間に記録し、位置を確かめた後に判定する（修正の前のコードで、位置の失敗を先に示す）
  const headerWhileRefreshing = async (page: Page, s: Screen) => ({
    timeLines: await timeLine(page, s).count(),
    reserved: await page.getByTestId(s.reserved).evaluateAll((els) => els.map((el) => ({ visibility: getComputedStyle(el).visibility, ariaHidden: el.getAttribute("aria-hidden") }))),
  })
  const expectReserved = (header: Awaited<ReturnType<typeof headerWhileRefreshing>>) =>
    expect(header, "再取得の間に、時刻の文を見せずに場所を残していない").toEqual({ timeLines: 0, reserved: [{ visibility: "hidden", ariaHidden: "true" }] })
  // 結果が届いた後：時刻の文が、読み上げられる状態で戻る（新しい結果の時刻）
  const expectTimeBack = async (page: Page, s: Screen) => {
    await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "ready")
    await expect(timeLine(page, s)).toBeVisible()
    await expect(timeLine(page, s)).toContainText(TIME)
    expect(await timeLine(page, s).evaluate((el) => el.closest("[aria-hidden=true]") === null), "時刻の文が、読み上げられない").toBe(true)
    await expect(page.getByTestId(s.reserved)).toHaveCount(0)
  }

  // 条件を変えて、見出しの条件の文の形（行の数）が変わる場合は、変えた時点で要求した条件の大きさにする。200ms の間、前の文を残すと、
  // 再取得の途中で場所の大きさが変わり、下の操作が、利用者の操作の 200ms 後に動く（差分のレビューの N9、D15）。
  // 390px で、絞り込みのない状態から 3 つのプランを選ぶ（時刻だけの 1 行が、2 行になる）。条件の操作の位置を、描画ごとに記録する
  test("Analysis Overview at 390 px: a filter change that adds a line to the header conditions resizes it at once, so the controls below do not move during the refresh", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const s = screens[0]
    await open(page, s)
    await quiet(page)
    await hold(page, s)
    await page.getByTestId("analytics-filter-plans-trigger").click()
    const popover = page.getByTestId("analytics-filter-plans-popover")
    for (let i = 0; i < 3; i++) await popover.getByRole("checkbox").nth(i).click()
    // 「適用する」を押す前から、描画ごとに条件の操作の位置と領域の状態を記録する
    await page.evaluate(() => {
      const w = window as unknown as { __tops: { top: number; status: string | null; stale: boolean }[] }
      w.__tops = []
      const tick = () => {
        const el = document.querySelector("[data-testid=analytics-conditions]")
        const region = document.querySelector("[data-testid=overview-summary]")
        w.__tops.push({
          top: Math.round(((el?.getBoundingClientRect().top ?? 0) + window.scrollY) * 10) / 10,
          status: region?.getAttribute("data-status") ?? null,
          stale: Boolean(region?.querySelector("[data-slot=analysis-region-stale][data-visible]")),
        })
        if (w.__tops.length < 900) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await popover.getByRole("button", { name: "適用する" }).click()
    await expect(popover).toBeHidden()
    await staleShown(page, s)
    await page.waitForTimeout(300)
    const tops = await page.evaluate(() => (window as unknown as { __tops: { top: number; status: string | null; stale: boolean }[] }).__tops)
    const during = tops.filter((e) => e.status === "refreshing")
    expect(during.length, "再取得の間の描画を記録していない").toBeGreaterThan(0)
    expect(during.some((e) => e.stale), "「更新中」を示した後の描画を記録していない").toBe(true)
    // 見出しの行が 2 行になったこと（確かめたい状態になっている）
    expect(during[0].top - tops[0].top, "条件を変えても、見出しの条件の文の行の数が変わらない").toBeGreaterThan(10)
    expect([...new Set(during.map((e) => e.top))], "再取得の間に、条件の操作が動いた").toEqual([during[0].top])
    await release(page, s)
    await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "ready")
  })

  // 時刻の文を見せないのは、「更新中」と同じ 200ms の後（独立したレビューの M3）。短い再取得で、文を消して戻さない（ちらつかせない）。
  // 見出しと領域の状態を、DOM の変更ごと（描画の確定ごと）に記録し、時刻の文が「更新中」より前に見えなくならないことを確かめる。
  // 再取得の開始からの時間では確かめない：開始を記録する時刻は、描画の確定より 50〜100ms 遅れることがあった（r2-diag1：
  // 文と「更新中」は同じ変更で切り替わり、記録した開始からは 102〜155ms だった）。2 つの表示は別のタイマーで切り替わるため、50ms までの差を許す。
  // 修正の前は、再取得が始まった時点（「更新中」の約 200ms 前）で見えなくなった
  const recordHeader = (page: Page, s: Screen) =>
    page.evaluate(({ region, line, time }) => {
      const w = window as unknown as { __headerLog: { t: number; status: string | null; line: boolean; stale: boolean }[] }
      w.__headerLog = []
      const snap = () => {
        const r = document.querySelector(`[data-testid="${region}"]`)
        const l = line ? document.querySelector(`[data-testid="${line}"]`) : ([...document.querySelectorAll("[data-testid=drill-conditions] > p")].find((p) => p.textContent?.includes(time)) ?? null)
        w.__headerLog.push({
          t: performance.now(),
          status: r?.getAttribute("data-status") ?? null,
          line: Boolean(l && !l.closest("[aria-hidden=true]") && getComputedStyle(l).visibility === "visible"),
          stale: Boolean(r?.querySelector("[data-slot=analysis-region-stale][data-visible]")),
        })
      }
      new MutationObserver(snap).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
      snap()
    }, { region: s.region, line: s.line, time: TIME })

  for (const s of screens) {
    test(`${s.name}: the data-time line stays shown for the first 200 ms of a refresh, like 更新中, so a short refresh does not blink`, async ({ page }) => {
      await open(page, s)
      await recordHeader(page, s)
      await hold(page, s)
      await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { note: "item 45" }))
      await staleShown(page, s)
      await expect(timeLine(page, s)).toHaveCount(0)
      await release(page, s)
      await expectTimeBack(page, s)
      const log = await page.evaluate(() => (window as unknown as { __headerLog: { t: number; status: string | null; line: boolean; stale: boolean }[] }).__headerLog)
      const start = log.findIndex((e) => e.status === "refreshing")
      expect(start, "再取得の状態を記録していない").toBeGreaterThanOrEqual(0)
      expect(log[start].line, "再取得が始まった時点で、時刻の文が見えない").toBe(true)
      const hidden = log.slice(start).find((e) => !e.line)
      const stale = log.slice(start).find((e) => e.stale)
      expect(hidden, "再取得の間に、時刻の文を見せない状態にならなかった").toBeDefined()
      expect(stale, "「更新中」を示した状態を記録していない").toBeDefined()
      expect(stale!.t - hidden!.t, "時刻の文が、「更新中」より前に見えなくなった").toBeLessThanOrEqual(50)
    })

    test(`${s.name}: a refresh without a condition change keeps the data-time line's place; the time returns with the result`, async ({ page }) => {
      await open(page, s)
      const before = await position(page, s)
      await hold(page, s)
      // ほかの利用者のデータの変更で、同じ条件の再取得が始まる
      await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { note: "item 45" }))
      await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "refreshing")
      expectSamePosition(await position(page, s), before, "再取得が始まった後の操作")
      // 時刻の文を見せないのは、「更新中」と同じ 200ms の後
      await staleShown(page, s)
      expectSamePosition(await position(page, s), before, "「更新中」を示した後の操作")
      const header = await headerWhileRefreshing(page, s)
      await release(page, s)
      await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "ready")
      expectSamePosition(await position(page, s), before, "結果が届いた後の操作")
      expectReserved(header)
      await expectTimeBack(page, s)
    })

    test(`${s.name}: a refresh after a condition change keeps the data-time line's place until the result; the time returns with the result`, async ({ page }) => {
      await open(page, s)
      await hold(page, s)
      // 条件を変える：Analysis Overview と Comparison Report はプランの絞り込み、Drill-down Detail は明細の検索
      if (s.name === "Drill-down Detail") {
        await page.getByTestId("drill-search").fill("株")
      } else {
        await page.getByTestId("analytics-filter-plans-trigger").click()
        const popover = page.getByTestId("analytics-filter-plans-popover")
        await popover.getByRole("checkbox").first().click()
        await popover.getByRole("button", { name: "適用する" }).click()
        await expect(popover).toBeHidden()
      }
      await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "refreshing")
      // 条件を変えた時点の位置（見出しの条件の文は、要求した条件に合わせてこの時点で変わる）。結果が届いても、ここから動かない
      const started = await position(page, s)
      await staleShown(page, s)
      expectSamePosition(await position(page, s), started, "「更新中」を示した後の操作")
      const header = await headerWhileRefreshing(page, s)
      await release(page, s)
      await expect(page.getByTestId(s.region)).toHaveAttribute("data-status", "ready")
      expectSamePosition(await position(page, s), started, "結果が届いた後の操作")
      expectReserved(header)
      await expectTimeBack(page, s)
    })
  }
})


// 条件を変えた再取得の間は、見出しの下の行（比較の方式、時点の指標の比較の日、理由）の大きさを、要求した比較の行で決める
// （独立したレビューの H5）。表示中の結果の行の文は、「更新中」の Popover に添える。
// 修正の前は、再取得の間も表示中の結果の行（期間の指定と比べた行）を残し、結果が届くと行が消えて、条件の操作が 26px 上へ動いた
test.describe("changing the comparison keeps the conditions controls in place when the result arrives @webkit", () => {
  for (const [option, en] of [["前月", false], ["比較しない", false], ["Previous month", true]] as const) {
    test(`Comparison Report${en ? " (en)" : ""}: from a custom comparison to ${option}, the conditions controls do not move when the result arrives`, async ({ page }) => {
      await page.goto(en ? CUSTOM_COMPARISON.replace("/#/", "/?locale=en#/") : CUSTOM_COMPARISON)
      await page.waitForFunction(() => window.__fdReference !== undefined)
      const summary = page.getByTestId("comparison-summary")
      await expect(summary).toHaveAttribute("data-status", "ready")
      // 期間の指定と比べた結果は、見出しの下の行に文を持つ
      const shownLine = page.getByTestId("comparison-periods")
      await expect(shownLine).toBeVisible()
      const shownText = (await shownLine.innerText()).replace(/\s+/g, " ").trim()
      await quiet(page)
      const conditions = page.getByTestId("analytics-conditions")
      const top = () => conditions.evaluate((el) => Math.round((el.getBoundingClientRect().top + window.scrollY) * 10) / 10)
      await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
      await page.locator("[data-slot=comparison-select]").getByRole("combobox").click()
      await page.getByRole("option", { name: option, exact: true }).click()
      await expect(summary).toHaveAttribute("data-status", "refreshing")
      // 条件を変えた時点の位置。行は要求した比較の大きさになり、結果が届いても、ここから動かない
      const started = await top()
      await expect(summary.locator("[data-slot=analysis-region-stale][data-visible]")).toHaveCount(1)
      expectSamePosition(await top(), started, "「更新中」を示した後の条件の操作")
      // 表示中の結果の行の文は、見出しに見えず、「更新中」の Popover（説明）に添える。再取得の間に記録し、位置を確かめた後に判定する
      // （修正の前のコードで、位置の失敗を先に示す）
      const labelText = ((await summary.locator("[data-slot=analysis-region-stale] [id^=analysis-region-stale-]").textContent()) ?? "").replace(/\s+/g, " ")
      await page.evaluate(async () => {
        const c = window.__fdReference!.control
        c.unhold()
        await c.release({})
      })
      await expect(summary).toHaveAttribute("data-status", "ready")
      await quiet(page)
      expectSamePosition(await top(), started, "結果が届いた後の条件の操作")
      expect(labelText, "「更新中」の説明に、表示中の結果の行の文がない").toContain(shownText)
    })
  }

  // 条件を変えない再取得（ほかの利用者の変更）では、見出しの下の行は、表示中の結果の行のまま見せる（行は変わらない。差分のレビューの N9、D14）。
  // 行を要求した条件の大きさの見えない場所にするのは、要求した比較の行が、表示中の結果の行と異なる場合だけ
  test("Comparison Report: a refresh without a condition change keeps the line under the title visible with the shown result's text", async ({ page }) => {
    await page.goto(CUSTOM_COMPARISON)
    await page.waitForFunction(() => window.__fdReference !== undefined)
    const summary = page.getByTestId("comparison-summary")
    await expect(summary).toHaveAttribute("data-status", "ready")
    const shownLine = page.getByTestId("comparison-periods")
    await expect(shownLine).toBeVisible()
    const shownText = (await shownLine.innerText()).replace(/\s+/g, " ").trim()
    await quiet(page)
    await page.evaluate(() => window.__fdReference!.control.hold("analytics.values"))
    await page.evaluate(() => window.__fdReference!.control.updateCustomer("cus_0002", { note: "item 45" }))
    await expect(summary).toHaveAttribute("data-status", "refreshing")
    await expect(summary.locator("[data-slot=analysis-region-stale][data-visible]")).toHaveCount(1)
    await expect(shownLine, "条件を変えない再取得で、見出しの下の行を見せなくなった").toBeVisible()
    expect((await shownLine.innerText()).replace(/\s+/g, " ").trim()).toBe(shownText)
    await expect(page.getByTestId("comparison-periods-refreshing")).toHaveCount(0)
    await page.evaluate(async () => {
      const c = window.__fdReference!.control
      c.unhold()
      await c.release({})
    })
    await expect(summary).toHaveAttribute("data-status", "ready")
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

  // 権限でエクスポートできない場合は、取得し終えても使えない。取得中も権限の理由を示し、読み込みの表示を置かない。
  // 修正の前は、取得中のエクスポートに読み込みの表示（aria-busy）を置き、理由を「一覧を取得し終えるまで」にした
  test("Data List: without the export permission, Export shows the permission reason during loading, with no busy state", async ({ page }) => {
    await page.addInitScript(controlOnCreate, { hold: ["customers.list"], removePermissions: [["rol_hq_owner", "customers.export"] as [string, string]] })
    await page.goto("/#/pages-data-list")
    await expect.poll(async () => (await held(page)).some((h) => h.kind === "customers.list")).toBe(true)
    const exportButton = page.getByTestId("data-list-export")
    await expect(exportButton).toHaveAttribute("aria-disabled", "true")
    await expect(exportButton).not.toHaveAttribute("aria-busy", "true")
    await expect(page.getByTestId("data-list-pending-reason")).toHaveCount(0)
    const describedBy = await exportButton.getAttribute("aria-describedby")
    expect(describedBy).toBeTruthy()
    const reason = page.locator(`[id="${describedBy}"]`)
    await expect(reason).toContainText("権限")
    await expect(reason).not.toContainText("一覧を取得し終えるまで")
    await releaseAll(page, "customers.list")
    await expect(page.getByTestId("data-list").locator("[data-fetch-status=ready]").first()).toBeAttached()
    await expect(exportButton).toHaveAttribute("aria-describedby", describedBy!)
    await expect(exportButton).not.toHaveAttribute("aria-busy", "true")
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
