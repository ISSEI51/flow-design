import { readFile } from "node:fs/promises"

import { expect, test, type Page } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"
import { clickAccepted, expectMappingChosen, revealOption } from "./helpers"
import { collectPageErrors } from "./page-errors"

// Workflows：Import（顧客の取り込み。#/pages-import）のブラウザでの検品。
// このプレビューは、模擬の時計を実時間に合わせて進める（followRealTime）。検品では page.clock.setFixedTime で Date.now を止め、
// 実時間で時計が進まないようにして、ジョブの進行を clock.advance で決める（固定の時間で待たない）。

collectPageErrors(test)

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
    __importAlertLog?: { alert: Element | null; button: Element | null; inserted: string[]; focusout: number }
    __importLiveLog?: { how: "inserted" | "changed"; role: string; text: string }[]
  }
}

const JOB_STEP_MS = 2_000

test("in English, the file button is English (Choose file, not ファイルを選択)", async ({ page }) => {
  await page.goto("/?locale=en#/pages-import?route=workflow.import")
  await page.waitForFunction(() => window.__fdReference !== undefined)
  const dropzone = page.locator("[data-slot=file-upload-dropzone]")
  await expect(dropzone.getByRole("button", { name: "Choose file", exact: true })).toBeVisible()
  await expect(dropzone).not.toContainText("ファイルを選択")
})

test("a verified restriction is announced while results remain readable and retry stays absent", { tag: "@webkit" }, async ({ page }) => {
  await page.route("**/ssr.html", async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace("/src/ssr/client.tsx", "/src/ssr/pages-import-restriction-client.tsx") })
  })
  await page.goto("/ssr.html")
  await expect(page.getByTestId("import-result-restriction")).toHaveCount(0)
  await page.getByRole("button", { name: "認可確認を完了" }).click()
  await expect(page.getByTestId("import-result-restriction")).toHaveAttribute("role", "status")
  await expect(page.getByTestId("import-result-restriction")).toHaveText("結果の閲覧のみ許可されています")
  await expect(page.getByTestId("import-failed")).toContainText("一時的な失敗")
  await expect(page.getByRole("button", { name: /再処理/ })).toHaveCount(0)
  await expect(page.getByTestId("import-failed").getByRole("columnheader", { name: "再処理" })).toHaveCount(0)
})

// 認可の確認の間に外れたフォーカスを、確認の後に戻す（製品の課題 16）。製品が確認中に access を checking に戻す場合（手順を隠す）と、
// verified を false にする場合（結果を隠す）を、Registry の境界で作る（pages-import-recheck-client.tsx）。
async function openRecheck(page: Page) {
  await page.route("**/ssr.html", async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace("/src/ssr/client.tsx", "/src/ssr/pages-import-recheck-client.tsx") })
  })
  await page.goto("/ssr.html")
  await page.waitForFunction(() => window.__importRecheck !== undefined)
}
const set = (page: Page, status: "checking" | "granted" | "refreshing" | "restricted" | "error" | "forbidden") => page.evaluate((s) => window.__importRecheck!.set(s), status)
const setJob = (page: Page, status: "ready" | "running" | "loading" | "error") => page.evaluate((s) => window.__importRecheck!.job(s), status)
// 2 フレームの後に、フォーカスのある要素（本文は "body"）。ブラウザが、なくなった要素と隠した要素からフォーカスを外すのを待つ
const focusedAfterFrames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const a = document.activeElement
            resolve(a === document.body ? "body" : (a?.getAttribute("data-testid") ?? a?.textContent?.trim() ?? String(a?.tagName)))
          })
        )
      )
  )
const recheckResult = (page: Page) => page.locator('[data-slot="import-result"]')

// 結果が不明の Alert と「確認」の記録を始める：今の要素、その後に DOM に入った role="alert" の要素、「確認」の focusout の回数
const startAlertLog = (page: Page) =>
  page.evaluate(() => {
    const log = { alert: document.querySelector('[data-testid="import-start-unknown"]'), button: document.getElementById("import-check-start"), inserted: [] as string[], focusout: 0 }
    window.__importAlertLog = log
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof Element)
            for (const element of [node, ...node.querySelectorAll("[role=alert]")])
              if (element.matches("[role=alert]")) log.inserted.push(element.getAttribute("data-testid") ?? element.getAttribute("data-slot") ?? element.tagName)
    }).observe(document.body, { childList: true, subtree: true })
    log.button?.addEventListener("focusout", () => log.focusout++)
  })
const readAlertLog = (page: Page) =>
  page.evaluate(() => {
    const log = window.__importAlertLog!
    return {
      sameAlert: log.alert !== null && log.alert === document.querySelector('[data-testid="import-start-unknown"]'),
      sameButton: log.button !== null && log.button === document.getElementById("import-check-start"),
      inserted: log.inserted,
      focusout: log.focusout,
    }
  })
// Chromium だけ：結果が不明の Alert の DOM のノード（backendNodeId）と、それがアクセシビリティツリーに、無視されないノードとしてあるか
// （CDP の Accessibility.getFullAXTree）。隠した要素はツリーから外れ、再び示すと、支援技術には新しい Alert として届く
async function alertAxNode(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: 0 })
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: '[data-testid="import-start-unknown"]' })
    if (!nodeId) return { backendNodeId: null, inTree: false }
    const { node } = await cdp.send("DOM.describeNode", { nodeId })
    const { nodes } = await cdp.send("Accessibility.getFullAXTree")
    const ax = nodes.find((n) => n.backendDOMNodeId === node.backendNodeId)
    return { backendNodeId: node.backendNodeId, inTree: ax !== undefined && !ax.ignored && ax.role?.value === "alert" }
  } finally {
    await cdp.detach()
  }
}

test.describe("import: focus across the authorization check", { tag: "@webkit" }, () => {
  test.beforeEach(async ({ page }) => {
    await openRecheck(page)
    // 応答が届かない再処理：結果が不明になり、フォーカスは「確認」へ移る
    await clickAccepted(recheckResult(page).getByRole("button", { name: "失敗した 1件だけを再処理" }))
    await expect(page.getByTestId("import-start-unknown")).toContainText("再処理を始められたかを確認できていません")
    await expect(page.getByTestId("import-check-start")).toBeFocused()
  })

  test("access returns to checking: the steps are hidden, and the unknown-start alert stays shown with focus on 確認; after the check, Enter checks the retry", async ({ page }) => {
    await set(page, "checking")
    await expect(page.getByRole("status").filter({ hasText: "権限を確認しています" })).toBeVisible()
    await expect(page.getByTestId("import-heading")).toBeHidden()
    await expect(recheckResult(page)).toHaveCount(0)
    // 確認中も、結果が不明の Alert と「確認」は示したまま（手順のほかの要素だけを隠す）。フォーカスは「確認」から外れない
    await expect(page.getByRole("alert").filter({ hasText: "再処理を始められたかを確認できていません" })).toBeVisible()
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    await set(page, "granted")
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("import-start-status")).toHaveText("再処理は始まっていませんでした。もう一度再処理できます。")
    await expect(page.getByTestId("import-heading")).toBeFocused()
    expect(await page.evaluate(() => window.__importRecheck!.checks)).toBe(1)
  })

  test("verified becomes false: the result is hidden and focus stays on 確認 while it is re-checked and after it", async ({ page }) => {
    await set(page, "refreshing")
    await expect(page.locator('[data-slot="import-result"]')).toHaveCount(0)
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    await set(page, "granted")
    await expect(page.locator('[data-slot="import-result"]')).toBeVisible()
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("import-start-status")).toHaveText("再処理は始まっていませんでした。もう一度再処理できます。")
    expect(await page.evaluate(() => window.__importRecheck!.checks)).toBe(1)
  })

  test("access returns to checking: focus on an element that is not rebuilt (the heading) returns to it when access is granted again", async ({ page }) => {
    await page.getByTestId("import-heading").focus()
    await set(page, "checking")
    await expect(page.getByTestId("import-heading")).toBeHidden()
    // 記録だけ：隠した後の 2 フレーム目のフォーカス（ブラウザが隠した要素からフォーカスを外したか）。
    // 判定の対象にしないため、annotation ではなく添付にする（実行時の annotation は RUNTIME_DIAGNOSTICS への登録が必要）
    const whileHidden = await page.evaluate(() => new Promise<string>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(document.activeElement === document.body ? "body" : (document.activeElement?.getAttribute("data-testid") ?? String(document.activeElement?.tagName)))))))
    await test.info().attach("focus-while-hidden", { body: whileHidden, contentType: "text/plain" })
    await set(page, "granted")
    await expect(page.getByTestId("import-heading")).toBeFocused()
  })

  test("focus the user moved during the check is not taken back", async ({ page }) => {
    await set(page, "checking")
    await expect(page.getByTestId("import-heading")).toBeHidden()
    await page.getByTestId("recheck-outside").focus()
    await set(page, "granted")
    await expect(page.getByTestId("import-check-start")).toBeVisible()
    await expect(page.getByTestId("recheck-outside")).toBeFocused()
  })

  // checking の間に「確認」を押した場合（PR #85 の検品の D1）：答えの後に「確認」はなくなる。移動先の見出しは隠れているため、フォーカスは
  // 本文にあり、granted で手順を示した時に見出しへ移す（granted の間に押した場合と同じ移動先）。
  // before：checking に戻った時にフォーカスが「確認」にあったか、手順の外にあったか（その後に「確認」へ移して押す）
  for (const before of ["確認", "an element outside the page"] as const) {
    test(`確認 is pressed while access is checking (focus was on ${before} when the check started): the answer is shown, and focus moves to the heading when access is granted`, async ({ page }) => {
      if (before !== "確認") await page.getByTestId("recheck-outside").focus()
      await set(page, "checking")
      await expect(page.getByTestId("import-heading")).toBeHidden()
      if (before !== "確認") await page.getByTestId("import-check-start").focus()
      await expect(page.getByTestId("import-check-start")).toBeFocused()
      await page.keyboard.press("Enter")
      await expect(page.getByTestId("import-start-status")).toHaveText("再処理は始まっていませんでした。もう一度再処理できます。")
      await expect(page.getByTestId("import-start-status")).toBeVisible()
      await expect(page.getByTestId("import-check-start")).toHaveCount(0)
      expect(await focusedAfterFrames(page)).toBe("body")
      await set(page, "granted")
      await expect(page.getByTestId("import-heading")).toBeFocused()
      expect(await page.evaluate(() => window.__importRecheck!.checks)).toBe(1)
    })
  }

  // 取り込みの開始の照会（上は再処理）。始まっていた場合は、結果の手順の見出しへ、granted で手順を示した時に移す。
  // 始まっていなかった場合は、確認中も示す結果の文へ、すぐに移し、granted の後もそこに残す（実行のボタンへは移さない）
  for (const before of ["確認", "an element outside the page"] as const)
    for (const [answer, target] of [["started", "import-heading"], ["not-started", "import-start-status"]] as const)
      test(`確認 of an import start is pressed while access is checking (focus was on ${before} when the check started, the answer is ${answer}): focus moves to ${target} when access is granted`, async ({ page }) => {
        await page.addInitScript(() => void (window.__importRecheckInitial = "wizard"))
        await page.reload()
        await page.waitForFunction(() => window.__importRecheck !== undefined)
        await page.getByTestId("import-sample").click()
        for (const heading of ["項目の対応付け", "データの検証", "内容の確認"]) {
          await page.getByTestId("import-next").click()
          await expect(page.getByTestId("import-heading")).toHaveText(heading)
        }
        await clickAccepted(page.getByTestId("import-run"))
        await expect(page.getByTestId("import-check-start")).toBeEnabled()
        await page.getByTestId("import-check-start").focus()
        await page.evaluate((start) => void (window.__importRecheck!.answers.start = start), answer)
        if (before !== "確認") await page.getByTestId("recheck-outside").focus()
        await set(page, "checking")
        await expect(page.getByTestId("import-heading")).toBeHidden()
        if (before !== "確認") await page.getByTestId("import-check-start").focus()
        await expect(page.getByTestId("import-check-start")).toBeFocused()
        await page.keyboard.press("Enter")
        await expect(page.getByTestId("import-check-start")).toHaveCount(0)
        expect(await focusedAfterFrames(page)).toBe(answer === "started" ? "body" : target)
        await set(page, "granted")
        await expect(page.getByTestId("import-heading")).toHaveText(answer === "started" ? "処理の結果" : "内容の確認")
        await expect(page.getByTestId(target)).toBeFocused()
      })

  // 修正の前（v0.2.4 の候補 767427ac まで）は、フォーカスが実行のボタンへ移り、続けて押した Enter で、取り込みをもう一度始めた
  for (const [answer, target] of [["not-started", "import-start-status"], ["rejected", "import-start-alert"]] as const)
    test(`確認 of an import start answers ${answer}: the focus is on the answer, and a second Enter does not start the import`, async ({ page }) => {
      await page.addInitScript(() => void (window.__importRecheckInitial = "wizard"))
      await page.reload()
      await page.waitForFunction(() => window.__importRecheck !== undefined)
      await page.getByTestId("import-sample").click()
      for (const heading of ["項目の対応付け", "データの検証", "内容の確認"]) {
        await page.getByTestId("import-next").click()
        await expect(page.getByTestId("import-heading")).toHaveText(heading)
      }
      // 応答の時間は、seed（繰り返しの番号 + 1）から作る 0〜200ms の乱数
      await page.evaluate(
        ([start, seed]) => {
          let state = seed
          Object.assign(window.__importRecheck!.answers, { start, delay: () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32) * 200 })
        },
        [answer, test.info().repeatEachIndex + 1] as const
      )
      await clickAccepted(page.getByTestId("import-run"))
      await expect(page.getByTestId("import-check-start")).toBeEnabled()
      await page.getByTestId("import-check-start").focus()
      await page.keyboard.press("Enter")
      await expect(page.getByTestId(target)).toBeFocused()
      await page.keyboard.press("Enter")
      await page.keyboard.press("Space")
      expect(await focusedAfterFrames(page)).toBe(target)
      // もう一度始めると、応答が届かず、結果が不明の Alert が現れる
      await expect(page.getByTestId("import-start-unknown")).toHaveCount(0)
      expect(await page.evaluate(() => window.__importRecheck!.checks)).toBe(1)
    })

  test("確認 is pressed while access is checking: focus the user moved after the answer is not taken when access is granted", async ({ page }) => {
    await set(page, "checking")
    await expect(page.getByTestId("import-heading")).toBeHidden()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("import-start-status")).toBeVisible()
    expect(await focusedAfterFrames(page)).toBe("body")
    await page.getByTestId("recheck-outside").focus()
    await set(page, "granted")
    await expect(page.getByTestId("import-heading")).toBeVisible()
    expect(await focusedAfterFrames(page)).toBe("recheck-outside")
  })

  test("確認 is pressed while the authorization is re-checked (verified false): focus moves to the heading at once and stays there", async ({ page }) => {
    await set(page, "refreshing")
    await expect(recheckResult(page)).toHaveCount(0)
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("import-start-status")).toBeVisible()
    await expect(page.getByTestId("import-heading")).toBeFocused()
    await set(page, "granted")
    await expect(recheckResult(page)).toBeVisible()
    expect(await focusedAfterFrames(page)).toBe("import-heading")
  })

  // 確認が結果を示さずに終わった場合：フォーカスをどこへも移さない（本文のまま）。結果と「確認」も示さない
  for (const status of ["error", "forbidden"] as const) {
    test(`the re-check ends in access ${status}: no element takes focus, and neither the result nor 確認 is shown`, async ({ page }) => {
      await set(page, "refreshing")
      await expect(recheckResult(page)).toHaveCount(0)
      await expect(page.getByTestId("import-check-start")).toBeFocused()
      await set(page, status)
      await expect(page.getByTestId(status === "error" ? "import-access-error" : "import-forbidden")).toBeVisible()
      expect(await focusedAfterFrames(page)).toBe("body")
      await expect(recheckResult(page)).toHaveCount(0)
      await expect(page.getByTestId("import-check-start")).toBeHidden()
    })
  }

  test("the result is fetched again after the re-check and the fetch fails: the unknown-start alert and 確認 stay below the error, and focus stays on 確認", async ({ page }) => {
    await startAlertLog(page)
    await set(page, "refreshing")
    await setJob(page, "loading")
    await set(page, "granted")
    await expect(page.getByText("取り込みの状態を取得しています")).toBeAttached()
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    await setJob(page, "error")
    await expect(page.getByTestId("import-job-error")).toBeVisible()
    await expect(page.getByTestId("import-start-unknown")).toBeVisible()
    expect(await focusedAfterFrames(page)).toBe("import-check-start")
    // DOM に入る role="alert" は、取得の失敗の Alert だけ
    expect(await readAlertLog(page)).toEqual({ sameAlert: true, sameButton: true, inserted: ["import-job-error"], focusout: 0 })
  })

  test("the result is fetched again after the re-check: focus the user moved while it loads is not taken", async ({ page }) => {
    await set(page, "refreshing")
    await setJob(page, "loading")
    await set(page, "granted")
    await expect(page.getByText("取り込みの状態を取得しています")).toBeAttached()
    await expect(page.getByTestId("import-check-start")).toBeVisible()
    await page.getByTestId("recheck-outside").focus()
    await setJob(page, "ready")
    await expect(recheckResult(page)).toBeVisible()
    await expect(page.getByTestId("recheck-outside")).toBeFocused()
  })

  // 結果が不明の Alert と「確認」は、再確認と結果の取得し直しの前後で同じ要素のまま残す（製品の課題 16 の独立した検品の F3、PR #85 の検品の R1）。
  // 作り直すと、role="alert" の要素をもう一度入れる（支援技術が同じ警告をもう一度読み上げることがある）。再び示した結果も、role を付けずに入れる（Issue #87）。
  // refetch：再確認の後に、結果を取得し直す（JobArea が読み込み中を示す）。参照の実装の再確認は、いつもこの経路になる（認可の版が進むため）
  for (const via of ["refreshing", "checking", "refetch"] as const) {
    const label = via === "refreshing" ? "access stays granted with verified false" : via === "checking" ? "access returns to checking" : "the result is fetched again after the re-check"
    test(`${label}: the unknown-start alert and 確認 stay the same elements, focus stays on 確認, and no alert is inserted again`, async ({ page }) => {
      await startAlertLog(page)
      await set(page, via === "checking" ? "checking" : "refreshing")
      await expect(recheckResult(page)).toHaveCount(0)
      if (via === "refetch") {
        await setJob(page, "loading")
        await set(page, "granted")
        await expect(page.getByText("取り込みの状態を取得しています")).toBeAttached()
        await expect(page.getByTestId("import-start-unknown")).toBeVisible()
        await setJob(page, "ready")
      } else await set(page, "granted")
      await expect(recheckResult(page)).toBeVisible()
      await expect(page.getByTestId("import-check-start")).toBeFocused()
      expect(await readAlertLog(page)).toEqual({ sameAlert: true, sameButton: true, inserted: [], focusout: 0 })
    })
  }

  // 確認中（checking）は手順を隠すが、結果が不明の Alert は隠さない。アクセシビリティツリーから外れず、同じノードのまま残る（PR #85 の検品の R2）。
  // WebKit のツリーは Playwright から読めないため、role での検索（隠した要素を含めない）で確かめる
  test("access returns to checking: the unknown-start alert stays in the accessibility tree as the same node during the check", async ({ page, browserName }) => {
    const unknownAlert = page.getByRole("alert").filter({ hasText: "再処理を始められたかを確認できていません" })
    const before = browserName === "chromium" ? await alertAxNode(page) : null
    await set(page, "checking")
    await expect(page.getByTestId("import-heading")).toBeHidden()
    await expect(unknownAlert).toBeVisible()
    if (before) {
      expect(before.inTree).toBe(true)
      expect(await alertAxNode(page)).toEqual(before)
    }
    await set(page, "granted")
    await expect(recheckResult(page)).toBeVisible()
    await expect(unknownAlert).toBeVisible()
    if (before) expect(await alertAxNode(page)).toEqual(before)
  })
})

