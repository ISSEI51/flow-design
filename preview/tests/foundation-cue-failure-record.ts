import { writeFile } from "node:fs/promises"
import type { Page, TestInfo } from "@playwright/test"

// Pages Foundation の screenshots › capture で、1280px へ戻した後の「端の影が消える」断言が失敗したときだけ使う記録。
// - 断言の reject では、同じ TestInfo に印を残して元の error をすぐに投げる（待たない。テストの本体の時間を使わない）。
// - afterEach（テストの本体とは別の時間枠）で、印があるときだけ DOM を 1 回読み、結果のディレクトリへ JSON を保存する。
// - 成功時、ほかの段階の失敗、ほかのテストでは、印がないので DOM を読まない。
// 失敗の後に読むので、失敗の瞬間の状態や、製品の ResizeObserver・rAF・状態の更新の前後関係は示さない。

type Row = Record<string, unknown>
// 出力してよい項目の形。"num"：有限の数、"bool"：真偽、数値：文字列の上限の長さ、[形, 件数]：配列の上限
type Shape = "num" | "bool" | number | readonly [Shape, number] | { readonly [key: string]: Shape }

export const FOUNDATION_CUE_FAILURE_FILE = "foundation-cue-after-failure.json"
const NOTE =
  "Read once in afterEach after the 1280px restore assertion had already failed and the test body had ended. It is not the state at the failure moment and does not show the order of the product ResizeObserver callback, its animation frame, or the React state update."
const LIMIT_MS = 1500
const failed = new WeakSet<object>()

const BOX = { clientWidth: "num", scrollWidth: "num", scrollLeft: "num", rectX: "num", rectWidth: "num" } satisfies Shape
const CUE = { className: 240, opacity: 16, transitionDuration: 32, transitionProperty: 32 } satisfies Shape
const CELL = { rectWidth: "num", clientWidth: "num", scrollWidth: "num", fontFamily: 240, fontSize: 16, fontWeight: 16, letterSpacing: 16, whiteSpace: 16 } satisfies Shape
const STATE = {
  pageMs: "num",
  viewport: { innerWidth: "num", innerHeight: "num", documentClientWidth: "num", visualWidth: "num", devicePixelRatio: "num" },
  reducedMotion: "bool", fontsStatus: 16, endCueCount: "num",
  areas: [{
    scrollEndAttribute: "bool", scrollStartAttribute: "bool", area: BOX,
    container: { ...BOX, direction: 8, overflowX: 16 }, table: { ...BOX, cssWidth: 32, cssMinWidth: 32, tableLayout: 16 },
    endCue: CUE, startCue: CUE, headerCells: [CELL, 8], firstRowCells: [CELL, 8],
  }, 2],
} satisfies Shape

const isList = (shape: Shape): shape is readonly [Shape, number] => Array.isArray(shape)
function pick(value: unknown, shape: Shape): unknown {
  if (shape === "num") return typeof value === "number" && Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null
  if (shape === "bool") return typeof value === "boolean" ? value : null
  if (typeof shape === "number") return typeof value === "string" ? value.slice(0, shape) : null
  if (isList(shape)) return Array.isArray(value) ? value.slice(0, shape[1]).map((item) => pick(item, shape[0])) : []
  const row = value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {}
  return Object.fromEntries(Object.entries(shape).map(([key, item]) => [key, pick(row[key], item)]))
}

// ブラウザと Node の両方で項目を選ぶ（画面の文字列、データ、ID は出力しない）。productRule は記録した寸法から
// 製品の規則（max > 1 かつ |scrollLeft| < max - 1 で端の影）を Node で計算した値で、製品が実際に計算した値ではない。
function sanitize(raw: unknown) {
  const state = pick(raw, STATE) as Row & { areas: Row[] }
  for (const area of state.areas) {
    const c = area.container as Record<string, number | null>
    const max = c.scrollWidth !== null && c.clientWidth !== null ? c.scrollWidth - c.clientWidth : null
    const position = c.scrollLeft !== null ? Math.abs(c.scrollLeft) : null
    area.productRule = { max, position, end: max !== null && position !== null ? max > 1 && position < max - 1 : null }
  }
  return state
}

// 断言の reject からだけ、同期で呼ぶ。印を残して、同じ error をすぐに投げ直す（error は Playwright の結果に残るので保持しない）。
export function markFoundationCueFailure(info: object, error: unknown): never {
  failed.add(info)
  throw error
}

