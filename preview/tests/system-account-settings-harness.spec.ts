import { expect, test, type Page } from "@playwright/test"

import { collectPageErrors } from "./page-errors"

// useInstantSettings と useSettingsForm（registry/patterns/setting-save.ts）の検品。preview/src/ssr/setting-save-harness.tsx を
// StrictMode で描画し、window.__ss の関数で、スコープの変更、操作、保留した要求の解放を行う。
// 確かめること：
// - 前のスコープの描画で hook が返した関数（古い closure）から始めた操作が、現在のスコープの状態を「保存中」「確認中」にしない。
// - 描画の中で ref を書き換えない：commit されない描画（suspend した transition）の後も、表示中のスコープの
//   二重の保存の防止、onSettled、待っていた変更の送信が、表示中のスコープの関数で行われる。
// 応答の順序は、保留した要求の解放の順で決める（固定の待機を使わない）。
collectPageErrors(test)

type Api = Window["__ss"]
const call = <K extends keyof Api>(page: Page, name: K, ...args: Parameters<Api[K]>) =>
  page.evaluate(([n, a]) => (window.__ss[n as keyof Api] as (...x: unknown[]) => unknown)(...(a as unknown[])), [name, args] as const) as Promise<
    ReturnType<Api[K]>
  >
/** 描画と effect が終わるまで待つ（時間ではなく、描画の 2 フレームと次のタスク） */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))
const pending = async (page: Page, kind: string) => (await call(page, "calls")).filter((c) => c.kind === kind && !c.done)
const callsOf = async (page: Page, kind: string) => (await call(page, "calls")).filter((c) => c.kind === kind)

async function open(page: Page) {
  await page.route("**/ssr.html", async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/setting-save-harness.tsx")
    await route.fulfill({ response: res, body })
  })
  await page.goto("/ssr.html")
  await page.waitForFunction(() => window.__ssReady === true)
  await expect(page.getByTestId("ss-committed")).toHaveText("A")
  await settle(page)
}

async function setScope(page: Page, scope: string) {
  await call(page, "setScope", scope)
  await expect(page.getByTestId("ss-committed")).toHaveText(scope)
  await settle(page)
}

/** 新しいスコープの描画を始めるが、commit しない（画面は前のスコープのまま） */
async function suspendScope(page: Page, scope: string) {
  await call(page, "setScopeSuspended", scope)
  await settle(page)
  await expect(page.getByTestId("ss-committed")).not.toHaveText(scope)
}

test.describe("Settings hooks: calls from a previous scope's render", () => {
  test("change from an A closure after A → B: nothing is sent and B is not left 'saving'", async ({ page }) => {
    await open(page)
    await call(page, "keep", "A")
    await setScope(page, "B")
    expect(await call(page, "change", "x", true, "A")).toBe(false)
    await settle(page)
    const b = await call(page, "instant")
    expect(b.status).toEqual({})
    expect(b.pending).toBe(false)
    expect(b.values.x).toBe(false)
    expect(await callsOf(page, "save")).toEqual([])
    // B の描画の関数からは送る
    expect(await call(page, "change", "x", true)).toBe(true)
    await expect.poll(async () => (await pending(page, "save")).map((c) => c.scope)).toEqual(["B"])
  })

  test("A → B → A: a closure from the first A does not start operations in the second A", async ({ page }) => {
    await open(page)
    await call(page, "keep", "A1")
    await setScope(page, "B")
    await setScope(page, "A")
    expect(await call(page, "change", "x", true, "A1")).toBe(false)
    await call(page, "verify", "x", "A1")
    expect(await call(page, "replace", { y: "from-first-A" }, undefined, "A1")).toBe(false)
    const many = await call(page, "changeMany", { x: true, y: "b" }, "A1")
    const submit = await call(page, "submit", "A1")
    await call(page, "formVerify", "A1")
    await expect.poll(() => call(page, "outcome", many)).toBe("aborted")
    await expect.poll(() => call(page, "outcome", submit)).toBe("aborted")
    await settle(page)
    const a = await call(page, "instant")
    expect(a).toMatchObject({ values: { x: false, y: "a" }, status: {}, pending: false })
    expect((await call(page, "form")).status).toEqual({ state: "idle" })
    expect(await call(page, "calls")).toEqual([])
  })

  test("explicit save: setValue and discard from an A closure do not change the form state of B", async ({ page }) => {
    await open(page)
    await call(page, "keep", "A")
    await setScope(page, "B")
    await call(page, "setValue", "b-input")
    await settle(page)
    expect((await call(page, "form")).values).toEqual({ name: "b-input" })
    // 前のスコープの関数からの入力と破棄は、B の入力を変えない
    await call(page, "setValue", "from-A", "A")
    await call(page, "discard", "A")
    await settle(page)
    expect((await call(page, "form")).values).toEqual({ name: "b-input" })
    // B の関数からの破棄は行う
    await call(page, "discard")
    await settle(page)
    expect((await call(page, "form")).values).toEqual({ name: "a" })
  })
})