// 結果の手順の、「確認」のほかの操作（製品の課題 16 の独立した検品の F1）。確認の間は、ジョブの結果の領域を示さないため、操作がなくなり、
// フォーカスは本文へ外れる。確認の後に結果を示した時に、同じ操作へ戻す。data-testid のある操作と、
// Pattern（ImportResultSummary）の中の data-testid のないボタンの両方を確かめる
test.describe("import: focus on the result step's other controls across the authorization check", { tag: "@webkit" }, () => {
  test.beforeEach(async ({ page }) => {
    await openRecheck(page)
    await expect(recheckResult(page)).toBeVisible()
  })
  const controls = [
    ["別のファイルを取り込む", (page: Page) => page.getByTestId("import-start-over")],
    ["データの一覧へ", (page: Page) => page.getByTestId("import-open-list")],
    ["失敗した 1件だけを再処理", (page: Page) => recheckResult(page).getByRole("button", { name: "失敗した 1件だけを再処理" })],
    ["失敗した行をダウンロード", (page: Page) => recheckResult(page).getByRole("button", { name: "失敗した行をダウンロード" })],
  ] as const

  for (const via of ["refreshing", "checking"] as const) {
    test(`access ${via === "refreshing" ? "stays granted with verified false" : "returns to checking"}: focus on a result control falls to the page while the result is not shown, and returns to the same control after the check`, async ({ page }) => {
      for (const [name, locate] of controls) {
        await locate(page).focus()
        await expect(locate(page), name).toBeFocused()
        await set(page, via)
        await expect(recheckResult(page)).toHaveCount(0)
        expect(await focusedAfterFrames(page), name).toBe("body")
        await set(page, "granted")
        await expect(recheckResult(page)).toBeVisible()
        await expect(locate(page), name).toBeFocused()
      }
    })
  }

  // 実行中のジョブの JobStatusItem の「取り込みをキャンセル」。data-testid がなく、操作を囲む data-slot と表示名で見分ける
  // （製品の課題 16 の差分の独立した検品の N3）
  for (const via of ["refreshing", "checking"] as const) {
    test(`access ${via === "refreshing" ? "stays granted with verified false" : "returns to checking"}: focus on 取り込みをキャンセル of a running job falls to the page during the check, and returns to it after the check`, async ({ page }) => {
      await setJob(page, "running")
      const cancel = page.getByRole("button", { name: "取り込みをキャンセル", exact: true })
      await cancel.focus()
      await expect(cancel).toBeFocused()
      await set(page, via)
      await expect(cancel).toHaveCount(0)
      expect(await focusedAfterFrames(page)).toBe("body")
      await set(page, "granted")
      await expect(cancel).toBeFocused()
    })
  }

  test("the result is fetched again after the re-check: focus returns to the control when the result is shown, and Enter retries", async ({ page }) => {
    const retry = recheckResult(page).getByRole("button", { name: "失敗した 1件だけを再処理" })
    await retry.focus()
    await set(page, "refreshing")
    await expect(recheckResult(page)).toHaveCount(0)
    await setJob(page, "loading")
    await set(page, "granted")
    await expect(page.getByText("取り込みの状態を取得しています")).toBeAttached()
    expect(await focusedAfterFrames(page)).toBe("body")
    await setJob(page, "ready")
    await expect(retry).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("import-start-unknown")).toContainText("再処理を始められたかを確認できていません")
  })

  test("the same control is not in the result shown after the check: focus stays on the page and moves to no other control", async ({ page }) => {
    const retry = recheckResult(page).getByRole("button", { name: "失敗した 1件だけを再処理" })
    await retry.focus()
    await set(page, "refreshing")
    await expect(recheckResult(page)).toHaveCount(0)
    // 確認の後も残る制限：結果は示すが、再処理のボタンは置かない（同じ領域の「失敗した行をダウンロード」へは移さない）
    await set(page, "restricted")
    await expect(recheckResult(page)).toBeVisible()
    await expect(retry).toHaveCount(0)
    expect(await focusedAfterFrames(page)).toBe("body")
    // 覚えた操作は、結果を再び示した時に 1 回だけ使う。次の確認の後に再処理のボタンが戻っても、フォーカスを移さない
    await set(page, "refreshing")
    await expect(recheckResult(page)).toHaveCount(0)
    await set(page, "granted")
    await expect(retry).toBeVisible()
    expect(await focusedAfterFrames(page)).toBe("body")
  })

  test("focus the user moved during the check is not taken back", async ({ page }) => {
    await page.getByTestId("import-start-over").focus()
    await set(page, "refreshing")
    await expect(recheckResult(page)).toHaveCount(0)
    await page.getByTestId("recheck-outside").focus()
    await set(page, "granted")
    await expect(recheckResult(page)).toBeVisible()
    await expect(page.getByTestId("recheck-outside")).toBeFocused()
  })

  // 確認が結果を示さずに終わった場合は、フォーカスを移さない。その後に結果を示した時に、フォーカスがまだ本文にあれば戻す
  for (const end of ["access error", "access forbidden", "job error"] as const) {
    test(`the check ends in ${end}: no element takes focus while the result is not shown; when the result is shown later, focus returns to the control`, async ({ page }) => {
      const startOver = page.getByTestId("import-start-over")
      await startOver.focus()
      await set(page, "refreshing")
      await expect(recheckResult(page)).toHaveCount(0)
      if (end === "job error") {
        await setJob(page, "loading")
        await set(page, "granted")
        await setJob(page, "error")
      } else await set(page, end === "access error" ? "error" : "forbidden")
      await expect(page.getByTestId(end === "job error" ? "import-job-error" : end === "access error" ? "import-access-error" : "import-forbidden")).toBeVisible()
      expect(await focusedAfterFrames(page)).toBe("body")
      await expect(recheckResult(page)).toHaveCount(0)
      if (end === "job error") await setJob(page, "ready")
      else await set(page, "granted")
      await expect(recheckResult(page)).toBeVisible()
      await expect(startOver).toBeFocused()
    })
  }
})

