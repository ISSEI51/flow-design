import { expect, test, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"

// 共通の hook の横断の検品（Patterns Integration Review の 6.2、6.3）。preview/src/ssr/hooks-harness.tsx を StrictMode で描画し、
// window.__h の関数で、スコープの変更（urgent、transition、commit されない transition）、要求の保留と解放を行う。
// 確かめること
// - commit されない描画（suspend した transition の描画）が、表示中のスコープの操作と状態に影響しない（描画の中で ref を書き換えない）
// - 古い描画の関数（A → B → A の最初の A を含む）から、新しいスコープの操作を始めない
// - 新しいスコープの最初の commit で、前のスコープの値と状態を表示しない
// - commit から passive effect までの間に届いた古い結果を反映しない
collectPageErrors(test)

type Call = { id: number; kind: string; scope: string; payload?: unknown; done: boolean; aborted: boolean }
type LogEntry = Record<string, unknown> & { kind: string }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const h = <T = unknown>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([f, a]) => (window as any).__h[f as string](...(a as unknown[])), [fn, args] as const) as Promise<T>
/** 描画と effect が終わるまで待つ（時間ではなく、描画の 2 フレームと次のタスク） */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))
const calls = (page: Page) => h<Call[]>(page, "calls")
const log = (page: Page) => h<LogEntry[]>(page, "log")
const dom = async <T,>(page: Page, id: string) => JSON.parse((await h<string>(page, "dom", id)) ?? "null") as T

/** strict: false は StrictMode なしで描画する（production の build と同じく、effect を 1 回だけ実行する） */
async function open(page: Page, which: string, { strict = true }: { strict?: boolean } = {}) {
  await page.route("**/ssr.html*", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/hooks-harness.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto(`/ssr.html?case=${which}${strict ? "" : "&strict=0"}`)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.waitForFunction(() => (window as any).__ready === true)
  await expect(page.getByTestId("committed")).toHaveText("A")
  await settle(page)
}

/** 新しいスコープへの transition を始め、その描画を suspend させて commit しない（画面は A のまま） */
async function holdTransition(page: Page, scope: string) {
  await h(page, "setScopeSuspended", scope)
  await settle(page)
  await expect(page.getByTestId("committed")).toHaveText("A")
}

async function setScope(page: Page, scope: string) {
  await h(page, "setScope", scope)
  await expect(page.getByTestId("committed")).toHaveText(scope)
  await settle(page)
}

test.describe("shared hooks: uncommitted renders and stale closures", { tag: "@webkit" }, () => {
  test("bulk action: a result arriving while a scope transition is held is applied to the shown scope", async ({ page }) => {
    await open(page, "bulk")
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const w = window as any
      void w.__h.hook("bulk").start("delete", { kind: "ids", ids: ["r1"], scope: "A" }, null).then((r: unknown) => (w.__r1 = r ? "result" : "undefined"))
    })
    await expect.poll(async () => (await calls(page)).length).toBe(1)
    await holdTransition(page, "B")
    const [first] = await calls(page)
    await h(page, "resolve", first.id, [{ id: "r1", outcome: "succeeded" }])
    await settle(page)
    // 表示中の A の画面に結果を示す（commit されない B の描画のスコープで捨てない）
    await expect.poll(() => dom<{ running: boolean; summary: number | null }>(page, "bulk")).toEqual({ scope: "A", running: false, summary: 1 })
    expect(await page.evaluate(() => (window as unknown as { __r1: string }).__r1)).toBe("result")
    expect((await log(page)).some((l) => l.kind === "bulk-settled" && l.scope === "A")).toBe(true)
  })

  test("bulk action: start() from the first A after A → B → A sends no request", async ({ page }) => {
    await open(page, "bulk")
    await h(page, "keep", "firstA")
    await setScope(page, "B")
    await setScope(page, "A")
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      void (window as any).__h.hook("bulk", "firstA").start("undo", { kind: "ids", ids: ["r1"], scope: "A" }, null)
    })
    await settle(page)
    expect(await calls(page)).toHaveLength(0)
    // 現在の A の start は実行できる
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      void (window as any).__h.hook("bulk").start("undo", { kind: "ids", ids: ["r1"], scope: "A" }, null)
    })
    await expect.poll(async () => (await calls(page)).length).toBe(1)
  })

  test("bulk action: unknown rows are resolved only from a lookup started in the current scope", async ({ page }) => {
    await open(page, "bulk")
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      void (window as any).__h.hook("bulk").start("delete", { kind: "ids", ids: ["r1", "r2", "r3"], scope: "A" }, null)
    })
    await expect.poll(async () => (await calls(page)).length).toBe(1)
    const [first] = await calls(page)
    await h(page, "resolve", first.id, [
      { id: "r1", outcome: "unknown" },
      { id: "r2", outcome: "unknown" },
      { id: "r3", outcome: "unknown" },
    ])
    await settle(page)
    type Summary = { succeeded: { id: string }[]; failed: { id: string }[]; unknown: { id: string }[] }
    const summary = () =>
      page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const s = (window as any).__h.hook("bulk").summary as Summary
        return { succeeded: s.succeeded.map((i) => i.id), failed: s.failed.map((i) => i.id), unknown: s.unknown.map((i) => i.id) }
      })
    expect(await summary()).toEqual({ succeeded: [], failed: [], unknown: ["r1", "r2", "r3"] })
    // 照会を始めたときの Snapshot。照会の結果は、行ごとに完了と確定した失敗へ移す。確かめられなかった行は不明のまま
    const resolved = await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b = (window as any).__h.hook("bulk")
      const from = b.capture()
      return b.resolveUnknown([{ id: "r1", outcome: "succeeded" }, { id: "r2", outcome: "failed", message: "処理されていませんでした" }], { from })
    })
    expect(resolved).toBe(2)
    await settle(page)
    expect(await summary()).toEqual({ succeeded: ["r1"], failed: ["r2"], unknown: ["r3"] })
    // 照会の間にスコープが変わった（A → B → A）場合は、最初の A で取った Snapshot の照会の結果を反映しない
    const old = await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const w = window as any
      w.__oldFrom = w.__h.hook("bulk").capture()
      return true
    })
    expect(old).toBe(true)
    await setScope(page, "B")
    await setScope(page, "A")
    const stale = await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const w = window as any
      return w.__h.hook("bulk").resolveUnknown([{ id: "r3", outcome: "succeeded" }], { from: w.__oldFrom })
    })
    expect(stale).toBe(0)
  })

  test("notification feed: a read update from the shown scope uses that scope's updateRead while a transition is held", async ({ page }) => {
    await open(page, "feed")
    await expect.poll(async () => (await dom<{ items: string[] }>(page, "feed")).items).toEqual(["A-n1"])
    await holdTransition(page, "B")
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      void (window as any).__h.hook("feed").setRead("A-n1", true)
    })
    await expect.poll(async () => (await log(page)).filter((l) => l.kind === "updateRead-called")).toEqual([
      { kind: "updateRead-called", closureScope: "A", ids: ["A-n1"] },
    ])
  })

  test("autosave: flush while a transition is held saves the shown document with its own save", async ({ page }) => {
    await open(page, "autosave")
    await h(page, "setText", "A", "a1-edited")
    await settle(page)
    await holdTransition(page, "B")
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      void (window as any).__h.hook("autosave").flush()
    })
    await expect.poll(async () => (await log(page)).filter((l) => l.kind === "autosave-called")).toEqual([
      { kind: "autosave-called", closureScope: "A", value: "a1-edited" },
    ])
  })

  test("instant save: the first commit of a new scope shows that scope's value; an old closure starts nothing", async ({ page }) => {
    await open(page, "instant")
    await h(page, "keep", "A")
    await setScope(page, "B")
    // B の最初の commit から、B のサーバーの値（false）と idle を示す（A の値 true を 1 回も示さない）
    const commits = (await log(page)).filter((l) => l.kind === "instant-commit" && l.scope === "B")
    expect(commits.length).toBeGreaterThan(0)
    for (const c of commits) expect(c).toMatchObject({ value: false, status: "idle" })
    // A の描画の change と check は、B の状態を変えず、要求を送らない
    expect(await page.evaluate(() => (window as unknown as { __h: { hook: (n: string, f: string) => { change: (v: boolean) => boolean } } }).__h.hook("instant", "A").change(true))).toBe(false)
    expect(await page.evaluate(() => (window as unknown as { __h: { hook: (n: string, f: string) => { check: () => Promise<boolean> } } }).__h.hook("instant", "A").check())).toBe(false)
    await settle(page)
    expect(await calls(page)).toHaveLength(0)
    expect(await dom(page, "instant")).toEqual({ scope: "B", value: false, status: "idle" })
  })

  test("instant save: a result released at the commit of the next scope is not shown in it", async ({ page }) => {
    await open(page, "instant")
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(window as any).__h.hook("instant").change(false)
    })
    await expect.poll(async () => (await calls(page)).length).toBe(1)
    const [first] = await calls(page)
    // B の commit の layout effect の中で、A の保存の応答を解放する（commit から passive effect までの間）
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.evaluate((id) => ((window as any).__raceArm = { scope: "B", id, value: undefined }), first.id)
    await h(page, "setScopeTransition", "B")
    await expect(page.getByTestId("committed")).toHaveText("B")
    await settle(page)
    expect(await dom(page, "instant")).toEqual({ scope: "B", value: false, status: "idle" })
    for (const c of (await log(page)).filter((l) => l.kind === "instant-commit" && l.scope === "B")) expect(c).toMatchObject({ status: "idle" })
  })

  test("form state: the first commit of a new scope shows its own values and no saving state; an old submit sends nothing", async ({ page }) => {
    await open(page, "form")
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(window as any).__h.hook("form").setValue("name", "A-edited")
    })
    await settle(page)
    await h(page, "keep", "A")
    await setScope(page, "B")
    const commits = (await log(page)).filter((l) => l.kind === "form-commit" && l.scope === "B")
    expect(commits.length).toBeGreaterThan(0)
    for (const c of commits) expect(c).toMatchObject({ name: "B-name", status: "idle", formError: null, submitted: null })
    // A の描画で作った送信の処理は、B の値を A の save に渡さない
    expect(await page.evaluate(() => (window as unknown as { __h: { hook: (n: string, f: string) => { submit: () => Promise<boolean> } } }).__h.hook("form", "A").submit())).toBe(false)
    expect(await page.evaluate(() => (window as unknown as { __h: { hook: (n: string, f: string) => { setValue: (k: string, v: string) => boolean } } }).__h.hook("form", "A").setValue("name", "X"))).toBe(undefined)
    await settle(page)
    expect((await log(page)).filter((l) => l.kind === "form-save-called")).toEqual([])
    expect(await dom(page, "form")).toMatchObject({ scope: "B", name: "B-name", status: "idle" })
  })

  for (const mode of ["setScopeTransition", "setScope"] as const) {
    test(`form state: a save released at the commit of the next scope does not call onSuccess there (${mode})`, async ({ page }) => {
      await open(page, "form")
      await page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        void (window as any).__h.hook("form").submit()
      })
      await expect.poll(async () => (await calls(page)).length).toBe(1)
      const [first] = await calls(page)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await page.evaluate((id) => ((window as any).__raceArm = { scope: "B", id, value: { status: "success" } }), first.id)
      await h(page, mode, "B")
      await expect(page.getByTestId("committed")).toHaveText("B")
      await settle(page)
      expect((await log(page)).some((l) => l.kind === "race-resolve-at-commit")).toBe(true)
      expect((await log(page)).filter((l) => l.kind === "form-onSuccess")).toEqual([])
      expect(await dom(page, "form")).toMatchObject({ scope: "B", status: "idle" })
    })
  }

  test("bulk selection: while a query transition is held, the shown selection is fixed and changed from the shown state", async ({ page }) => {
    await open(page, "selection")
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(window as any).__h.hook("selection").selectAllMatching()
    })
    await settle(page)
    expect(await dom(page, "selection")).toMatchObject({ mode: "all", count: 100 })
    await h(page, "setQSuspended", "q2")
    await settle(page)
    const snap = await page.evaluate(() => (window as unknown as { __h: { hook: (n: string) => { snapshot: () => unknown } } }).__h.hook("selection").snapshot())
    expect(snap).toMatchObject({ kind: "query", queryKey: "q1", excludedIds: [] })
    await page.evaluate(() => (window as unknown as { __h: { hook: (n: string) => { setSelected: (id: string, v: boolean) => void } } }).__h.hook("selection").setSelected("r2", false))
    await settle(page)
    // 全件の選択のまま、r2 だけを除外する（commit されない描画の「解除された選択」から変更しない）
    expect(await dom(page, "selection")).toMatchObject({ mode: "all", count: 99 })
  })
})