test.describe("Settings hooks: no ref writes during render", () => {
  test("explicit save: a render of B that is not committed does not allow a second save in the displayed A", async ({ page }) => {
    await open(page)
    const first = await call(page, "submit")
    await expect.poll(async () => (await pending(page, "form")).length).toBe(1)
    await settle(page)
    await suspendScope(page, "B")
    // 画面は A のまま、保存中。2 回目の保存は送らない
    const second = await call(page, "submit")
    await expect.poll(() => call(page, "outcome", second)).toBe("busy")
    expect((await callsOf(page, "form")).length).toBe(1)
    expect((await call(page, "form")).status).toEqual({ state: "saving" })
    // transition を取りやめて A に戻し、保存の応答を返す
    await setScope(page, "A")
    const [req] = await pending(page, "form")
    await call(page, "resolve", req.id, { name: "a" })
    await expect.poll(() => call(page, "outcome", first)).toBe("saved")
    await settle(page)
    expect((await call(page, "form")).status).toEqual({ state: "saved" })
  })

  test("explicit save: after B is committed, A's in-flight save does not block saving in B", async ({ page }) => {
    await open(page)
    await call(page, "submit")
    await expect.poll(async () => (await pending(page, "form")).length).toBe(1)
    await setScope(page, "B")
    const inB = await call(page, "submit")
    await expect.poll(async () => (await pending(page, "form")).map((c) => c.scope)).toEqual(["A", "B"])
    const b = (await pending(page, "form")).find((c) => c.scope === "B")!
    await call(page, "resolve", b.id, { name: "a" })
    await expect.poll(() => call(page, "outcome", inB)).toBe("saved")
  })

  test("instant save: a render of B that is not committed does not reset the displayed A state (no setState during render)", async ({ page }) => {
    await open(page)
    expect(await call(page, "change", "x", true)).toBe(true)
    await expect.poll(async () => (await pending(page, "save")).length).toBe(1)
    await settle(page)
    await suspendScope(page, "B")
    const [req] = await pending(page, "save")
    await call(page, "reject", req.id, "failed")
    // A の状態に、確定した失敗を反映する（B の描画の初期の状態で上書きしない）
    await expect.poll(async () => (await call(page, "instant")).status.x?.state).toBe("failed")
    expect((await call(page, "instant")).values.x).toBe(false)
    await expect(page.getByTestId("ss-committed")).toHaveText("A")
  })

  test("instant save: onSettled of the displayed A runs after a render of B that is not committed (verify starts in A)", async ({ page }) => {
    await open(page)
    await call(page, "setAutoVerify", true)
    await settle(page)
    expect(await call(page, "change", "x", true)).toBe(true)
    await expect.poll(async () => (await pending(page, "save")).length).toBe(1)
    await suspendScope(page, "B")
    const [req] = await pending(page, "save")
    await call(page, "reject", req.id, "unknown")
    // onSettled は、commit された A の描画の関数で呼ばれ、A の verify が確認の要求を送る
    await expect.poll(async () => (await pending(page, "verify")).map((c) => [c.scope, c.aborted])).toEqual([["A", false]])
    await settle(page)
    expect((await call(page, "instant")).status.x).toEqual({ state: "verifying" })
    const [v] = await pending(page, "verify")
    await call(page, "resolve", v.id, true)
    await expect.poll(async () => (await call(page, "instant")).status.x).toEqual({ state: "saved" })
    expect((await call(page, "instant")).values.x).toBe(true)
  })

  test("versioned: a waiting change is sent by the displayed A after a render of B that is not committed", async ({ page }) => {
    await open(page)
    await call(page, "setVersioned", true)
    await settle(page)
    expect(await call(page, "change", "x", true)).toBe(true)
    await expect.poll(async () => (await pending(page, "save")).length).toBe(1)
    await settle(page)
    // 前の要求の結果を待つ間の変更（送らずに待つ）
    expect(await call(page, "change", "x", false)).toBe(true)
    await settle(page)
    expect((await callsOf(page, "save")).length).toBe(1)
    await suspendScope(page, "B")
    const [first] = await pending(page, "save")
    expect(first.ifMatch).toBe(0)
    await call(page, "resolve", first.id, true, 1)
    // 待っていた OFF を、応答の版（1）で送る
    await expect.poll(async () => (await pending(page, "save")).map((c) => [c.scope, c.value, c.ifMatch])).toEqual([["A", false, 1]])
    const [next] = await pending(page, "save")
    await call(page, "resolve", next.id, false, 2)
    await expect.poll(async () => (await call(page, "instant")).status.x).toEqual({ state: "saved" })
    expect((await call(page, "instant")).pending).toBe(false)
  })
})