test("an applied retry whose status withholds its job enters lost and focuses the heading", { tag: "@webkit" }, async ({ page }) => {
  await open(page)
  await toConfirm(page)
  await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
  await clickAccepted(page.getByTestId("import-run"))
  await control(page).advance(2)
  const result = page.locator('[data-slot="import-result"]')
  await expect(result.getByRole("button", { name: "失敗した 1件だけを再処理" })).toBeVisible()
  await page.evaluate(() => {
    const b = window.__fdReference!
    b.control.failNext("imports.retry", "network-after")
  })
  await clickAccepted(result.getByRole("button", { name: "失敗した 1件だけを再処理" }))
  await expect(page.getByTestId("import-check-start")).toBeFocused()
  // 下の認可の変更の前の、認可（access.get）と結果（imports.get）の要求の件数
  const fetched = { access: await control(page).requests("access.get"), imports: await control(page).requests("imports.get") }
  await page.evaluate(() => {
    const c = window.__fdReference!.control
    const role = c.data().roles.find((r) => r.id === "rol_hq_owner")!
    c.setRolePermissions(role.id, role.permissions.filter((p) => p !== "audit.view"))
  })
  // 押す前に、認可と結果を取得し直してその応答を受け取り、新しい「確認」が表示されて有効になったことを確かめる。
  // 現在の製品では、認可の変更で「確認」の要素が作り直される。押下と離す間に作り直されると、click が届かず照会されない
  // （非出荷の対照。macOS の Playwright WebKit、webkit-mobile）。CI（Linux）の失敗がこの経路で起きたかは確定していない。
  await expect
    .poll(() =>
      page.evaluate((n) => {
        const c = window.__fdReference!.control
        const access = c.requests("access.get")
        const imports = c.requests("imports.get")
        return { access: access.length > n.access, imports: imports.length > n.imports, pending: [...access, ...imports].filter((r) => !r.settled).length }
      }, fetched)
    )
    .toEqual({ access: true, imports: true, pending: 0 })
  await expect(page.getByTestId("import-check-start")).toBeVisible()
  await expect(page.getByTestId("import-check-start")).toBeEnabled()
  await page.getByTestId("import-check-start").click()
  await expect(page.getByText("再処理は始まっていました。現在の権限では、処理の状態を表示できません。")).toBeVisible()
  await expect(page.getByTestId("import-heading")).toBeFocused()
  await expect(result.getByRole("button", { name: /再処理/ })).toHaveCount(0)
  await expect(page.getByTestId("import-failed").getByRole("columnheader", { name: "再処理" })).toHaveCount(0)
  expect(await control(page).requests("imports.retry")).toBe(1)
})

// 修正の前（v0.2.4 の候補まで）は、フォーカスが「別のファイルを取り込む」へ移り、続けて押した Enter で、答えを読む前に新しい取り込みの画面へ移った
test("確認 of an import start answers that it started, but its job cannot be shown: the focus is on the answer, and a second Enter does not leave it", { tag: "@webkit" }, async ({ page }) => {
  await open(page)
  await toConfirm(page)
  await page.evaluate(() => window.__fdReference!.control.failNext("imports.start", "network-after"))
  await clickAccepted(page.getByTestId("import-run"))
  await expect(page.getByTestId("import-check-start")).toBeEnabled()
  // 権限が変わったため、サーバーは、始まった処理の ID を返さない
  const before = await control(page).requests("access.get")
  await page.evaluate(() => {
    const c = window.__fdReference!.control
    const role = c.data().roles.find((r) => r.id === "rol_hq_owner")!
    c.setRolePermissions(role.id, role.permissions.filter((p) => p !== "audit.view"))
  })
  await expect
    .poll(() =>
      page.evaluate((n) => {
        const access = window.__fdReference!.control.requests("access.get")
        return access.length > n && access.every((r) => r.settled)
      }, before)
    )
    .toBe(true)
  // 応答の時間は、seed（繰り返しの番号 + 1）から作る 0〜200ms の乱数
  await page.evaluate((seed) => {
    let state = seed
    Object.defineProperty(window.__fdReference!.control.latency, "default", { get: () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32) * 200 })
  }, test.info().repeatEachIndex + 1)
  await expect(page.getByTestId("import-check-start")).toBeEnabled()
  await page.getByTestId("import-check-start").focus()
  await page.keyboard.press("Enter")
  const answer = page.getByTestId("import-start-alert")
  await expect(answer).toHaveText("取り込みは始まっていました。現在の権限では、処理の状態を表示できません。")
  await expect(answer).toBeFocused()
  await page.keyboard.press("Enter")
  await page.keyboard.press("Space")
  expect(await focusedAfterFrames(page)).toBe("import-start-alert")
  // 答えと「内容の確認」の手順が残る。別のファイルの取り込みは、利用者が選んだときだけ始める
  await expect(page.getByTestId("import-heading")).toHaveText("内容の確認")
  await expect(page.getByTestId("import-start-over")).toBeVisible()
  expect(await control(page).requests("imports.start")).toBe(1)
})

async function open(page: Page, query = "") {
  await page.clock.setFixedTime(new Date("2026-11-25T10:00:00+09:00"))
  await page.goto(`/#/pages-import?route=workflow.import${query}`)
  await page.waitForFunction(() => window.__fdReference !== undefined)
}

/**
 * 検証用の操作（details）を開く。取り込みの画面の取得（権限の確認）が終わるまで待ってから summary を押し、開いたことを確かめる。
 * 取得中の表示（Skeleton）は取得した内容より低く、狭い画面では、取得が終わると、その下の details が下へ動く。押下の途中（mousedown の後、
 * mouseup の前）で取得が終わると、mousedown は summary に届き、mouseup と click は summary の外に届くため、details は開かない
 * （Linux の WebKit の CI。run 48410076678、49277298353。課題 42）。
 * timeout は、取得を保留した間に待ち続けることを確かめる検品だけが渡す（既定は expect の既定の期限）
 */
async function openVerification(page: Page, options: { timeout?: number } = {}) {
  await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択", options)
  await page.getByTestId("reference-verify").locator("summary").click()
  await expect(page.getByTestId("reference-verify")).toHaveAttribute("open", "")
}

const control = (page: Page) => ({
  advance: (steps = 1) => page.evaluate((ms) => window.__fdReference!.clock.advance(ms), steps * JOB_STEP_MS),
  data: () => page.evaluate(() => window.__fdReference!.control.data()),
  requests: (kind: string) => page.evaluate((k) => window.__fdReference!.control.requests(k).length, kind),
})

/** 見本のファイルを読み込み、曖昧な列（同じ見出しの「メモ」）を解決して、データの検証まで進む */
async function toValidation(page: Page) {
  await page.getByTestId("import-sample").click()
  await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
  await page.getByTestId("import-next").click()
  await expect(page.getByTestId("import-heading")).toHaveText("項目の対応付け")
  // 同じ見出しの 2 つの列は、曖昧として対応付けない。選ぶまで次へ進めない
  await expect(page.getByTestId("import-next")).toHaveAttribute("aria-disabled", "true")
  await expect(page.getByTestId("import-notice")).toContainText("見出しから登録先を決められない列が 2 つあります")
  await choose(page, "col-6", "メモ")
  await choose(page, "col-7", "取り込まない")
  await page.getByTestId("import-next").click()
  await expect(page.getByTestId("import-heading")).toHaveText("データの検証")
  await expect(page.locator('[data-slot="import-validation-summary"]')).toBeVisible()
}

async function choose(page: Page, column: string, label: string) {
  await page.getByTestId(`mapping-${column}`).click()
  // 登録先の一覧は、狭い画面では枠の中で scroll する。押す候補を、文書を動かさずに枠の中に表示する（helpers.ts の revealOption）
  const option = page.getByRole("listbox").getByRole("option", { name: label, exact: true })
  await revealOption(option)
  await option.click({ scroll: "none" })
  // 閉じる動きが終わってから次の Select を開く（閉じている途中の一覧の選択肢と取り違えない）
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await expectMappingChosen(page, column, label)
}

/** Stepper から、完了した手順へ移る（狭い画面では「すべての手順」の一覧から選ぶ） */
async function goToStep(page: Page, name: string) {
  const stepper = page.getByTestId("import-stepper")
  const all = stepper.getByRole("button", { name: "すべての手順" })
  if (await all.isVisible()) await all.click()
  await stepper.getByRole("button", { name: new RegExp(name) }).filter({ visible: true }).click()
}

async function toConfirm(page: Page) {
  await toValidation(page)
  await page.getByTestId("import-next").click()
  await expect(page.getByTestId("import-confirm")).toBeVisible()
}

