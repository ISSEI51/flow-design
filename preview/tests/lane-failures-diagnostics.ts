import { writeFile } from "node:fs/promises"

import type { Page, TestInfo, TestType } from "@playwright/test"

// 診断用の記録（branch diag/lane-failures-repro-09aac78 だけで使う。main には入れない）。
// - 環境変数 FLOW_DIAG_LANE_FAILURES=1 のときだけ hook を登録する。未設定のときは何も登録しない。
// - 対象の title の test でだけ、ページ側の記録（page.addInitScript）を入れ、testInfo.attach で残す。
// - 既存の assert、timeout、retry、skip、操作は変えない。hook の中では expect を使わず、例外を投げない。
// 対象：
// - system-account-app.spec.ts の workspace A -> B -> A（:314 の poll が失敗したときだけ添付する）
// - data-display.spec.ts の bulk delete（成否にかかわらず添付する）

const ENABLED = process.env.FLOW_DIAG_LANE_FAILURES === "1"

export const ACCOUNT_WORKSPACE_TITLE = "workspace A -> B -> A: no notification from another workspace is ever shown"
export const ACCOUNT_WORKSPACE_POLL_LINE = 314
export const BULK_DELETE_TITLE = "bulk delete asks for confirmation; async; focus moves to the row now in that place"

/** hook の中の page.evaluate が戻らない場合に備えた上限（ms）。記録の取得だけに使い、test の判定には使わない */
const READ_LIMIT_MS = 5000

