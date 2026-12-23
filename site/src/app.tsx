import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentType } from "react"
import { Globe2, Menu, Moon, Search, Sun } from "lucide-react"
import { commandShortcutLabel, useCommandShortcut } from "@/components/ui/command-shortcut"
import { pageUrl, pages, type routeFromPath, type Locale, type SitePage } from "./content"
import { applyTheme, preferredLocale, savedTheme, saveLocale, saveTheme, subscribeSystemTheme, systemTheme, type SiteTheme } from "./preferences"
import { useEarlyActions, useHydrated } from "./hydration"
import { fileFailed, loadSearch, type FileFailure } from "./site-files"
import { FileBoundary, SearchFailure } from "./search-failure"
import { HomeContent, PhilosophyContent } from "./website-content"
import "./website.css"

type SearchDialog = Awaited<ReturnType<typeof loadSearch>>
const github = "https://github.com/ISSEI51/flow-design"
const labels = { ja: { philosophy: "Philosophy", docs: "Docs", gallery: "Gallery", "docs-agent-skills": "Agent Skills", search: "検索", theme: "ダークモード", menu: "メニュー", github: "GitHub" }, en: { philosophy: "Philosophy", docs: "Docs", gallery: "Gallery", "docs-agent-skills": "Agent Skills", search: "Search", theme: "Dark mode", menu: "Menu", github: "GitHub" } }
const heroLines: Partial<Record<SitePage["id"], Partial<Record<Locale, string[]>>>> = {
  home: { ja: ["画面ではなく、", "目的からゴールまでを", "デザインする。"], en: ["Design the journey, ", "not just the interface."] },
  philosophy: { ja: ["考えなくても", "わかる。"] },
  gallery: { ja: ["完成した画面を", "体験する。"] },
  "theme-builder": { ja: ["製品らしさを、", "確かな基準から。"] },
}

type NavPage = "philosophy" | "docs" | "gallery" | "docs-agent-skills"
function navCurrent(pageId: SitePage["id"], id: NavPage): "page" | "location" | undefined {
  if (pageId === id) return "page"
  // Agent Skills is a Docs page by its address, but has its own entry.
  if (id === "docs" && pageId !== "docs-agent-skills" && (pageId.startsWith("docs-") || pageId === "changelog")) return "location"
  if (id === "gallery" && pageId.startsWith("gallery-")) return "location"
  return undefined
}

function GitHubLink({ locale }: { locale: Locale }) {
  return <a className="github-nav-link" href={github} target="_blank" rel="noreferrer"><span className="github-mark" aria-hidden="true"><img className="github-mark-light" src="/flow-design/brand/GitHub_Invertocat_Black.svg" width="18" height="18" alt=""/><img className="github-mark-dark" src="/flow-design/brand/GitHub_Invertocat_White.svg" width="18" height="18" alt=""/></span>GitHub<span className="sr-only"> ({locale === "ja" ? "新しいタブ" : "new tab"})</span></a>
}

export type PageContent = ComponentType<{ page: SitePage; locale: Locale; theme: SiteTheme }>

