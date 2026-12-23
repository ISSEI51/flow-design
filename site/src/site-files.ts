import type { Locale } from "./content"

/**
 * What to do when a file of the site cannot be loaded. The names of scripts and CSS contain a hash, and a deployment removes the files
 * of the previous one, so a page that is older than the last deployment asks for files that no longer exist.
 *
 * recoverFiles runs in the head of the first HTML (postbuild.mjs), because the script of the page can be the missing file. After a
 * failure it asks the server for the HTML of this page:
 * - No answer: the network is lost ("offline"). The page stays, and the control that needed the file says so and can be pressed again.
 * - The HTML names files that this page does not have: there is a new version ("updated"). The page reloads, which keeps the address and
 *   the scroll position, and then repeats what the reader pressed. It does not reload when the reader would lose something; the control
 *   then offers the reload.
 * - Otherwise the file is missing on the server ("missing"), and a reload would not help.
 *
 * history.state remembers a reload, because it stays with the page also when storage is blocked. A press can reload again after a
 * minute. A script or CSS that fails while the page loads can do it again only if the page has started since. An image or a preview,
 * which loads without a press, can do it once. So no server answer can cause a loop.
 */
export type FileFailure = "offline" | "updated" | "missing"
/** press: a control needed the file. start: a script of the page. style: its CSS. file: an image or a preview. */
type FailedFile = "press" | "start" | "style" | "file"
type SavedAction = { name: string; value?: string; checked?: boolean }
type SavedReload = { at: number; started?: boolean; actions?: SavedAction[]; hash?: string; top?: number }
declare global {
  interface Window {
    flowFiles?: {
      /** Reloads the page, and then never settles, or tells why the file failed. */
      failed: (file: FailedFile) => Promise<FileFailure>
      /** The reload that the reader chose. */
      reload: () => void
      startFailed: () => Promise<void>
      started: () => void
      /** The reader has chosen something that a reload would lose. */
      keep: () => void
      /** The files of the search, which is loaded when the reader opens it. */
      search: string[]
    }
  }
}

/** Self-contained: postbuild.mjs writes the source of this function into every page. */
export function recoverFiles(search: string[]) {
  const root = document.documentElement
  const saved = () => (history.state as { flowReload?: SavedReload } | null)?.flowReload
  const save = (reload: SavedReload, url = "") => history.replaceState({ ...history.state, flowReload: reload }, "", url)
  const controls = () => [...document.querySelectorAll<HTMLElement>("#root :is(button:not(.copy-button), input, select)")]
  const nameOf = (control: HTMLElement) => [control.tagName, control.id, control.getAttribute("aria-label") ?? (control.tagName === "BUTTON" ? control : control.parentElement!).textContent].join()

  let kept = false
  addEventListener("input", (event) => { if ((event.target as Element).closest?.("#main")) kept = true }, true)
  addEventListener("click", (event) => { if ((event.target as Element).closest?.("#main :is(button:not(.copy-button), summary)")) kept = true }, true)
  // What the reader does inside a preview stays in its frame; the page only loses the focus to it.
  addEventListener("blur", () => { if (document.activeElement?.tagName === "IFRAME") kept = true })
  const canLeave = (file: FailedFile) => file === "start" ? !document.querySelector("#root details[open]")
    : !kept && ![...document.querySelectorAll<HTMLInputElement>("[role=dialog] input")].some((input) => input.value) && (file === "press" || getSelection()?.isCollapsed !== false)
  const canReload = (file: FailedFile) => {
    const last = saved()
    return !last || (file === "press" ? Date.now() - last.at > 60_000 : file !== "file" && last.started === true)
  }

  let leaving = false
  const reload = (file: FailedFile) => {
    // Empty after React has started.
    const early = file === "start" || file === "style" ? [...window.flowEarlyActions?.values() ?? []].filter(({ element }) => controls().includes(element))
      : file === "press" || document.querySelector(".site-search") ? [{ element: document.querySelector<HTMLElement>(".search-trigger")!, value: undefined, checked: undefined }] : []
    // The browser would restore the position too late: the search that opens again stops it. Released Safari would also go to the
    // fragment instead, so the address has none during the reload.
    history.scrollRestoration = "manual"
    save({ at: Date.now(), hash: location.hash, top: scrollY, actions: early.map(({ element, value, checked }) => ({ name: nameOf(element), value, checked })) }, location.pathname + location.search)
    leaving = true
    location.reload()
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
    const last = saved()
    if (!last?.actions) return
    top = last.top
    place()
    for (const { name, value, checked } of last.actions) {
      const element = controls().find((control) => nameOf(control) === name)
      if (element) window.flowEarlyActions?.set(element, { element, value, checked })
    }
    save({ at: last.at })
    // Until its load event, Safari would still go to a fragment that comes back.
    addEventListener("load", () => setTimeout(() => {
      history.scrollRestoration = "auto"
      if (last.hash && !location.hash) history.replaceState(history.state, "", last.hash)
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
  const failed = async (file: FailedFile) => {
    const failure = leaving ? "updated" : await ask(file)
    if (!leaving) {
      if (failure !== "updated" || !canLeave(file) || !canReload(file)) return failure
      try { reload(file) } catch { return failure }
    }
    return new Promise<never>(() => {})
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
    for (const image of document.querySelectorAll("#root .gallery-stage noscript")) image.insertAdjacentHTML("afterend", image.textContent!)
    const menu = document.querySelector<HTMLElement>(".mobile-menu-button")
    const links = document.getElementById("mobile-nav")
    menu?.addEventListener("click", () => {
      links!.hidden = !links!.hidden
      menu.setAttribute("aria-expanded", String(!links!.hidden))
      if (links!.hidden) early?.delete(menu)
    })
  }
  const startFailed = async () => {
    await failed("start")
    if (document.readyState === "loading") await new Promise((done) => document.addEventListener("DOMContentLoaded", done, { once: true }))
    showWithoutScripts()
    later(startFailed)
  }

  let styled = true
  addEventListener("error", (event) => {
    const file = event.target
    // Browser extensions add files of their own.
    if (!(file instanceof Element) || !(file.getAttribute("src") ?? file.getAttribute("href"))?.startsWith("/flow-design/")) return
    if (file instanceof HTMLScriptElement) void startFailed()
    else if (file instanceof HTMLLinkElement && file.rel === "stylesheet") {
      styled = false
      void failed("style").then(() => later(() => file.replaceWith(file.cloneNode())))
    } else if (file instanceof HTMLImageElement) void failed("file").then(() => later(() => { file.src = file.src }))
  }, true)

  window.flowFiles = {
    failed, reload: () => reload("press"), startFailed, search,
    started: () => { place(); const last = saved(); if (last && styled) save({ ...last, started: true }) },
    keep: () => { kept = true },
  }
}

/** The development server has no first HTML, and its files have no hash. */
export const fileFailed = (file: FailedFile): Promise<FileFailure> => window.flowFiles?.failed(file) ?? Promise.resolve("missing")

/** Released Safari never loads a module again after a failure. So the files come into the cache first, and import() then finds them. */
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