// ---------------------------------------------------------------- StrictMode の effect の再実行の前に始めた保存
// 製品の不具合の回帰の検品：mount の commit から、その commit の passive effect の実行の直後の StrictMode の effect の再実行
// （cleanup → setup。react-dom 19.3.1 では、その commit のすべての passive effect の mount の後に、同じ同期の処理の中で実行する）
// までに始めた保存が、再実行の cleanup で無効になり（hook の世代を進める。useAutosave は signal も中止する）、結果が届いても
// 保存中のまま残った。この間に保存が始まる経路は 2 つある。
// 1. 利用する側の mount の passive effect（useEffect）で保存を始める（下書きの自動送信など）。下の「a save started by the
//    consumer's mount effect」が、DevTools の hook を使わずに確かめる。3 つの hook（useFormState、useInstantSave、useAutosave）。
// 2. commit の中で保存を始める、または passive effect が次のタスクで実行される画面で、利用者がその前に操作する。
//    下の「a save started before the first passive effects」は、React DOM の開発の build が commit のたびに呼ぶ
//    __REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot（DOM の変更と layout effect の後、passive effect の前）で、ボタンが最初に
//    現れた commit のうちに押す（pages-workflows-import.spec.ts と同じ方式）。
//    - useAutosave：mount の時点で値は保存済みのため、保存を始めるには、製品が markSaved で別の値を保存済みにし、同じ操作の中で
//      flush を呼ぶ必要がある（製品の画面にはない経路）。
//    - useFormState：初期値で保存できるフォーム（requireChanges なし）の送信。画面では system-account-onboarding-strictmode.spec.ts が確かめる。
//    - 即時保存（useInstantSave）は、画面で forms-workflows-strictmode.spec.ts が確かめる。
//    この検証画面の最初の描画は createRoot().render() の更新（3 は NormalPriority）で、mount の commit の後に同期の更新がない。
//    そのため passive effect は次のタスクで実行され、その前に利用者の入力が処理されうる（「precondition」の検品が確かめる）。
//    preview の画面（Create & Edit、設定、Unsaved Changes、Onboarding）では、mount の commit の後の同期の更新のため、passive effect は
//    commit と同じタスクで実行される。

declare global {
  interface Window {
    __mountPress?: { dispatched: boolean; priority: number | null; atFirstPassiveFlush: string | null | undefined }
    __mountTask?: { priority: number | null; taskBoundaryBeforeFlush: boolean | null }
  }
}

/** button が最初に現れた commit の、passive effect の前に押す。最初の passive effect の後の probe の表示を記録する */
async function pressBeforeFirstPassiveEffects(page: Page, button: string, probe: string) {
  await page.addInitScript(
    ([b, p]) => {
      const record: NonNullable<Window["__mountPress"]> = { dispatched: false, priority: null, atFirstPassiveFlush: undefined }
      window.__mountPress = record
      const hook = {
        renderers: new Map(),
        supportsFiber: true,
        inject: () => 1,
        onScheduleFiberRoot: () => {},
        onCommitFiberUnmount: () => {},
        onCommitFiberRoot: (_id: number, _root: unknown, priority: number) => {
          if (record.dispatched) return
          const el = document.querySelector<HTMLElement>(`[data-testid=${b}]`)
          if (!el) return
          record.dispatched = true
          record.priority = priority
          el.click()
        },
        onPostCommitFiberRoot: () => {
          if (record.dispatched && record.atFirstPassiveFlush === undefined) record.atFirstPassiveFlush = document.querySelector(`[data-testid=${p}]`)?.textContent ?? null
        },
      }
      Object.assign(window, { __REACT_DEVTOOLS_GLOBAL_HOOK__: hook })
    },
    [button, probe] as const
  )
}
const pressRecord = (page: Page) => page.evaluate(() => window.__mountPress)

