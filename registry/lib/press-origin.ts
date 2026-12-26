import * as React from "react"

// タッチの click は、指を離した後に遅れて届くことがある（blocked-press.tsx と同じ値）
const TOUCH_CLICK_DELAY_MS = 700

/** 押下を受け取る場所。閉じた shadow root の中のボタンは、文書からは見分けられないため、その root で受け取る */
function pressScope(button: Element): Document | ShadowRoot {
  let root = button.getRootNode()
  while ("host" in root) {
    if ((root as ShadowRoot).mode === "closed") return root as ShadowRoot
    root = (root as ShadowRoot).host.getRootNode()
  }
  return button.ownerDocument
}

/**
 * 結果の中のボタンの押下を、押し始めたボタンに結び付ける。結果は、利用者が何もしなくても（照会の応答、接続の変化）変わるため。
 * - 押し始めたボタンだけが動く。離すまでに、ボタンが止まっていた状態から押せるようになった、文字（再試行の件数）が変わった、
 *   または対象が変わった（watch が返す関数が false を返す）場合は動かない。
 * - 離した位置に別のもの（ほかのボタン、結果が消えて現れた表）があっても、それを押したことにしない。タッチでは、離した後に
 *   mousedown が届くため、これも止める（mousedown で開くメニューを開かず、フォーカスも移さない）。
 * - 「結果を閉じる」は、押している間に位置が変わっても、押した位置で離せば閉じる。
 * - Enter を押し続けたときの 2 回目以降の click では動かない。
 * - ウィンドウがフォーカスを失ったら、その押下では動かない（キーを離したことは届かないため、記録を終える）。
 */
function usePressOrigin({
  closeRef,
  onDismiss,
  watch,
}: {
  closeRef: React.RefObject<HTMLButtonElement | null>
  onDismiss: () => void
  /** 押し始めたときに呼ぶ。戻り値は、離したときに対象が同じかを返す関数 */
  watch: (button: HTMLButtonElement) => () => boolean
}) {
  const dismiss = React.useRef(onDismiss)
  React.useLayoutEffect(() => {
    dismiss.current = onDismiss
  })
  const endPrevious = React.useRef<(() => void) | null>(null)
  const begin = (target: EventTarget, kind: "pointer" | "key", live: boolean) => {
    endPrevious.current?.()
    const button = target instanceof Element ? target.closest("button") : null
    if (!button) return
    const scope = pressScope(button)
    const view = button.ownerDocument.defaultView
    const text = button.textContent
    const sameTarget = watch(button)
    const box = button.getBoundingClientRect()
    let active = live && button.getAttribute("aria-disabled") !== "true"
    const onButton = (event: Event) => event.composedPath().includes(button)
    const stop = (event: Event) => {
      event.preventDefault()
      event.stopPropagation()
    }
    const onClick = (event: MouseEvent) => {
      if (!event.isTrusted) return
      const same = onButton(event)
      const act = active && sameTarget()
      active = false
      if (kind === "pointer") end()
      if (same && act && button.textContent === text) return
      stop(event)
      const released = event.clientX >= box.left && event.clientX < box.right && event.clientY >= box.top && event.clientY < box.bottom
      if (!same && act && kind === "pointer" && released && button === closeRef.current) dismiss.current()
    }
    // タッチを離した後の mousedown が、指の下に現れた別のものに届く場合。対になる mouseup も止める
    let mouseStopped = false
    const onMouse = (event: MouseEvent) => {
      if (!event.isTrusted) return
      if (event.type === "mousedown") mouseStopped = !onButton(event)
      if (mouseStopped) stop(event)
    }
    // 次の押下（結果の外を含む）では、前の押下の記録を使わない
    const onNext = (event: Event) => {
      if (!(event instanceof KeyboardEvent && event.repeat)) end()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const onRelease = (event: Event) => {
      if (event.type === "pointercancel") end()
      else if (event.type === (kind === "key" ? "keyup" : "pointerup")) timer = setTimeout(end, kind === "key" ? 0 : TOUCH_CLICK_DELAY_MS)
    }
    // ポインターは、フォーカスを失った後も離した位置で click が届くため、動かないようにして、離すまで記録を残す
    const onBlur = () => {
      active = false
      if (kind === "key") end()
    }
    const listeners = [["click", onClick], ["mousedown", onMouse], ["mouseup", onMouse], ["pointerdown", onNext], ["keydown", onNext], ["pointerup", onRelease], ["keyup", onRelease], ["pointercancel", onRelease]] as const
    const end = () => {
      clearTimeout(timer)
      view?.removeEventListener("blur", onBlur)
      for (const [type, listener] of listeners) scope.removeEventListener(type, listener as EventListener, true)
      if (endPrevious.current === end) endPrevious.current = null
    }
    endPrevious.current = end
    // 結果がなくなった後の click も受け取るため、文書で受け取り、アンマウントでは外さない（離した後に外す）
    view?.addEventListener("blur", onBlur)
    for (const [type, listener] of listeners) scope.addEventListener(type, listener as EventListener, true)
  }
  return {
    onPointerDownCapture: (event: React.PointerEvent) => {
      if (event.isPrimary && event.button === 0) begin(event.target, "pointer", true)
    },
    onKeyDownCapture: (event: React.KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return
      if (!event.repeat) begin(event.target, "key", true)
      else if (!endPrevious.current) begin(event.target, "key", false)
    },
  }
}

export { usePressOrigin }
