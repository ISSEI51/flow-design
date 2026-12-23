import { useEffect, useRef, useState, type MouseEvent } from "react"
import { Command, CommandCollection, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { matchesSearch, normalizeSearchText } from "@/lib/search"
import type { Locale } from "./content"
import { SearchFailure } from "./search-failure"
import { fileFailed, type FileFailure } from "./site-files"

type Entry = { value: string; label: string; title?: string; keywords: string[]; names?: string[]; searchTerms?: string[]; text?: string[]; href: string; locale: Locale }
function resultTitle(entry: Entry): string {
  return entry.title ?? entry.label.replace(/ \| (?:Gallery \| Flow Design|Flow Design Docs|Flow Design)$/, "")
}
function resultContext(entry: Entry): string | null {
  if (entry.label.endsWith(" | Gallery | Flow Design")) return "Gallery"
  if (entry.label.endsWith(" | Flow Design Docs")) return "Docs"
  if (entry.value.startsWith("source:")) return entry.locale === "ja" ? "資料" : "Docs"
  if (entry.href === `/flow-design/${entry.locale}/theme-builder/`) return entry.locale === "ja" ? "ツール" : "Tool"
  return null
}
// Pages whose name matches come first: the same as the query, then starting with it, then containing it; the shown title counts before
// the other names. Then follow pages with a matching search term, in the same order, and then pages that only mention the query.
// The heading of a section can be a whole sentence, so a section that only contains the query follows the pages and precedes the mentions.
function nameRank(entry: Entry, query: string): number {
  const text = normalizeSearchText(query)
  const match = (names: string[]) => {
    const normalized = names.map(normalizeSearchText)
    return normalized.includes(text) ? 0 : normalized.some((name) => name.startsWith(text)) ? 1 : matchesSearch(names, query) ? 2 : 3
  }
  const name = Math.min(match([resultTitle(entry), entry.label]) * 2, match(entry.names ?? []) * 2 + 1)
  if (name >= 4 && entry.href.includes("#")) return name < 6 ? 8.5 : 9
  return name < 6 ? name : 6 + match(entry.searchTerms ?? [])
}
// Pressing the icon, padding, group heading or empty list area would move DOM focus to the dialog or the listbox, and typed text would be lost.
// Options already keep focus in the input; this does the same for the rest of the dialog, so the input stays the only focused element.
function keepInputFocus(event: MouseEvent<HTMLDivElement>) {
  if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
}
export function SearchDialog({ open, onOpenChange, locale }: { open: boolean; onOpenChange: (open: boolean) => void; locale: Locale }) {
  const [loaded, setEntries] = useState<Entry[]>()
  const entries = loaded ?? []
  const [failure, setFailure] = useState<FileFailure>()
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState("")
  const composing = useRef(false)
  useEffect(() => { if (open) { setFailure(undefined); setQuery("") } }, [open])
  useEffect(() => {
    if (!open) return
    let active = true
    fetch(`${import.meta.env.BASE_URL}search-index.json`)
      .then((response) => { if (!response.ok) throw new Error("Index unavailable"); return response.json() as Promise<Entry[]> })
      .then((items) => { if (!active) return; setFailure(undefined); setEntries(items.map((entry) => ({ ...entry, keywords: [...entry.keywords, ...(entry.names ?? []), ...(entry.searchTerms ?? []), ...(entry.text ?? [])] }))) })
      .catch(async () => { const failure = await fileFailed("press"); if (active) setFailure(failure) })
    return () => { active = false }
  }, [open, attempt])
  // After a failure, each change of the text tries again, so the reader does not have to type it again.
  const changeQuery = (next: string) => { setQuery(next); if (failure && next) setAttempt((value) => value + 1) }
  const sorted = entries.map((entry) => ({ entry, rank: nameRank(entry, query) }))
    .sort((a, b) => Number(b.entry.locale === locale) - Number(a.entry.locale === locale) || a.rank - b.rank).map(({ entry }) => entry)
  const destinations = new Map<string, Set<string>>()
  for (const entry of sorted) {
    const key = `${entry.locale}\0${resultTitle(entry)}`
    if (!destinations.has(key)) destinations.set(key, new Set())
    destinations.get(key)?.add(entry.href)
  }
  return <CommandDialog open={open} onOpenChange={onOpenChange} className="site-search" title={locale === "ja" ? "サイト内検索" : "Site search"} description={locale === "ja" ? "資料を検索します。矢印キーで選び、Enter で開きます。" : "Search documentation. Use arrow keys to select and Enter to open."}>
    {/* Hover does not move the current option: aria-activedescendant follows the arrow keys only, and hover has its own quieter surface. */}
    <Command items={sorted} highlightItemOnHover={false} onValueChange={changeQuery}><div className="contents" onMouseDown={keepInputFocus}>
      <CommandInput autoFocus placeholder={locale === "ja" ? "資料を検索" : "Search documentation"} aria-label={locale === "ja" ? "資料を検索" : "Search documentation"}
        onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
        onKeyDownCapture={(event) => {
          if (event.key === "Enter" && (composing.current || event.nativeEvent.isComposing || event.keyCode === 229 || event.nativeEvent.which === 229)) {
            event.stopPropagation()
          }
        }} />
      <CommandEmpty>{failure ? <SearchFailure failure={failure} locale={locale}/> : loaded && (locale === "ja" ? "結果がありません。" : "No results.")}</CommandEmpty>
      <CommandList>
        <CommandGroup heading={locale === "ja" ? "ページと資料" : "Pages and documents"}><CommandCollection>{(entry: Entry) => {
          const context = (destinations.get(`${entry.locale}\0${resultTitle(entry)}`)?.size ?? 0) > 1 ? resultContext(entry) : null
          return <CommandItem key={entry.value} value={entry} render={(props, state) => <div {...props} aria-selected={state.highlighted || undefined} />} onSelect={() => { onOpenChange(false); window.location.assign(entry.href) }}><span lang={entry.locale}>{resultTitle(entry)}</span>{context && <small className="site-search-context" lang={entry.locale}>{context}</small>}{entry.locale !== locale && <small className="site-search-language" lang={entry.locale}>{entry.locale === "ja" ? "日本語" : "English"}</small>}</CommandItem>
        }}</CommandCollection></CommandGroup>
      </CommandList>
    </div></Command>
  </CommandDialog>
}