/**
 * 操作をせずに、button が最初に現れた commit の時点で MessageChannel に印を送り（次のタスクで届く）、その commit の passive effect の
 * 実行（onPostCommitFiberRoot）の時点で、印が届いていたか（タスクの境界があったか）を記録する
 */
async function observeMountTask(page: Page, button: string) {
  await page.addInitScript((b: string) => {
    const record: NonNullable<Window["__mountTask"]> = { priority: null, taskBoundaryBeforeFlush: null }
    window.__mountTask = record
    let marker: { fired: boolean } | null = null
    const hook = {
      renderers: new Map(),
      supportsFiber: true,
      inject: () => 1,
      onScheduleFiberRoot: () => {},
      onCommitFiberUnmount: () => {},
      onCommitFiberRoot: (_id: number, _root: unknown, priority: number) => {
        if (marker || !document.querySelector(`[data-testid=${b}]`)) return
        const m = { fired: false }
        marker = m
        record.priority = priority
        const channel = new MessageChannel()
        channel.port1.onmessage = () => void (m.fired = true)
        channel.port2.postMessage(null)
      },
      onPostCommitFiberRoot: () => {
        if (marker && record.taskBoundaryBeforeFlush === null) record.taskBoundaryBeforeFlush = marker.fired
      },
    }
    Object.assign(window, { __REACT_DEVTOOLS_GLOBAL_HOOK__: hook })
  }, button)
}

test.describe("shared hooks: a save started before the first passive effects (StrictMode re-runs the effects)", { tag: "@webkit" }, () => {
  // 前提：この検証画面では、ボタンが最初に現れた commit の passive effect（StrictMode の再実行を含む）は、次のタスクで実行される
  for (const [which, button] of [
    ["mount-form", "mount-form-submit"],
    ["mount-autosave", "mount-autosave-flush"],
  ] as const) {
    test(`precondition (${which}): the passive effects of the mount commit run in a later task`, async ({ page }) => {
      await observeMountTask(page, button)
      await open(page, which)
      expect(await page.evaluate(() => window.__mountTask)).toEqual({ priority: 3, taskBoundaryBeforeFlush: true })
    })
  }

  test("autosave: markSaved then flush in one handler saves the current value, is not aborted, and finishes", async ({ page }) => {
    await pressBeforeFirstPassiveEffects(page, "mount-autosave-flush", "mount-autosave")
    await open(page, "mount-autosave")
    // 押した commit は createRoot().render() の更新（3 は NormalPriority）。最初の passive effect の後も、保存中の描画の前
    expect(await pressRecord(page)).toEqual({ dispatched: true, priority: 3, atFirstPassiveFlush: JSON.stringify({ status: "saved" }) })
    const [save] = await calls(page)
    expect(save).toMatchObject({ kind: "mount-autosave", payload: "a0", done: false, aborted: false })
    expect(await dom(page, "mount-autosave")).toEqual({ status: "saving" })
    await h(page, "resolve", save.id, undefined)
    await settle(page)
    expect(await dom(page, "mount-autosave")).toEqual({ status: "saved" })
    expect((await calls(page)).length).toBe(1)
    expect((await log(page)).filter((l) => l.kind === "mount-autosave-flushed")).toEqual([{ kind: "mount-autosave-flushed", ok: true }])
  })

  // 本当のアンマウントは、利用者が指示して実行中の保存の待機を中止しない（保存の失敗ではない）。後から届いた結果は画面に反映せず、
  // flush() の Promise は実際の結果（最新の値が保存できた：true）で解決する。変更の前（v0.1.1）は、待機を中止し、false を返した
  test("autosave: after a real unmount, the save in flight is not aborted; its late result is not applied and flush() resolves with it", async ({ page }) => {
    await open(page, "mount-autosave")
    await page.getByTestId("mount-autosave-flush").click()
    await expect.poll(async () => (await calls(page)).length).toBe(1)
    expect((await calls(page))[0]).toMatchObject({ kind: "mount-autosave", payload: "a0", aborted: false })
    expect(await dom(page, "mount-autosave")).toEqual({ status: "saving" })
    await h(page, "unmountProbe")
    await settle(page)
    expect(await h(page, "dom", "mount-autosave")).toBeNull()
    const [save] = await calls(page)
    expect(save.aborted).toBe(false)
    await h(page, "resolve", save.id, undefined)
    await settle(page)
    await expect.poll(() => log(page)).toContainEqual({ kind: "mount-autosave-flushed", ok: true })
    expect((await log(page)).filter((l) => l.kind === "mount-autosave-flushed")).toEqual([{ kind: "mount-autosave-flushed", ok: true }])
  })

  test("form state: a submit in the mount commit finishes after StrictMode re-runs the effects, and the next submit is sent", async ({ page }) => {
    await pressBeforeFirstPassiveEffects(page, "mount-form-submit", "mount-form")
    await open(page, "mount-form")
    // 最初の passive effect（StrictMode の再実行を含む）の時点では、送信中の描画の前
    expect(await pressRecord(page)).toEqual({ dispatched: true, priority: 3, atFirstPassiveFlush: JSON.stringify({ status: "idle", submitting: false }) })
    const [first] = await calls(page)
    expect(first).toMatchObject({ kind: "mount-form", payload: { name: "初期の名前" }, done: false })
    expect(await dom(page, "mount-form")).toEqual({ status: "submitting", submitting: true })
    await h(page, "resolve", first.id, { status: "success" })
    await settle(page)
    // 保存の結果を反映し、submitting のまま残らない
    expect(await dom(page, "mount-form")).toEqual({ status: "succeeded", submitting: false })
    expect((await log(page)).filter((l) => l.kind === "mount-form-submitted")).toEqual([{ kind: "mount-form-submitted", ok: true }])
    // 次の送信も送る（送信中の印が残っていない）
    await page.getByTestId("mount-form-submit").click()
    await expect.poll(async () => (await calls(page)).length).toBe(2)
    await h(page, "resolve", (await calls(page))[1].id, { status: "success" })
    await settle(page)
    expect(await dom(page, "mount-form")).toEqual({ status: "succeeded", submitting: false })
    expect((await log(page)).filter((l) => l.kind === "mount-form-submitted")).toEqual([
      { kind: "mount-form-submitted", ok: true },
      { kind: "mount-form-submitted", ok: true },
    ])
  })

  // 本当のアンマウントの後に届いた結果は画面に反映しない。handleSubmit の Promise は実際の結果（保存できた：true）で解決する。
  // 変更の前（v0.1.1）は、false を返した
  test("form state: after a real unmount, the late result is not applied and handleSubmit resolves with it", async ({ page }) => {
    await open(page, "mount-form")
    await page.getByTestId("mount-form-submit").click()
    await expect.poll(async () => (await calls(page)).length).toBe(1)
    expect(await dom(page, "mount-form")).toEqual({ status: "submitting", submitting: true })
    await h(page, "unmountProbe")
    await settle(page)
    expect(await h(page, "dom", "mount-form")).toBeNull()
    const [save] = await calls(page)
    await h(page, "resolve", save.id, { status: "success" })
    await settle(page)
    await expect.poll(() => log(page)).toContainEqual({ kind: "mount-form-submitted", ok: true })
    expect((await log(page)).filter((l) => l.kind === "mount-form-submitted")).toEqual([{ kind: "mount-form-submitted", ok: true }])
  })
})

