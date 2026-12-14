import { expect, test, type Page } from "@playwright/test"

import type { HeldFilter } from "../src/data/forms-workflows/server"
import { collectPageErrors } from "./page-errors"

// 製品の不具合の回帰の検品：画面の最初の passive effect より前に保存を始める（Switch の切り替え）と、
// 開発の build の StrictMode の effect の再実行（cleanup → setup）の cleanup が、その保存を無効にし（useScopeGuard の世代を進める）、
// 保存が終わっても「保存しています」のまま残った（pages-workflows-import.spec.ts の「reading the chosen file」と同じ方式で順序を作る）。
// - 即時保存（useInstantSave）：useScopeGuard の cleanup が世代を進め、保存の結果を isLatest で捨てる。status は saving のまま。
// この順序は、検品が commit の中（React の DevTools の hook）で Switch を押して作る。これらの画面では、mount の commit の layout effect が
// 同期の更新を出す（useInstantSave は mount の layout effect で setRaw を呼ぶ）ため、React は passive effect と StrictMode の再実行を、
// commit と同じタスクの中で続けて実行する。利用者の入力（タスクの間に処理される）は、この間に入らない。
// 起きるのは、commit の中で保存を始める場合（ほかの部品の layout effect、ref の callback、commit の中で同期に発生するイベントの処理）と、
// 利用する側の部品が mount の passive effect（useEffect）で保存を始める場合である。後者は、StrictMode の再実行がその commit の passive
// effect の実行の直後に行われるため、DevTools の hook を使わずに毎回起きる（patterns-integration-hooks.spec.ts の
// 「a save started by the consumer's mount effect」が、3 つの hook で確かめる）。
// 明示的な保存（useFormState）は system-account-onboarding-strictmode.spec.ts（画面）と patterns-integration-hooks.spec.ts（hook の
// 検証画面。passive effect が次のタスクで実行される）、自動保存（useAutosave）は patterns-integration-hooks.spec.ts で確かめる。
// 下の検品は、時間や繰り返しには頼らない。
collectPageErrors(test)

declare global {
  interface Window {
    __earlySave?: {
      dispatched: boolean
      /** 最初の passive effect（StrictMode の再実行を含む）の実行が終わった時点の、確かめる要素の属性 */
      atFirstPassiveFlush: string | null | undefined
    }
  }
}

type Trigger = {
  /** 現れた最初の commit で押す要素 */
  target: string
  /** 最初の passive effect の後に読む要素と属性 */
  probe: string
  attr: string
}

/**
 * React DOM の開発の build は、commit のたびに __REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot を呼ぶ。react-dom 19.3.1 では、
 * DOM の変更と layout effect の後、その commit の passive effect の前に呼ぶ。target が最初に現れた commit のこの時点で、
 * 模擬のサーバーの保存の応答を保留にしてから、target を押す（element.click()）。
 * React は、操作の同期の更新を描画する前に、保留中の passive effect（StrictMode の再実行を含む）を実行する。
 * onPostCommitFiberRoot は passive effect の実行の後に呼ばれる。その最初の呼び出しの時点で、保存中の表示がまだ描画されて
 * いないことで、「押す → 最初の passive effect と再実行 → 保存中の描画」の順序になったことを確かめる。
 * Vite の React Refresh は、既にある hook を包み、元の onCommitFiberRoot を呼び続ける。
 */
async function operateBeforeFirstPassiveEffects(page: Page, trigger: Trigger) {
  await page.addInitScript((t: Trigger) => {
    const record: NonNullable<Window["__earlySave"]> = { dispatched: false, atFirstPassiveFlush: undefined }
    window.__earlySave = record
    const hook = {
      renderers: new Map(),
      supportsFiber: true,
      inject: () => 1,
      onScheduleFiberRoot: () => {},
      onCommitFiberUnmount: () => {},
      onCommitFiberRoot: () => {
        if (record.dispatched) return
        const el = document.querySelector<HTMLElement>(t.target)
        const server = window.__fdFormsServer
        if (!el || !server) return
        server.hold.save = true
        record.dispatched = true
        el.click()
      },
      onPostCommitFiberRoot: () => {
        if (record.dispatched && record.atFirstPassiveFlush === undefined) record.atFirstPassiveFlush = document.querySelector(t.probe)?.getAttribute(t.attr) ?? null
      },
    }
    Object.assign(window, { __REACT_DEVTOOLS_GLOBAL_HOOK__: hook })
  }, trigger)
}

const record = (page: Page) => page.evaluate(() => ({ ...window.__earlySave! }))
const heldCount = (page: Page, filter: HeldFilter) =>
  page.evaluate((f) => window.__fdFormsServer!.held.filter((h) => h.kind === f.kind && h.key === f.key).length, filter)
const release = (page: Page, filter: HeldFilter) => page.evaluate((f) => window.__fdFormsServer!.release(f), filter)
const requestCount = (page: Page, kind: string) => page.evaluate((k) => window.__fdFormsServer!.requests.filter((r) => r.kind === k).length, kind)
const stopHolding = (page: Page) => page.evaluate(() => void (window.__fdFormsServer!.hold.save = false))

test.describe("forms: a save started before the screen's first passive effects", { tag: "@webkit" }, () => {
  for (const screen of [
    { name: "Create & Edit (instant save)", url: "/#/create-edit", kind: "ce-notify", initial: true },
    { name: "settings screen (instant save)", url: "/#/forms-app?page=settings", kind: "notify-renewal", initial: true },
  ]) {
    test(`${screen.name}: the toggle finishes saving after StrictMode re-runs the mount effects`, async ({ page }) => {
      const field = `[data-testid="instant-${screen.kind}"]`
      await operateBeforeFirstPassiveEffects(page, { target: `${field} [role="switch"]`, probe: field, attr: "data-status" })
      await page.goto(screen.url)
      await expect.poll(() => record(page)).toEqual({ dispatched: true, atFirstPassiveFlush: "idle" })
      const instant = page.getByTestId(`instant-${screen.kind}`)
      const key = { kind: "save" as const, key: `setting-${screen.kind}` }
      // 保存の要求は 1 回だけ。応答を保留している間は、保存中を示し、Switch を無効にする
      await expect.poll(() => heldCount(page, key)).toBe(1)
      await expect(instant).toHaveAttribute("data-status", "saving")
      await expect(instant.getByRole("switch")).toBeDisabled()
      await stopHolding(page)
      expect(await release(page, key)).toBe(1)
      // 応答の後：保存の結果を反映し、保存中のまま残らない
      await expect(instant).toHaveAttribute("data-status", "saved")
      await expect(instant).toContainText(screen.initial ? "オフにしました" : "オンにしました")
      await expect(instant.getByRole("switch")).toBeChecked({ checked: !screen.initial })
      await expect(instant.getByRole("switch")).toBeEnabled()
      expect(await requestCount(page, `setting-${screen.kind}`)).toBe(1)
      // 次の切り替えも保存できる（保存中の印が残っていない）
      await instant.getByRole("switch").click()
      await expect(instant).toContainText(screen.initial ? "オンにしました" : "オフにしました")
      await expect(instant).toHaveAttribute("data-status", "saved")
      await expect(instant.getByRole("switch")).toBeChecked({ checked: screen.initial })
      expect(await requestCount(page, `setting-${screen.kind}`)).toBe(2)
    })
  }
})
