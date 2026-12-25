import { Component, useEffect, type ReactNode } from "react"
import { SurfaceElement } from "@/lib/surface"
import type { Locale } from "./content"
import { searchFailureText, type FileFailure } from "./site-files"

/** Says why the search did not open. onClose: the message lies over the page, and closes with Escape or a click elsewhere. */
export function SearchFailure({ failure, locale, onClose }: { failure: FileFailure; locale: Locale; onClose?: () => void }) {
  useEffect(() => {
    if (!onClose) return
    // In the full screen view of the Gallery, the first Escape closes only the message.
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onClose() } }
    const onClick = (event: MouseEvent) => { if (!(event.target as Element).closest(".search-failure")) onClose() }
    document.addEventListener("keydown", onKeyDown, true)
    document.addEventListener("click", onClick)
    return () => { document.removeEventListener("keydown", onKeyDown, true); document.removeEventListener("click", onClick) }
  }, [onClose])
  const content = <>{searchFailureText(failure, locale)}{failure === "updated" && <button type="button" onClick={() => window.flowFiles?.reload(true)}>{locale === "ja" ? "再読み込み" : "Reload"}</button>}</>
  return onClose ? <SurfaceElement as="div" group="menu" className="search-failure border bg-popover shadow-popover" role="alert">{content}</SurfaceElement> : <div>{content}</div>
}

/** A file of another version can also fail while it renders. Without a boundary, React would then remove the whole page. */
export class FileBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onError() }
  render() { return this.state.failed ? null : this.props.children }
}
