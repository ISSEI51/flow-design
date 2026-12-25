import * as React from "react"

const useIsomorphicLayoutEffect = typeof window === "undefined" ? React.useEffect : React.useLayoutEffect

// App Shell の overlay で、main に重ねる要素（AppShellHeader、BottomNav）の高さを、App Shell の CSS 変数に設定する。
// main は、この値を上下の余白とスクロールの余白に使い、内容とフォーカスした要素をパネルの下に隠さない。
// 要素が表示されない間（display: none）は 0px にする。overlay のない App Shell と、App Shell の外では何もしない。
export function useCoverHeight(ref: React.RefObject<HTMLElement | null>, name: "--app-shell-cover-top" | "--app-shell-cover-bottom") {
  const [shell, setShell] = React.useState<HTMLElement | null>(null)
  // overlay は App Shell の再描画で変わる。描画のたびに調べ、同じ場合は描画し直さない
  useIsomorphicLayoutEffect(() => {
    setShell(ref.current?.closest<HTMLElement>("[data-app-shell][data-overlay]") ?? null)
  })
  useIsomorphicLayoutEffect(() => {
    const el = ref.current
    if (!shell || !el) return
    let frame = 0
    const apply = () => shell.style.setProperty(name, `${Math.ceil(el.getBoundingClientRect().height)}px`)
    apply()
    // 変数を変えると main の余白も変わる。通知の中で変えると、main の内容を観察する処理への通知が同じ描画に収まらず、
    // ブラウザが window の error を発生させるため、次の描画の前に設定する
    const size = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(apply)
    })
    // 枠と余白を含む高さの変化（Safe Area の余白だけが変わる場合）にも追従する
    size.observe(el, { box: "border-box" })
    return () => {
      cancelAnimationFrame(frame)
      size.disconnect()
      shell.style.removeProperty(name)
    }
  }, [shell, ref, name])
}
