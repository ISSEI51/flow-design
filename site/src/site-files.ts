import type { Locale } from "./content"

/**
 * What to do when a file of the site cannot be loaded. The names of scripts and CSS contain a hash, and a deployment removes the files
 * of the previous one, so a page that is older than the last deployment asks for files that no longer exist.
 *
 * recoverFiles runs in the head of the first HTML (postbuild.mjs), because the script of the page can be the missing file. After a
 * failure it asks the server for the HTML of this page:
 * - No answer: the network is lost ("offline"). The page stays, and the control that needed the file says so and can be pressed again.
 * - The HTML names files that this page does not have: there is a new version ("updated"). The page reloads by itself, or the control
 *   offers the reload.
 * - Otherwise the file is missing on the server ("missing"), and a reload would not help.
 *
 * Two rules limit the automatic reload:
 * - One in 10 minutes in a tab, the time that GitHub Pages lets a browser keep a file. The time is written to sessionStorage before the
 *   reload, so no server answer can cause a loop. When storage is blocked, there is no automatic reload.
 * - None after the reader has done anything on the page. Only the scroll position comes back, and a press on Search, which then opens it.
 */
export type FileFailure = "offline" | "updated" | "missing"
/** press: Search needed the file. start: a script of the page. file: its CSS, an image or a preview. */
type FailedFile = "press" | "start" | "file"
type SavedReload = { search: boolean; hash: string; top: number }
declare global {
  interface Window {
    flowFiles?: {
      /** Reloads the page, or tells why the file failed. */
      failed: (file: FailedFile) => Promise<FileFailure>
      /** The reload that the reader chose. search: opens the search afterwards. */
      reload: (search: boolean) => void
      startFailed: () => Promise<void>
      started: () => void
      /** The files of the search, which is loaded when the reader opens it. */
      search: string[]
    }
  }
}