export function App({ route, PageContent }: { route: ReturnType<typeof routeFromPath>; PageContent?: PageContent }) {
  const locale: Locale = route?.locale ?? preferredLocale(window.location.pathname)
  const page = route?.page ?? pages[0]
  const copy = page[locale]
  const hydrated = useHydrated()
  useEarlyActions(hydrated)
  const [chosenTheme, setChosenTheme] = useState<SiteTheme>()
  const browserTheme = useSyncExternalStore(subscribeSystemTheme, systemTheme, () => "light" as const)
  const themePreference = chosenTheme ?? (hydrated ? savedTheme() : "system")
  const theme = themePreference === "system" ? browserTheme : themePreference
  const dark = theme === "dark"
  const themeAction = dark
    ? locale === "ja" ? "ライトモードに切り替える" : "Switch to light mode"
    : locale === "ja" ? "ダークモードに切り替える" : "Switch to dark mode"
  const [searchOpen, setSearchOpen] = useState(false)
  const [SearchDialog, setSearchDialog] = useState<SearchDialog>()
  const [searchFailure, setSearchFailure] = useState<FileFailure>()
  const searchReturnFocus = useRef<HTMLElement | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const searchFailed = async () => {
    setSearchDialog(undefined)
    setSearchFailure(await fileFailed("press"))
    setSearchOpen(false)
  }
  const openSearch = (trigger?: HTMLElement) => {
    if (searchOpen) return
    const active = document.activeElement
    searchReturnFocus.current = trigger ?? (active instanceof HTMLElement && active !== document.body ? active : document.querySelector<HTMLElement>(".search-trigger"))
    setSearchFailure(undefined)
    setSearchOpen(true)
    if (!SearchDialog) loadSearch().then((loaded) => setSearchDialog(() => loaded), searchFailed)
  }
  // The page keeps its position, also when the keyboard opened the search far below the header.
  const changeSearchOpen = (next: boolean) => { setSearchOpen(next); if (!next) window.setTimeout(() => searchReturnFocus.current?.focus({ preventScroll: true }), 0) }
  // setBrowserValues writes the label for macOS into the first HTML.
  const shortcutLabel = hydrated ? commandShortcutLabel() : "Ctrl+K"
  useCommandShortcut(() => openSearch())
  useEffect(() => {
    if (!route) window.location.replace(pageUrl(locale, "home"))
  }, [locale, route])
  // The script in the head of the first HTML has already applied the theme.
  useLayoutEffect(() => { if (hydrated) applyTheme(theme) }, [hydrated, theme])
  const changeLocale = (next: Locale) => { saveLocale(next); window.location.assign(pageUrl(next, page.id)) }
  const toggleTheme = () => {
    const next = dark ? "light" : "dark"
    setChosenTheme(next)
    saveTheme(next)
  }
  const nav: NavPage[] = ["philosophy", "docs", "gallery", "docs-agent-skills"]
  const isThemeBuilder = page.id === "theme-builder"
  return <>
    <a className="skip-link" href="#main">{locale === "ja" ? "本文へ移動" : "Skip to content"}</a>
    <header className="site-header"><div className="header-inner">
      <a className="wordmark" href={pageUrl(locale, "home")} aria-current={page.id === "home" ? "page" : undefined}>Flow Design</a>
      <nav className="desktop-nav" aria-label={locale === "ja" ? "メインナビゲーション" : "Main navigation"}>{nav.map((id) => <a key={id} href={pageUrl(locale, id)} aria-current={navCurrent(page.id, id)}>{labels[locale][id]}</a>)}<GitHubLink locale={locale}/></nav>
      <div className="header-actions" data-needs-js><button type="button" className="search-trigger" aria-label={labels[locale].search} onClick={(event) => openSearch(event.currentTarget)}><Search size={18} aria-hidden="true"/><span>{labels[locale].search}</span><kbd suppressHydrationWarning>{shortcutLabel}</kbd></button>
        <label className="locale-control"><Globe2 size={18} aria-hidden="true"/><span className="sr-only">{locale === "ja" ? "言語" : "Language"}</span><select aria-label={locale === "ja" ? "言語" : "Language"} value={locale} onChange={(event) => changeLocale(event.target.value as Locale)}><option value="ja">日本語</option><option value="en">English</option></select></label>
        <button className="icon-button" type="button" onClick={toggleTheme} aria-label={labels[locale].theme} aria-pressed={dark} title={themeAction}><Moon className="theme-icon-dark" size={18} aria-hidden="true"/><Sun className="theme-icon-light" size={18} aria-hidden="true"/></button>
        <button className="icon-button mobile-menu-button" type="button" aria-label={labels[locale].menu} aria-expanded={menuOpen} aria-controls="mobile-nav" onClick={() => setMenuOpen((value) => !value)}><Menu size={20} aria-hidden="true"/></button>
      </div>
    </div><nav id="mobile-nav" className="mobile-nav" hidden={!menuOpen} aria-label={locale === "ja" ? "モバイルナビゲーション" : "Mobile navigation"}>{nav.map((id) => <a key={id} href={pageUrl(locale, id)} aria-current={navCurrent(page.id, id)}>{labels[locale][id]}</a>)}<GitHubLink locale={locale}/></nav><noscript><nav className="mobile-nav" aria-label={locale === "ja" ? "モバイルナビゲーション" : "Mobile navigation"}>{nav.map((id) => <a key={id} href={pageUrl(locale, id)} aria-current={navCurrent(page.id, id)}>{labels[locale][id]}</a>)}<GitHubLink locale={locale}/></nav></noscript></header>
    {searchFailure && <div className="search-failure-place"><SearchFailure className="search-failure" failure={searchFailure} locale={locale} onClose={() => setSearchFailure(undefined)}/></div>}
    <main id="main" className="main">{PageContent && !isThemeBuilder ? <PageContent page={page} locale={locale} theme={theme}/> : <><div className={isThemeBuilder ? "hero hero-builder" : page.id === "home" ? "hero hero-home" : page.id === "philosophy" ? "hero hero-philosophy" : "hero"}>{page.id !== "home" && <p className="eyebrow">{copy.eyebrow}<span className="eyebrow-rule"/></p>}<h1 aria-label={heroLines[page.id]?.[locale] ? copy.heading : undefined}>{heroLines[page.id]?.[locale]?.map((line) => <span className="hero-line" key={line}>{line}</span>) ?? copy.heading}</h1><p className="intro">{copy.body}</p><div className="hero-links">{copy.links.map((link) => <a key={link.label} href={link.target ? pageUrl(locale, link.target) : link.external}>{link.label}<span aria-hidden="true">{link.target ? "→" : "↗"}</span></a>)}</div></div>
      {PageContent ? <PageContent page={page} locale={locale} theme={theme}/> : page.id === "home" ? <HomeContent locale={locale}/> : page.id === "philosophy" ? <PhilosophyContent locale={locale}/> : <section className="foundation" aria-label={locale === "ja" ? "デザインシステムの構造" : "Design system structure"}><p className="section-index">01 / 04</p><div><h2>{locale === "ja" ? "思想から画面へ。" : "From principles to screens."}</h2><p>{locale === "ja" ? "Foundation、Components、Patterns、Pages。4つの層が、一貫した実装を支えます。" : "Foundation, Components, Patterns, Pages. Four layers support consistent implementation."}</p><ol><li>Foundation</li><li>Components</li><li>Patterns</li><li>Pages</li></ol></div></section>}</>}
    </main><footer className="footer"><span>Flow Design</span><span>{locale === "ja" ? "目的からゴールまでをデザインする。" : "Design the journey, not just the interface."}</span></footer>
    {SearchDialog && <FileBoundary onError={searchFailed}><SearchDialog open={searchOpen} onOpenChange={changeSearchOpen} locale={locale}/></FileBoundary>}
  </>
}
