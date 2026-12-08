// Non-shipping diagnostic for four fixed Linux WebKit Analytics tests.
// The original assertion error is rethrown before this afterEach work begins.
import { writeFile } from "node:fs/promises"

import { test, type Page } from "@playwright/test"

import { openDiagnosticInput, openDiagnosticErrorName, readOpenDiagnostic } from "./analytics-open-diagnostic"

export type ReadyFailure = { page: Page; caseKey: "overview-163" | "overview-224" | "overview-277" | "comparison-73"; failedAt: number }

const input = {
  ...openDiagnosticInput,
  kinds: [...openDiagnosticInput.kinds, "analytics.targets"],
  regions: [...openDiagnosticInput.regions, "comparison-summary", "comparison-series", "comparison-breakdown", "comparison-table"],
}
const readWindowMs = 1500
const storeLimitMs = 500
const stepMs = 50

type AllowedRead = ReturnType<typeof allowedRead>
type Observation = { afterFailureMs: number; read: "ok"; state: AllowedRead } | { afterFailureMs: number; read: "timeout" | "failed"; errorName?: ReturnType<typeof openDiagnosticErrorName> }
type ProbeWriter = (path: string, body: string, options: { signal: AbortSignal }) => Promise<void>

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

/** Return only the fixed set of allowed fields, rejecting malformed page.evaluate results. */
function allowedRead(raw: unknown) {
  if (!isRecord(raw) || (raw.backend !== "present" && raw.backend !== "absent") ||
      (raw.visibility !== "visible" && raw.visibility !== "hidden" && raw.visibility !== "other") ||
      !isRecord(raw.regions) || !isRecord(raw.gates) ||
      (raw.requests !== null && !isRecord(raw.requests))) throw new TypeError("invalid diagnostic result")
  const requests = raw.requests === null ? null : Object.fromEntries(input.kinds.map((kind) => {
    const count = (raw.requests as Record<string, unknown>)[kind]
    if (!isRecord(count)) throw new TypeError("invalid request counts")
    const values = [count.received, count.settled, count.aborted, count.held]
    if (!values.every((value) => Number.isSafeInteger(value) && (value as number) >= 0)) throw new TypeError("invalid request counts")
    const received = count.received as number
    const settled = count.settled as number
    if (settled > received) throw new TypeError("invalid request counts")
    return [kind, { received, settled, aborted: count.aborted as number, held: count.held as number, pending: received - settled }]
  }))
  const regions = Object.fromEntries(input.regions.map((id) => {
    const region = (raw.regions as Record<string, unknown>)[id]
    if (!isRecord(region) || typeof region.present !== "boolean" || typeof region.busy !== "boolean" ||
        (region.status !== null && region.status !== "other" && (typeof region.status !== "string" || !input.statuses.includes(region.status)))) throw new TypeError("invalid region")
    return [id, { present: region.present, status: region.status as string | null, busy: region.busy }]
  }))
  const gates = Object.fromEntries(input.gates.map((id) => {
    const value = (raw.gates as Record<string, unknown>)[id]
    if (typeof value !== "boolean") throw new TypeError("invalid gate")
    return [id, value]
  }))
  return { backend: raw.backend, requests, regions, gates, visibility: raw.visibility }
}

async function observe(page: Page, failedAt: number, remainingMs: number): Promise<Observation> {
  const afterFailureMs = Math.round(performance.now() - failedAt)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // The microtask catches a synchronous evaluate throw; a late rejection is handled too.
    const read = Promise.resolve().then(() => page.evaluate(readOpenDiagnostic, input))
    read.catch(() => undefined)
    const timeout = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), remainingMs) })
    const value = await Promise.race([read, timeout])
    return value === "timeout" ? { afterFailureMs, read: "timeout" } : { afterFailureMs, read: "ok", state: allowedRead(value) }
  } catch (error) {
    return { afterFailureMs, read: "failed", errorName: openDiagnosticErrorName(error) }
  } finally {
    clearTimeout(timer)
  }
}

async function storeBounded(path: string, body: string, writer: ProbeWriter): Promise<void> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const write = Promise.resolve().then(() => writer(path, body, { signal: controller.signal }))
    write.catch(() => undefined)
    const timeout = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), storeLimitMs) })
    if (await Promise.race([write, timeout]) === "timeout") controller.abort()
  } finally {
    clearTimeout(timer)
  }
}

/** Diagnostic collection and raw test-results storage never add a second test failure. */
export async function saveReadyFailure(failure: ReadyFailure | null, writer: ProbeWriter = writeFile): Promise<void> {
  if (!failure) return
  try {
    const started = performance.now()
    const observations: Observation[] = []
    const statusKey = failure.caseKey.startsWith("comparison") ? "comparison-summary" : "overview-summary"
    const regionKeys = failure.caseKey.startsWith("comparison")
      ? ["comparison-summary", "comparison-series", "comparison-breakdown", "comparison-table"]
      : openDiagnosticInput.regions
    let summaryReadyMs: number | null = null
    let allRegionsReadyMs: number | null = null
    while (performance.now() - started < readWindowMs) {
      const observation = await observe(failure.page, failure.failedAt, Math.max(1, readWindowMs - (performance.now() - started)))
      observations.push(observation)
      if (observation.read !== "ok") break
      if (summaryReadyMs === null && observation.state.regions[statusKey]?.status === "ready") summaryReadyMs = observation.afterFailureMs
      if (regionKeys.every((key) => observation.state.regions[key]?.status === "ready")) {
        allRegionsReadyMs = observation.afterFailureMs
        break
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(stepMs, Math.max(0, readWindowMs - (performance.now() - started)))))
    }
    const diagnostic = {
      caseKey: failure.caseKey,
      sampledAfterAssertionFailure: true,
      firstObservationMs: observations[0]?.afterFailureMs ?? null,
      summaryReadyObservedMs: summaryReadyMs,
      allRegionsReadyObservedMs: allRegionsReadyMs,
      readWindowMs,
      observations,
    }
    // Quality uploads the full raw test-results directory; a second attachment copy is unnecessary.
    await storeBounded(test.info().outputPath("analytics-ready-failure.json"), `${JSON.stringify(diagnostic, null, 2)}\n`, writer)
  } catch {
    // A malformed read, filesystem error, or reporting failure must not replace the original assertion.
  }
}