test.describe("Settings hooks: StrictMode re-run, Suspense hide, <Activity> and unmount (usePresence)", { tag: "@webkit" }, () => {
  // Suspense の非表示と StrictMode の effect の再実行は、アンマウントとして扱わない（useScopeGuard が世代を進めず、待機を中止しない）。
  // 隠している間に届いた応答は、再表示の commit の後に反映する（onSettled、onVerified と、changeMany と submit の Promise も、その時点）。
  // 本当のアンマウントの後は、応答を表示に反映せず、callback を呼ばず、Promise は実際の結果で解決する。本当のアンマウントは、利用者が指示して
  // 実行中の保存（change、changeMany、submit）の待機を中止しない（確認の取得は中止する）。版の照合で待っている変更（アンマウントの前に指示
  // された変更）は、アンマウントの後も同じ列で送る。<Activity mode="hidden"> はアンマウントと同じに扱い、再表示の時に保存中だった項目と
  // フォームは、結果が不明（reason は aborted）にする
  async function openWith(page: Page, query: string) {
    await page.route("**/ssr.html*", async (route) => {
      const res = await route.fetch()
      const body = (await res.text()).replace("/src/ssr/client.tsx", "/src/ssr/setting-save-harness.tsx")
      await route.fulfill({ response: res, body })
    })
    await page.goto(`/ssr.html?${query}`)
    await page.waitForFunction(() => window.__ssReady === true)
    await expect(page.getByTestId("ss-committed")).toHaveText("A")
    await settle(page)
  }
  const events = (page: Page) => call(page, "events") as Promise<Record<string, unknown>[]>
  async function hide(page: Page) {
    await call(page, "setScope", "suspend:A")
    await expect(page.getByTestId("ss-suspended")).toBeVisible()
    await settle(page)
  }
  async function show(page: Page) {
    await call(page, "setScope", "A")
    await expect(page.getByTestId("ss-suspended")).toHaveCount(0)
    await expect(page.getByTestId("ss-committed")).toHaveText("A")
    await settle(page)
  }

  // F5：利用する側の mount の useEffect（ref で 1 回だけ）で始めた保存。save は AbortSignal に従う
  test("StrictMode: a change and a submit started in the consumer's mount effect are not aborted by the re-run, and their responses are applied", async ({ page }) => {
    await openWith(page, "case=auto&honor=1")
    expect((await call(page, "calls")).map((c) => [c.kind, c.key ?? null, c.value, c.done, c.aborted])).toEqual([
      ["save", "x", true, false, false],
      ["form", null, { name: "b" }, false, false],
    ])
    expect(await events(page)).toEqual([{ kind: "auto-change", ok: true }])
    const [save, form] = await call(page, "calls")
    await call(page, "resolve", save.id, true)
    await call(page, "resolve", form.id, { name: "b" })
    await expect.poll(async () => (await call(page, "instant")).status.x).toEqual({ state: "saved" })
    expect((await call(page, "instant")).pending).toBe(false)
    await expect.poll(async () => (await call(page, "form")).status).toEqual({ state: "saved" })
    expect((await call(page, "form")).saving).toBe(false)
    const submits = await call(page, "autoSubmits")
    expect(submits).toHaveLength(1)
    expect(await call(page, "outcome", submits[0])).toBe("saved")
    expect(await events(page)).toEqual(
      expect.arrayContaining([
        { kind: "instant-onSettled", key: "x", state: "saved" },
        { kind: "form-onSettled", state: "saved" },
      ])
    )
  })

  // ref を使わない mount の useEffect：再実行がその effect をもう一度実行する。即時保存は 2 件目の変更を送り（同じ項目の最新は 2 件目）、
  // 1 件目の待機は中止しない。フォームの 2 回目の保存は、1 回目が保存中のため送らない（busy）
  test("StrictMode: without a once-guard, the re-run sends a second change without aborting the first, and the second submit returns busy", async ({ page }) => {
    await openWith(page, "case=auto&once=0")
    expect((await call(page, "calls")).map((c) => [c.kind, c.value, c.aborted])).toEqual([
      ["save", true, false],
      ["form", { name: "b" }, false],
      ["save", true, false],
    ])
    expect(await events(page)).toEqual(
      expect.arrayContaining([
        { kind: "auto-change", ok: true },
        { kind: "outcome", id: (await call(page, "autoSubmits"))[1], outcome: "busy" },
      ])
    )
    const [first, form, second] = await call(page, "calls")
    await call(page, "resolve", second.id, true)
    await call(page, "resolve", form.id, { name: "b" })
    await expect.poll(async () => (await call(page, "instant")).status.x).toEqual({ state: "saved" })
    await expect.poll(async () => (await call(page, "form")).status).toEqual({ state: "saved" })
    expect(await call(page, "outcome", (await call(page, "autoSubmits"))[0])).toBe("saved")
    // 1 件目の応答（同じ項目の最新ではない）は、表示を変えない
    await call(page, "resolve", first.id, false)
    await settle(page)
    expect((await call(page, "instant")).status.x).toEqual({ state: "saved" })
    expect((await call(page, "instant")).values.x).toBe(true)
  })

  test("Suspense (no StrictMode): responses that arrive while hidden are applied at the re-show; onSettled and the Promises settle then, not before", async ({ page }) => {
    await openWith(page, "strict=0&honor=1")
    expect(await call(page, "change", "x", true)).toBe(true)
    const many = await call(page, "changeMany", { y: "b" })
    const submit = await call(page, "submit")
    await expect.poll(async () => (await call(page, "calls")).map((c) => c.kind)).toEqual(["save", "many", "form"])
    await settle(page)
    await hide(page)
    // 隠しても、待機を中止しない
    expect((await call(page, "calls")).map((c) => [c.kind, c.done, c.aborted])).toEqual([
      ["save", false, false],
      ["many", false, false],
      ["form", false, false],
    ])
    const [save, m, form] = await call(page, "calls")
    await call(page, "resolve", save.id, true)
    await call(page, "resolve", m.id, { y: "b" })
    await call(page, "resolve", form.id, { name: "a" })
    await settle(page)
    // 隠している間：callback を呼ばず、Promise を解決しない
    expect(await events(page)).toEqual([])
    expect(await call(page, "outcome", many)).toBeNull()
    expect(await call(page, "outcome", submit)).toBeNull()
    await show(page)
    await expect.poll(() => call(page, "outcome", submit)).toBe("saved")
    await expect.poll(() => call(page, "outcome", many)).toBe("saved")
    const instant = await call(page, "instant")
    expect(instant.status).toEqual({ x: { state: "saved" }, y: { state: "saved" } })
    expect(instant.values).toEqual({ x: true, y: "b" })
    expect(instant.pending).toBe(false)
    expect((await call(page, "form")).status).toEqual({ state: "saved" })
    const after = await events(page)
    expect(after).toEqual(
      expect.arrayContaining([
        { kind: "instant-onSettled", key: "x", state: "saved" },
        { kind: "instant-onSettled", key: "y", state: "saved" },
        { kind: "form-onSettled", state: "saved" },
        { kind: "outcome", id: many, outcome: "saved" },
        { kind: "outcome", id: submit, outcome: "saved" },
      ])
    )
    // onSettled は Promise の解決より前
    const at = (pred: (e: Record<string, unknown>) => boolean) => after.findIndex(pred)
    expect(at((e) => e.kind === "form-onSettled")).toBeLessThan(at((e) => e.kind === "outcome" && e.id === submit))
    expect(at((e) => e.kind === "instant-onSettled" && e.key === "y")).toBeLessThan(at((e) => e.kind === "outcome" && e.id === many))
  })

  test("Suspense (no StrictMode): a verify response that arrives while hidden calls onVerified at the re-show", async ({ page }) => {
    await openWith(page, "strict=0&honor=1")
    await call(page, "verify", "x")
    await expect.poll(async () => (await call(page, "calls")).map((c) => c.kind)).toEqual(["verify"])
    await settle(page)
    await hide(page)
    const [v] = await call(page, "calls")
    expect(v.aborted).toBe(false)
    await call(page, "resolve", v.id, false)
    await settle(page)
    expect(await events(page)).toEqual([])
    await show(page)
    await expect.poll(() => events(page)).toEqual([{ kind: "instant-onVerified", key: "x", state: "saved" }])
    expect((await call(page, "instant")).status.x).toEqual({ state: "saved" })
  })

  // 隠している間の本当のアンマウント：保持した応答を表示に反映せず、callback を呼ばず、Promise を実際の結果で解決する。
  // 保存の待機は中止しない（変更の前は中止し、Promise は "aborted" だった）
  test("Suspense (no StrictMode): a real unmount while hidden does not abort the saves, resolves the Promises with the real result and calls no callback", async ({ page }) => {
    await openWith(page, "strict=0")
    expect(await call(page, "change", "x", true)).toBe(true)
    const submit = await call(page, "submit")
    await expect.poll(async () => (await call(page, "calls")).map((c) => c.kind)).toEqual(["save", "form"])
    await settle(page)
    await hide(page)
    const [save, form] = await call(page, "calls")
    // 隠している間に届いた応答（保持される）
    await call(page, "resolve", form.id, { name: "a" })
    await settle(page)
    expect(await call(page, "outcome", submit)).toBeNull()
    await call(page, "unmountRoot")
    await settle(page)
    expect((await call(page, "calls")).map((c) => [c.kind, c.aborted])).toEqual([
      ["save", false],
      ["form", false],
    ])
    await expect.poll(() => call(page, "outcome", submit)).toBe("saved")
    await call(page, "resolve", save.id, true)
    await settle(page)
    expect((await events(page)).filter((e) => e.kind !== "outcome")).toEqual([])
  })

  test("<Activity mode=\"hidden\"> (no StrictMode): an item and a form that were saving at the hide are unknown (aborted) after the re-show", async ({ page }) => {
    await openWith(page, "strict=0&honor=1&activity=1")
    expect(await call(page, "change", "x", true)).toBe(true)
    const submit = await call(page, "submit")
    await expect.poll(async () => (await call(page, "calls")).map((c) => c.kind)).toEqual(["save", "form"])
    await settle(page)
    await call(page, "setActivityHidden", true)
    await settle(page)
    // 保存の待機は中止しない
    expect((await call(page, "calls")).map((c) => [c.kind, c.done, c.aborted])).toEqual([
      ["save", false, false],
      ["form", false, false],
    ])
    await call(page, "setActivityHidden", false)
    await settle(page)
    await expect.poll(async () => (await call(page, "instant")).status.x).toMatchObject({ state: "unknown", reason: "aborted" })
    const instant = await call(page, "instant")
    expect(instant.pending).toBe(false)
    expect(instant.values.x).toBe(true)
    const form = await call(page, "form")
    expect(form.status).toMatchObject({ state: "unknown", reason: "aborted" })
    expect(form.saving).toBe(false)
    // 隠す前に始めた保存の応答は、再表示の後に届いても反映しない（結果が不明のまま）。submit の Promise は実際の結果で解決する
    const [save, req] = await call(page, "calls")
    await call(page, "resolve", save.id, true)
    await call(page, "resolve", req.id, { name: "a" })
    await expect.poll(() => call(page, "outcome", submit)).toBe("saved")
    expect((await call(page, "instant")).status.x).toMatchObject({ state: "unknown", reason: "aborted" })
    expect((await call(page, "form")).status).toMatchObject({ state: "unknown", reason: "aborted" })
    expect((await events(page)).filter((e) => e.kind !== "outcome")).toEqual([])
  })

  // 本当のアンマウント（隠していない）：利用者が指示して実行中の保存の待機を中止しない。応答は反映せず、callback を呼ばない。
  // Promise は実際の結果で解決する。変更の前は、待機を中止し、Promise は "aborted" だった
  test("real unmount (no StrictMode): the saves in flight are not aborted; their responses are not applied and the Promises resolve with the real result", async ({ page }) => {
    await openWith(page, "strict=0&honor=1")
    expect(await call(page, "change", "x", true)).toBe(true)
    const many = await call(page, "changeMany", { y: "b" })
    const submit = await call(page, "submit")
    await expect.poll(async () => (await call(page, "calls")).map((c) => c.kind)).toEqual(["save", "many", "form"])
    await settle(page)
    await call(page, "unmountRoot")
    await settle(page)
    expect((await call(page, "calls")).map((c) => [c.kind, c.done, c.aborted])).toEqual([
      ["save", false, false],
      ["many", false, false],
      ["form", false, false],
    ])
    const [save, m, form] = await call(page, "calls")
    await call(page, "resolve", save.id, true)
    await call(page, "resolve", m.id, { y: "b" })
    await call(page, "resolve", form.id, { name: "a" })
    await expect.poll(() => call(page, "outcome", submit)).toBe("saved")
    await expect.poll(() => call(page, "outcome", many)).toBe("saved")
    expect((await events(page)).filter((e) => e.kind !== "outcome")).toEqual([])
  })

  // 版の照合（versions）：同じ項目の保存は直列に送る。前の要求の応答を待っている変更は、アンマウントの前に指示された保存であり、
  // 本当のアンマウントの後も同じ列で送る（前の要求の応答で確認できた版を ifMatch に使う）。表示に反映せず、callback を呼ばない。
  // 変更の前（v0.1.1）は、アンマウントの後に送らなかった
  async function openVersioned(page: Page) {
    await openWith(page, "strict=0&honor=1")
    await call(page, "setVersioned", true)
    await settle(page)
  }
  const sent = async (page: Page) =>
    ((await call(page, "calls")) as { kind: string; key?: string; value: unknown; ifMatch: unknown; aborted: boolean }[]).map((c) => [c.kind, c.key ?? null, c.value, c.ifMatch, c.aborted])

  test("versioned: a change queued behind a save in flight at a real unmount is sent after the unmount, with the version the first response confirms", async ({ page }) => {
    await openVersioned(page)
    expect(await call(page, "change", "x", true)).toBe(true)
    expect(await call(page, "change", "x", false)).toBe(true)
    await settle(page)
    // 2 件目は、1 件目の応答を待つ
    expect(await sent(page)).toEqual([["save", "x", true, 0, false]])
    await call(page, "unmountRoot")
    await settle(page)
    const [first] = await call(page, "calls")
    await call(page, "resolve", first.id, true, 1)
    await expect.poll(() => sent(page)).toEqual([
      ["save", "x", true, 0, false],
      ["save", "x", false, 1, false],
    ])
    await call(page, "resolve", (await call(page, "calls"))[1].id, false, 2)
    await settle(page)
    expect(await call(page, "calls")).toHaveLength(2)
    expect((await events(page)).filter((e) => e.kind !== "outcome")).toEqual([])
  })

  test("versioned: a changeMany waiting for an item's save at a real unmount is sent after the unmount, with the confirmed versions, and resolves with the real result", async ({ page }) => {
    await openVersioned(page)
    expect(await call(page, "change", "x", true)).toBe(true)
    const many = await call(page, "changeMany", { x: false, y: "b" })
    await settle(page)
    expect(await sent(page)).toEqual([["save", "x", true, 0, false]])
    await call(page, "unmountRoot")
    await settle(page)
    const [first] = await call(page, "calls")
    await call(page, "resolve", first.id, true, 1)
    await expect.poll(() => sent(page)).toEqual([
      ["save", "x", true, 0, false],
      ["many", null, { x: false, y: "b" }, { x: 1, y: 0 }, false],
    ])
    expect(await call(page, "outcome", many)).toBeNull()
    await call(page, "resolve", (await call(page, "calls"))[1].id, { x: false, y: "b" })
    await expect.poll(() => call(page, "outcome", many)).toBe("saved")
    expect((await events(page)).filter((e) => e.kind !== "outcome")).toEqual([])
  })

  // 版の不一致（競合）：アンマウントの後に送った変更が競合で拒否されたら、上書きのために送り直さず、Promise は "conflict"（保存されていない）
  test("versioned: a conflict after a real unmount does not overwrite; changeMany resolves with \"conflict\" and nothing else is sent", async ({ page }) => {
    await openVersioned(page)
    expect(await call(page, "change", "x", true)).toBe(true)
    const many = await call(page, "changeMany", { x: false })
    await settle(page)
    await call(page, "unmountRoot")
    await settle(page)
    const [first] = await call(page, "calls")
    await call(page, "resolve", first.id, true, 1)
    await expect.poll(() => sent(page)).toEqual([
      ["save", "x", true, 0, false],
      ["many", null, { x: false }, { x: 1 }, false],
    ])
    await call(page, "reject", (await call(page, "calls"))[1].id, "conflict")
    await expect.poll(() => call(page, "outcome", many)).toBe("conflict")
    await settle(page)
    expect(await call(page, "calls")).toHaveLength(2)
    expect((await events(page)).filter((e) => e.kind !== "outcome")).toEqual([])
  })

  // <Activity mode="hidden"> はアンマウントと同じに扱う：前の要求の応答を待っている変更は、隠している間も同じ列で送る（確認できた版で）。
  // 再表示の後、隠した時点で保存中だった項目は結果が不明（reason は aborted）で、その後に届いた応答は反映しない。callback は呼ばない。
  // 変更の前（v0.1.1）は、隠した時点で 1 件目の待機を中止し、2 件目を送らなかった
  test("versioned: <Activity mode=\"hidden\"> during a save: the queued change is sent while hidden with the confirmed version, and the item is unknown after the re-show", async ({ page }) => {
    await openWith(page, "strict=0&honor=1&activity=1")
    await call(page, "setVersioned", true)
    await settle(page)
    expect(await call(page, "change", "x", true)).toBe(true)
    expect(await call(page, "change", "x", false)).toBe(true)
    await settle(page)
    expect(await sent(page)).toEqual([["save", "x", true, 0, false]])
    await call(page, "setActivityHidden", true)
    await settle(page)
    const [first] = await call(page, "calls")
    await call(page, "resolve", first.id, true, 1)
    await expect.poll(() => sent(page)).toEqual([
      ["save", "x", true, 0, false],
      ["save", "x", false, 1, false],
    ])
    await call(page, "setActivityHidden", false)
    await settle(page)
    await expect.poll(async () => (await call(page, "instant")).status.x).toMatchObject({ state: "unknown", reason: "aborted" })
    expect((await call(page, "instant")).pending).toBe(false)
    await call(page, "resolve", (await call(page, "calls"))[1].id, false, 2)
    await settle(page)
    expect((await call(page, "instant")).status.x).toMatchObject({ state: "unknown", reason: "aborted" })
    expect(await call(page, "calls")).toHaveLength(2)
    expect((await events(page)).filter((e) => e.kind !== "outcome")).toEqual([])
  })
})