/** Self-contained: postbuild.mjs writes the source of this function into every page. */
export function recoverFiles(search: string[]) {
  const root = document.documentElement
  const trigger = () => document.querySelector<HTMLElement>(".search-trigger")

  let used: "" | "search" | "other" = ""
  const use = () => { used = "other" }
  addEventListener("input", use, true)
  addEventListener("click", (event) => {
    const control = (event.target as Element).closest?.("button, summary")
    if (control) used = control === trigger() && used !== "other" ? "search" : "other"
  }, true)
  // Only the position of the page itself comes back after a reload.
  addEventListener("scroll", (event) => { if (event.target !== document) use() }, true)
  // What the reader does inside a preview stays in its frame; the page only loses the focus to it.
  addEventListener("blur", () => { if (document.activeElement?.tagName === "IFRAME") use() })
  /** search: the reader has pressed Search, and it has not opened. */
  const canLeave = (search: boolean) => {
    const active = document.activeElement
    return (!used || (search && used === "search")) && getSelection()?.isCollapsed !== false
      && (!active || active === document.body || (search && active === trigger()))
  }
  const isFirstReload = () => {
    const recent = () => Math.abs(Date.now() - Number(sessionStorage.getItem("flow-design-reload"))) < 600_000
    try {
      if (recent()) return false
      sessionStorage.setItem("flow-design-reload", String(Date.now()))
      return recent()
    } catch { return false }
  }

  // If the page is still here after 15 seconds, because the reader has stopped the reload, Search works again. The server has just
  // answered within 10 seconds (readHtml), so a reload that takes longer is rare.
  let leaving: Promise<void> | undefined
  let hash = ""
  const reload = (search: boolean) => {
    // The browser would restore the position too late: the search that opens again stops it. Released Safari would also go to the
    // fragment instead, so the address has none during the reload. history.state stays with the page also when storage is blocked.
    history.scrollRestoration = "manual"
    hash = location.hash || hash
    const flowReload: SavedReload = { search, hash, top: scrollY }
    history.replaceState({ ...history.state, flowReload }, "", location.pathname + location.search)
    location.reload()
    leaving = new Promise((done) => setTimeout(() => { leaving = undefined; done() }, 15_000))
  }
  // Goes to the position before the reload, first with the whole HTML and then with the CSS, unless the reader has scrolled.
  let top: number | undefined
  let placed: number | undefined
  const place = () => {
    if (top === undefined || (placed !== undefined && Math.abs(scrollY - placed) > 1)) return
    scrollTo({ top, behavior: "instant" })
    placed = scrollY
  }
  document.addEventListener("DOMContentLoaded", () => {
    const last = (history.state as { flowReload?: SavedReload } | null)?.flowReload
    if (!last) return
    history.replaceState({ ...history.state, flowReload: undefined }, "")
    top = last.top
    hash = last.hash
    // When the CSS changes the page above this position, the browser would move the page with it, which is no scroll of the reader.
    document.documentElement.style.overflowAnchor = "none"
    place()
    const search = trigger()
    if (last.search && search) window.flowEarlyActions?.set(search, { element: search })
    // Until its load event, Safari would still go to a fragment that comes back.
    addEventListener("load", () => setTimeout(() => {
      history.scrollRestoration = "auto"
      if (hash && !location.hash) history.replaceState(history.state, "", hash)
    }), { once: true })
  })

  // Files that fail together share the request. "" when the server has no such page.
  let newestHtml: Promise<string> | undefined
  const readHtml = async () => {
    const response = await fetch(location.pathname, { cache: "reload", signal: AbortSignal.timeout(10_000) })
    return response.ok ? response.text() : ""
  }
  const ask = async (file: FailedFile): Promise<FileFailure> => {
    try {
      const html = await (newestHtml ??= readHtml().finally(() => { newestHtml = undefined }))
      const names = html.match(/\/flow-design\/assets\/[\w.-]+/g) ?? []
      if (names.some((name) => !root.outerHTML.includes(name))) return "updated"
      // Nothing runs before the start, so a reload is the way to start when the network is back.
      if (file === "start" && names.length && (await Promise.all(names.map((name) => fetch(name)))).every(({ ok }) => ok)) return "updated"
      return "missing"
    } catch { return "offline" }
  }
  const failed = async (file: FailedFile): Promise<FileFailure> => {
    if (!leaving) {
      const failure = await ask(file)
      // The first HTML records a press on Search until React starts.
      const search = file === "press" || window.flowEarlyActions?.has(trigger()!) === true
      if (!leaving) {
        if (failure !== "updated" || !canLeave(search) || !isFirstReload()) return failure
        try { reload(search) } catch { return failure }
      }
    }
    await leaving
    return "updated"
  }

  // Without a press, a file is tried again when the network or the reader is back, and before that after 2, 4, 8, 16, 32 and 64 seconds.
  const waiting = new Set<() => void>()
  let delay = 2_000
  let timer: ReturnType<typeof setTimeout> | undefined
  const tryAgain = () => { clearTimeout(timer); timer = undefined; const all = [...waiting]; waiting.clear(); for (const run of all) run() }
  const later = (run: () => void) => {
    waiting.add(run)
    if (delay <= 64_000) timer ??= setTimeout(() => { delay *= 2; tryAgain() }, delay)
  }
  const back = () => { if (!document.hidden) { delay = 2_000; tryAgain() } }
  addEventListener("online", back)
  document.addEventListener("visibilitychange", back)

  // The CSS for data-scripts is in the head (postbuild.mjs): it hides what needs the scripts and keeps its space.
  const showWithoutScripts = () => {
    if (root.dataset.scripts) return
    root.dataset.scripts = "failed"
    const early = window.flowEarlyActions
    // The controls are hidden, so a press must not take effect much later. What the reader typed stays.
    for (const [element, { value, checked }] of early ?? []) if (value === undefined && checked === undefined) early!.delete(element)
    if (used === "search") used = ""
    for (const image of document.querySelectorAll("#root .gallery-stage noscript")) image.insertAdjacentHTML("afterend", image.textContent!)
    const menu = document.querySelector<HTMLElement>(".mobile-menu-button")
    const links = document.getElementById("mobile-nav")
    menu?.addEventListener("click", () => {
      links!.hidden = !links!.hidden
      menu.setAttribute("aria-expanded", String(!links!.hidden))
      if (links!.hidden) early?.delete(menu)
    })
  }
  // The same place and look as the message of the search. It closes with Escape or a click elsewhere, and does not come back.
  let offered = false
  const offerReload = () => {
    if (offered) return
    offered = true
    const ja = root.lang === "ja"
    const place = document.createElement("div")
    place.className = "search-failure-place"
    const box = document.createElement("div")
    box.className = "search-failure border bg-popover shadow-popover"
    if (document.querySelector(".header-inner")?.hasAttribute("data-surface")) box.dataset.surface = "glass"
    box.role = "alert"
    box.textContent = ja ? "操作するにはページを再読み込みしてください。入力や選択は失われる場合があります。" : "Reload the page to use its controls. What you entered here may be lost."
    const button = document.createElement("button")
    button.textContent = ja ? "再読み込み" : "Reload"
    button.onclick = () => reload(false)
    box.append(button)
    place.append(box)
    document.querySelector(".site-header")!.after(place)
    addEventListener("click", ({ target }) => { if (!box.contains(target as Node)) place.remove() })
    addEventListener("keydown", ({ key }) => { if (key === "Escape") place.remove() })
  }
  const startFailed = async () => {
    const failure = await failed("start")
    if (document.readyState === "loading") await new Promise((done) => document.addEventListener("DOMContentLoaded", done, { once: true }))
    showWithoutScripts()
    if (failure === "updated") offerReload()
    later(startFailed)
  }

  addEventListener("error", (event) => {
    const file = event.target
    // Browser extensions add files of their own.
    if (!(file instanceof Element) || !(file.getAttribute("src") ?? file.getAttribute("href"))?.startsWith("/flow-design/")) return
    if (file instanceof HTMLScriptElement) void startFailed()
    else if (file instanceof HTMLLinkElement && file.rel === "stylesheet") {
      void failed("file").then(() => later(() => file.replaceWith(file.cloneNode())))
    } else if (file instanceof HTMLImageElement) void failed("file").then(() => later(() => { file.src = file.src }))
  }, true)

  window.flowFiles = { failed, reload, startFailed, search, started: () => { place(); document.documentElement.style.overflowAnchor = "" } }
}

/** The development server has no first HTML, and its files have no hash. */
export const fileFailed = (file: FailedFile): Promise<FileFailure> => window.flowFiles?.failed(file) ?? Promise.resolve("missing")

/** Released Safari never loads a module again after a failure, so fetch() tries the files first. import() then takes them from the cache;
 * a browser that keeps no cache loads them twice. */
export async function loadSearch() {
  await Promise.all((window.flowFiles?.search ?? []).map(async (file) => {
    const response = await fetch(file)
    if (!response.ok) throw new Error(`${file}: ${response.status}`)
    await response.arrayBuffer()
  }))
  return (await import("./search")).SearchDialog
}

const messages: Record<FileFailure, Record<Locale, string>> = {
  offline: { ja: "検索を読み込めませんでした。接続を確認してください。", en: "Search could not load. Check your connection." },
  missing: { ja: "検索を読み込めませんでした。しばらくしてからお試しください。", en: "Search could not load. Try again later." },
  updated: { ja: "検索するにはページを再読み込みしてください。入力や選択は失われる場合があります。", en: "Reload the page to search. What you entered here may be lost." },
}
export const searchFailureText = (failure: FileFailure, locale: Locale) => messages[failure][locale]
