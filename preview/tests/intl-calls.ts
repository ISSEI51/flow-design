import type { Page } from "@playwright/test"

// 画面の初期表示の計算量を、時間ではなく回数で検品するための記録（検品だけで使う。製品のコードと Registry には入れない）。
// Intl.DateTimeFormat を作った回数と、formatToParts を呼んだ回数を、ページの初期化スクリプトで数える。
// 回数は CI の host の速さに依存しない。描画のたびに同じ計算をし直す変更（集計単位の候補の再計算など）は回数で分かる。
//
// 値は、readySelector に合う要素の data-status が最初に "ready" になった後、MutationObserver の callback で残す。
// callback は、その DOM の変更を行ったタスクの終わりのマイクロタスクで実行されるため、同じタスクで実行された処理
// （同じ commit の useLayoutEffect、同期に実行された useEffect とその再描画）の回数を含み、その後のタスクの回数を含まない。

export type IntlCalls = { dateTimeFormats: number; formatToParts: number }

declare global {
  interface Window {
    __fdIntlCalls?: IntlCalls & { atReady: IntlCalls | null }
  }
}

/** page.goto の前に呼ぶ。以後に開く文書で数える */
export async function countIntlCalls(page: Page, readySelector: string) {
  await page.addInitScript((selector: string) => {
    if (window.__fdIntlCalls) return
    const calls = { dateTimeFormats: 0, formatToParts: 0, atReady: null as IntlCalls | null }
    window.__fdIntlCalls = calls
    const Original = Intl.DateTimeFormat
    // new と関数としての呼び出し（Intl.DateTimeFormat()）の両方で作られる
    Intl.DateTimeFormat = new Proxy(Original, {
      construct(target, args, newTarget) {
        calls.dateTimeFormats++
        return Reflect.construct(target, args, newTarget)
      },
      apply(target, self, args) {
        calls.dateTimeFormats++
        return Reflect.apply(target, self, args)
      },
    })
    const formatToParts = Original.prototype.formatToParts
    Original.prototype.formatToParts = function (this: Intl.DateTimeFormat, ...args: Parameters<Intl.DateTimeFormat["formatToParts"]>) {
      calls.formatToParts++
      return formatToParts.apply(this, args)
    }
    const snapshot = () => {
      if (calls.atReady || document.querySelector(selector)?.getAttribute("data-status") !== "ready") return
      calls.atReady = { dateTimeFormats: calls.dateTimeFormats, formatToParts: calls.formatToParts }
    }
    new MutationObserver(snapshot).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-status"] })
  }, readySelector)
}

/** 要素が ready になった時点の回数。まだ ready になっていなければ null */
export async function intlCallsAtReady(page: Page): Promise<IntlCalls | null> {
  return page.evaluate(() => window.__fdIntlCalls?.atReady ?? null)
}