test.describe("import", { tag: "@webkit" }, () => {
  // ファイル名の日時は、端末のタイムゾーンで決まる（exportFileName）。検品の結果を実行する環境に依存させない
  test.use({ timezoneId: "Asia/Tokyo" })
  test("file → mapping → validation → confirm → run: only valid rows are sent, progress is real, customers are added without contracts, and the starter is notified", async ({ page }) => {
    await open(page)
    const c = control(page)
    const before = await c.data()
    await toValidation(page)
    // 件数はファイル全体。エラーがあるため、最初はエラーで絞り込む。行番号は元のファイルの行
    const summary = page.locator('[data-slot="import-validation-summary"]')
    await expect(summary.locator('[data-state="valid"] dd')).toHaveText("5件")
    await expect(summary.locator('[data-state="review"] dd')).toHaveText("1件")
    await expect(summary.locator('[data-state="error"] dd')).toHaveText("3件")
    const issues = page.locator('[data-slot="import-issue-table"] tbody tr')
    await expect(issues).toHaveCount(3)
    expect(await issues.evaluateAll((rows) => rows.map((r) => r.getAttribute("data-row")))).toEqual(["7", "9", "10"])
    await expect(issues.first()).toContainText("name@example.com の形式にしてください")
    await page.getByRole("group", { name: "表示する行" }).getByRole("button", { name: /^すべて/ }).click()
    await expect(issues).toHaveCount(4)

    await page.getByTestId("import-next").click()
    await expect(page.getByTestId("import-count-create")).toHaveText("5件")
    // 実行のボタンを続けて押しても、開始の要求は 1 回だけ（送信中は押せない）
    await page.evaluate(() => window.__fdReference!.control.hold("imports.start"))
    await expect(page.getByTestId("import-count-duplicate")).toHaveText("1件")
    await expect(page.getByTestId("import-count-error")).toHaveText("3件")
    await expect(page.getByTestId("import-count-target")).toHaveText("6件")
    await expect(page.getByTestId("import-run")).toHaveText("5件を取り込む（エラー 3件とスキップ 1件を除く）")
    await clickAccepted(page.getByTestId("import-run"))
    await page.getByTestId("import-run").click({ force: true })
    expect(await c.requests("imports.start")).toBe(1)
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("imports.start")
      await ctl.release({ kind: "imports.start" })
    })
    expect(await c.requests("imports.start")).toBe(1)

    // 開始：表示するジョブを URL の条件にする。処理中は、実際に処理した行の件数を示す
    await expect(page).toHaveURL(/jobId=job_\d+/)
    await expect(page.getByTestId("import-heading")).toHaveText("処理の結果")
    await expect(page.getByTestId("import-job")).toContainText("待機中")
    // 実行中と実行の後は、前の手順へ移れない
    await expect(page.getByTestId("import-stepper").getByRole("button", { name: /ファイルの選択|項目の対応付け|データの検証|内容の確認/, includeHidden: true })).toHaveCount(0)
    const sent = await page.evaluate(() => {
      const d = window.__fdReference!.control.data()
      const job = d.jobs.at(-1)!
      return { rows: d.importInputs[job.id].rows.map((r) => r.row), options: d.importInputs[job.id].options }
    })
    expect(sent.rows).toEqual([2, 3, 4, 5, 6, 8])
    expect(sent.options).toEqual({ duplicates: "skip", mode: "partial", fileName: "sample-customers.csv" })
    await c.advance()
    await expect(page.getByTestId("import-job").getByRole("progressbar")).toHaveAttribute("aria-valuenow", String((5 / 6) * 100))
    await c.advance()
    const result = page.locator('[data-slot="import-result"]')
    await expect(result).toHaveAttribute("data-outcome", "success")
    await expect(result).toContainText("新規登録5件")
    await expect(result).toContainText("スキップ1件")

    const after = await c.data()
    const imported = after.customers.filter((x) => !before.customers.some((b) => b.id === x.id))
    expect(imported.map((x) => x.name)).toEqual(["株式会社はるかぜ工房", "有限会社みずうみ印刷", "株式会社やまびこ物流", "ひだまり食品株式会社", "株式会社つきあかり企画"])
    expect(imported.every((x) => x.source === "import" && x.workspaceId === "ws_hq")).toBe(true)
    // 先頭が 0 の電話番号は、文字列のまま登録される
    expect(imported[0].phone).toBe("01632-960101")
    // 契約は登録しない（MRR は変わらない）
    expect(after.contracts.length).toBe(before.contracts.length)
    // 始めた利用者への、処理の完了の通知
    expect(after.notifications.filter((n) => n.userId === "usr_sato" && n.title.startsWith("顧客の取り込みが完了しました")).length).toBe(1)

    await page.getByTestId("import-open-list").click()
    await expect(page).toHaveURL(/route=data\.list/)
  })

  test("changing the file or the mapping discards the previous mapping and validation; a late validation response for the old mapping is not used", async ({ page }) => {
    await open(page)
    const c = control(page)
    await toValidation(page)
    // 対応付けを変える：検証をやり直す。応答を保留して、変えた対応付けの応答を、さらに戻した後に届ける
    await page.evaluate(() => window.__fdReference!.control.hold("imports.validate"))
    await page.getByTestId("import-back").click()
    await choose(page, "col-6", "取り込まない")
    await page.getByTestId("import-next").click()
    await expect(page.getByTestId("import-validating")).toBeVisible()
    expect(await c.requests("imports.validate")).toBe(2)
    // 元の対応付けに戻す：その対応付けの検証の結果を使う（もう一度は送らない）
    await page.getByTestId("import-back").click()
    await choose(page, "col-6", "メモ")
    await page.getByTestId("import-next").click()
    await expect(page.locator('[data-slot="import-validation-summary"]')).toBeVisible()
    // 遅れて届いた、別の対応付けの応答は使わない
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("imports.validate")
      await ctl.release({ kind: "imports.validate" })
    })
    await expect(page.locator('[data-slot="import-validation-summary"] [data-state="review"] dd')).toHaveText("1件")
    await expect(page.getByTestId("import-validating")).toHaveCount(0)
    expect(await c.requests("imports.validate")).toBe(2)
    await page.getByTestId("import-next").click()
    await clickAccepted(page.getByTestId("import-run"))
    await expect(page).toHaveURL(/jobId=job_\d+/)
    const sent = await page.evaluate(() => {
      const d = window.__fdReference!.control.data()
      return d.importInputs[d.jobs.at(-1)!.id].rows.find((r) => r.row === 2)!.values
    })
    // 送った値は、表示中の対応付け（7 列目の「メモ」）のもの
    expect(sent.note).toBe("展示会で名刺を交換")
    // 結果の手順の見出しを待つ。見出しは、受け付けを反映して移動の確認（未保存の変更）の対象から外した後の描画で変わる
    await expect(page.getByTestId("import-heading")).toHaveText("処理の結果")
    // 新しい取り込み（別の履歴の項目）で、ファイルの差し替えを確かめる
    await page.goto("/#/pages-import?route=workflow.import")
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    await toValidation(page)

    // ファイルを替える：前のファイルの対応付けと検証は使わない
    await goToStep(page, "ファイルの選択")
    await page.locator('input[type="file"]').setInputFiles({ name: "other.csv", mimeType: "text/csv", buffer: Buffer.from("会社名,メール\n株式会社しらかば,info@shirakaba.example.com\n") })
    await expect(page.getByTestId("import-file")).toContainText("1行を読み込みました")
    await page.getByTestId("import-next").click()
    await expect(page.locator('[data-slot="column-mapping"] > li')).toHaveCount(2)
    await page.getByTestId("import-next").click()
    await expect(page.locator('[data-slot="import-validation-summary"] [data-state="valid"] dd')).toHaveText("1件")
  })

  test("all-or-nothing with error rows cannot run (the validation step says so first)", async ({ page }) => {
    await open(page)
    await toValidation(page)
    await expect(page.getByTestId("import-mode-partial")).toHaveAttribute("data-checked", "")
    await page.getByTestId("import-mode-atomic").click()
    await expect(page.getByTestId("import-mode-blocked")).toBeVisible()
    await page.getByTestId("import-next").click()
    await expect(page.getByTestId("import-blocked")).toBeVisible()
    await expect(page.getByTestId("import-run")).toHaveAttribute("aria-disabled", "true")
    expect(await control(page).requests("imports.start")).toBe(0)
  })

  test("overwrite updates the duplicate with non-blank values only", async ({ page }) => {
    await open(page)
    const aoba = () => page.evaluate(() => window.__fdReference!.control.data().customers.find((x) => x.name === "株式会社青葉商事")!)
    const original = await aoba()
    await toValidation(page)
    await page.getByTestId("import-duplicates-overwrite").click()
    await page.getByTestId("import-next").click()
    await expect(page.getByTestId("import-count-duplicate")).toContainText("1件（空欄の項目は、登録済みの値を残す）")
    await expect(page.getByTestId("import-run")).toHaveText("6件を取り込む（エラー 3件を除く）")
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance(2)
    await expect(page.locator('[data-slot="import-result"]')).toContainText("更新1件")
    const updated = await aoba()
    expect(updated.email).toBe("info@aoba.example.com")
    // 空欄（担当者のメールアドレス）は、登録済みの値を残す
    expect(updated.ownerId).toBe(original.ownerId)
  })

  test("without the edit permission, overwrite cannot be chosen and a previous choice falls back to skip", async ({ page }) => {
    await open(page)
    await toValidation(page)
    await page.getByTestId("import-duplicates-overwrite").click()
    // 本人のロールから、顧客の編集の権限を外す（ほかの管理者による変更）
    await page.evaluate(() => {
      const ctl = window.__fdReference!.control
      ctl.setMemberRole("ws_hq", "usr_sato", "rol_hq_member")
      const role = ctl.data().roles.find((x) => x.id === "rol_hq_member")!
      ctl.setRolePermissions("rol_hq_member", role.permissions.filter((x) => x !== "customers.edit"))
    })
    await expect(page.getByTestId("import-duplicates-overwrite")).toHaveAttribute("data-disabled", "")
    await expect(page.getByText("顧客を編集する権限がないため、登録済みの顧客は更新できません")).toBeVisible()
    await page.getByTestId("import-next").click()
    await expect(page.getByTestId("import-run")).toHaveText("5件を取り込む（エラー 3件とスキップ 1件を除く）")
    await clickAccepted(page.getByTestId("import-run"))
    await expect(page.getByTestId("import-heading")).toHaveText("処理の結果")
    const options = await page.evaluate(() => {
      const d = window.__fdReference!.control.data()
      return d.importInputs[d.jobs.at(-1)!.id].options.duplicates
    })
    expect(options).toBe("skip")
  })

  test("a partial failure retries only the rows the server can retry, as a new job with those rows; the earlier result stays visible", async ({ page }) => {
    await open(page)
    const c = control(page)
    await toConfirm(page)
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await c.advance(2)
    const result = page.locator('[data-slot="import-result"]')
    await expect(result).toHaveAttribute("data-outcome", "partial")
    await expect(page.getByTestId("import-failed").locator("tbody tr")).toHaveCount(1)
    await expect(page.getByTestId("import-failed")).toContainText("ほかの処理と重なったため")
    await clickAccepted(result.getByRole("button", { name: "失敗した 1件だけを再処理" }))
    await expect(page.getByTestId("import-earlier")).toContainText("最初の取り込み新規登録 4件、スキップ 1件、失敗 1件")
    // 押したボタンは、新しいジョブの表示に置き換わる。フォーカスは見出しへ移る
    await expect(page.getByTestId("import-heading")).toBeFocused()
    const retry = await page.evaluate(() => {
      const d = window.__fdReference!.control.data()
      const job = d.jobs.at(-1)!
      return { id: job.id, rows: d.importInputs[job.id].rows.map((r) => r.row) }
    })
    expect(retry.rows).toEqual([3])
    await expect(page).toHaveURL(new RegExp(`jobId=${retry.id}`))
    await c.advance()
    await expect(result).toHaveAttribute("data-outcome", "success")
    await expect(result).toContainText("新規登録1件")
    expect((await c.data()).customers.filter((x) => x.name === "有限会社みずうみ印刷").length).toBe(1)
  })

  test("rows with unknown results are not retried; checking the status says which rows are still unconfirmed", async ({ page }) => {
    await open(page)
    await toConfirm(page)
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(4, "unknown"))
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance(2)
    const result = page.locator('[data-slot="import-result"]')
    await expect(result).toHaveAttribute("data-outcome", "unknown")
    await expect(result.getByRole("button", { name: /再処理/ })).toHaveCount(0)
    await expect(page.getByTestId("import-open-list")).toHaveCount(0)
    await clickAccepted(result.getByRole("button", { name: "状態を確認" }))
    await expect(page.getByTestId("import-status-result")).toContainText("4 行目（株式会社やまびこ物流）は、登録されたかを確かめられません")
    await expect(page.getByTestId("import-verify-in-list")).toBeVisible()
  })

  test("results the server did not fully return are not shown as success", async ({ page }) => {
    await open(page)
    await toConfirm(page)
    await page.evaluate(() => {
      window.__fdReference!.control.imports.responseMode = "incomplete"
    })
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance(2)
    const result = page.locator('[data-slot="import-result"]')
    await expect(result).toHaveAttribute("data-outcome", "unknown")
    await expect(result).toContainText("件数を返しませんでした（0 件とはみなしていません）")
  })

  test("a start whose response was lost is unknown: no second start until confirmed; confirming shows the started job", async ({ page }) => {
    await open(page)
    await toConfirm(page)
    const jobs = async () => (await control(page).data()).jobs.length
    const before = await jobs()
    await page.evaluate(() => window.__fdReference!.control.failNext("imports.start", "network-after"))
    await clickAccepted(page.getByTestId("import-run"))
    await expect(page.getByTestId("import-start-unknown")).toBeVisible()
    await expect(page.getByTestId("import-run")).toBeDisabled()
    await expect(page.getByTestId("import-back")).toBeDisabled()
    await page.getByTestId("import-check-start").click()
    await expect(page.getByTestId("import-heading")).toHaveText("処理の結果")
    await expect(page).toHaveURL(/jobId=job_\d+/)
    expect(await jobs()).toBe(before + 1)
    expect(await control(page).requests("imports.start")).toBe(1)
  })

  test("a start that never arrived can be sent again with the same operationId", async ({ page }) => {
    await open(page)
    await toConfirm(page)
    await page.evaluate(() => window.__fdReference!.control.failNext("imports.start", "network-before"))
    await clickAccepted(page.getByTestId("import-run"))
    await page.getByTestId("import-check-start").click()
    await expect(page.getByTestId("import-start-status")).toHaveText("取り込みは始まっていませんでした。もう一度取り込めます。")
    await clickAccepted(page.getByTestId("import-run"))
    await expect(page.getByTestId("import-heading")).toHaveText("処理の結果")
    const ids = await page.evaluate(() => window.__fdReference!.control.requests("imports.start").map((r) => r.operationId))
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
  })

  test("cancel is a request, not a stop: the page says requested until the server stops; processed rows stay", async ({ page }) => {
    await open(page)
    const c = control(page)
    await toConfirm(page)
    await clickAccepted(page.getByTestId("import-run"))
    await c.advance()
    await page.getByRole("button", { name: "取り込みをキャンセル" }).click()
    await expect(page.getByTestId("import-job")).toContainText("キャンセルを要求しました")
    await c.advance()
    await expect(page.getByTestId("import-cancelled")).toContainText("処理した 5行のうち、新規登録 4件")
    await expect(page.getByTestId("import-cancelled")).toContainText("残りの 1行は取り込んでいません")
    await expect(page.getByTestId("import-job")).toContainText("キャンセルしました")
  })

  test("opened with a job from a notification: shows the result alone and uses the mode the server returns", async ({ page }) => {
    await open(page, "&jobId=job_0001")
    await expect(page.getByTestId("import-standalone")).toBeVisible()
    const result = page.locator('[data-slot="import-result"]')
    await expect(result).toHaveAttribute("data-outcome", "partial")
    // 2 件の失敗のうち、再試行できるのは 1 件だけ。サーバーが partial と返すため、再試行できる行だけを再処理できる
    await expect(page.getByTestId("import-failed").locator("tbody tr")).toHaveCount(2)
    await expect(page.getByTestId("import-retry-some")).toHaveText("再処理できる 1件だけを再処理")
    await expect(page.getByTestId("import-retry-unavailable")).toHaveCount(0)
    await expect(page.getByTestId("import-failed").getByRole("columnheader", { name: "再処理" })).toBeVisible()
    await expect(page.getByTestId("import-failed").locator("tbody tr").filter({ hasText: "10" })).toContainText("ファイルを直す")
    await expect(page.getByTestId("import-failed").locator("tbody tr").filter({ hasText: "11" })).toContainText("できる")
    // ほかの組織のジョブと、存在しないジョブは「見つかりません」
    await page.goto("/#/pages-import?route=workflow.import&jobId=job_0006")
    await expect(page.getByTestId("import-job-not-found")).toBeVisible()
  })

  test("opened from a notification: with an unknown mode, a partial retry is not offered", async ({ page }) => {
    // 模擬の API が今は作らない記録（以前の版の記録）を、検品だけが作る。方式を返さないジョブ（入力が残っていない）
    await open(page)
    await page.evaluate(() => {
      delete window.__fdReference!.control.data().importInputs.job_0001
      location.hash = "#/pages-import?route=workflow.import&jobId=job_0001"
    })
    await expect(page.getByTestId("import-standalone")).toBeVisible()
    const result = page.locator('[data-slot="import-result"]')
    await expect(result).toHaveAttribute("data-outcome", "partial")
    // 方式がわからない場合は、atomic と同じに扱う（制約の強い側）
    await expect(page.getByTestId("import-retry-some")).toHaveCount(0)
    await expect(result.getByRole("button", { name: /再処理/ })).toHaveCount(0)
    await expect(page.getByTestId("import-retry-unavailable")).toHaveText("取り込みの方式を確かめられないため、一部の行だけを再処理できません。再処理が必要な行は、失敗した行をダウンロードしてファイルを直し、取り込み直してください。")
    // 再処理を置かない場合は、表に「再処理できる」と示さない
    await expect(page.getByTestId("import-failed").getByRole("columnheader", { name: "再処理" })).toHaveCount(0)
  })

  test("opened from a notification: an atomic job with a non-retryable failure does not offer a partial retry", async ({ page }) => {
    // 以前の版の記録：atomic で、行ごとに retryable が異なる（模擬の API は今は作らない。サーバーも再処理を拒否する）
    await open(page)
    await page.evaluate(() => {
      window.__fdReference!.control.data().importInputs.job_0001.options.mode = "atomic"
      location.hash = "#/pages-import?route=workflow.import&jobId=job_0001"
    })
    await expect(page.getByTestId("import-standalone")).toBeVisible()
    const result = page.locator('[data-slot="import-result"]')
    await expect(result).toHaveAttribute("data-outcome", "partial")
    await expect(page.getByTestId("import-retry-some")).toHaveCount(0)
    await expect(result.getByRole("button", { name: /再処理/ })).toHaveCount(0)
    await expect(page.getByTestId("import-retry-unavailable")).toHaveText("すべての行が正常な場合だけ取り込む方式のため、一部の行だけを再処理できません。ファイルを直して、すべての行を取り込み直してください。")
    await expect(page.getByTestId("import-failed").getByRole("columnheader", { name: "再処理" })).toHaveCount(0)
  })

  test("a viewer cannot import; selecting a file is protected from leaving without confirmation", async ({ page }) => {
    await open(page)
    await page.getByTestId("import-sample").click()
    await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
    await page.getByTestId("import-cancel").click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    await page.getByRole("alertdialog").getByRole("button", { name: "編集を続ける" }).click()
    await page.evaluate(() => window.__fdReference!.control.setMemberRole("ws_hq", "usr_sato", "rol_hq_viewer"))
    await expect(page.getByTestId("import-forbidden")).toBeVisible()
    await expect(page.getByTestId("import-forbidden")).toContainText("顧客を取り込む")
  })

  test("downloads: the issue list and the failed rows are BOM-prefixed CSV, formula-like cells are escaped, and the file is named with the mock time", async ({ page }) => {
    await open(page)
    await toValidation(page)
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("import-download-issues").click()])
    expect(download.suggestedFilename()).toBe("顧客の取り込み_エラーと要確認_20261125-1000.csv")
    const text = await readFile((await download.path())!, "utf8")
    expect(text.startsWith("﻿行,状態,項目,原因,直し方")).toBe(true)
    expect(text).toContain("7,エラー,メールアドレス,メールアドレスの形式が正しくありません,name@example.com の形式にしてください")
  })

  test("failed rows: the CSV keeps the original columns and escapes values that a spreadsheet would run as formulas", async ({ page }) => {
    await open(page)
    await page.locator('input[type="file"]').setInputFiles({ name: "formula.csv", mimeType: "text/csv", buffer: Buffer.from("会社名,メモ\n株式会社さざなみ,=1+1\n") })
    await page.getByTestId("import-next").click()
    await page.getByTestId("import-next").click()
    await expect(page.locator('[data-slot="import-validation-summary"]')).toBeVisible()
    await page.getByTestId("import-next").click()
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(2, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance()
    const [download] = await Promise.all([page.waitForEvent("download"), clickAccepted(page.locator('[data-slot="import-result"]').getByRole("button", { name: "失敗した行をダウンロード" }))])
    const text = await readFile((await download.path())!, "utf8")
    expect(text).toBe("\uFEFF行,会社名,メモ,原因\r\n2,株式会社さざなみ,'=1+1,ほかの処理と重なったため、登録できませんでした")
  })

  test("a file with an unclosed quote is refused before anything is sent", async ({ page }) => {
    await open(page)
    await page.locator('input[type="file"]').setInputFiles({ name: "broken.csv", mimeType: "text/csv", buffer: Buffer.from('会社名,メモ\n株式会社A,"1行目\n2行目"\n') })
    await expect(page.getByTestId("import-file")).toContainText("2 行目の引用符（\"）が閉じていません")
    await expect(page.getByTestId("import-next")).toHaveAttribute("aria-disabled", "true")
    expect(await control(page).requests("imports.validate")).toBe(0)
  })

  test("a start response that arrives after the organization changed does not touch the new page", async ({ page }) => {
    await open(page)
    // 伊藤 大輔は、本社営業部と九州支店の両方で取り込める
    await openVerification(page)
    await page.getByTestId("reference-verify-user").selectOption("usr_ito")
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    await toConfirm(page)
    const itoJobs = () => page.evaluate(() => window.__fdReference!.control.data().jobs.filter((j) => j.workspaceId === "ws_hq" && j.startedBy === "usr_ito").length)
    const before = await itoJobs()
    await page.evaluate(() => window.__fdReference!.control.hold("imports.start"))
    await clickAccepted(page.getByTestId("import-run"))
    // ほかの場所で起きた組織の切り替え（検証用の操作）：枠が画面を作り直す
    await page.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    await page.getByTestId("import-sample").click()
    await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("imports.start")
      await ctl.release({ kind: "imports.start" })
    })
    // 前の組織では、ジョブが作られている（応答は処理された）
    expect(await itoJobs()).toBe(before + 1)
    // 前の組織の応答は、新しい画面の URL と入力を変えない
    await expect(page).not.toHaveURL(/jobId=/)
    await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
  })

  test("the verification controls are opened only after the import screen has loaded", async ({ page }) => {
    await open(page)
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    // 権限の確認の応答を保留して利用者を切り替え、作り直した画面を取得中のままにする
    await page.evaluate(() => window.__fdReference!.control.hold("access.get"))
    await page.evaluate(() => window.__fdReference!.control.signInAs("usr_ito"))
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.held().filter((h) => h.kind === "access.get").length)).toBeGreaterThan(0)
    // 取得中は summary を押さない（応答は解放するまで届かないため、結果は期限の長さに依らない）
    await expect(openVerification(page, { timeout: 1000 })).rejects.toThrow(/import-heading/)
    await expect(page.getByTestId("import-heading")).toHaveCount(0)
    await expect(page.getByTestId("reference-verify")).not.toHaveAttribute("open")
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("access.get")
      await ctl.release({ kind: "access.get" })
    })
    await openVerification(page)
    await expect(page.getByTestId("reference-verify-user")).toHaveValue("usr_ito")
  })

  test("opened from a notification, a job whose failures are all retryable is retried as a new job with the server's rows", async ({ page }) => {
    await open(page)
    const c = control(page)
    await toConfirm(page)
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await c.advance(2)
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "partial")
    const id = await page.evaluate(() => window.__fdReference!.control.data().jobs.at(-1)!.id)
    // 同じジョブを、別の履歴の項目（通知から開いた場合と同じ）で開く。ページを読み込み直さない（WebKit の page.goto は、
    // ハッシュだけの変更でも読み込み直し、模擬のデータが初期の状態に戻る）
    // いまの URL はすでにこのジョブを示しているため、いったん新しい取り込みへ移ってから開く
    await page.evaluate(() => {
      location.hash = "#/pages-import?route=workflow.import"
    })
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    await page.evaluate((jobId) => {
      location.hash = `#/pages-import?route=workflow.import&jobId=${jobId}`
    }, id)
    await expect(page.getByTestId("import-standalone")).toBeVisible()
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "partial")
    // 再処理の間は、表示するジョブの取得を保留する：前のジョブの結果を、次のジョブとして示さない
    await page.evaluate(() => window.__fdReference!.control.hold("imports.get"))
    await clickAccepted(page.locator('[data-slot="import-result"]').getByRole("button", { name: "失敗した 1件だけを再処理" }))
    await expect(page).not.toHaveURL(new RegExp(`jobId=${id}`))
    await expect(page.locator('[data-slot="import-result"]')).toHaveCount(0)
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("imports.get")
      await ctl.release({ kind: "imports.get" })
    })
    const retried = await page.evaluate(() => {
      const d = window.__fdReference!.control.data()
      return d.importInputs[d.jobs.at(-1)!.id].rows.map((x) => x.row)
    })
    expect(retried).toEqual([3])
    await c.advance()
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "success")
  })

  test("all-or-nothing: when the server fails one row for a reason that needs a fixed file, the other rows are not retried alone", async ({ page }) => {
    await open(page)
    await page.locator('input[type="file"]').setInputFiles({ name: "pair.csv", mimeType: "text/csv", buffer: Buffer.from("会社名,担当\n株式会社みなと,ken.takahashi@example.com\n株式会社やまて,\n") })
    await page.getByTestId("import-next").click()
    await page.getByTestId("import-next").click()
    await expect(page.locator('[data-slot="import-validation-summary"] [data-state="valid"] dd')).toHaveText("2件")
    await page.getByTestId("import-mode-atomic").click()
    await page.getByTestId("import-next").click()
    // 検証の後に、担当者の利用を停止する：実行の時点の検証で、その行はエラーになる
    await page.evaluate(() => window.__fdReference!.control.setMemberStatus("ws_hq", "usr_takahashi", "deactivated"))
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance()
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "failed")
    // サーバーは、エラーの行のために止まった行も再試行できない行として返す（一部の行だけを登録させない）。再処理の操作を置かない
    await expect(page.getByTestId("import-retry-some")).toHaveCount(0)
    await expect(page.locator('[data-slot="import-result"]').getByRole("button", { name: /再処理/ })).toHaveCount(0)
    await expect(page.getByTestId("import-failed").locator("tbody tr")).toHaveCount(2)
    await expect(page.getByTestId("import-failed").locator("tbody tr").nth(1)).toContainText("ほかの行を登録できなかったため、この行も登録しませんでした")
    await expect(page.getByTestId("import-failed").locator("tbody tr").nth(0)).toContainText("担当者が、この組織の有効なメンバーではありません")
    // 正常な行も登録していないことと、次の操作を示す。一部の行だけの再処理の文は出さない
    await expect(page.getByTestId("import-atomic-note")).toHaveText("すべての行が正常な場合だけ取り込む方式のため、この取り込みでは、どの行も登録していません。失敗した行の原因を確かめてください。")
    await expect(page.getByTestId("import-retry-unavailable")).toHaveCount(0)
    await expect(page.getByTestId("import-retry-note")).toHaveCount(0)
    const retryable = await page.evaluate(() => window.__fdReference!.control.data().jobs.at(-1)!.rows!.map((r) => r.retryable))
    expect(retryable).toEqual([false, false])
  })

  test("all-or-nothing: when every row stopped only for a transient reason, the whole file is processed again as one job", async ({ page }) => {
    await open(page)
    await page.locator('input[type="file"]').setInputFiles({ name: "pair.csv", mimeType: "text/csv", buffer: Buffer.from("会社名,担当\n株式会社みなと,ken.takahashi@example.com\n株式会社やまて,\n") })
    await page.getByTestId("import-next").click()
    await page.getByTestId("import-next").click()
    await expect(page.locator('[data-slot="import-validation-summary"] [data-state="valid"] dd')).toHaveText("2件")
    await page.getByTestId("import-mode-atomic").click()
    await page.getByTestId("import-next").click()
    // 3 行目だけが、ほかの処理との重なり（一時的な理由）で登録できない：どの行も登録せず、すべての行が再試行できる
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance()
    const result = page.locator('[data-slot="import-result"]')
    await expect(result).toHaveAttribute("data-outcome", "failed")
    await expect(page.getByTestId("import-retry-some")).toHaveCount(0)
    await expect(page.getByTestId("import-retry-unavailable")).toHaveCount(0)
    await expect(page.getByTestId("import-atomic-note")).toHaveCount(0)
    const source = await page.evaluate(() => window.__fdReference!.control.data().jobs.at(-1)!.title)
    await clickAccepted(result.getByRole("button", { name: /再処理/ }))
    await control(page).advance()
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "success")
    const retried = await page.evaluate(() => {
      const d = window.__fdReference!.control.data()
      const job = d.jobs.at(-1)!
      return { title: job.title, rows: d.importInputs[job.id].rows.map((x) => x.row), mode: d.importInputs[job.id].options.mode }
    })
    expect(retried).toEqual({ title: `${source}の再処理`, rows: [2, 3], mode: "atomic" })
  })

  test("all-or-nothing: while the result of a whole-file retry is unknown, the original job shows no note about the rows", async ({ page }) => {
    await open(page)
    await page.locator('input[type="file"]').setInputFiles({ name: "pair.csv", mimeType: "text/csv", buffer: Buffer.from("会社名,担当\n株式会社みなと,ken.takahashi@example.com\n株式会社やまて,\n") })
    await page.getByTestId("import-next").click()
    await page.getByTestId("import-next").click()
    await expect(page.locator('[data-slot="import-validation-summary"] [data-state="valid"] dd')).toHaveText("2件")
    await page.getByTestId("import-mode-atomic").click()
    await page.getByTestId("import-next").click()
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance()
    const result = page.locator('[data-slot="import-result"]')
    await expect(result).toHaveAttribute("data-outcome", "failed")
    // 再処理の応答が届かない：サーバーは再処理のジョブを作り、元のジョブの行は再試行できない行になる（表示は元のジョブのまま）
    await page.evaluate(() => window.__fdReference!.control.failNext("imports.retry", "network-after"))
    await clickAccepted(result.getByRole("button", { name: /再処理/ }))
    await expect(page.getByTestId("import-start-unknown")).toContainText("再処理を始められたかを確認できていません")
    await expect.poll(() => page.evaluate(() => window.__fdReference!.control.data().jobs.at(-2)!.rows!.map((r) => r.retryable))).toEqual([false, false])
    // 元のジョブを取得し直した結果（再試行できる行 0 件）が、画面に反映されるのを待ってから確かめる
    await expect(page.locator("[data-job][data-retryable-rows]")).toHaveAttribute("data-retryable-rows", "0")
    await expect(page.getByTestId("import-start-unknown")).toBeVisible()
    await expect(page.getByTestId("import-atomic-note")).toHaveCount(0)
    await expect(page.getByTestId("import-retry-unavailable")).toHaveCount(0)
    await expect(page.getByTestId("import-retry-note")).toHaveCount(0)
    await page.getByTestId("import-check-start").click()
    await expect(page.getByText("失敗した行の再処理（1 回目）")).toBeVisible()
  })

  test("all-or-nothing: after a whole-file retry, the original job opened from a notification offers no retry and states only that this import registered no row", async ({ page }) => {
    await open(page)
    await page.locator('input[type="file"]').setInputFiles({ name: "pair.csv", mimeType: "text/csv", buffer: Buffer.from("会社名,担当\n株式会社みなと,ken.takahashi@example.com\n株式会社やまて,\n") })
    await page.getByTestId("import-next").click()
    await page.getByTestId("import-next").click()
    await expect(page.locator('[data-slot="import-validation-summary"] [data-state="valid"] dd')).toHaveText("2件")
    await page.getByTestId("import-mode-atomic").click()
    await page.getByTestId("import-next").click()
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance()
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "failed")
    const original = await page.evaluate(() => window.__fdReference!.control.data().jobs.at(-1)!.id)
    await clickAccepted(page.locator('[data-slot="import-result"]').getByRole("button", { name: /再処理/ }))
    await control(page).advance()
    await expect(page.locator('[data-slot="import-result"]')).toHaveAttribute("data-outcome", "success")
    // 通知から、元のジョブを開く（ページを読み込み直さない。WebKit の page.goto は、ハッシュだけの変更でも読み込み直す）
    await page.evaluate(() => {
      location.hash = "#/pages-import?route=workflow.import"
    })
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    await page.evaluate((jobId) => {
      location.hash = `#/pages-import?route=workflow.import&jobId=${jobId}`
    }, original)
    await expect(page.getByTestId("import-standalone")).toBeVisible()
    const result = page.locator('[data-slot="import-result"]')
    await expect(result).toHaveAttribute("data-outcome", "failed")
    await expect(page.locator(`[data-job="${original}"]`)).toHaveAttribute("data-retryable-rows", "0")
    // 行はすでに再処理した（API は再処理済みかを返さない）。再処理の操作を出さず、事実と異なる操作（ファイルを直す）を示さない
    await expect(result.getByRole("button", { name: /再処理/ })).toHaveCount(0)
    await expect(page.getByTestId("import-retry-some")).toHaveCount(0)
    await expect(page.getByTestId("import-atomic-note")).toHaveText("すべての行が正常な場合だけ取り込む方式のため、この取り込みでは、どの行も登録していません。失敗した行の原因を確かめてください。")
  })

  test("while the authorization is re-checked, the job result is hidden; it comes back when confirmed", async ({ page }) => {
    await open(page)
    await toConfirm(page)
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance(2)
    await expect(page.locator('[data-slot="import-result"]')).toBeVisible()
    await page.evaluate(() => {
      const ctl = window.__fdReference!.control
      ctl.hold("access.get")
      // ほかのメンバーのロールの変更でも、組織の認可の版は進む
      ctl.setRolePermissions("rol_hq_viewer", ["customers.view"])
    })
    await expect(page.locator('[data-slot="import-result"]')).toHaveCount(0)
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("access.get")
      await ctl.release({ kind: "access.get" })
    })
    await expect(page.locator('[data-slot="import-result"]')).toBeVisible()
  })

  test("a cancel request whose response was lost is not sent again until the job state changes", async ({ page }) => {
    await open(page)
    const c = control(page)
    await toConfirm(page)
    await clickAccepted(page.getByTestId("import-run"))
    await expect(page.getByTestId("import-job")).toContainText("待機中")
    await page.evaluate(() => window.__fdReference!.control.failNext("jobs.cancel", "network-before"))
    await page.getByRole("button", { name: "取り込みをキャンセル" }).click()
    await expect(page.getByTestId("import-cancel-error")).toContainText("もう一度は送りません")
    await expect(page.getByRole("button", { name: "取り込みをキャンセル" })).toHaveCount(0)
    expect(await c.requests("jobs.cancel")).toBe(1)
    // ジョブの状態が変わった（照会の代わり）：要求は届いていなかったため、もう一度キャンセルできる
    await c.advance()
    await expect(page.getByRole("button", { name: "取り込みをキャンセル" })).toBeVisible()
  })

  test("when the authorization re-check fails, the result says so and offers to check again; checking again shows the result", async ({ page }) => {
    await open(page)
    await toConfirm(page)
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance(2)
    await expect(page.locator('[data-slot="import-result"]')).toBeVisible()
    await page.evaluate(() => {
      const ctl = window.__fdReference!.control
      ctl.failNext("access.get", "unavailable")
      ctl.setRolePermissions("rol_hq_viewer", ["customers.view"])
    })
    await expect(page.getByTestId("import-access-stale")).toContainText("権限を確認できませんでした")
    await expect(page.locator('[data-slot="import-result"]')).toHaveCount(0)
    await page.getByTestId("import-access-stale").getByRole("button", { name: "権限を確かめ直す" }).click()
    await expect(page.locator('[data-slot="import-result"]')).toBeVisible()
    await expect(page.getByTestId("import-heading")).toBeFocused()
  })

  test("a retry whose result is unknown leaves no retry button that would do nothing", async ({ page }) => {
    await open(page)
    const c = control(page)
    await toConfirm(page)
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await c.advance(2)
    const result = page.locator('[data-slot="import-result"]')
    // 押す前は、表に「再処理」の列がある（再処理できる行を示す）
    await expect(page.getByTestId("import-failed").getByRole("columnheader", { name: "再処理" })).toHaveCount(1)
    await expect(page.getByTestId("import-failed").getByRole("cell", { name: "できる" })).toHaveCount(1)
    await page.evaluate(() => window.__fdReference!.control.failNext("imports.retry", "network-after"))
    await clickAccepted(result.getByRole("button", { name: "失敗した 1件だけを再処理" }))
    await expect(page.getByTestId("import-start-unknown")).toContainText("再処理を始められたかを確認できていません")
    await expect(result.getByRole("button", { name: /再処理/ })).toHaveCount(0)
    // 押したボタンはなくなる。フォーカスは「確認」へ移る（本文に落とさない）
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    // 再処理の結果が不明の間は、表に「再処理できる」と示さない（その行は、すでに再処理のジョブの対象であることがある）
    await expect(page.getByTestId("import-failed").getByRole("columnheader", { name: "再処理" })).toHaveCount(0)
    await page.getByTestId("import-check-start").click()
    await expect(page.getByText("失敗した行の再処理（1 回目）")).toBeVisible()
    expect(await c.requests("imports.retry")).toBe(1)
  })

  test("while the authorization is re-checked, keyboard focus stays on 確認; after the re-check, Enter on it checks the retry", async ({ page }) => {
    await open(page)
    const c = control(page)
    await toConfirm(page)
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await c.advance(2)
    const result = page.locator('[data-slot="import-result"]')
    await page.evaluate(() => window.__fdReference!.control.failNext("imports.retry", "network-after"))
    await clickAccepted(result.getByRole("button", { name: "失敗した 1件だけを再処理" }))
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    const fetched = { access: await c.requests("access.get"), imports: await c.requests("imports.get") }
    await page.evaluate(() => {
      const ctl = window.__fdReference!.control
      ctl.hold("access.get")
      // ほかのメンバーのロールの変更でも、組織の認可の版は進む（この利用者の権限は変わらない）
      ctl.setRolePermissions("rol_hq_viewer", ["customers.view"])
    })
    // 再確認の間：結果を示さない。結果が不明の Alert と「確認」は、同じ要素のまま残る。フォーカスは「確認」にある
    await expect(result).toHaveCount(0)
    await expect(page.getByTestId("import-failed")).toHaveCount(0)
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("access.get")
      await ctl.release({ kind: "access.get" })
    })
    // 再確認の後：認可の版が進むため、結果も取得し直す（取得している間も「確認」は残る）。その応答を受け取るまで待つ
    await expect
      .poll(() =>
        page.evaluate((n) => {
          const ctl = window.__fdReference!.control
          const access = ctl.requests("access.get")
          const imports = ctl.requests("imports.get")
          return { access: access.length > n.access, imports: imports.length > n.imports, pending: [...access, ...imports].filter((r) => !r.settled).length }
        }, fetched)
      )
      .toEqual({ access: true, imports: true, pending: 0 })
    await expect(result).toBeVisible()
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByText("失敗した行の再処理（1 回目）")).toBeVisible()
    await expect(page.getByTestId("import-heading")).toBeFocused()
    expect(await c.requests("imports.retry")).toBe(1)
  })

  // 参照の実装の再確認は、認可の版を進めるため、結果をいつも取得し直す（JobArea が読み込み中を示す）。結果が不明の Alert と「確認」は、
  // 再確認の間も、結果を取得し直す間も、同じ要素のまま残る。再び示した結果も、role="alert" の要素としては DOM に入らない（Issue #87）
  // （PR #85 の独立した検品の R1、R3。Chromium では、アクセシビリティツリーの同じノードのまま残ることも確かめる）
  test("while the authorization is re-checked and the result is fetched again, the unknown-start alert and 確認 stay the same elements, and no alert is inserted again", async ({ page, browserName }) => {
    await open(page)
    const c = control(page)
    await toConfirm(page)
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await c.advance(2)
    const result = page.locator('[data-slot="import-result"]')
    await page.evaluate(() => window.__fdReference!.control.failNext("imports.retry", "network-after"))
    await clickAccepted(result.getByRole("button", { name: "失敗した 1件だけを再処理" }))
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    const unknownAlert = page.getByRole("alert").filter({ hasText: "再処理を始められたかを確認できていません" })
    const ax = browserName === "chromium" ? [await alertAxNode(page)] : null
    await startAlertLog(page)
    const fetched = { access: await c.requests("access.get"), imports: await c.requests("imports.get") }
    await page.evaluate(() => {
      const ctl = window.__fdReference!.control
      ctl.hold("access.get")
      // 結果の取得し直しの応答も保留し、読み込み中の間の Alert を確かめる
      ctl.hold("imports.get")
      ctl.setRolePermissions("rol_hq_viewer", ["customers.view"])
    })
    // 再確認の間
    await expect(result).toHaveCount(0)
    await expect(unknownAlert).toBeVisible()
    if (ax) ax.push(await alertAxNode(page))
    // 再確認の応答を返す。認可の版が進んだため、結果を取得し直す（その応答は保留したまま）
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("access.get")
      await ctl.release({ kind: "access.get" })
    })
    await expect.poll(() => page.evaluate((n) => window.__fdReference!.control.requests("imports.get").length > n, fetched.imports)).toBe(true)
    await expect(page.getByText("取り込みの状態を取得しています")).toBeAttached()
    await expect(unknownAlert).toBeVisible()
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    if (ax) ax.push(await alertAxNode(page))
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("imports.get")
      await ctl.release({ kind: "imports.get" })
    })
    await expect
      .poll(() =>
        page.evaluate((n) => {
          const ctl = window.__fdReference!.control
          const access = ctl.requests("access.get")
          const imports = ctl.requests("imports.get")
          return { access: access.length > n.access, imports: imports.length > n.imports, pending: [...access, ...imports].filter((r) => !r.settled).length }
        }, fetched)
      )
      .toEqual({ access: true, imports: true, pending: 0 })
    await expect(result).toBeVisible()
    await expect(page.getByTestId("import-check-start")).toBeFocused()
    expect(await readAlertLog(page)).toEqual({ sameAlert: true, sameButton: true, inserted: [], focusout: 0 })
    if (ax) {
      ax.push(await alertAxNode(page))
      expect(ax[0].inTree).toBe(true)
      expect(ax).toEqual([ax[0], ax[0], ax[0], ax[0]])
    }
  })

  test("while the authorization is re-checked, keyboard focus on 失敗した 1件だけを再処理 falls to the page; after the re-check and the result is fetched again, it returns to the button and Enter retries", async ({ page }) => {
    await open(page)
    const c = control(page)
    await toConfirm(page)
    await page.evaluate(() => window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    await clickAccepted(page.getByTestId("import-run"))
    await c.advance(2)
    const result = page.locator('[data-slot="import-result"]')
    const retry = result.getByRole("button", { name: "失敗した 1件だけを再処理" })
    await retry.focus()
    const fetched = { access: await c.requests("access.get"), imports: await c.requests("imports.get") }
    await page.evaluate(() => {
      const ctl = window.__fdReference!.control
      ctl.hold("access.get")
      ctl.setRolePermissions("rol_hq_viewer", ["customers.view"])
    })
    // 再確認の間：結果を示さないため、再処理のボタンはなくなり、フォーカスは本文へ外れる
    await expect(result).toHaveCount(0)
    expect(await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(document.activeElement === document.body)))))).toBe(true)
    await page.evaluate(async () => {
      const ctl = window.__fdReference!.control
      ctl.unhold("access.get")
      await ctl.release({ kind: "access.get" })
    })
    // 再確認の後：認可の版が進むため、結果も取得し直す。その応答を受け取るまで待つ
    await expect
      .poll(() =>
        page.evaluate((n) => {
          const ctl = window.__fdReference!.control
          const access = ctl.requests("access.get")
          const imports = ctl.requests("imports.get")
          return { access: access.length > n.access, imports: imports.length > n.imports, pending: [...access, ...imports].filter((r) => !r.settled).length }
        }, fetched)
      )
      .toEqual({ access: true, imports: true, pending: 0 })
    await expect(result).toBeVisible()
    await expect(retry).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByText("失敗した行の再処理（1 回目）")).toBeVisible()
    await expect(page.getByTestId("import-heading")).toBeFocused()
    expect(await c.requests("imports.retry")).toBe(1)
  })

  test("when the re-check fails on the confirm step, the reason stays in the run button's description and only the check-again button sits outside it", async ({ page }) => {
    await open(page)
    await toConfirm(page)
    await page.evaluate(() => {
      const ctl = window.__fdReference!.control
      ctl.failNext("access.get", "unavailable")
      ctl.setRolePermissions("rol_hq_viewer", ["customers.view"])
    })
    await expect(page.getByTestId("import-notice")).toContainText("権限を確認できませんでした。確かめ直すと取り込めます")
    await expect(page.getByTestId("import-run")).toHaveAttribute("aria-disabled", "true")
    const retry = page.getByTestId("import-access-retry")
    await expect(retry).not.toContainText("権限を確認できませんでした")
    await retry.getByRole("button", { name: "権限を確かめ直す" }).click()
    await expect(page.getByTestId("import-run")).not.toHaveAttribute("aria-disabled", "true")
    await expect(page.getByTestId("import-heading")).toBeFocused()
  })
})

