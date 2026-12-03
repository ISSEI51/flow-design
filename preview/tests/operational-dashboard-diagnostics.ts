import { writeFile } from "node:fs/promises"
import { performance } from "node:perf_hooks"

import { test, type BrowserContext, type Page, type TestInfo } from "@playwright/test"

import type { ReferenceBackend } from "../src/reference"

type ConnectionState = {
  workspace: string | null
  transportOffline: boolean
  connection: "checking" | "offline" | "absent" | "other"
  approve: "enabled" | "disabled" | "absent"
  probes: { seq: number; executed: boolean; settled: boolean; aborted: boolean; failure: string | null }[]
  heldProbes: number[]
}

type RecordEntry = { at: string; kind: string; name?: string; state?: ConnectionState; durationMs?: number }
type DiagnosticStage = "trace-start" | "binding-registration" | "binding-callback" | "observer-setup" | "observer-callback" | "json-output" | "trace-output"

// This recorder lives in the test process. It can still be attached after a test timeout,
// when another page.evaluate would be unable to obtain the final browser state.
export class OperationalDashboardDiagnostics {
  private entries: RecordEntry[] = []
  private latest: ConnectionState | undefined
  private tracing = false
  private bindingReady = false
  private failedStages = new Set<DiagnosticStage>()

  constructor(private readonly page: Page, private readonly context: BrowserContext) {}

  private add(entry: Omit<RecordEntry, "at"> & { at?: string }) {
    this.entries.push({ at: entry.at ?? new Date().toISOString(), ...entry })
  }

  private diagnosticFailure(stage: DiagnosticStage) {
    if (this.failedStages.has(stage)) return
    this.failedStages.add(stage)
    this.add({ kind: "diagnostic-failure", name: stage })
  }

  async start() {
    try {
      await this.context.tracing.start({ screenshots: true, snapshots: true, sources: true })
      this.tracing = true
    } catch {
      // Playwright may already own tracing (for example --trace=on). Leave it running.
      this.diagnosticFailure("trace-start")
    }
    try {
      await this.page.exposeBinding("__fdOperationalDashboardRecord", (_source, entry: RecordEntry) => {
        try {
          this.latest = entry.state ?? this.latest
          this.add(entry)
        } catch {
          try {
            this.diagnosticFailure("binding-callback")
          } catch {
            // Even a failure in the diagnostic recorder must not reject the binding.
          }
        }
      })
      this.bindingReady = true
    } catch {
      this.diagnosticFailure("binding-registration")
    }
  }

  async observe() {
    if (!this.bindingReady) return
    try {
      await this.page.evaluate(() => {
        const backend = window.__fdReference as ReferenceBackend
        const control = backend.control
        let previous = ""
        let observerFailed = false
        const reportCallbackFailure = () => {
          if (observerFailed) return
          observerFailed = true
          try {
            void window.__fdOperationalDashboardRecord({ at: new Date().toISOString(), kind: "diagnostic-failure", name: "observer-callback" }).catch(() => undefined)
          } catch {
            // The diagnostic binding must not interrupt a system event or DOM update.
          }
        }
        const record = (kind: string) => {
          try {
            const connectionText = document.querySelector('[data-testid="ops-connection"]')?.textContent ?? ""
            const approve = document.querySelector<HTMLButtonElement>('[data-testid="ops-queue-list"] [data-testid^="ops-approve-"]')
            const state: ConnectionState = {
              workspace: document.querySelector<HTMLSelectElement>('[data-testid="reference-verify-workspace"]')?.value ?? null,
              transportOffline: control.isOffline(),
              connection: connectionText.includes("確認しています") ? "checking" : connectionText.includes("接続できません") ? "offline" : connectionText ? "other" : "absent",
              approve: !approve ? "absent" : approve.disabled || approve.getAttribute("aria-disabled") === "true" ? "disabled" : "enabled",
              probes: control.requests("system.probe").slice(-4).map(({ seq, executed, settled, aborted, failure }) => ({ seq, executed, settled, aborted, failure })),
              heldProbes: control.held().filter(({ kind }) => kind === "system.probe").map(({ seq }) => seq),
            }
            const key = JSON.stringify(state)
            if (key === previous && kind !== "system-event") return
            previous = key
            void window.__fdOperationalDashboardRecord({ at: new Date().toISOString(), kind, state }).catch(reportCallbackFailure)
          } catch {
            reportCallbackFailure()
          }
        }
        backend.subscribe((event) => {
          if (event.type === "system") record("system-event")
        })
        new MutationObserver(() => record("dom-change")).observe(document.body, { childList: true, attributes: true, characterData: true, subtree: true })
        record("observer-ready")
      })
    } catch {
      this.diagnosticFailure("observer-setup")
    }
  }

  async step<T>(name: string, action: () => Promise<T>): Promise<T> {
    const started = performance.now()
    this.add({ kind: "await-start", name, state: this.latest })
    try {
      const value = await test.step(name, action)
      this.add({ kind: "await-complete", name, state: this.latest, durationMs: Math.round(performance.now() - started) })
      return value
    } catch (error) {
      this.add({ kind: "await-error", name, state: this.latest, durationMs: Math.round(performance.now() - started) })
      throw error
    }
  }

  async finish(info: TestInfo) {
    const failed = info.status !== info.expectedStatus
    if (failed) {
      try {
        const lastCompletedAwait = [...this.entries].reverse().find(({ kind }) => kind === "await-complete")?.name ?? null
        const lastAwait = [...this.entries].reverse().find(({ kind }) => kind.startsWith("await-"))
        const path = info.outputPath("operational-dashboard-diagnostics.json")
        await writeFile(path, JSON.stringify({
          title: info.title,
          project: info.project.name,
          status: info.status,
          lastCompletedAwait,
          lastAwait: lastAwait ? { name: lastAwait.name, phase: lastAwait.kind, at: lastAwait.at } : null,
          entries: this.entries,
        }, null, 2))
        await info.attach("operational-dashboard-diagnostics.json", {
          path,
          contentType: "application/json",
        })
      } catch {
        this.diagnosticFailure("json-output")
        console.error("Operational Dashboard diagnostic JSON output failed")
      }
    }
    if (!this.tracing) return
    try {
      if (failed) {
        const path = info.outputPath("operational-dashboard-trace.zip")
        await this.context.tracing.stop({ path })
        await info.attach("operational-dashboard-trace.zip", { path, contentType: "application/zip" })
      } else {
        await this.context.tracing.stop()
      }
    } catch {
      this.diagnosticFailure("trace-output")
      console.error("Operational Dashboard diagnostic trace output failed")
    }
  }
}

declare global {
  interface Window {
    __fdReference?: ReferenceBackend
    __fdOperationalDashboardRecord: (entry: RecordEntry) => Promise<void>
  }
}
