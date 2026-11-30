import type { Page } from "@playwright/test"

// 負荷の再現：ページの中の処理の一部を、指定した時間だけ遅らせる。CPU の負荷が高いときにだけ起きる順序の違いを、
// 負荷をかけずに、毎回同じように起こすために使う。collectPageErrors(test) が、ページを開くすべての spec に適用する。
// 既定では何もしない。全件の検品（scripts/verify/full-pair.sh）では指定しない。
//
// 使い方
//   PREVIEW_TEST_FRAME_DELAY_MS=60 npx playwright test -c preview/playwright.config.ts <spec> --project=desktop
//   PREVIEW_TEST_TASK_DELAY_MS=50  npx playwright test -c preview/playwright.config.ts <spec> --project=mobile
//
// PREVIEW_TEST_FRAME_DELAY_MS：requestAnimationFrame のコールバックを遅らせる
//   Base UI の Overlay は、表示した次のフレームで開く動き（transition）を始める。フレームが遅れると、表示の直後の状態
//   （data-starting-style。動きはまだ始まっていない）が長く続く。この間は「動きがない」「位置が変わらない」が成り立つため、
//   それだけを待つ検品は、開く動きの前に次の操作へ進む。Playwright の操作の前の「安定」の確認（注入スクリプト）は、
//   別の実行環境の requestAnimationFrame を使うため、遅れない。
//
// PREVIEW_TEST_TASK_DELAY_MS：MessageChannel のメッセージを遅らせる
//   React は、イベントの処理の外（Promise の応答など）で起きた状態の更新を、Scheduler の MessageChannel のタスクで描画する。
//   このタスクが遅れると、同じ処理の中で予約した requestAnimationFrame のコールバックが、描画（commit）より先に実行される。
//   「描画の後」を requestAnimationFrame で待つ処理は、描画の前の DOM を操作する。
//
// 限界
//   - 遅延には、ページの setTimeout を使う。page.clock を使う検品では、遅延が止めた時計に従う（page.clock は
//     requestAnimationFrame も置き換えるため、フレームの遅延も働かない）。page.clock を使う検品では使わない
//   - タスクの遅延は、ページの中のタスクの順序を変える。React の描画が、検品の次の操作より後になるため、描画の完了を
//     待たずに値を読む検品は、実際の負荷では起きない順序で失敗する。失敗した場合は、コードで原因を確かめる
const delay = (name: string) => {
  const value = process.env[name]
  if (value === undefined || value === "") return 0
  const ms = Number(value)
  if (!Number.isFinite(ms) || ms < 0) throw new Error(`${name} は、0 以上のミリ秒の数値で指定する（指定された値：${value}）`)
  return ms
}
export const FRAME_DELAY_MS = delay("PREVIEW_TEST_FRAME_DELAY_MS")
export const TASK_DELAY_MS = delay("PREVIEW_TEST_TASK_DELAY_MS")

export async function installLoadSimulation(page: Page, frameDelay = FRAME_DELAY_MS, taskDelay = TASK_DELAY_MS) {
  if (frameDelay > 0) {
    await page.addInitScript((delay) => {
      const request = window.requestAnimationFrame.bind(window)
      const cancel = window.cancelAnimationFrame.bind(window)
      // requestAnimationFrame の ID → 遅らせている setTimeout の ID（取り消しを、遅らせている間も有効にする）
      const timers = new Map<number, number>()
      window.requestAnimationFrame = (callback) => {
        const id = request(() => {
          timers.set(
            id,
            window.setTimeout(() => {
              timers.delete(id)
              callback(performance.now())
            }, delay)
          )
        })
        return id
      }
      window.cancelAnimationFrame = (id) => {
        cancel(id)
        const timer = timers.get(id)
        if (timer !== undefined) window.clearTimeout(timer)
        timers.delete(id)
      }
    }, frameDelay)
  }
  if (taskDelay > 0) {
    await page.addInitScript((delay) => {
      const post = MessagePort.prototype.postMessage
      // 順序は保つ（setTimeout は、同じ遅延なら登録の順に実行される）
      MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
        window.setTimeout(() => (post as (...a: unknown[]) => void).apply(this, args), delay)
      } as MessagePort["postMessage"]
    }, taskDelay)
  }
}
