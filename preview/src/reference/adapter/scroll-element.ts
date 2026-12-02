import type { RefObject } from "react"

// 画面の内容を縦にスクロールする要素（プレビュー専用）。
// 個別のプレビュー（App Shell なし）は文書（document.scrollingElement）、Reference Application と、App Shell を layout に
// 接続した個別のプレビューは AppShellMain（data-slot="app-shell-main"）がスクロールする。一覧と分析の位置の記録と復元
// （Registry の captureListPosition、useListPositionRestore、captureAnalysisPosition、useAnalysisPositionRestore）は、
// 実際にスクロールする要素を受け取る必要がある（文書を渡すと、App Shell の中では位置を記録も復元もしない）。
// 画面は、描画のたびに作り直さない参照（RefObject）か関数として Registry の Page に渡す。値は読むたびに解決する
// （layout の App Shell は、画面より先に描画されているが、Shell の種類は移動で変わりうるため、記録した時点で決めない）。

function resolveContentScrollElement(from?: Element | null): HTMLElement | null {
  if (typeof document === "undefined") return null
  const main = (from?.closest("[data-slot=app-shell-main]") ?? document.querySelector("[data-slot=app-shell-main]")) as HTMLElement | null
  return main ?? (document.scrollingElement as HTMLElement | null)
}

/** 画面の内容のスクロールの要素の参照。current を読むたびに解決する */
export const contentScrollElement: RefObject<HTMLElement | null> = {
  get current() {
    return resolveContentScrollElement()
  },
  set current(_value) {
    // 参照は読み取り専用（Registry の hook が書き込むことはない）
  },
}

/** 関数で受け取る Page（Analytics）に渡す形 */
export const getContentScrollElement = () => resolveContentScrollElement()
