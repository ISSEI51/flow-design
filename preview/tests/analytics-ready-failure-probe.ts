// Non-shipping diagnostic for the four fixed Linux WebKit Analytics tests.
// The caller rethrows the original assertion error before this afterEach read starts.
import { writeFile } from "node:fs/promises"

import { test, type Page } from "@playwright/test"

import { openDiagnosticInput, openDiagnosticErrorName, readOpenDiagnostic, type OpenDiagnosticRead } from "./analytics-open-diagnostic"

export type ReadyFailure = { page: Page; caseKey: "overview-163" | "overview-224" | "overview-277" | "comparison-73"; failedAt: number }

const input = {
  ...openDiagnosticInput,
  kinds: [...openDiagnosticInput.kinds, "analytics.targets"],
  regions: [...openDiagnosticInput.regions, "comparison-summary", "comparison-series", "comparison-breakdown", "comparison-table"],
}
const maxReadMs = 1500
const stepMs = 50

type AllowedRead = ReturnType<typeof allowedRead>
type Observation = { afterFailureMs: number; read: "ok"; state: AllowedRead } | { afterFailureMs: number; read: "timeout" | "failed"; errorName?: ReturnType<typeof openDiagnosticErrorName> }

function allowedRead(raw: OpenDiagnosticRead) {
  const requests = raw.requests && Object.fromEntries(
    Object.entries(raw.requests).map(([kind, count]) => [kind, { ...count, pending: Math.max(0, count.received - count.settled) }])
  )
  return { backend: raw.backend, requests, regions: raw.regions, gates: raw.gates, visibility: raw.visibility }
}

async function observe(page: Page, failedAt: number, remainingMs: number): Promise<Observation> {
  const afterFailureMs = Math.round(performance.now() - failedAt)
  let timer: ReturnType<typeof setTimeout> | undefined
  const read = page.evaluate(readOpenDiagnostic, input)
  read.catch(() => undefined)
  try {
    const timeout = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), remainingMs) })
    const value = await Promise.race([read, timeout])
    return value === "timeout" ? { afterFailureMs, read: "timeout" } : { afterFailureMs, read: "ok", state: allowedRead(value) }
  } catch (error) {
    return { afterFailureMs, read: "failed", errorName: openDiagnosticErrorName(error) }
  } finally {
    clearTimeout(timer)
  }
}

export async function saveReadyFailure(failure: ReadyFailure | null) {
  if (!failure) return
  const started = performance.now()
  const observations: Observation[] = []
  const statusKey = failure.caseKey.startsWith("comparison") ? "comparison-summary" : "overview-summary"
  let summaryReadyMs: number | null = null
  let allRegionsReadyMs: number | null = null
  const regionKeys = failure.caseKey.startsWith("comparison")
    ? ["comparison-summary", "comparison-series", "comparison-breakdown", "comparison-table"]
    : openDiagnosticInput.regions
  while (performance.now() - started < maxReadMs) {
    const remainingMs = Math.max(1, maxReadMs - (performance.now() - started))
    const observation = await observe(failure.page, failure.failedAt, remainingMs)
    observations.push(observation)
    if (observation.read !== "ok") break
    if (summaryReadyMs === null && observation.state.regions[statusKey]?.status === "ready") summaryReadyMs = observation.afterFailureMs
    if (regionKeys.every((key) => observation.state.regions[key]?.status === "ready")) {
      allRegionsReadyMs = observation.afterFailureMs
      break
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(stepMs, Math.max(0, maxReadMs - (performance.now() - started)))))
  }
  const diagnostic = {
    caseKey: failure.caseKey,
    sampledAfterAssertionFailure: true,
    firstObservationMs: observations[0]?.afterFailureMs ?? null,
    summaryReadyObservedMs: summaryReadyMs,
    allRegionsReadyObservedMs: allRegionsReadyMs,
    readWindowMs: maxReadMs,
    observations,
  }
  try {
    const info = test.info()
    const path = info.outputPath("analytics-ready-failure.json")
    await writeFile(path, `${JSON.stringify(diagnostic, null, 2)}\n`)
    await info.attach("analytics-ready-failure", { path, contentType: "application/json" })
  } catch {
    // Keep the original test failure even if diagnostic storage fails.
  }
}