// ---------------------------------------------------------------- 結果の読み上げ（Issue #87）
// 規則：認可の再確認と結果の取得し直しの後、内容が同じ結果は、もう一度読み上げさせない。内容が違う結果は、1 回だけ読み上げさせる。
// スクリーンリーダーは使わない。role="alert" と role="status" の要素が文を持って DOM に入ったことと、既にあるその要素に文が加わったことを数え、
// 文の内容を比べる。どの検品も、読み上げの後に同じ結果の再確認を 1 回行う（修正前は、その再確認で結果の Alert が入り直して失敗する）。

/** role="alert" と role="status" の要素の、文を持った挿入と、文の追加の記録を始める。画面を開く前に addInitScript に渡すと、最初の描画から記録する */
const installLiveLog = () => {
  const live = "[role=alert], [role=status]"
  const log: NonNullable<Window["__importLiveLog"]> = []
  window.__importLiveLog = log
  new MutationObserver((records) => {
    const inserted = new Set<Element>()
    const changed = new Set<Element>()
    for (const record of records) {
      for (const node of record.addedNodes) if (node instanceof Element) for (const e of [node, ...node.querySelectorAll(live)]) if (e.matches(live)) inserted.add(e)
      const region = (record.target instanceof Element ? record.target : record.target.parentElement)?.closest(live)
      if (region && (record.type === "characterData" || record.addedNodes.length > 0)) changed.add(region)
    }
    for (const element of new Set([...inserted, ...changed]))
      if (element.isConnected && element.textContent) log.push({ how: inserted.has(element) ? "inserted" : "changed", role: element.getAttribute("role")!, text: element.textContent })
  }).observe(document, { childList: true, characterData: true, subtree: true })
}
const startLiveLog = (page: Page) => page.evaluate(installLiveLog)
/** 記録のうち、取り込みの結果の読み上げ。内容は、結果の種類の文から処理の対象の件数まで（句読点と空白を除く） */
const resultAnnouncements = (page: Page) =>
  page.evaluate(() =>
    window.__importLiveLog!.flatMap(({ role, text }) => {
      const content = /(取り込みが終わりました|一部の行を取り込めませんでした|取り込めませんでした|結果を確かめられていない行があります).*?処理の対象\d+件/.exec(text.replace(/[。、\s]/g, ""))?.[0]
      return content ? [{ role, content }] : []
    })
  )
