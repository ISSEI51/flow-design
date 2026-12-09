import { expect, test, type ElementHandle, type Locator, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"

// 診断専用（task_ea4c4f561c05）。commit しない。system-account-onboarding.spec.ts:388 の回帰テストの方式（保留の方式）。
//
// Checklist の取り直し（模擬サーバーの results の要求）を保留した状態でクリックの点を計算させ、その後に保留を解いて配置を変え、
// 計算した点へマウスのイベントを送る。この順序を、テストから決定的に作る。
//   1. holdWhen で、変更の要求（add-customer、import、invite、billing）の後の results の要求を保留する。
//      対象（target）にした要求は、press が解くか、HOLD_MS の後に解く。対象にしない要求は、届いた直後に解く。
//   2. press（:389〜:411 の各 click の代わり）は、次の順で行う。
//      a. 変更の後の results の要求が届き、対象にしない要求の反映が終わるまで待つ（要求が届く前に点を計算しない）。
//      b. locator.click({ trial: true }) で、Playwright の操作の前の確認（visible、enabled、stable、scroll）を行う（クリックはしない）。
//      c. クリックの点を、Playwright 1.65.1 と同じ方法で計算する（要素の四角形の中心、roundPoint は小数第 2 位で切り捨て）。
//      d. 保留している対象の要求を解く。releaseHeld は、応答の反映（React の更新）と 2 回の requestAnimationFrame を待つ。
//      e. Playwright の命中の確認（expectHitTarget）と同じ判定を行う。点の要素が対象の要素かその子孫でなければ、Playwright は操作を
//         やり直すため、locator.click() を行う。対象の要素なら、計算した点に page.mouse.click を送る。
//   修正前の手順では、変更の直後の press で対象の要求が保留されているため、点は配置が変わる前のもので、イベントは変わった後に届く。
//   修正後の手順では、data-done="true" を待つ間に HOLD_MS の後の解放が起きるため、press の時点で保留している要求はない。
// 手順（variant）: before は b9f2682 の :389〜:411 と同じ。after は 5b309ff（:391 と :394 の後に data-done を待つ）。
//   only-391、only-394 は片方だけを加えたもの（両方が必要かを確かめる）。
// 方式（mode）: after-import は取り込みの後の 1 回だけを対象にする（CI の失敗と同じ箇所）。every-refetch は変更の後のすべてを対象にする。
collectPageErrors(test)

type Server = NonNullable<Window["__fdSaOnboardingServer"]>
const server = <T,>(page: Page, fn: (s: Server) => T) =>
  page.evaluate((src) => new Function("s", `return (${src})(s)`)(window.__fdSaOnboardingServer), fn.toString()) as Promise<T>
const checklistDemo = (page: Page) => page.getByTestId("onb-checklist-demo")
const checklistIn = (root: Locator) => root.getByTestId("onb-checklist")
const item = (root: Locator, id: string) => checklistIn(root).locator(`[data-task-id="${id}"]`)
const HOLD_MS = 1500

type Mode = "after-import" | "every-refetch"
type Variant = "before" | "after" | "only-391" | "only-394"
type Diag = {
  ready: () => boolean
  releaseTargets: () => Promise<number[]>
  entries: () => unknown[]
  pointer: string[]
}
const diag = (page: Page) => page.evaluate(() => (window as unknown as { __diagHold: Diag }).__diagHold.entries())

async function open(page: Page) {
  await page.goto("/#/onboarding")
  await expect(page.getByRole("heading", { level: 1, name: "Onboarding" })).toBeVisible()
  await server(page, (s) => {
    for (const k of Object.keys(s.latency) as (keyof typeof s.latency)[]) s.latency[k] = 40
  })
  await expect(checklistIn(checklistDemo(page))).toBeVisible()
}

async function installHold(page: Page, mode: Mode) {
  await page.evaluate(
    ([mode, holdMs]) => {
      const s = window.__fdSaOnboardingServer!
      const MUTATIONS = new Set(["add-customer", "import", "invite", "billing"])
      type Held = (typeof s.held)[number]
      type Entry = { seq: number; after: string; target: boolean; state: "held" | "delivering" | "applied"; by?: string; at: Record<string, number>; held?: Held }
      const entries: Entry[] = []
      const pointer: string[] = []
      let importTargeted = false
      const now = () => Math.round(performance.now() * 10) / 10
      // 前の results の要求より後に受け付けた変更の要求（なければ null）。holdWhen の時点で、この要求は requests の最後にある
      const changeSinceLastResults = () => {
        for (let i = s.requests.length - 2; i >= 0; i--) {
          const k = s.requests[i].kind
          if (k === "results") return null
          if (MUTATIONS.has(k)) return k
        }
        return null
      }
      const release = (e: Entry, by: string) => {
        if (e.state !== "held" || !e.held) return Promise.resolve(0)
        const held = e.held
        e.state = "delivering"
        e.by = by
        e.at.released = now()
        return s.releaseHeld((x) => x === held).then((n) => {
          e.state = "applied"
          e.at.applied = now()
          return n
        })
      }
      s.holdWhen = (r) => {
        if (r.kind !== "results") return false
        const after = changeSinceLastResults()
        if (!after) return false
        const target = mode === "every-refetch" || (after === "import" && !importTargeted)
        if (after === "import" && target) importTargeted = true
        const e: Entry = { seq: entries.length + 1, after, target, state: "held", at: { arrived: now() } }
        entries.push(e)
        // call() は holdWhen が true を返した直後に、同期的に held へ加える
        queueMicrotask(() => {
          e.held = s.held[s.held.length - 1]
          if (target) setTimeout(() => void release(e, "timer"), holdMs)
          else void release(e, "immediate")
        })
        return true
      }
      const describe = (t: Element | null) => {
        if (!t) return "null"
        const row = t.closest("[data-task-id]")?.getAttribute("data-task-id")
        return `${t.tagName.toLowerCase()}${row ? `@${row}` : ""}:${(t.textContent ?? "").trim().slice(0, 16)}`
      }
      window.addEventListener(
        "pointerdown",
        (ev) => {
          if (!ev.isTrusted) return
          pointer.push(`${now()} (${ev.clientX},${ev.clientY}) ${describe(ev.target instanceof Element ? ev.target : null)}`)
        },
        true
      )
      const api: Diag = {
        ready: () => {
          let lastChange = -1
          let lastResults = -1
          s.requests.forEach((r, i) => {
            if (MUTATIONS.has(r.kind)) lastChange = i
            if (r.kind === "results") lastResults = i
          })
          return lastChange < lastResults && !entries.some((e) => !e.target && e.state !== "applied")
        },
        releaseTargets: async () => {
          const held = entries.filter((e) => e.target && e.state === "held")
          await Promise.all(held.map((e) => release(e, "press")))
          return held.map((e) => e.seq)
        },
        entries: () => entries.map(({ held: _held, ...rest }) => rest),
        pointer,
      }
      ;(window as unknown as { __diagHold: Diag }).__diagHold = api
    },
    [mode, HOLD_MS] as const
  )
}

/** click の代わり。保留している取り直しがあれば、点の計算の後、送信の前に解く（先頭の説明の 2.） */
async function press(target: Locator, label: string) {
  const page = target.page()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __diagHold: Diag }).__diagHold.ready()), { message: `ready before ${label}` }).toBe(true)
  await target.click({ trial: true })
  const handle = (await target.elementHandle()) as ElementHandle<Element>
  const boxBefore = (await handle.boundingBox())!
  const point = { x: ((boxBefore.x + boxBefore.width / 2) * 100 | 0) / 100, y: ((boxBefore.y + boxBefore.height / 2) * 100 | 0) / 100 }
  const released = await page.evaluate(() => (window as unknown as { __diagHold: Diag }).__diagHold.releaseTargets())
  const boxAfter = await handle.boundingBox()
  const hit = await handle.evaluate((el, p) => {
    const h = document.elementFromPoint(p.x, p.y)
    return !!h && (h === el || el.contains(h))
  }, point)
  const n = await page.evaluate(() => (window as unknown as { __diagHold: Diag }).__diagHold.pointer.length)
  if (hit) await page.mouse.click(point.x, point.y)
  else await target.click()
  const pointerdown = await page.evaluate((i) => (window as unknown as { __diagHold: Diag }).__diagHold.pointer[i] ?? null, n)
  console.log(`DIAG-PRESS ${JSON.stringify({ label, released, point, boxBeforeY: boxBefore.y, boxAfterY: boxAfter?.y ?? null, hit, pointerdown })}`)
}