test.describe("shared hooks: a save started by the consumer's mount effect (StrictMode re-runs the effects)", { tag: "@webkit" }, () => {
  // 利用する側の useEffect（mount）で保存を始める。StrictMode の再実行は、hook の cleanup と setup の後に、その effect をもう一度実行する。
  // 2 回目の開始は、保存中のため送らない（要求は 1 件）。最初の保存の結果を反映し、保存中のまま残らないこと
  test("form state: a submit started in the mount effect finishes, and the re-run's submit is not sent", async ({ page }) => {
    await open(page, "auto-form")
    expect(await calls(page)).toHaveLength(1)
    const [save] = await calls(page)
    expect(save).toMatchObject({ kind: "auto-form", payload: { name: "初期の名前" }, done: false })
    expect(await dom(page, "auto-form")).toEqual({ status: "submitting", submitting: true })
    expect((await log(page)).filter((l) => l.kind === "auto-form-submitted")).toEqual([{ kind: "auto-form-submitted", ok: false }])
    await h(page, "resolve", save.id, { status: "success" })
    await settle(page)
    expect(await dom(page, "auto-form")).toEqual({ status: "succeeded", submitting: false })
    expect((await log(page)).filter((l) => l.kind === "auto-form-submitted")).toEqual([
      { kind: "auto-form-submitted", ok: false },
      { kind: "auto-form-submitted", ok: true },
    ])
  })

  // save は AbortSignal に従う（自動レビューの指摘 (1)：再実行で待機を中止すると、保存は AbortError で失敗し、結果が不明になった）
  test("instant save: a change started in the mount effect is saved after the re-run, and its signal is not aborted", async ({ page }) => {
    await open(page, "auto-instant")
    expect(await calls(page)).toHaveLength(1)
    const [save] = await calls(page)
    // useScopeGuard は再実行で待機を中止せず、世代を進めない（Ticket はそのまま有効）
    expect(save).toMatchObject({ kind: "auto-instant", payload: true, done: false, aborted: false })
    expect(await dom(page, "auto-instant")).toEqual({ value: true, status: "saving" })
    expect((await log(page)).filter((l) => l.kind === "auto-instant-change")).toEqual([
      { kind: "auto-instant-change", ok: true },
      { kind: "auto-instant-change", ok: false },
    ])
    await h(page, "resolve", save.id, undefined)
    await settle(page)
    expect(await dom(page, "auto-instant")).toEqual({ value: true, status: "saved" })
  })

  test("autosave: markSaved then flush in the mount effect saves the current value, is not aborted, and finishes", async ({ page }) => {
    await open(page, "auto-autosave")
    expect(await calls(page)).toHaveLength(1)
    const [save] = await calls(page)
    expect(save).toMatchObject({ kind: "auto-autosave", payload: "a0", done: false })
    expect(await dom(page, "auto-autosave")).toEqual({ status: "saving" })
    await h(page, "resolve", save.id, undefined)
    await settle(page)
    expect(await dom(page, "auto-autosave")).toEqual({ status: "saved" })
    // 再実行で保存の待機を中止しない
    expect((await calls(page))[0].aborted).toBe(false)
    // 再実行の flush は、実行中の保存の後に最新の値を確かめる（保存済みのため、もう一度は送らない）
    expect(await calls(page)).toHaveLength(1)
    expect((await log(page)).filter((l) => l.kind === "auto-autosave-flushed")).toEqual([
      { kind: "auto-autosave-flushed", ok: true },
      { kind: "auto-autosave-flushed", ok: true },
    ])
  })
})