async function readWithin<T>(work: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no response within ${READ_LIMIT_MS} ms`)), READ_LIMIT_MS)
  })
  try {
    return { ok: true, value: await Promise.race([work, limit]) }
  } catch (error) {
    return { ok: false, error: String(error instanceof Error ? error.message : error).slice(0, 500) }
  } finally {
    clearTimeout(timer)
  }
}

/** 失敗の stack のうち、指定した spec の最初のフレームの行番号 */
export function firstSpecLine(stack: string | undefined, specFile: string): number | null {
  if (!stack) return null
  const escaped = specFile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const match = new RegExp(`${escaped}:(\\d+):\\d+`).exec(stack)
  return match ? Number(match[1]) : null
}

/** 記録を test の出力先のファイルに書き、path で添付する（report.json に本文を埋め込まず、成果物の中で直接読めるようにする） */
async function attachJson(info: TestInfo, name: string, body: unknown) {
  const file = info.outputPath(name)
  await writeFile(file, JSON.stringify(body, null, 2) + "\n")
  await info.attach(name, { path: file, contentType: "application/json" })
}

async function clockSample(page: Page) {
  const testBefore = Date.now()
  const page_ = await readWithin(page.evaluate(() => performance.timeOrigin + performance.now()))
  const testAfter = Date.now()
  return { testBefore, pageEpochMs: page_.ok ? page_.value : null, testAfter, error: page_.ok ? null : page_.error }
}

// ---------------------------------------------------------------- workspace A -> B -> A
// ページ側で次を記録する（時刻は performance.timeOrigin + performance.now() の epoch ms）。
// - hashchange の時刻と hash
// - __fdSaNotificationsServer.requests に追加された list 要求（workspaceId）と、その直後の heldRequests()（seq、kind、workspaceId）
// - __fdSaPermissionServer.api.fetchAccess の呼び出しと結果（scope、応答の permissions を並べた値 = その応答による permissionKey）
// - React の commit ごとの NotificationHeaderCenter の props（workspaceId、scopeVersion）。account-signed-in.tsx:396 で
//   scopeVersion={permissionKey} を渡しているため、scopeVersion の変化が permissionKey の変化である。
//   commit の通知は __REACT_DEVTOOLS_GLOBAL_HOOK__ の onCommitFiberRoot で受け取る（React Refresh が既定で作る hook と同じ形）。
function installAccountWorkspaceRecorder() {
  const now = () => performance.timeOrigin + performance.now()
  type Held = { seq: number; kind: string; workspaceId?: string }
  const log = {
    installedAt: now(),
    hashchanges: [] as { t: number; hash: string }[],
    listRequests: [] as { t: number; index: number; userId?: string; workspaceId?: string; heldAfter: Held[] | null }[],
    access: [] as { t: number; scope: string; settledAt: number | null; outcome: string | null; permissionKeyOfResponse: string | null; revision: unknown; requestId: unknown; error?: unknown }[],
    scopeVersions: [] as { t: number; componentName: string | null; workspaceId: unknown; scopeVersion: unknown; mounted: boolean }[],
    commitObservation: { status: "not-installed" as string, commits: 0, walkMsTotal: 0, walkMsMax: 0, fibersVisitedMax: 0 },
    hookErrors: [] as string[],
  }
  const fail = (where: string, error: unknown) => {
    if (log.hookErrors.length < 50) log.hookErrors.push(`${where}: ${String(error instanceof Error ? error.message : error).slice(0, 200)}`)
  }
  Object.defineProperty(window, "__fdDiagAccountWorkspace", { value: log, configurable: true })

  window.addEventListener("hashchange", () => log.hashchanges.push({ t: now(), hash: location.hash }), true)

  type NtfServer = { requests: unknown; heldRequests: () => Held[] }
  const wrapNotifications = (server: NtfServer) => {
    const patch = (list: unknown) => {
      if (!Array.isArray(list) || Object.prototype.hasOwnProperty.call(list, "__fdDiagPatched")) return
      Object.defineProperty(list, "__fdDiagPatched", { value: true })
      Object.defineProperty(list, "push", {
        configurable: true,
        writable: true,
        value: function (this: unknown[], ...items: unknown[]) {
          const start = this.length
          const result = Array.prototype.push.apply(this, items)
          items.forEach((item, offset) => {
            const request = item as { kind?: string; userId?: string; workspaceId?: string } | null
            if (!request || request.kind !== "list") return
            const entry = { t: now(), index: start + offset, userId: request.userId, workspaceId: request.workspaceId, heldAfter: null as Held[] | null }
            log.listRequests.push(entry)
            // list の同期的な処理（保留の登録）が終わった後の状態を読む
            queueMicrotask(() => {
              try {
                entry.heldAfter = server.heldRequests().map(({ seq, kind, workspaceId }) => ({ seq, kind, workspaceId }))
              } catch (error) {
                fail("heldRequests", error)
              }
            })
          })
          return result
        },
      })
    }
    let requests = server.requests
    patch(requests)
    // reset() は Object.assign で requests を置き換えるため、置き換えた配列にも同じ記録を付ける
    Object.defineProperty(server, "requests", {
      configurable: true,
      enumerable: true,
      get: () => requests,
      set: (value: unknown) => {
        requests = value
        patch(value)
      },
    })
  }

  type PermServer = { api: { fetchAccess: (scope: string, options?: unknown) => Promise<{ permissions?: string[]; revision?: unknown; requestId?: unknown }> } }
  const wrapPermission = (server: PermServer) => {
    const api = server.api
    const original = api.fetchAccess
    api.fetchAccess = function (this: unknown, scope: string, options?: unknown) {
      const entry: (typeof log.access)[number] = { t: now(), scope, settledAt: null, outcome: null, permissionKeyOfResponse: null, revision: null, requestId: null }
      log.access.push(entry)
      const promise = original.call(this, scope, options)
      // 呼び出し側には元の Promise をそのまま返す（応答の処理の順序を変えない）
      promise.then(
        (response) => {
          entry.settledAt = now()
          entry.outcome = "fulfilled"
          entry.permissionKeyOfResponse = [...(response?.permissions ?? [])].sort().join(",")
          entry.revision = response?.revision ?? null
          entry.requestId = response?.requestId ?? null
        },
        (error: { name?: string; code?: string; message?: string } | undefined) => {
          entry.settledAt = now()
          entry.outcome = "rejected"
          entry.error = { name: error?.name ?? null, code: error?.code ?? null, message: String(error?.message ?? error).slice(0, 200) }
        },
      )
      return promise
    }
  }

  const trap = (name: string, onSet: (value: never) => void) => {
    let value: unknown
    Object.defineProperty(window, name, {
      configurable: true,
      enumerable: true,
      get: () => value,
      set: (next: unknown) => {
        value = next
        try {
          onSet(next as never)
        } catch (error) {
          fail(`wrap ${name}`, error)
        }
      },
    })
  }
  trap("__fdSaNotificationsServer", wrapNotifications)
  trap("__fdSaPermissionServer", wrapPermission)

  type Fiber = { child: Fiber | null; sibling: Fiber | null; memoizedProps: unknown; type: unknown }
  let last: string | null = null
  const observe = (root: { current?: Fiber }) => {
    const started = performance.now()
    try {
      const stack: Fiber[] = root.current ? [root.current] : []
      let visited = 0
      let found: Fiber | null = null
      while (stack.length > 0 && visited < 50000) {
        const fiber = stack.pop()!
        visited++
        const props = fiber.memoizedProps
        if (props && typeof props === "object" && !Array.isArray(props) &&
            Object.prototype.hasOwnProperty.call(props, "scopeVersion") && Object.prototype.hasOwnProperty.call(props, "feed")) {
          found = fiber
          break
        }
        if (fiber.sibling) stack.push(fiber.sibling)
        if (fiber.child) stack.push(fiber.child)
      }
      const props = found?.memoizedProps as { workspaceId?: unknown; scopeVersion?: unknown } | undefined
      const componentName = found && typeof found.type === "function" ? (found.type as { name?: string }).name ?? null : null
      const value = found ? { componentName, workspaceId: props?.workspaceId ?? null, scopeVersion: props?.scopeVersion ?? null, mounted: true }
        : { componentName: null, workspaceId: null, scopeVersion: null, mounted: false }
      const key = JSON.stringify(value)
      if (key !== last) {
        last = key
        log.scopeVersions.push({ t: now(), ...value })
      }
      log.commitObservation.fibersVisitedMax = Math.max(log.commitObservation.fibersVisitedMax, visited)
    } catch (error) {
      fail("onCommitFiberRoot", error)
    } finally {
      const spent = performance.now() - started
      log.commitObservation.commits++
      log.commitObservation.walkMsTotal += spent
      log.commitObservation.walkMsMax = Math.max(log.commitObservation.walkMsMax, spent)
    }
  }
  const globalObject = window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: unknown }
  if (globalObject.__REACT_DEVTOOLS_GLOBAL_HOOK__ === undefined) {
    let nextID = 0
    // React Refresh（@vitejs/plugin-react）が hook を作るときと同じ形。React Refresh はこの hook を包んで使う
    globalObject.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      renderers: new Map(),
      supportsFiber: true,
      inject: () => nextID++,
      onScheduleFiberRoot: () => {},
      onCommitFiberRoot: (_id: unknown, root: { current?: Fiber }) => observe(root),
      onCommitFiberUnmount: () => {},
    }
    log.commitObservation.status = "installed"
  } else {
    log.commitObservation.status = "existing-hook-not-replaced"
  }
}

export function recordAccountWorkspaceHolds(test: TestType<any, any>) {
  if (!ENABLED) return
  test.beforeEach(async ({ page }: { page: Page }, info: TestInfo) => {
    if (info.title !== ACCOUNT_WORKSPACE_TITLE) return
    await page.addInitScript(installAccountWorkspaceRecorder)
  })
  test.afterEach(async ({ page }: { page: Page }, info: TestInfo) => {
    if (info.title !== ACCOUNT_WORKSPACE_TITLE) return
    const lines = info.errors.map((error) => firstSpecLine(error.stack, "system-account-app.spec.ts"))
    if (info.status === info.expectedStatus || !lines.includes(ACCOUNT_WORKSPACE_POLL_LINE)) return
    const clock = await clockSample(page)
    const state = await readWithin(page.evaluate(() => {
      const w = window as unknown as Record<string, any>
      const ntf = w.__fdSaNotificationsServer
      const perm = w.__fdSaPermissionServer
      return {
        heldRequests: ntf ? ntf.heldRequests().map((h: { seq: number; kind: string; ids?: string[]; workspaceId?: string }) => ({ seq: h.seq, kind: h.kind, workspaceId: h.workspaceId ?? null, ids: h.ids ?? null })) : null,
        heldCountList: ntf ? ntf.heldCount("list") : null,
        hold: ntf ? { ...ntf.hold } : null,
        ignoreAbort: ntf ? ntf.ignoreAbort : null,
        notificationRequests: ntf ? ntf.requests.map((r: { kind: string; userId?: string; workspaceId?: string }) => ({ kind: r.kind, userId: r.userId ?? null, workspaceId: r.workspaceId ?? null })) : null,
        permissionLog: perm ? perm.log.map((r: { kind: string; scope: string; detail?: string }) => ({ kind: r.kind, scope: r.scope, detail: r.detail ?? null })) : null,
        permissionHeld: perm ? perm.held.map((h: { kind: string; scope: string; logIndex: number; aborted: boolean }) => ({ kind: h.kind, scope: h.scope, logIndex: h.logIndex, aborted: h.aborted })) : null,
        hash: location.hash,
        workspaceLabel: document.querySelector("[data-testid=acct-workspace]")?.textContent ?? null,
        recorder: w.__fdDiagAccountWorkspace ?? null,
      }
    }))
    const body = {
      schemaVersion: 1,
      purpose: "system-account-app.spec.ts:314 poll failure: held list requests and permissionKey (scopeVersion) changes",
      test: info.titlePath.join(" › "),
      project: info.project.name,
      repeatEachIndex: info.repeatEachIndex,
      workerIndex: info.workerIndex,
      parallelIndex: info.parallelIndex,
      status: info.status,
      errorLines: lines,
      errorFirstLines: info.errors.map((error) => (error.message ?? error.value ?? "").split("\n")[0]),
      clock,
      state,
    }
    await attachJson(info, "lane-failures-account-workspace.json", body)
  })
}

// ---------------------------------------------------------------- bulk delete
// ページ側で次を記録する（時刻は performance.timeOrigin + performance.now() の epoch ms）。
// - pointerdown、pointerup、click の受け付け（capture。対象のボタンの名前と aria-busy、disabled）
// - Alert Dialog の中のボタンと「削除」を含むボタンの aria-busy、disabled、data-disabled、aria-disabled の変化
// - role=alertdialog の要素の data-open、data-closed、data-starting-style、data-ending-style の変化と、要素の有無の変化
// - 模擬のサーバーの削除の開始（deleteCustomers が failNextDelete を読んだ時刻）と完了（deleted.add の時刻）
function installBulkDeleteRecorder() {
  const now = () => performance.timeOrigin + performance.now()
  const log = { installedAt: now(), events: [] as Record<string, unknown>[], hookErrors: [] as string[] }
  const push = (event: Record<string, unknown>) => {
    if (log.events.length < 5000) log.events.push({ t: now(), ...event })
  }
  const fail = (where: string, error: unknown) => {
    if (log.hookErrors.length < 50) log.hookErrors.push(`${where}: ${String(error instanceof Error ? error.message : error).slice(0, 200)}`)
  }
  Object.defineProperty(window, "__fdDiagBulkDelete", { value: log, configurable: true })

  const describe = (node: EventTarget | Node | null) => {
    if (!(node instanceof Element)) return null
    const element = node.closest("button,[role=button]") ?? node
    return {
      tag: element.tagName.toLowerCase(),
      name: (element.getAttribute("aria-label") ?? element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40),
      inAlertDialog: element.closest("[role=alertdialog]") !== null,
      ariaBusy: element.getAttribute("aria-busy"),
      disabled: element.hasAttribute("disabled"),
    }
  }
  for (const type of ["pointerdown", "pointerup", "click"]) {
    window.addEventListener(type, (event) => push({ type, trusted: event.isTrusted, target: describe(event.target) }), true)
  }

  const watched = new Set(["aria-busy", "disabled", "data-disabled", "aria-disabled"])
  const dialogAttributes = new Set(["data-open", "data-closed", "data-starting-style", "data-ending-style"])
  let dialogPresent: boolean | null = null
  const observer = new MutationObserver((records) => {
    try {
      for (const record of records) {
        if (record.type !== "attributes" || !(record.target instanceof Element) || !record.attributeName) continue
        const element = record.target
        const name = record.attributeName
        if (watched.has(name)) {
          const button = element.closest("button,[role=button]")
          const relevant = element.closest("[role=alertdialog]") !== null || (button !== null && /削除/.test(button.textContent ?? ""))
          if (relevant) push({ type: "attribute", attribute: name, oldValue: record.oldValue, value: element.getAttribute(name), target: describe(element) })
        } else if (dialogAttributes.has(name) && element.getAttribute("role") === "alertdialog") {
          push({ type: "alertdialog-attribute", attribute: name, oldValue: record.oldValue, value: element.getAttribute(name) })
        }
      }
      const present = document.querySelector("[role=alertdialog]") !== null
      if (present !== dialogPresent) {
        dialogPresent = present
        push({ type: present ? "alertdialog-present" : "alertdialog-absent" })
      }
    } catch (error) {
      fail("MutationObserver", error)
    }
  })
  observer.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: [...watched, ...dialogAttributes],
  })

  type MockServer = { failNextDelete: boolean; deleted: Set<string> }
  const wrapMock = (server: MockServer) => {
    let failNextDelete = server.failNextDelete
    Object.defineProperty(server, "failNextDelete", {
      configurable: true,
      enumerable: true,
      // deleteCustomers は削除の開始で 1 回読み、false にする
      get: () => {
        push({ type: "mock-delete-start", failNextDelete })
        return failNextDelete
      },
      set: (value: boolean) => {
        failNextDelete = value
      },
    })
    const deleted = server.deleted
    const add = deleted.add
    deleted.add = function (this: Set<string>, id: string) {
      push({ type: "mock-delete-applied", id })
      return add.call(this, id)
    }
  }
  let mock: unknown
  Object.defineProperty(window, "__fdMockServer", {
    configurable: true,
    enumerable: true,
    get: () => mock,
    set: (value: unknown) => {
      mock = value
      try {
        wrapMock(value as MockServer)
      } catch (error) {
        fail("wrap __fdMockServer", error)
      }
    },
  })
}

export function recordBulkDeleteTimeline(test: TestType<any, any>) {
  if (!ENABLED) return
  test.beforeEach(async ({ page }: { page: Page }, info: TestInfo) => {
    if (info.title !== BULK_DELETE_TITLE) return
    await page.addInitScript(installBulkDeleteRecorder)
  })
  test.afterEach(async ({ page }: { page: Page }, info: TestInfo) => {
    if (info.title !== BULK_DELETE_TITLE) return
    const clock = await clockSample(page)
    const recorder = await readWithin(page.evaluate(() => (window as unknown as { __fdDiagBulkDelete?: unknown }).__fdDiagBulkDelete ?? null))
    const body = {
      schemaVersion: 1,
      purpose: "data-display.spec.ts bulk delete: click acceptance, aria-busy, Cancel disabled, dialog close, mock delete timing",
      test: info.titlePath.join(" › "),
      project: info.project.name,
      repeatEachIndex: info.repeatEachIndex,
      workerIndex: info.workerIndex,
      parallelIndex: info.parallelIndex,
      status: info.status,
      errorLines: info.errors.map((error) => firstSpecLine(error.stack, "data-display.spec.ts")),
      errorFirstLines: info.errors.map((error) => (error.message ?? error.value ?? "").split("\n")[0]),
      clock,
      recorder,
    }
    await attachJson(info, "lane-failures-bulk-delete.json", body)
  })
}