async function steps(page: Page, variant: Variant) {
  const demo = checklistDemo(page)
  // :391 registerCustomer（click を press に置き換える）
  await press(demo.getByTestId("onb-create"), ":391 onb-create")
  const sheet = page.getByTestId("onb-create-sheet")
  await sheet.getByTestId("onb-create-name").fill("株式会社みどり")
  await press(sheet.getByRole("button", { name: /^(登録する|サンプルに追加)$/ }), ":391 登録する")
  await expect(sheet).toBeHidden()
  if (variant === "after" || variant === "only-391") await expect(item(demo, "first-customer")).toHaveAttribute("data-done", "true")
  await press(item(demo, "import-customers").getByRole("button", { name: "取り込みの画面へ" }), ":392 取り込みの画面へ")
  await press(demo.getByRole("button", { name: "模擬の CSV ファイルを取り込む" }), ":393 模擬の CSV ファイルを取り込む")
  await expect(demo.getByTestId("onb-import-result")).toHaveText("3 件を取り込みました。")
  if (variant === "after" || variant === "only-394") await expect(item(demo, "import-customers")).toHaveAttribute("data-done", "true")
  await press(item(demo, "invite-members").getByRole("button", { name: "メンバーの画面へ" }), ":395 メンバーの画面へ")
  await demo.getByTestId("onb-invite-email").fill("new.member@example.com")
  await press(demo.getByRole("button", { name: "招待を送る" }), ":397 招待を送る")
  await expect(item(demo, "invite-members")).toHaveAttribute("data-done", "true")
  await press(item(demo, "set-billing").getByRole("button", { name: "支払いの画面へ" }), ":399 支払いの画面へ")
  await press(demo.getByRole("button", { name: "模擬の支払い方法を登録する" }), ":400 模擬の支払い方法を登録する")
  const list = checklistIn(demo)
  await expect(list).toHaveAttribute("data-presentation", "completed")
  await expect(list.getByRole("heading", { name: "利用開始の準備が完了しました" })).toBeVisible()
  await expect(list.getByRole("status")).toHaveText("すべての作業が完了しました（5 件）")
  await expect(demo.getByTestId("onb-checklist-state")).toContainText("必須の作業：完了")
  await press(list.getByRole("button", { name: "閉じる" }), ":406 閉じる")
  await expect(checklistIn(demo)).toHaveCount(0)
  await expect(demo.getByTestId("onb-required-notice")).toHaveCount(0)
  await press(demo.getByTestId("onb-remount"), ":409 remount")
  await expect(demo.getByTestId("onb-checklist-reopen")).toBeVisible()
  await expect(checklistIn(demo)).toHaveCount(0)
}

const CASES: [Mode, Variant][] = [
  ["after-import", "before"],
  ["after-import", "after"],
  ["every-refetch", "before"],
  ["every-refetch", "after"],
  ["every-refetch", "only-391"],
  ["every-refetch", "only-394"],
]

test.describe("diag onboarding:388 regression (hold, then a click point computed before the layout change)", () => {
  for (const [mode, variant] of CASES) {
    test(`${mode} / ${variant}`, async ({ page }, info) => {
      await open(page)
      await installHold(page, mode)
      console.log(`DIAG-START ${info.project.name} mode=${mode} variant=${variant} repeat=${info.repeatEachIndex}`)
      await steps(page, variant)
      console.log(`DIAG-END ${info.project.name} mode=${mode} variant=${variant} repeat=${info.repeatEachIndex} holds=${JSON.stringify(await diag(page))}`)
    })
  }
})