test.describe("shared hooks: unmount (no StrictMode, as in the production build)", { tag: "@webkit" }, () => {
  // hook は、アンマウントや画面の移動を理由に新しい保存を始めない。アンマウントの処理の中（useAutosave より後に宣言した useLayoutEffect の
  // cleanup）で flush() を呼んでも、利用者が指示していない未保存の入力を送らない（false：保存できたことを確かめていない）。
  // 変更の前（v0.1.1）は、保存を送った
  test("autosave: a flush() in an unmount cleanup does not send the unsaved edit, and returns false", async ({ page }) => {
    await open(page, "unmount-flush", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    expect(await dom(page, "unmount-flush")).toEqual({ value: "a1", status: "unsaved" })
    expect(await calls(page)).toEqual([])
    await page.getByTestId("unmount-probe").click()
    await settle(page)
    expect(await h(page, "dom", "unmount-flush")).toBeNull()
    await expect.poll(() => log(page)).toContainEqual({ kind: "unmount-flush-flushed", ok: false })
    expect(await calls(page)).toEqual([])
  })

  // 独立した検品の F1：cleanup の位置によらない。祖先の useLayoutEffect の cleanup と、useAutosave より前に宣言した useLayoutEffect の
  // cleanup は、usePresence の cleanup より前に実行される（その時点では、hook はまだ表示していると判定する）。flush() は次の microtask で
  // 判定するため、送らない。変更の前（3cf94e1）は、ancestor と early で保存を送った（passive は送らなかった）
  for (const at of ["ancestor", "early", "passive"] as const) {
    test(`autosave: a flush() in the ${at} cleanup at a real unmount does not send the unsaved edit, and returns false`, async ({ page }) => {
      await open(page, `cleanup-flush&at=${at}`, { strict: false })
      await h(page, "setText", "A", "a1")
      await settle(page)
      expect(await dom(page, "cleanup-flush")).toEqual({ value: "a1", status: "unsaved" })
      await page.getByTestId("unmount-probe").click()
      await settle(page)
      expect(await h(page, "dom", "cleanup-flush")).toBeNull()
      expect(await calls(page)).toEqual([])
      await expect.poll(() => log(page)).toContainEqual({ kind: "cleanup-flush-flushed", ok: false })
      expect(await calls(page)).toEqual([])
    })
  }

  // 表示している間に呼んだ flush() は送る（移動の前に指示された保存）。同じイベントの処理の中で、続けて部品をアンマウントしても送る
  // （移動の state の更新は、flush() の判定の後に commit される）。保存の待機は中止せず、Promise は実際の結果で解決する
  test("autosave: a flush() while shown, followed by an unmount in the same event handler, sends the edit and resolves with its result", async ({ page }) => {
    await open(page, "cleanup-flush", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    await page.getByTestId("cleanup-flush-leave").click()
    await settle(page)
    expect(await h(page, "dom", "cleanup-flush")).toBeNull()
    expect((await calls(page)).map((c) => [c.payload, c.done, c.aborted])).toEqual([["a1", false, false]])
    await h(page, "resolve", (await calls(page))[0].id, undefined)
    await expect.poll(() => log(page)).toContainEqual({ kind: "cleanup-flush-called", ok: true })
  })

  // 結果を待たずに移動し、移動の commit が flush() の判定（次の microtask）より前に実行された場合（flushSync）：送らない（記録する挙動。
  // 移動の前に保存する場合は、flush() の結果を待ってから移動する）
  test("autosave: a flush() followed in the same task by a flushSync unmount does not send, and returns false", async ({ page }) => {
    await open(page, "cleanup-flush", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    await page.evaluate(() =>
      (window as unknown as { __h: { hook: (n: string) => { flushThenUnmountSync: () => void } } }).__h.hook("cleanupFlush").flushThenUnmountSync()
    )
    await settle(page)
    expect(await h(page, "dom", "cleanup-flush")).toBeNull()
    expect(await calls(page)).toEqual([])
    await expect.poll(() => log(page)).toContainEqual({ kind: "cleanup-flush-called", ok: false })
  })

  // 移動の確認の「保存して移動」（useUnsavedChanges の onSave に flush() を渡す）：表示している間に flush() を呼ぶため送る。保存の結果を
  // 待ってから移動する
  test("autosave: save and leave in the navigation confirmation sends the edit, waits for the save and then leaves", async ({ page }) => {
    await open(page, "leave-guard", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    expect(await dom(page, "leave-guard")).toEqual({ value: "a1", status: "unsaved" })
    await page.getByTestId("leave-guard-go").click()
    const dialog = page.getByRole("alertdialog")
    await dialog.getByRole("button", { name: "保存して移動" }).click()
    await expect.poll(async () => (await calls(page)).length).toBe(1)
    expect((await calls(page)).map((c) => [c.kind, c.payload, c.done])).toEqual([["leave-guard", "a1", false]])
    // 保存の結果を待つ間は移動しない
    await settle(page)
    expect(await dom(page, "leave-guard")).toEqual({ value: "a1", status: "saving" })
    await h(page, "resolve", (await calls(page))[0].id, undefined)
    await expect.poll(() => h(page, "dom", "leave-guard")).toBeNull()
    expect((await log(page)).filter((l) => l.kind === "leave-guard-flushed")).toEqual([{ kind: "leave-guard-flushed", ok: true }])
    expect(await calls(page)).toHaveLength(1)
  })

  // 応答の解決と同期のアンマウント（flushSync）を同じ処理の中で行う。応答の処理は、アンマウントの cleanup の後の microtask
  // （世代の更新）より前に実行される。表示していないため保持し、本当のアンマウントの判定の時点で、画面に反映せず、onSuccess を呼ばずに、
  // Promise を実際の結果（保存できた：true）で解決する。変更の前（v0.1.1）は、false を返した
  test("form state and autosave: a response resolved in the same task as an unmount is not applied; the Promises resolve with it", async ({ page }) => {
    await open(page, "resolve-unmount", { strict: false })
    await page.evaluate(() => (window as unknown as { __h: { hook: (n: string) => { submit: () => void } } }).__h.hook("resolveUnmount").submit())
    await h(page, "setText", "A", "a1")
    await settle(page)
    await page.evaluate(() => (window as unknown as { __h: { hook: (n: string) => { flush: () => void } } }).__h.hook("resolveUnmount").flush())
    await settle(page)
    expect(await dom(page, "resolve-unmount")).toEqual({ form: "submitting", submitting: true, value: "a1", autosave: "saving" })
    expect((await calls(page)).map((c) => [c.kind, c.payload, c.done])).toEqual([
      ["resolve-unmount-form", { name: "初期の名前" }, false],
      ["resolve-unmount-autosave", "a1", false],
    ])
    await h(page, "resolveThenUnmount", { "resolve-unmount-form": { status: "success" }, "resolve-unmount-autosave": null })
    await settle(page)
    expect(await h(page, "dom", "resolve-unmount")).toBeNull()
    const entries = (await log(page)).filter((l) => l.kind.startsWith("resolve-unmount-"))
    expect(entries).toContainEqual({ kind: "resolve-unmount-submitted", ok: true })
    expect(entries).toContainEqual({ kind: "resolve-unmount-flushed", ok: true })
    expect(entries.filter((l) => l.kind === "resolve-unmount-onSuccess")).toEqual([])
    expect(entries).toHaveLength(2)
  })

  const flushAfter = (page: Page, label: string) =>
    page.evaluate((l) => (window as unknown as { __h: { hook: (n: string) => { flush: (label: string) => void } } }).__h.hook("unmountFlush").flush(l), label)
  const flushes = async (page: Page) => (await log(page)).filter((l) => l.kind === "unmount-flush-flushed" || l.kind === "unmount-flush-called")

  // 保存中のアンマウント：実行中の保存（利用者が指示した保存）の待機を中止しない。cleanup の flush() は、保存中に変えた値の新しい保存を始めない。
  // 実行中の保存の結果は使わない（false）。変更の前（v0.1.1）は、実行中の保存の待機を中止した（AbortSignal に従う save は失敗した）
  test("autosave: a real unmount during a save does not abort it, and a flush() in the cleanup does not start a new save", async ({ page }) => {
    await open(page, "unmount-flush&honor=1", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    await flushAfter(page, "first")
    await settle(page)
    expect(await dom(page, "unmount-flush")).toEqual({ value: "a1", status: "saving" })
    await h(page, "setText", "A", "a2")
    await settle(page)
    await page.getByTestId("unmount-probe").click()
    await settle(page)
    expect(await h(page, "dom", "unmount-flush")).toBeNull()
    expect((await calls(page)).map((c) => [c.payload, c.done, c.aborted])).toEqual([["a1", false, false]])
    await h(page, "resolve", (await calls(page))[0].id, undefined)
    await expect.poll(async () => (await flushes(page)).length).toBe(2)
    expect(await flushes(page)).toEqual(
      expect.arrayContaining([
        { kind: "unmount-flush-called", label: "first", ok: false },
        { kind: "unmount-flush-flushed", ok: false },
      ])
    )
    expect(await calls(page)).toHaveLength(1)
  })

  // H2（D）：アンマウントの後に届いた保存の結果で、実行中の印を消し、成功なら最後に保存できた値を記録する（画面には反映しない）。
  // その後の flush() は送らず、最新の値が保存できていれば true を返す（変更の前は、実行中の印が残り、false を返した）
  test("autosave: a flush() after an unmount, after the save in flight succeeded with the latest value, does not send and returns true", async ({ page }) => {
    await open(page, "unmount-flush", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    await flushAfter(page, "first")
    await settle(page)
    await page.getByTestId("unmount-probe").click()
    await settle(page)
    const [save] = await calls(page)
    expect(save).toMatchObject({ payload: "a1", done: false, aborted: false })
    await h(page, "resolve", save.id, undefined)
    await expect.poll(async () => (await flushes(page)).length).toBe(2)
    await flushAfter(page, "after")
    await expect.poll(async () => (await flushes(page)).length).toBe(3)
    expect((await flushes(page))[2]).toEqual({ kind: "unmount-flush-called", label: "after", ok: true })
    expect(await calls(page)).toHaveLength(1)
  })

  // 保存中に呼んだ flush()（マウントしている間）：実行中の保存が成功した後に、最新の値を送り、その結果で解決する。
  // 変更の前（v0.1.1）は、実行中の保存の後に最新の値が変わっていると、送らずに false を返した（入力が止まった後の自動保存が送る）
  test("autosave: a flush() during a save sends the latest value after the save succeeds, and resolves with its result", async ({ page }) => {
    await open(page, "unmount-flush", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    await flushAfter(page, "first")
    await settle(page)
    await h(page, "setText", "A", "a2")
    await settle(page)
    await flushAfter(page, "second")
    await settle(page)
    expect((await calls(page)).map((c) => c.payload)).toEqual(["a1"])
    await h(page, "resolve", (await calls(page))[0].id, undefined)
    await expect.poll(async () => (await calls(page)).map((c) => c.payload)).toEqual(["a1", "a2"])
    await h(page, "resolve", (await calls(page))[1].id, undefined)
    await expect.poll(async () => (await flushes(page)).length).toBe(2)
    expect(await flushes(page)).toEqual([
      { kind: "unmount-flush-called", label: "first", ok: false },
      { kind: "unmount-flush-called", label: "second", ok: true },
    ])
    expect(await dom(page, "unmount-flush")).toEqual({ value: "a2", status: "saved" })
  })

  // 保存中に呼んだ flush() は、アンマウントの前に指示された保存である。本当のアンマウントの後も、実行中の保存が成功した後に送る
  // （画面には反映しない）。送るのは flush() が送るかを判定した時点（次の microtask）で commit されている値で（この検品では、呼んだ時点の値と同じ）、
  // Promise は実際の結果で解決する。cleanup の flush() は送らない。
  // 変更の前（v0.1.1）は、アンマウントの後に送らなかった
  test("autosave: a flush() during a save, then a real unmount: the flushed value is sent after the save in flight succeeds", async ({ page }) => {
    await open(page, "unmount-flush", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    await flushAfter(page, "first")
    await settle(page)
    await h(page, "setText", "A", "a2")
    await settle(page)
    await flushAfter(page, "second")
    await settle(page)
    expect((await calls(page)).map((c) => c.payload)).toEqual(["a1"])
    await page.getByTestId("unmount-probe").click()
    await settle(page)
    expect(await h(page, "dom", "unmount-flush")).toBeNull()
    await h(page, "resolve", (await calls(page))[0].id, undefined)
    await expect.poll(async () => (await calls(page)).map((c) => [c.payload, c.aborted])).toEqual([
      ["a1", false],
      ["a2", false],
    ])
    await h(page, "resolve", (await calls(page))[1].id, undefined)
    await expect.poll(async () => (await flushes(page)).length).toBe(3)
    expect(await flushes(page)).toEqual(
      expect.arrayContaining([
        { kind: "unmount-flush-called", label: "first", ok: false },
        { kind: "unmount-flush-called", label: "second", ok: true },
        // cleanup の flush()：送らない。実行中の保存（a1）が終わった時点で、最新の値（a2）は保存できていない
        { kind: "unmount-flush-flushed", ok: false },
      ])
    )
    expect(await calls(page)).toHaveLength(2)
  })

  // 入力が止まるのを待っている編集は、アンマウントを理由に送らない（対照：変更の前も同じ）
  test("autosave: an edit waiting for its debounce at a real unmount is not sent", async ({ page }) => {
    await open(page, "hide-show", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    expect(await dom(page, "hide-show")).toMatchObject({ value: "a1", autosave: "unsaved" })
    await h(page, "unmountRoot")
    await settle(page)
    expect(await h(page, "dom", "hide-show")).toBeNull()
    expect(await calls(page)).toEqual([])
  })

  // 明示的な保存、即時保存、自動保存：本当のアンマウントは、実行中の保存の待機を中止しない。結果は画面に反映せず、callback を呼ばず、
  // Promise は実際の結果（保存できた：true）で解決する。変更の前は、即時保存と自動保存の待機を中止し、Promise は false だった
  test("form state, instant save and autosave: a real unmount does not abort the saves in flight; their results are not applied and the Promises resolve with them", async ({ page }) => {
    await open(page, "hide-show", { strict: false })
    const act = (fn: string, ...args: unknown[]) =>
      page.evaluate(([f, a]) => {
        const p = (window as unknown as { __h: { hook: (n: string) => Record<string, (...x: unknown[]) => void> } }).__h.hook("hideShow")
        p[f as string](...(a as unknown[]))
      }, [fn, args] as const)
    await act("submit")
    await act("change", true)
    await h(page, "setText", "A", "a1")
    await settle(page)
    await act("flush", "first")
    await settle(page)
    await h(page, "unmountRoot")
    await settle(page)
    expect((await calls(page)).map((c) => [c.kind, c.done, c.aborted])).toEqual([
      ["hide-show-form", false, false],
      ["hide-show-instant", false, false],
      ["hide-show-autosave", false, false],
    ])
    const [form, instant, autosave] = await calls(page)
    await h(page, "resolve", form.id, { status: "success" })
    await h(page, "resolve", instant.id, undefined)
    await h(page, "resolve", autosave.id, undefined)
    await settle(page)
    const entries = (await log(page)).filter((l) => l.kind.startsWith("hide-show-") && l.kind !== "hide-show-change")
    expect(entries).toContainEqual({ kind: "hide-show-submitted", scope: "A", ok: true })
    expect(entries).toContainEqual({ kind: "hide-show-flushed", label: "first", ok: true })
    expect(entries.filter((l) => l.kind === "hide-show-onSuccess")).toEqual([])
    expect(entries).toHaveLength(2)
    expect(await calls(page)).toHaveLength(3)
  })
})

test.describe("shared hooks: Suspense hides and re-shows the content during a save (no StrictMode, as in the production build)", { tag: "@webkit" }, () => {
  // transition ではない更新（startTransition の外の __h.setScope("suspend:<scope>")）で兄弟の部品を suspend させ、Suspense が保存中の内容を隠す
  // （layout effect の cleanup だけを実行し、passive effect は残る）。__h.setScope(<scope>) で再表示する（layout effect の setup だけを実行し、state は残る）。
  // hook は非表示をアンマウントとして扱わない（世代を進めず、待機を中止しない）。隠している間に届いた結果は保持し、再表示の commit の後に
  // 反映する（結果の callback と Promise も、その時点）。本当のアンマウントでは、保持した結果を捨てる（Promise は false、callback は呼ばない）。
  // 即時保存と自動保存の save、即時保存の verify は AbortSignal に従う（自動レビューの指摘 (2)：隠した時点で中止すると、隠している間に失敗した）
  type HideShow = { submit: () => void; reset: () => void; change: (next: boolean) => void; check: () => void; flush: (label: string) => void }
  const act = <K extends keyof HideShow>(page: Page, fn: K, ...args: Parameters<HideShow[K]>) =>
    page.evaluate(([f, a]) => {
      const probe = (window as unknown as { __h: { hook: (n: string) => Record<string, (...x: unknown[]) => void> } }).__h.hook("hideShow")
      probe[f as string](...(a as unknown[]))
    }, [fn, args] as const)
  const probe = (page: Page) => dom<Record<string, unknown>>(page, "hide-show")
  const entries = async (page: Page, kind: string) => (await log(page)).filter((l) => l.kind === kind)
  async function hide(page: Page, scope: string) {
    await h(page, "setScope", `suspend:${scope}`)
    await expect(page.getByTestId("suspended")).toBeVisible()
    await settle(page)
  }
  async function show(page: Page, scope: string) {
    await h(page, "setScope", scope)
    await expect(page.getByTestId("suspended")).toHaveCount(0)
    await expect(page.getByTestId("committed")).toHaveText(scope)
    await settle(page)
  }

  test("form state, instant save and autosave: a response that arrives after the re-show is applied, and the next save is sent", async ({ page }) => {
    await open(page, "hide-show", { strict: false })
    await act(page, "submit")
    await act(page, "change", true)
    await h(page, "setText", "A", "a1")
    await settle(page)
    // flush を 2 回：1 回目は保存を始め、2 回目は実行中の保存の後に最新の値を確かめる
    await act(page, "flush", "first")
    await act(page, "flush", "second")
    await settle(page)
    expect(await probe(page)).toEqual({ scope: "A", form: "submitting", submitting: true, instant: "saving", instantValue: true, value: "a1", autosave: "saving" })
    expect((await calls(page)).map((c) => [c.kind, c.done, c.aborted])).toEqual([
      ["hide-show-form", false, false],
      ["hide-show-instant", false, false],
      ["hide-show-autosave", false, false],
    ])
    await hide(page, "A")
    // 隠しても、即時保存と自動保存の待機を中止しない（アンマウントではない）
    expect((await calls(page)).map((c) => [c.kind, c.done, c.aborted])).toEqual([
      ["hide-show-form", false, false],
      ["hide-show-instant", false, false],
      ["hide-show-autosave", false, false],
    ])
    await show(page, "A")
    expect(await probe(page)).toEqual({ scope: "A", form: "submitting", submitting: true, instant: "saving", instantValue: true, value: "a1", autosave: "saving" })
    const [form, instant, autosave] = await calls(page)
    await h(page, "resolve", form.id, { status: "success" })
    await h(page, "resolve", instant.id, undefined)
    await h(page, "resolve", autosave.id, undefined)
    await settle(page)
    // 再表示の後に届いた結果を反映し、保存中のまま残らない
    expect(await probe(page)).toEqual({ scope: "A", form: "succeeded", submitting: false, instant: "saved", instantValue: true, value: "a1", autosave: "saved" })
    expect(await entries(page, "hide-show-onSuccess")).toEqual([{ kind: "hide-show-onSuccess", scope: "A" }])
    expect(await entries(page, "hide-show-submitted")).toEqual([{ kind: "hide-show-submitted", scope: "A", ok: true }])
    expect(await entries(page, "hide-show-flushed")).toEqual([
      { kind: "hide-show-flushed", label: "first", ok: true },
      { kind: "hide-show-flushed", label: "second", ok: true },
    ])
    // 次の送信、変更、保存も送る
    await act(page, "submit")
    await act(page, "change", false)
    await h(page, "setText", "A", "a2")
    await settle(page)
    await act(page, "flush", "third")
    await settle(page)
    expect((await calls(page)).slice(3).map((c) => [c.kind, c.payload, c.done])).toEqual([
      ["hide-show-form", { name: "A-name" }, false],
      ["hide-show-instant", false, false],
      ["hide-show-autosave", "a2", false],
    ])
    expect(await entries(page, "hide-show-change")).toEqual([
      { kind: "hide-show-change", ok: true },
      { kind: "hide-show-change", ok: true },
    ])
  })

  test("form state and autosave: a save invalidated by a scope change before the content is hidden is not applied after the re-show", async ({ page }) => {
    await open(page, "hide-show", { strict: false })
    await act(page, "submit")
    await h(page, "setText", "A", "a1")
    await settle(page)
    await act(page, "flush", "A")
    await settle(page)
    expect((await calls(page)).map((c) => [c.kind, c.scope, c.done])).toEqual([
      ["hide-show-form", "A", false],
      ["hide-show-autosave", "A", false],
    ])
    await setScope(page, "B")
    expect(await probe(page)).toEqual({ scope: "B", form: "idle", submitting: false, instant: "idle", instantValue: false, value: "b0", autosave: "saved" })
    await hide(page, "B")
    await show(page, "B")
    const [form, autosave] = await calls(page)
    await h(page, "resolve", form.id, { status: "success" })
    await h(page, "resolve", autosave.id, undefined)
    await settle(page)
    // スコープの変更は、前のスコープの保存の待機を中止する（既存の契約。アンマウントとは異なる）
    expect((await calls(page)).find((c) => c.kind === "hide-show-autosave")!.aborted).toBe(true)
    // スコープ A の結果は、再表示の後も、スコープ B の状態を変えない
    expect(await probe(page)).toEqual({ scope: "B", form: "idle", submitting: false, instant: "idle", instantValue: false, value: "b0", autosave: "saved" })
    expect(await entries(page, "hide-show-onSuccess")).toEqual([])
    expect(await entries(page, "hide-show-submitted")).toEqual([{ kind: "hide-show-submitted", scope: "A", ok: false }])
    expect(await entries(page, "hide-show-flushed")).toEqual([{ kind: "hide-show-flushed", label: "A", ok: false }])
  })

  test("form state: a submit invalidated by reset before the content is hidden is not applied after the re-show", async ({ page }) => {
    await open(page, "hide-show", { strict: false })
    await act(page, "submit")
    await settle(page)
    expect(await probe(page)).toMatchObject({ form: "submitting", submitting: true })
    await act(page, "reset")
    await settle(page)
    expect(await entries(page, "hide-show-reset")).toEqual([{ kind: "hide-show-reset", ok: true }])
    expect(await probe(page)).toMatchObject({ form: "idle", submitting: false })
    await hide(page, "A")
    await show(page, "A")
    const [form] = await calls(page)
    await h(page, "resolve", form.id, { status: "success" })
    await settle(page)
    expect(await probe(page)).toMatchObject({ form: "idle", submitting: false })
    expect(await entries(page, "hide-show-onSuccess")).toEqual([])
    expect(await entries(page, "hide-show-submitted")).toEqual([{ kind: "hide-show-submitted", scope: "A", ok: false }])
  })

  // B：隠している間に届いた結果は、再表示の commit の後に反映する。結果の callback（onSuccess）と Promise（handleSubmit、flush()、check()）は、
  // 再表示の時点で、実際の値で解決する（隠している間に false で解決しない）。callback は Promise の解決より前に呼ぶ
  test("form state, instant save and autosave: a response that arrives while hidden is applied at the re-show; callbacks and Promises settle then, not before", async ({ page }) => {
    await open(page, "hide-show", { strict: false })
    await act(page, "submit")
    await act(page, "change", true)
    await h(page, "setText", "A", "a1")
    await settle(page)
    await act(page, "flush", "first")
    await act(page, "flush", "second")
    await settle(page)
    await hide(page, "A")
    const [form, instant, autosave] = await calls(page)
    await h(page, "resolve", form.id, { status: "success" })
    await h(page, "resolve", instant.id, undefined)
    await h(page, "resolve", autosave.id, undefined)
    await settle(page)
    // 隠している間：状態を変えず、callback を呼ばず、Promise を解決しない
    expect(await probe(page)).toEqual({ scope: "A", form: "submitting", submitting: true, instant: "saving", instantValue: true, value: "a1", autosave: "saving" })
    expect((await log(page)).filter((l) => l.kind.startsWith("hide-show-") && l.kind !== "hide-show-change")).toEqual([])
    await show(page, "A")
    await expect.poll(async () => (await probe(page)).form).toBe("succeeded")
    expect(await probe(page)).toEqual({ scope: "A", form: "succeeded", submitting: false, instant: "saved", instantValue: true, value: "a1", autosave: "saved" })
    const after = (await log(page)).filter((l) => l.kind.startsWith("hide-show-") && l.kind !== "hide-show-change")
    expect(after).toContainEqual({ kind: "hide-show-onSuccess", scope: "A" })
    expect(after).toContainEqual({ kind: "hide-show-submitted", scope: "A", ok: true })
    expect(after).toContainEqual({ kind: "hide-show-flushed", label: "first", ok: true })
    expect(after).toContainEqual({ kind: "hide-show-flushed", label: "second", ok: true })
    expect(after).toHaveLength(4)
    // onSuccess は handleSubmit の Promise の解決より前
    expect(after.findIndex((l) => l.kind === "hide-show-onSuccess")).toBeLessThan(after.findIndex((l) => l.kind === "hide-show-submitted"))
    // 次の保存も送る
    await h(page, "setText", "A", "a2")
    await settle(page)
    await act(page, "flush", "third")
    await settle(page)
    expect((await calls(page)).slice(3).map((c) => [c.kind, c.payload, c.done, c.aborted])).toEqual([["hide-show-autosave", "a2", false, false]])
  })

  test("instant save: check() whose response arrives while hidden applies the server value at the re-show and resolves true then", async ({ page }) => {
    await open(page, "hide-show", { strict: false })
    await act(page, "check")
    await settle(page)
    expect(await probe(page)).toMatchObject({ instant: "checking", instantValue: false })
    await hide(page, "A")
    const [verify] = await calls(page)
    expect(verify).toMatchObject({ kind: "hide-show-verify", done: false, aborted: false })
    await h(page, "resolve", verify.id, true)
    await settle(page)
    expect(await entries(page, "hide-show-checked")).toEqual([])
    expect(await probe(page)).toMatchObject({ instant: "checking", instantValue: false })
    await show(page, "A")
    await expect.poll(() => entries(page, "hide-show-checked")).toEqual([{ kind: "hide-show-checked", ok: true }])
    expect(await probe(page)).toMatchObject({ instant: "idle", instantValue: true })
  })

  test("form state: an async validation in progress when the content is hidden is not aborted, and its result is shown after the re-show", async ({ page }) => {
    await open(page, "hide-show-validate", { strict: false })
    await expect.poll(async () => (await calls(page)).map((c) => [c.kind, c.payload])).toEqual([["hide-show-validate", "c1"]])
    await settle(page)
    expect(await dom(page, "hide-show-validate")).toEqual({ status: "validating", message: null })
    await hide(page, "A")
    expect((await calls(page))[0]).toMatchObject({ done: false, aborted: false })
    await h(page, "resolve", (await calls(page))[0].id, null)
    await settle(page)
    await show(page, "A")
    await expect.poll(() => dom(page, "hide-show-validate")).toEqual({ status: "valid", message: null })
    expect(await calls(page)).toHaveLength(1)
  })

  // 隠している間（アンマウントの処理の中を含む）に呼んだ flush() は、再表示まで保存を始めない（本当のアンマウントでは送らない）。
  // 変更の前は、隠している間に保存を送った
  test("autosave: a flush() while hidden starts the save after the re-show, not while hidden", async ({ page }) => {
    await open(page, "hide-show", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    await hide(page, "A")
    await act(page, "flush", "hidden")
    await settle(page)
    expect(await calls(page)).toEqual([])
    await show(page, "A")
    await expect.poll(async () => (await calls(page)).map((c) => [c.kind, c.payload])).toEqual([["hide-show-autosave", "a1"]])
    await h(page, "resolve", (await calls(page))[0].id, undefined)
    await expect.poll(() => entries(page, "hide-show-flushed")).toEqual([{ kind: "hide-show-flushed", label: "hidden", ok: true }])
  })

  test("autosave: a flush() while hidden followed by a real unmount sends nothing and returns false", async ({ page }) => {
    await open(page, "hide-show", { strict: false })
    await h(page, "setText", "A", "a1")
    await settle(page)
    await hide(page, "A")
    await act(page, "flush", "hidden")
    await settle(page)
    await h(page, "unmountRoot")
    await settle(page)
    await expect.poll(() => entries(page, "hide-show-flushed")).toEqual([{ kind: "hide-show-flushed", label: "hidden", ok: false }])
    expect(await calls(page)).toEqual([])
  })

  // 隠している間の本当のアンマウント：保持した結果を画面に反映せず、callback を呼ばず、Promise を実際の結果で解決する。
  // 実行中の保存の待機は中止しない
  test("form state, instant save and autosave: a real unmount while hidden does not apply the held results, resolves the Promises with them and does not abort the saves in flight", async ({ page }) => {
    await open(page, "hide-show", { strict: false })
    await act(page, "submit")
    await act(page, "change", true)
    await h(page, "setText", "A", "a1")
    await settle(page)
    await act(page, "flush", "first")
    await settle(page)
    await hide(page, "A")
    const [form] = await calls(page)
    // 隠している間に届いた結果（保持される）
    await h(page, "resolve", form.id, { status: "success" })
    await settle(page)
    expect(await entries(page, "hide-show-submitted")).toEqual([])
    await h(page, "unmountRoot")
    await settle(page)
    expect(await h(page, "dom", "hide-show")).toBeNull()
    expect((await calls(page)).map((c) => [c.kind, c.aborted])).toEqual([
      ["hide-show-form", false],
      ["hide-show-instant", false],
      ["hide-show-autosave", false],
    ])
    expect(await entries(page, "hide-show-submitted")).toEqual([{ kind: "hide-show-submitted", scope: "A", ok: true }])
    const [, instant, autosave] = await calls(page)
    await h(page, "resolve", instant.id, undefined)
    await h(page, "resolve", autosave.id, undefined)
    await expect.poll(() => entries(page, "hide-show-flushed")).toEqual([{ kind: "hide-show-flushed", label: "first", ok: true }])
    expect(await entries(page, "hide-show-submitted")).toEqual([{ kind: "hide-show-submitted", scope: "A", ok: true }])
    expect(await entries(page, "hide-show-onSuccess")).toEqual([])
  })
})

test.describe("shared hooks: <Activity mode=\"hidden\"> hides and re-shows the content during a save (no StrictMode)", { tag: "@webkit" }, () => {
  // <Activity mode="hidden"> は layout effect と passive effect の cleanup を実行するため、hook はアンマウントと同じに扱う（世代を進める。
  // 保存の待機は中止しない）。再表示の setup で、実行中だった保存は、保存中のまま残さず、結果が不明にする（E。既存の unknown の状態を使う）
  const probe = (page: Page) => dom<Record<string, unknown>>(page, "hide-show")
  const act = (page: Page, fn: string, ...args: unknown[]) =>
    page.evaluate(([f, a]) => {
      const p = (window as unknown as { __h: { hook: (n: string) => Record<string, (...x: unknown[]) => void> } }).__h.hook("hideShow")
      p[f as string](...(a as unknown[]))
    }, [fn, args] as const)

  test("form state, instant save and autosave: the saves in flight at the hide are not aborted and are shown as unknown after the re-show", async ({ page }) => {
    await open(page, "hide-show&activity=1", { strict: false })
    await act(page, "submit")
    await act(page, "change", true)
    await h(page, "setText", "A", "a1")
    await settle(page)
    await act(page, "flush", "first")
    await settle(page)
    expect(await probe(page)).toMatchObject({ form: "submitting", instant: "saving", autosave: "saving" })
    await h(page, "setActivityHidden", true)
    await settle(page)
    // 保存の待機は中止しない
    expect((await calls(page)).map((c) => [c.kind, c.done, c.aborted])).toEqual([
      ["hide-show-form", false, false],
      ["hide-show-instant", false, false],
      ["hide-show-autosave", false, false],
    ])
    await h(page, "setActivityHidden", false)
    await settle(page)
    await expect.poll(async () => (await probe(page)).form).toBe("unknown")
    expect(await probe(page)).toEqual({ scope: "A", form: "unknown", submitting: false, instant: "unknown", instantValue: true, value: "a1", autosave: "unknown" })
    // 隠す前に始めた保存の結果は、再表示の後に届いても反映しない（onSuccess を呼ばない。結果が不明のまま）。Promise は実際の結果で解決する
    const [form, instant, autosave] = await calls(page)
    await h(page, "resolve", form.id, { status: "success" })
    await h(page, "resolve", instant.id, undefined)
    await h(page, "resolve", autosave.id, undefined)
    await settle(page)
    expect(await probe(page)).toMatchObject({ form: "unknown", submitting: false, instant: "unknown", autosave: "unknown" })
    const entries = (await log(page)).filter((l) => l.kind.startsWith("hide-show-") && l.kind !== "hide-show-change")
    expect(entries).toContainEqual({ kind: "hide-show-submitted", scope: "A", ok: true })
    expect(entries).toContainEqual({ kind: "hide-show-flushed", label: "first", ok: true })
    expect(entries.filter((l) => l.kind === "hide-show-onSuccess")).toEqual([])
  })

  // 独立した検品の F4：再表示の後の retry() は、隠す前に始めた保存が終わるのを待ってから送る（同時に 2 件を送らない。保存の順序を保つ）。
  // 隠す前の保存の結果は使わない（失敗でも送る）。retry() の保存の結果を反映する。変更の前（3cf94e1）は、retry() がすぐに 2 件目を送った
  for (const outcome of ["succeeds", "fails"] as const) {
    test(`autosave: a retry() after the re-show waits until the save started before the hide ${outcome}, then sends and applies its result`, async ({ page }) => {
      await open(page, "hide-show&activity=1", { strict: false })
      const autosaves = async () => (await calls(page)).filter((c) => c.kind === "hide-show-autosave")
      await h(page, "setText", "A", "a1")
      await settle(page)
      await act(page, "flush", "first")
      await settle(page)
      expect(await probe(page)).toMatchObject({ autosave: "saving" })
      await h(page, "setActivityHidden", true)
      await settle(page)
      await h(page, "setActivityHidden", false)
      await settle(page)
      await expect.poll(async () => (await probe(page)).autosave).toBe("unknown")
      await act(page, "retry", "after-show")
      await settle(page)
      // 隠す前の保存が実行中の間は、2 件目を送らない
      expect((await autosaves()).map((c) => [c.payload, c.done])).toEqual([["a1", false]])
      const [first] = await autosaves()
      if (outcome === "succeeds") await h(page, "resolve", first.id, undefined)
      else await h(page, "reject", first.id, "failed")
      await expect.poll(async () => (await autosaves()).length).toBe(2)
      const second = (await autosaves())[1]
      expect(second).toMatchObject({ payload: "a1", done: false, aborted: false })
      await settle(page)
      expect(await probe(page)).toMatchObject({ value: "a1", autosave: "saving" })
      await h(page, "resolve", second.id, undefined)
      await expect.poll(async () => (await probe(page)).autosave).toBe("saved")
      expect((await log(page)).filter((l) => l.kind === "hide-show-retried")).toEqual([{ kind: "hide-show-retried", label: "after-show", ok: true }])
      expect(await autosaves()).toHaveLength(2)
    })
  }
})
