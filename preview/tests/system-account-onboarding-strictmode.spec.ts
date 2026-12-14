import { expect, test, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"

// 製品の不具合の回帰の検品：画面の最初の passive effect より前に、利用者が明示的な保存（useFormState.handleSubmit）を始めると、
// 開発の build の StrictMode の effect の再実行（cleanup → setup）の cleanup が、useFormState の世代を進め、
// 保存の結果を捨てた。status が submitting のまま残り、onSuccess を呼ばず、画面が先に進まなかった。
// 画面：Onboarding の組織の作成（#/onboarding）。最後の手順まで進めた下書きを閉じて開き直すと、下書きの読み込み（非同期）の後の
// commit で、作成のボタンを含むフォームが mount される。その commit と passive effect の間に、作成のボタンを押す。
// この順序は、検品が commit の中（React の DevTools の hook）で押して作る。この画面では、mount の commit の後に同期の更新があり
// （どの部品の更新かは特定していない）、React は passive effect と StrictMode の再実行を commit と同じタスクの中で実行するため、
// 利用者の入力は間に入らない。passive effect が次のタスクで実行される場合は、patterns-integration-hooks.spec.ts の
// 「form state: a submit in the mount commit」が、利用する側の mount の useEffect で送信する場合は、同じファイルの
// 「a save started by the consumer's mount effect」が確かめる。下の検品は、時間や繰り返しには頼らない（forms-workflows-strictmode.spec.ts と同じ方式）。
collectPageErrors(test)

type Server = NonNullable<Window["__fdSaOnboardingServer"]>
declare global {
  interface Window {
    __earlyCreate?: {
      armed: boolean
      dispatched: boolean
      /** 最初の passive effect（StrictMode の再実行を含む）の実行が終わった時点の、作成のボタンの data-loading */
      atFirstPassiveFlush: string | null | undefined
    }
  }
}

const CREATE = '[data-testid="onb-setup-demo"] [data-testid="onb-setup-create"]'
const server = <T,>(page: Page, fn: (s: Server) => T) =>
  page.evaluate((src) => new Function("s", `return (${src})(s)`)(window.__fdSaOnboardingServer), fn.toString()) as Promise<T>

/**
 * React DOM の開発の build は、commit のたびに __REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot を呼ぶ（DOM の変更と layout effect の後、
 * その commit の passive effect の前）。armed にした後、作成のボタンが最初に現れた commit のこの時点で、作成の要求を保留にしてから、
 * ボタンを押す。onPostCommitFiberRoot（passive effect の実行の後）の最初の呼び出しの時点で、作成中の表示がまだ描画されていないことで、
 * 「押す → 最初の passive effect と再実行 → 作成中の描画」の順序になったことを確かめる。
 */
async function createBeforeFirstPassiveEffects(page: Page) {
  await page.addInitScript((selector: string) => {
    const record: NonNullable<Window["__earlyCreate"]> = { armed: false, dispatched: false, atFirstPassiveFlush: undefined }
    window.__earlyCreate = record
    const hook = {
      renderers: new Map(),
      supportsFiber: true,
      inject: () => 1,
      onScheduleFiberRoot: () => {},
      onCommitFiberUnmount: () => {},
      onCommitFiberRoot: () => {
        if (!record.armed || record.dispatched) return
        const el = document.querySelector<HTMLElement>(selector)
        const s = window.__fdSaOnboardingServer
        if (!el || !s) return
        s.holdWhen = (r) => r.kind === "create-workspace"
        record.dispatched = true
        el.click()
      },
      onPostCommitFiberRoot: () => {
        if (record.dispatched && record.atFirstPassiveFlush === undefined) record.atFirstPassiveFlush = document.querySelector(selector)?.getAttribute("data-loading") ?? null
      },
    }
    Object.assign(window, { __REACT_DEVTOOLS_GLOBAL_HOOK__: hook })
  }, CREATE)
}

test.describe("onboarding: creating the organization before the screen's first passive effects", { tag: "@webkit" }, () => {
  test("a resumed draft at the last step: create pressed at mount finishes after StrictMode re-runs the effects", async ({ page }) => {
    await createBeforeFirstPassiveEffects(page)
    await page.goto("/#/onboarding")
    await expect(page.getByRole("heading", { level: 1, name: "Onboarding" })).toBeVisible()
    const demo = page.getByTestId("onb-setup-demo")
    // 最後の手順（データの始め方）まで進め、下書きを保存してから閉じる
    await demo.getByTestId("onb-setup-name").fill("再開の組織")
    await demo.getByRole("button", { name: "次へ" }).click()
    await demo.getByTestId("onb-setup-invites").fill("x@example.com")
    await demo.getByRole("button", { name: "次へ" }).click()
    await expect(demo.getByTestId("onb-setup")).toHaveAttribute("data-step", "data")
    await expect.poll(() => server(page, (s) => s.snapshot().drafts["u-sato"]?.step)).toBe("data")
    await demo.getByTestId("onb-setup-close").click()
    await expect(demo.getByTestId("onb-setup")).toHaveCount(0)
    // 開き直す：下書きの読み込みの後の commit で、作成のボタンを押す
    await page.evaluate(() => void (window.__earlyCreate!.armed = true))
    await demo.getByTestId("onb-setup-open").click()
    await expect.poll(() => page.evaluate(() => ({ ...window.__earlyCreate! }))).toEqual({ armed: true, dispatched: true, atFirstPassiveFlush: null })
    // 作成の要求は 1 回だけ。応答を保留している間は、作成中を示す
    await expect.poll(() => server(page, (s) => s.held.filter((r) => r.kind === "create-workspace").length)).toBe(1)
    await expect(demo.getByTestId("onb-setup-create")).toHaveAttribute("data-loading", "true")
    expect(await server(page, (s) => ((s.holdWhen = null), s.releaseHeld()))).toBe(1)
    // 応答の後：作成の結果を反映し（onSuccess）、製品の利用画面へ移る
    await expect(demo.getByTestId("onb-product")).toBeVisible()
    await expect(demo.getByTestId("onb-setup")).toHaveCount(0)
    const snap = await server(page, (s) => s.snapshot())
    expect(Object.values(snap.created)).toHaveLength(1)
    expect(snap.workspaces[Object.values(snap.created)[0]].name).toBe("再開の組織")
    expect(await server(page, (s) => s.requests.filter((r) => r.kind === "create-workspace").length)).toBe(1)
  })
})
