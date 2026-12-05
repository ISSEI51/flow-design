import { writeFile } from "node:fs/promises"
import type { Page, TestInfo } from "@playwright/test"

type Row = Record<string, unknown>
const phases = new Set(["verify-capture", "verify-bubble"])
const categories = new Set(["absent", "initial-unknown", "verifying", "post-unknown", "changed", "not-applied", "other"])
const kinds = new Set(["auth.reauthenticate", "auth.change-password", "operations.status"])
const failures = new Set(["offline", "network-before", "network-after", "unavailable", "rejected", "conflict", "forbidden", "invalid"])
const stages = new Set(["before-execute", "before-respond"])
const scopes = new Set(["personal", "workspace"])
const journalStates = new Set(["none", "applied", "rejected"])
const integer = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : null)
const boolean = (v: unknown) => (typeof v === "boolean" ? v : null)
const member = (v: unknown, set: Set<string>) => (typeof v === "string" && set.has(v) ? v : null)

// The browser and Node both select fields. No arbitrary text, IDs, payload, or layout crosses into the output.
export function sanitizeReauthFailure(raw: unknown) {
  const value = raw && typeof raw === "object" ? raw as Row : {}
  const ui = value.ui && typeof value.ui === "object" ? value.ui as Row : {}
  const journal = value.journal && typeof value.journal === "object" ? value.journal as Row : {}
  const safeUi = (item: Row) => ({
    buttonId: integer(item.buttonId), statusId: integer(item.statusId),
    category: member(item.category, categories), connected: boolean(item.connected), disabled: boolean(item.disabled),
  })
  return {
    version: 2,
    recorderPresent: boolean(value.recorderPresent),
    droppedEvents: integer(value.droppedEvents),
    events: Array.isArray(value.events) ? value.events.slice(-4).map((item: unknown) => {
      const e = item && typeof item === "object" ? item as Row : {}
      return { phase: member(e.phase, phases), ms: typeof e.ms === "number" && Number.isFinite(e.ms) && e.ms >= 0 ? e.ms : null, ...safeUi(e), trusted: boolean(e.trusted) }
    }) : [],
    ui: safeUi(ui),
    changeCount: integer(value.changeCount), statusQueryCount: integer(value.statusQueryCount), pointerDownCount: integer(value.pointerDownCount),
    requests: Array.isArray(value.requests) ? value.requests.slice(-20).map((item: unknown) => {
      const r = item && typeof item === "object" ? item as Row : {}
      return { seq: integer(r.seq), kind: member(r.kind, kinds), scope: member(r.scope, scopes), executed: boolean(r.executed), settled: boolean(r.settled), aborted: boolean(r.aborted), failure: member(r.failure, failures), sameOperation: boolean(r.sameOperation) }
    }) : [],
    held: Array.isArray(value.held) ? value.held.slice(-20).map((item: unknown) => {
      const h = item && typeof item === "object" ? item as Row : {}
      return { seq: integer(h.seq), kind: member(h.kind, kinds), stage: member(h.stage, stages), scope: member(h.scope, scopes) }
    }) : [],
    journal: { state: member(journal.state, journalStates), scopeMatches: boolean(journal.scopeMatches), userMatches: boolean(journal.userMatches), kindMatches: boolean(journal.kindMatches) },
  }
}

declare global {
  interface Window {
    __fdReauthFailureProbe?: { events: Row[]; dropped: number; ui: () => Row }
  }
}