/** 画面に示している結果の内容（resultAnnouncements と同じ形） */
const shownResult = async (page: Page) => {
  const result = page.locator('[data-slot="import-result"]')
  return `${await result.locator('[data-slot="alert-title"]').textContent()}${await result.locator("dl").textContent()}`.replace(/[。、\s]/g, "")
}
/** ほかのメンバーのロールの変更で、認可の再確認と結果の取得し直しを起こし、結果を再び示すまで待つ。whileHidden：結果を示していない間の操作 */
async function recheckAuthorization(page: Page, whileHidden?: () => Promise<unknown>) {
  const c = control(page)
  const fetched = { access: await c.requests("access.get"), imports: await c.requests("imports.get") }
  await page.evaluate(() => {
    const ctl = window.__fdReference!.control
    ctl.hold("access.get")
    ctl.setRolePermissions("rol_hq_viewer", ["customers.view"])
  })
  await expect(page.locator('[data-slot="import-result"]')).toHaveCount(0)
  // 認可を確かめていない間は、読み上げの領域にも結果を残さない
  await expect(page.getByTestId("import")).not.toContainText("処理の対象")
  await whileHidden?.()
  await page.evaluate(async () => {
    const ctl = window.__fdReference!.control
    ctl.unhold("access.get")
    await ctl.release({ kind: "access.get" })
  })
  await settled(page, fetched)
}
async function settled(page: Page, fetched: { access: number; imports: number }) {
  await expect
    .poll(() =>
      page.evaluate((n) => {
        const ctl = window.__fdReference!.control
        const access = ctl.requests("access.get")
        const imports = ctl.requests("imports.get")
        return { access: access.length > n.access, imports: imports.length > n.imports, pending: [...access, ...imports].filter((r) => !r.settled).length }
      }, fetched)
    )
    .toEqual({ access: true, imports: true, pending: 0 })
  await expect(page.locator('[data-slot="import-result"]')).toBeVisible()
  // 示した後の描画の更新まで待つ（読み上げないことを確かめるため）
  await focusedAfterFrames(page)
}