// afterEach から呼ぶ。印がなければ何もしない。印があれば、1 回の page.evaluate（上限 1.5 秒）と
// 書き込み（上限 1.5 秒）で記録する。例外は外へ出さない（テストの元の結果へエラーを追加しない）。
export async function saveFoundationCueFailure(page: Pick<Page, "evaluate">, info: Pick<TestInfo, "outputPath">): Promise<void> {
  if (!failed.delete(info)) return
  const startedWallMs = Date.now()
  let capture: { ok: boolean; reason: string | null; ms: number; state: unknown }
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const evaluation = page.evaluate(() => {
      const rect = (el: Element | null) => (el ? el.getBoundingClientRect() : null)
      const box = (el: HTMLElement | null) => {
        const r = rect(el)
        return el ? { clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, scrollLeft: el.scrollLeft, rectX: r?.x, rectWidth: r?.width } : null
      }
      const cue = (el: HTMLElement | null) => {
        if (!el) return null
        const s = getComputedStyle(el)
        return { className: el.className, opacity: s.opacity, transitionDuration: s.transitionDuration, transitionProperty: s.transitionProperty }
      }
      const cells = (tr: Element | null) => [...(tr?.children ?? [])].slice(0, 8).map((el) => {
        const s = getComputedStyle(el)
        return { rectWidth: rect(el)?.width, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, fontFamily: s.fontFamily, fontSize: s.fontSize, fontWeight: s.fontWeight, letterSpacing: s.letterSpacing, whiteSpace: s.whiteSpace }
      })
      const ends = [...document.querySelectorAll<HTMLElement>('[data-slot="table-scroll-cue"][data-edge="end"]')]
      return {
        pageMs: performance.now(),
        viewport: { innerWidth: window.innerWidth, innerHeight: window.innerHeight, documentClientWidth: document.documentElement.clientWidth, visualWidth: window.visualViewport?.width, devicePixelRatio: window.devicePixelRatio },
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
        fontsStatus: document.fonts.status,
        endCueCount: ends.length,
        areas: ends.slice(0, 2).map((end) => {
          const area = end.closest<HTMLElement>('[data-slot="table-scroll-area"]')
          const container = area?.querySelector<HTMLElement>('[data-slot="table-container"]') ?? null
          const table = container?.querySelector<HTMLElement>('[data-slot="table"]') ?? null
          const containerStyle = container ? getComputedStyle(container) : null
          const tableStyle = table ? getComputedStyle(table) : null
          return {
            scrollEndAttribute: area?.hasAttribute("data-scroll-end") ?? null, scrollStartAttribute: area?.hasAttribute("data-scroll-start") ?? null,
            area: box(area), container: container ? { ...box(container), direction: containerStyle?.direction, overflowX: containerStyle?.overflowX } : null,
            table: table ? { ...box(table), cssWidth: tableStyle?.width, cssMinWidth: tableStyle?.minWidth, tableLayout: tableStyle?.tableLayout } : null,
            endCue: cue(end), startCue: cue(area?.querySelector<HTMLElement>('[data-slot="table-scroll-cue"][data-edge="start"]') ?? null),
            headerCells: cells(table?.querySelector("thead tr") ?? null), firstRowCells: cells(table?.querySelector("tbody tr") ?? null),
          }
        }),
      }
    })
    evaluation.catch(() => {})
    const raw = await Promise.race([
      evaluation,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), LIMIT_MS) }),
    ]).finally(() => { if (timer) clearTimeout(timer) })
    capture = { ok: true, reason: null, ms: Date.now() - startedWallMs, state: sanitize(raw) }
  } catch (captureError) {
    capture = { ok: false, reason: captureError instanceof Error && captureError.message === "timeout" ? "timeout" : "evaluate-failed", ms: Date.now() - startedWallMs, state: null }
  }
  try {
    // 断言の error とプロジェクト名は、Playwright の結果と結果のディレクトリ名に残るので書かない。
    const record = { version: 2, note: NOTE, startedWallMs, capture }
    await writeFile(info.outputPath(FOUNDATION_CUE_FAILURE_FILE), `${JSON.stringify(record)}\n`, { flag: "wx", mode: 0o600, signal: AbortSignal.timeout(LIMIT_MS) })
  } catch {
    // 記録できなくても、元の結果を変えない。
  }
}