// Only the chosen test registers this before navigation. There is no binding or Node I/O on success.
export const installReauthFailureProbe = (page: Page) => page.addInitScript(() => {
  if (window !== window.top) return
  const ids = new WeakMap<Node, number>()
  let next = 0
  const identity = (node: Node | null) => {
    if (!node) return null
    let id = ids.get(node)
    if (!id) ids.set(node, (id = ++next))
    return id
  }
  const category = (node: HTMLElement | null) => {
    if (!node) return "absent"
    switch (node.textContent?.trim()) {
      case "パスワードを変更できたかを確認できませんでした。確認するまで、もう一度変更できません。": return "initial-unknown"
      case "変更されたかを確認しています": return "verifying"
      case "変更されたかを確認できませんでした。時間をおいて、もう一度確認してください。": return "post-unknown"
      case "パスワードを変更しました": return "changed"
      case "パスワードは変更されていませんでした。もう一度変更できます。": return "not-applied"
      default: return "other"
    }
  }
  const events: Row[] = []
  let dropped = 0
  const ui = () => {
    const button = document.querySelector<HTMLButtonElement>("[data-testid=password-verify-row]")
    const status = document.querySelector<HTMLElement>("[data-testid=password-status]")
    return { buttonId: identity(button), statusId: identity(status), connected: button?.isConnected ?? false, disabled: button?.disabled ?? null, category: category(status) }
  }
  const record = (phase: "verify-capture" | "verify-bubble", event: MouseEvent) => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-testid=password-verify-row]") : null
    if (!button) return
    if (events.length === 4) { events.shift(); dropped += 1 }
    events.push({ phase, ms: performance.now(), ...ui(), buttonId: identity(button), connected: button.isConnected, disabled: button.disabled, trusted: event.isTrusted })
  }
  document.addEventListener("click", (event) => record("verify-capture", event), true)
  document.addEventListener("click", (event) => record("verify-bubble", event))
  window.__fdReauthFailureProbe = { events, get dropped() { return dropped }, ui }
})

// Only an unexpected test result reaches this function. All failures here leave the original result intact.
export async function saveReauthFailure(page: Page, info: TestInfo) {
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const raw = await Promise.race([
      page.evaluate(() => {
        const probe = window.__fdReauthFailureProbe
        const control = window.__fdReference?.control
        const selected = control?.requests().filter((r) => r.kind === "auth.reauthenticate" || r.kind === "auth.change-password" || r.kind === "operations.status") ?? []
        const changes = selected.filter((r) => r.kind === "auth.change-password")
        const change = changes[0]
        const journal = change?.operationId ? control?.operations().find((o) => o.id === change.operationId) : undefined
        return {
          recorderPresent: !!probe, droppedEvents: probe?.dropped ?? 0, events: probe?.events ?? [], ui: probe?.ui() ?? {},
          pointerDownCount: window.__fdPointer?.down ?? null, changeCount: changes.length,
          statusQueryCount: selected.filter((r) => r.kind === "operations.status").length,
          requests: selected.slice(-20).map((r) => ({ seq: r.seq, kind: r.kind, scope: r.workspaceId === null ? "personal" : "workspace", executed: r.executed, settled: r.settled, aborted: r.aborted, failure: r.failure, sameOperation: r.kind === "operations.status" && !!change?.operationId ? r.key === change.operationId : null })),
          held: control?.held().filter((h) => h.kind === "auth.reauthenticate" || h.kind === "auth.change-password" || h.kind === "operations.status").slice(-20).map((h) => ({ seq: h.seq, kind: h.kind, stage: h.stage, scope: h.workspaceId === null ? "personal" : "workspace" })) ?? [],
          journal: { state: journal?.status ?? "none", scopeMatches: journal ? journal.workspaceId === null : null, userMatches: journal && change ? journal.userId === change.userId : null, kindMatches: journal ? journal.kind === "auth.change-password" : null },
        }
      }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("diagnostic evaluation timeout")), 1500) }),
    ]).finally(() => { if (timer) clearTimeout(timer) })
    const safe = sanitizeReauthFailure(raw)
    await writeFile(info.outputPath("reauth-failure-diagnostic.json"), JSON.stringify(safe), { flag: "wx", mode: 0o600, signal: AbortSignal.timeout(1500) })
  } catch {
    // Never replace the test's original failure, including when the page has closed.
  }
}