test.describe("import: the result is announced once per content", { tag: "@webkit" }, () => {
  test.use({ timezoneId: "Asia/Tokyo" })
  const result = (page: Page) => page.locator('[data-slot="import-result"]')
  async function run(page: Page, setup: () => void) {
    await open(page)
    await toConfirm(page)
    await page.evaluate(setup)
    await startLiveLog(page)
    await clickAccepted(page.getByTestId("import-run"))
    await control(page).advance(2)
    await expect(result(page)).toBeVisible()
  }

  for (const [outcome, role, setup] of [
    ["success", "status", () => undefined],
    ["partial", "alert", () => void window.__fdReference!.control.imports.rowOutcomes.set(3, "failed")],
    ["unknown", "alert", () => void window.__fdReference!.control.imports.rowOutcomes.set(4, "unknown")],
  ] as const) {
    test(`${outcome}: the first display is announced once (${role}); re-checks that show the same result announce nothing`, async ({ page }) => {
      await run(page, setup)
      await expect(result(page)).toHaveAttribute("data-outcome", outcome)
      const first = { role, content: await shownResult(page) }
      await expect.poll(() => resultAnnouncements(page)).toEqual([first])
      await recheckAuthorization(page)
      await recheckAuthorization(page)
      expect(await shownResult(page)).toBe(first.content)
      expect(await resultAnnouncements(page)).toEqual([first])
    })
  }

  test("a re-check that brings other counts and another outcome announces the new result once; the next re-check announces nothing", async ({ page }) => {
    // 最初の応答は、登録の件数だけを返す（結果が不明）。再確認の後の応答は、すべての件数を返す
    await run(page, () => void (window.__fdReference!.control.imports.responseMode = "incomplete"))
    await expect(result(page)).toHaveAttribute("data-outcome", "unknown")
    const first = { role: "alert", content: await shownResult(page) }
    await expect.poll(() => resultAnnouncements(page)).toEqual([first])
    await recheckAuthorization(page, () => page.evaluate(() => void (window.__fdReference!.control.imports.responseMode = "full")))
    await expect(result(page)).toHaveAttribute("data-outcome", "success")
    const second = { role: "status", content: await shownResult(page) }
    expect(second.content).not.toBe(first.content)
    expect(await resultAnnouncements(page)).toEqual([first, second])
    await recheckAuthorization(page)
    expect(await resultAnnouncements(page)).toEqual([first, second])
  })

  test("状態を確認 that changes the shown result announces the new result once; the next re-check announces nothing", async ({ page }) => {
    await run(page, () => void (window.__fdReference!.control.imports.responseMode = "incomplete"))
    const first = { role: "alert", content: await shownResult(page) }
    await expect.poll(() => resultAnnouncements(page)).toEqual([first])
    await page.evaluate(() => void (window.__fdReference!.control.imports.responseMode = "full"))
    await clickAccepted(result(page).getByRole("button", { name: "状態を確認" }))
    await expect(result(page)).toHaveAttribute("data-outcome", "success")
    const second = { role: "status", content: await shownResult(page) }
    await expect.poll(() => resultAnnouncements(page)).toEqual([first, second])
    await recheckAuthorization(page)
    expect(await resultAnnouncements(page)).toEqual([first, second])
  })

  test("retries of the failed row: each finished retry is announced once, also when its content equals the previous retry; the next re-check announces nothing", async ({ page }) => {
    await run(page, () => void window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    const expected = [{ role: "alert", content: await shownResult(page) }]
    await expect.poll(() => resultAnnouncements(page)).toEqual(expected)
    // 1 回目と 2 回目の再処理は、同じ行がもう一度失敗する（別のジョブの、同じ内容の結果）。3 回目は成功する
    for (const attempt of [1, 2, 3]) {
      if (attempt < 3) await page.evaluate(() => void window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
      await clickAccepted(result(page).getByRole("button", { name: "失敗した 1件だけを再処理" }))
      await expect(page.getByText(`失敗した行の再処理（${attempt} 回目）`)).toBeVisible()
      await expect(result(page)).toHaveCount(0)
      await control(page).advance(2)
      await expect(result(page)).toHaveAttribute("data-outcome", attempt < 3 ? "failed" : "success")
      expected.push({ role: attempt < 3 ? "alert" : "status", content: await shownResult(page) })
      await expect.poll(() => resultAnnouncements(page)).toEqual(expected)
    }
    expect(expected[2]).toEqual(expected[1])
    await recheckAuthorization(page)
    expect(await resultAnnouncements(page)).toEqual(expected)
  })

  test("the user's own role loses the import permission and gets it back: the result is removed, and showing the same result again announces nothing", async ({ page }) => {
    await run(page, () => void window.__fdReference!.control.imports.rowOutcomes.set(3, "failed"))
    const first = { role: "alert", content: await shownResult(page) }
    await expect.poll(() => resultAnnouncements(page)).toEqual([first])
    const setRole = (role: string) =>
      page.evaluate((roleId) => {
        const ctl = window.__fdReference!.control
        ctl.setMemberRole(ctl.data().roles.find((r) => r.id === roleId)!.workspaceId, "usr_sato", roleId)
      }, role)
    await setRole("rol_hq_viewer")
    await expect(page.getByTestId("import-forbidden")).toBeVisible()
    await expect(result(page)).toHaveCount(0)
    await expect(page.getByTestId("import")).not.toContainText("処理の対象")
    const fetched = { access: await control(page).requests("access.get"), imports: await control(page).requests("imports.get") }
    await setRole("rol_hq_owner")
    await settled(page, fetched)
    expect(await shownResult(page)).toBe(first.content)
    expect(await resultAnnouncements(page)).toEqual([first])
  })
})

// 画面の境界（pages-import-recheck-client.tsx）で確かめる。参照の実装は、結果を取得し直すため、この経路にならない
test.describe("import: announcements at the page boundary", { tag: "@webkit" }, () => {
  /** 最初の描画から記録して、示した状態で画面を開く */
  async function openLogged(page: Page, initial: NonNullable<Window["__importRecheckInitial"]>) {
    await page.addInitScript((value) => void (window.__importRecheckInitial = value), initial)
    await page.addInitScript(installLiveLog)
    await openRecheck(page)
  }

  for (const [job, role] of [["succeeded", "status"], ["ready", "alert"]] as const) {
    test(`the page is mounted with a finished job (${job}): the ${role} region is in the DOM before its text, and the result is announced once`, async ({ page }) => {
      await openLogged(page, job)
      await expect(recheckResult(page)).toBeVisible()
      const content = await shownResult(page)
      await expect.poll(() => resultAnnouncements(page)).toEqual([{ role, content }])
      // changed：既に DOM にある領域に、文が加わった。inserted：領域と文が、同時に DOM に入った
      expect(await page.evaluate(() => window.__importLiveLog!.map((x) => x.how))).toEqual(["changed"])
      await set(page, "refreshing")
      await expect(recheckResult(page)).toHaveCount(0)
      await set(page, "granted")
      await expect(recheckResult(page)).toBeVisible()
      await focusedAfterFrames(page)
      expect(await resultAnnouncements(page)).toEqual([{ role, content }])
    })
  }

  test("the language changes while the announced text is in the region: no text of the previous language stays, and nothing is announced again", async ({ page }) => {
    await openLogged(page, "ready")
    const regions = page.locator('[data-slot="import-result-status"], [data-slot="import-result-alert"]')
    await expect(regions.filter({ hasText: "取り込めませんでした" })).toHaveCount(1)
    const announced = await page.evaluate(() => window.__importLiveLog!.length)
    for (const [locale, title] of [["en", "Import failed"], ["ja", "取り込めませんでした"]] as const) {
      await page.evaluate((value) => window.__importRecheck!.locale(value), locale)
      await expect(recheckResult(page)).toContainText(title)
      await focusedAfterFrames(page)
      await expect(regions).toHaveText(["", ""])
      expect(await page.evaluate(() => window.__importLiveLog!.length)).toBe(announced)
    }
  })

  // 結果の手順の短い文：結果と同じ規則。verified だけが切り替わる（ジョブを取得し直さない）と、文を DOM に入れ直す
  const statusCheck = (page: Page) => clickAccepted(recheckResult(page).getByRole("button", { name: "状態を確認" }))
  const notices = [
    { name: "a failed status check", job: "unknown", testid: "import-status-error", role: "alert", show: (page: Page) => page.evaluate(() => void (window.__importRecheck!.answers.status = "fails")).then(() => statusCheck(page)), repeat: statusCheck },
    { name: "a finished status check", job: "unknown", testid: "import-status-result", role: "status", show: (page: Page) => page.evaluate(() => void (window.__importRecheck!.answers.status = "unknown-row")).then(() => statusCheck(page)), repeat: statusCheck },
    {
      name: "a failed cancel",
      job: "running",
      testid: "import-cancel-error",
      role: "alert",
      show: async (page: Page) => {
        await page.evaluate(() => void (window.__importRecheck!.answers.cancel = "rejected"))
        await page.getByRole("button", { name: "取り込みをキャンセル", exact: true }).click()
      },
      repeat: (page: Page) => page.getByRole("button", { name: "取り込みをキャンセル", exact: true }).click(),
    },
    {
      name: "a remaining restriction",
      job: "ready",
      testid: "import-result-restriction",
      role: "status",
      show: (page: Page) => set(page, "restricted"),
      // 制限がなくなり、同じ制限がもう一度付く
      repeat: async (page: Page) => {
        await set(page, "granted")
        await expect(page.getByTestId("import-result-restriction")).toHaveCount(0)
        await set(page, "restricted")
      },
    },
  ] as const
  for (const { name, job, testid, role, show, repeat } of notices) {
    test(`${name}: the message is announced once; when only verified toggles or the language changes it is not announced again; the same message of a new event is`, async ({ page }) => {
      await openLogged(page, job)
      const notice = page.getByTestId(testid)
      // 結果の読み上げ（領域を置いた後に書く）が終わってから始める。処理中のジョブには、結果がない
      const results = job === "running" ? 0 : 1
      await expect.poll(async () => (await resultAnnouncements(page)).length).toBe(results)
      const verifiedAgain = name === "a remaining restriction" ? "restricted" : "granted"
      await show(page)
      await expect(notice).toBeVisible()
      const text = (await notice.textContent())!
      // 文の内容（表示言語によらず、この文の要素だけ）の読み上げの回数
      const count = () => page.evaluate((value) => window.__importLiveLog!.filter((x) => x.text === value).map((x) => x.role), text)
      expect(await count()).toEqual([role])
      for (let i = 0; i < 2; i++) {
        await set(page, "refreshing")
        await expect(notice).toHaveCount(0)
        await set(page, verifiedAgain)
        await expect(notice).toHaveText(text)
      }
      expect(await count()).toEqual([role])
      const before = await page.evaluate(() => window.__importLiveLog!.length)
      for (const locale of ["en", "ja"] as const) {
        await page.evaluate((value) => window.__importRecheck!.locale(value), locale)
        await expect(page.getByTestId("import-heading")).toHaveText(locale === "en" ? "Results" : "処理の結果")
        await expect(notice).toBeVisible()
      }
      await focusedAfterFrames(page)
      expect(await page.evaluate((n) => window.__importLiveLog!.slice(n), before)).toEqual([])
      await repeat(page)
      await expect.poll(count).toEqual([role, role])
      await expect(notice).toHaveText(text)
      expect(await resultAnnouncements(page)).toHaveLength(results)
    })
  }

  test("a remaining restriction whose text changes is announced once, also when it changes during the re-check", async ({ page }) => {
    await openLogged(page, "ready")
    const announced = () => page.evaluate(() => window.__importLiveLog!.filter((x) => x.text.includes("制限")).map((x) => x.text))
    const restriction = (text: string) => page.evaluate((value) => window.__importRecheck!.restriction(value), text)
    await restriction("制限 A")
    await expect.poll(announced).toEqual(["制限 A"])
    await restriction("制限 B")
    await expect.poll(announced).toEqual(["制限 A", "制限 B"])
    await set(page, "refreshing")
    await expect(page.getByTestId("import-result-restriction")).toHaveCount(0)
    await restriction("制限 C")
    await expect.poll(announced).toEqual(["制限 A", "制限 B", "制限 C"])
    await set(page, "refreshing")
    await expect(page.getByTestId("import-result-restriction")).toHaveCount(0)
    await restriction("制限 C")
    await expect(page.getByTestId("import-result-restriction")).toHaveText("制限 C")
    expect(await announced()).toEqual(["制限 A", "制限 B", "制限 C"])
  })

  test("a remaining restriction whose text changes while it is shown keeps its live region, and only the text changes; without a role (after a re-check) the new text gets a new live region", async ({ page }) => {
    await openLogged(page, "ready")
    const announced = () => page.evaluate(() => window.__importLiveLog!.filter((x) => x.text.includes("制限")).map((x) => `${x.how} ${x.role} ${x.text}`))
    const restriction = (text: string) => page.evaluate((value) => window.__importRecheck!.restriction(value), text)
    const notice = page.getByTestId("import-result-restriction")
    await restriction("制限 A")
    await expect(notice).toHaveAttribute("role", "status")
    const element = await notice.elementHandle()
    await restriction("制限 B")
    await expect(notice).toHaveText("制限 B")
    expect(await notice.evaluate((node, before) => node === before, element)).toBe(true)
    await restriction("制限 A")
    await expect.poll(announced).toEqual(["inserted status 制限 A", "changed status 制限 B", "changed status 制限 A"])
    // 同じ文を示し直した要素には role がない。別の文に変わったら、role の付いた要素を入れる
    await set(page, "refreshing")
    await expect(notice).toHaveCount(0)
    await restriction("制限 A")
    await expect(notice).toHaveText("制限 A")
    await expect(notice).not.toHaveAttribute("role")
    await restriction("制限 C")
    await expect(notice).toHaveAttribute("role", "status")
    await expect.poll(announced).toEqual(["inserted status 制限 A", "changed status 制限 B", "changed status 制限 A", "inserted status 制限 C"])
  })
})

// ---------------------------------------------------------------- 選んだファイルの読み込みと中断
// 製品の不具合の回帰の検品：取り込みの画面の最初の passive effect より前にファイルを選ぶと、開発の build の StrictMode の
// effect の再実行（cleanup → setup）の cleanup が読み込みを中断し、読み込みが終わっても「読み込んでいます」のまま残った
// （CI の :660 [webkit] ほかの失敗。調査では、Linux の WebKit で 1,415 回中 13 回）。
// 下の検品は、その順序をテストから作る。時間や繰り返しには頼らない。

declare global {
  interface Window {
    __importEarlyChoice?: { dispatched: boolean; fileShownAtFirstPassiveFlush: boolean | null }
    __importHeldReads?: { name: string; signal: AbortSignal | null; release: () => void }[]
  }
}

const PAIR_CSV = "会社名,担当\n株式会社みなと,ken.takahashi@example.com\n株式会社やまて,\n"

/**
 * 名前が name のファイルの読み込み（Blob.prototype.text）を、release() を呼ぶまで止める。止めた読み込みに Page が渡した
 * AbortSignal を記録する（Page は AbortController を作った直後に readFile を呼び、プレビューの readFile はすぐに file.text() を呼ぶ）。
 */
async function holdReads(page: Page, name: string) {
  await page.addInitScript((held) => {
    let last: AbortController | null = null
    const NativeAbortController = window.AbortController
    window.AbortController = class extends NativeAbortController {
      constructor() {
        super()
        last = this
      }
    }
    const reads: NonNullable<Window["__importHeldReads"]> = []
    window.__importHeldReads = reads
    const text = Blob.prototype.text
    Blob.prototype.text = function (this: Blob) {
      if (!(this instanceof File) || this.name !== held) return text.call(this)
      return new Promise<string>((resolve) => {
        reads.push({ name: this.name, signal: last?.signal ?? null, release: () => resolve(text.call(this)) })
      })
    }
  }, name)
}

const heldRead = (page: Page, index = 0) => ({
  count: () => page.evaluate(() => window.__importHeldReads!.length),
  aborted: () => page.evaluate((i) => window.__importHeldReads![i].signal?.aborted ?? null, index),
  release: () => page.evaluate((i) => window.__importHeldReads![i].release(), index),
})

test.describe("import: reading the chosen file", { tag: "@webkit" }, () => {
  test("a file chosen before the page's first passive effects run is still read when StrictMode re-runs the effects", async ({ page }) => {
    // React DOM の開発の build は、commit のたびに __REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot を呼ぶ。react-dom 19.3.1 では、
    // DOM の変更と layout effect の後、その commit の passive effect の前に呼ぶ（flushSpawnedWork）。取り込みの画面のファイルの
    // input が最初に現れた commit のこの時点で、ファイルを選ぶ（Playwright の setInputFiles と同じく、files を設定して input と
    // change を送る）。React は、選択の同期の更新を描画する前に、保留中の passive effect（StrictMode の再実行を含む）を実行する。
    // onPostCommitFiberRoot は passive effect の実行の後に呼ばれる。その最初の呼び出しの時点でファイルの項目がまだ描画されて
    // いないことで、「選択 → 最初の passive effect → 読み込み中の描画」の順序になったことを確かめる。
    // Vite の React Refresh は、既にある hook を包み、元の onCommitFiberRoot を呼び続ける。
    await page.addInitScript((csv) => {
      const record: NonNullable<Window["__importEarlyChoice"]> = { dispatched: false, fileShownAtFirstPassiveFlush: null }
      window.__importEarlyChoice = record
      const hook = {
        renderers: new Map(),
        supportsFiber: true,
        inject: () => 1,
        onScheduleFiberRoot: () => {},
        onCommitFiberUnmount: () => {},
        onCommitFiberRoot: () => {
          if (record.dispatched) return
          const input = document.querySelector<HTMLInputElement>('[data-testid="import"] input[type="file"]')
          if (!input) return
          const transfer = new DataTransfer()
          transfer.items.add(new File([csv], "pair.csv", { type: "text/csv" }))
          input.files = transfer.files
          record.dispatched = true
          input.dispatchEvent(new Event("input", { bubbles: true }))
          input.dispatchEvent(new Event("change", { bubbles: true }))
        },
        onPostCommitFiberRoot: () => {
          if (record.dispatched && record.fileShownAtFirstPassiveFlush === null) record.fileShownAtFirstPassiveFlush = document.querySelector('[data-testid="import-file"]') !== null
        },
      }
      Object.assign(window, { __REACT_DEVTOOLS_GLOBAL_HOOK__: hook })
    }, PAIR_CSV)
    await open(page)
    await expect.poll(() => page.evaluate(() => window.__importEarlyChoice)).toEqual({ dispatched: true, fileShownAtFirstPassiveFlush: false })
    await expect(page.getByTestId("import-file")).toContainText("2行を読み込みました")
    await expect(page.getByTestId("import-next")).not.toHaveAttribute("aria-disabled", "true")
    await page.getByTestId("import-next").click()
    await expect(page.getByTestId("import-heading")).toHaveText("項目の対応付け")
  })

  test("choosing the sample while a file is being read aborts that read and reads the sample", async ({ page }) => {
    await holdReads(page, "hold.csv")
    await open(page)
    await page.locator('input[type="file"]').setInputFiles({ name: "hold.csv", mimeType: "text/csv", buffer: Buffer.from(PAIR_CSV) })
    await expect(page.getByTestId("import-file")).toContainText("読み込んでいます")
    const read = heldRead(page)
    await expect.poll(read.count).toBe(1)
    expect(await read.aborted()).toBe(false)
    // 読み込み中も、見本のファイルは選べる（ほかのファイルを選ぶ操作）。前の読み込みは中断する
    await page.getByTestId("import-sample").click()
    expect(await read.aborted()).toBe(true)
    await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
    // 中断した読み込みが後から終わっても、見本のファイルの結果のまま次へ進める
    await read.release()
    await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
    await page.getByTestId("import-next").click()
    await expect(page.getByTestId("import-heading")).toHaveText("項目の対応付け")
    await expect(page.getByTestId("import-notice")).toContainText("見出しから登録先を決められない列が 2 つあります")
    expect(await read.count()).toBe(1)
  })

  test("leaving the page while a file is being read aborts the read", async ({ page }) => {
    await holdReads(page, "hold.csv")
    await open(page)
    // 伊藤 大輔は、本社営業部と九州支店の両方で取り込める（組織の切り替えで、枠が画面を作り直す：取り込みの画面はアンマウントされる）
    await openVerification(page)
    await page.getByTestId("reference-verify-user").selectOption("usr_ito")
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    await page.locator('input[type="file"]').setInputFiles({ name: "hold.csv", mimeType: "text/csv", buffer: Buffer.from(PAIR_CSV) })
    await expect(page.getByTestId("import-file")).toContainText("読み込んでいます")
    const read = heldRead(page)
    await expect.poll(read.count).toBe(1)
    expect(await read.aborted()).toBe(false)
    await page.getByTestId("reference-verify-workspace").selectOption("ws_kyushu")
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    await expect(page.getByTestId("import-file")).toHaveCount(0)
    // アンマウントで読み込みを中断した。中断した読み込みの結果は、state を変えない（Page は中断を確かめてから state を変える）
    expect(await read.aborted()).toBe(true)
    await read.release()
    await expect(page.getByTestId("import-file")).toHaveCount(0)
    expect(await read.count()).toBe(1)
  })

  test("a finished read is not aborted when it finishes; it is aborted when another file replaces it", async ({ page }) => {
    await holdReads(page, "hold.csv")
    await open(page)
    await page.locator('input[type="file"]').setInputFiles({ name: "hold.csv", mimeType: "text/csv", buffer: Buffer.from(PAIR_CSV) })
    const read = heldRead(page)
    await expect.poll(read.count).toBe(1)
    await read.release()
    await expect(page.getByTestId("import-file")).toContainText("2行を読み込みました")
    // 読み込みが終わっただけでは、signal を中断しない（製品は、中断を「ファイルが不要になった」合図として扱える）。
    // 完了を描画した commit の passive effect は、別の task で実行されることがある。クリック（同期の更新）の描画の前に、
    // React は保留中の passive effect を実行するため、次の手順へ進んだ後に確かめる
    await page.getByTestId("import-next").click()
    await expect(page.getByTestId("import-heading")).toHaveText("項目の対応付け")
    expect(await read.aborted()).toBe(false)
    await goToStep(page, "ファイルの選択")
    await expect(page.getByTestId("import-heading")).toHaveText("ファイルの選択")
    await expect(page.getByTestId("import-file")).toContainText("2行を読み込みました")
    await page.getByTestId("import-sample").click()
    await expect(page.getByTestId("import-file")).toContainText("9行を読み込みました")
    expect(await read.aborted()).toBe(true)
    expect(await read.count()).toBe(1)
  })
})
