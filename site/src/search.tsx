import { useEffect, useRef, useState } from "react"
import { Command, CommandCollection, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import type { Locale } from "./content"

type Entry = { value: string; label: string; keywords: string[]; href: string; locale: Locale }
function resultTitle(label: string): string {
  return label.replace(/ \| (?:Gallery \| Flow Design|Flow Design Docs|Flow Design)$/, "")
}
export function SearchDialog({ open, onOpenChange, locale }: { open: boolean; onOpenChange: (open: boolean) => void; locale: Locale }) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [error, setError] = useState(false)
  const composing = useRef(false)
  useEffect(() => {
    if (!open) return
    let active = true
    setError(false)
    fetch(`${import.meta.env.BASE_URL}search-index.json`)
      .then((response) => { if (!response.ok) throw new Error("Index unavailable"); return response.json() as Promise<Entry[]> })
      .then((items) => { if (active) setEntries(items) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [open])
  const sorted = [...entries].sort((a, b) => Number(b.locale === locale) - Number(a.locale === locale))
  return <CommandDialog open={open} onOpenChange={onOpenChange} className="site-search" title={locale === "ja" ? "サイト内検索" : "Site search"} description={locale === "ja" ? "資料を検索します。矢印キーで選び、Enterで開きます。" : "Search documentation. Use arrow keys to select and Enter to open."}>
    <Command items={sorted}>
      <CommandInput autoFocus placeholder={locale === "ja" ? "資料を検索" : "Search documentation"} aria-label={locale === "ja" ? "資料を検索" : "Search documentation"}
        onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
        onKeyDownCapture={(event) => {
          if (event.key === "Enter" && (composing.current || event.nativeEvent.isComposing || event.keyCode === 229 || event.nativeEvent.which === 229)) {
            event.stopPropagation()
          }
        }} />
      <CommandEmpty>{error ? (locale === "ja" ? "検索データを読み込めませんでした。" : "Search index could not be loaded.") : (locale === "ja" ? "結果がありません。" : "No results.")}</CommandEmpty>
      <CommandList>
        <CommandGroup heading={locale === "ja" ? "ページと資料" : "Pages and documents"}><CommandCollection>{(entry: Entry) => <CommandItem key={entry.value} value={entry} onSelect={() => { onOpenChange(false); window.location.assign(entry.href) }}><span lang={entry.locale}>{resultTitle(entry.label)}</span>{entry.locale !== locale && <small className="site-search-language" lang={entry.locale}>{entry.locale === "ja" ? "日本語" : "English"}</small>}</CommandItem>}</CommandCollection></CommandGroup>
      </CommandList>
    </Command>
  </CommandDialog>
}
