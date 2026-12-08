import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from "react"
import { Globe2, Menu, Moon, Search, Sun } from "lucide-react"
import { useCommandShortcut, useCommandShortcutLabel } from "@/components/ui/command-shortcut"
import { pageUrl, pages, type routeFromPath, type Locale, type SitePage } from "./content"
import { applyTheme, preferredLocale, savedTheme, saveLocale, saveTheme, type ThemePreference } from "./preferences"
import { HomeContent, PhilosophyContent } from "./website-content"
import "./website.css"

const LazySearch = lazy(() => import("./search").then((module) => ({ default: module.SearchDialog })))
const github = "https://github.com/ISSEI51/flow-design"
const labels = { ja: { philosophy: "思想", docs: "Docs", gallery: "Gallery", search: "検索", theme: "テーマ", menu: "メニュー", github: "GitHub" }, en: { philosophy: "Philosophy", docs: "Docs", gallery: "Gallery", search: "Search", theme: "Theme", menu: "Menu", github: "GitHub" } }
const heroLines: Partial<Record<SitePage["id"], Partial<Record<Locale, string[]>>>> = {
  home: { ja: ["画面ではなく、", "目的からゴールまでを", "デザインする。"], en: ["Design the journey, ", "not just the interface."] },
  gallery: { ja: ["完成した画面を", "体験する。"] },
  "theme-builder": { ja: ["製品らしさを、", "確かな基準から。"] },
}

export type PageContent = ComponentType<{ page: SitePage; locale: Locale; theme: ThemePreference }>

export function App({ route, PageContent }: { route: ReturnType<typeof routeFromPath>; PageContent?: PageContent }) {
  const locale: Locale = route?.locale ?? preferredLocale(window.location.pathname)
  const page = route?.page ?? pages[0]
  const copy = page[locale]
  const [theme, setTheme] = useState<ThemePreference>(savedTheme)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchLoaded, setSearchLoaded] = useState(false)
  const searchReturnFocus = useRef<HTMLElement | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const openSearch = (trigger?: HTMLElement) => {
    if (searchOpen) return
    const active = document.activeElement
    searchReturnFocus.current = trigger ?? (active instanceof HTMLElement && active !== document.body ? active : document.querySelector<HTMLElement>(".search-trigger"))
    setSearchLoaded(true)
    setSearchOpen(true)
  }
  const changeSearchOpen = (next: boolean) => { setSearchOpen(next); if (!next) window.setTimeout(() => searchReturnFocus.current?.focus(), 0) }
  const shortcutLabel = useCommandShortcutLabel()
  useCommandShortcut(() => openSearch())
  useEffect(() => {
    if (!route) { window.location.replace(pageUrl(locale, "home")); return }
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const update = () => applyTheme(theme, media.matches)
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [locale, route, theme])
  const changeLocale = (next: Locale) => { saveLocale(next); window.location.assign(pageUrl(next, page.id)) }
  const cycleTheme = () => { const next: ThemePreference = theme === "system" ? "light" : theme === "light" ? "dark" : "system"; saveTheme(next); setTheme(next) }
  const nav: Array<"philosophy" | "docs" | "gallery"> = ["philosophy", "docs", "gallery"]
  const isThemeBuilder = page.id === "theme-builder"
  return <>
    <a className="skip-link" href="#main">{locale === "ja" ? "本文へ移動" : "Skip to content"}</a>
    <header className="site-header"><div className="header-inner">
      <a className="wordmark" href={pageUrl(locale, "home")}>Flow Design<span aria-hidden="true"> / </span><span className="wordmark-sub">a design system</span></a>
      <nav className="desktop-nav" aria-label={locale === "ja" ? "メインナビゲーション" : "Main navigation"}>{nav.map((id) => <a key={id} href={pageUrl(locale, id)} aria-current={page.id === id ? "page" : undefined}>{labels[locale][id]}</a>)}<a href={github} target="_blank" rel="noreferrer">GitHub<span className="sr-only"> ({locale === "ja" ? "新しいタブ" : "new tab"})</span></a></nav>
      <div className="header-actions"><button type="button" className="search-trigger" aria-label={labels[locale].search} onClick={(event) => openSearch(event.currentTarget)}><Search size={18} aria-hidden="true"/><span>{labels[locale].search}</span><kbd>{shortcutLabel}</kbd></button>
        <label className="locale-control"><Globe2 size={18} aria-hidden="true"/><span className="sr-only">{locale === "ja" ? "言語" : "Language"}</span><select aria-label={locale === "ja" ? "言語" : "Language"} value={locale} onChange={(event) => changeLocale(event.target.value as Locale)}><option value="ja">日本語</option><option value="en">English</option></select></label>
        <button className="icon-button" type="button" onClick={cycleTheme} aria-label={locale === "ja" ? `テーマ: ${theme}` : `Theme: ${theme}`} title={locale === "ja" ? `テーマ: ${theme}` : `Theme: ${theme}`}>{theme === "dark" ? <Moon size={18}/> : <Sun size={18}/>}</button>
        <button className="icon-button mobile-menu-button" type="button" aria-label={labels[locale].menu} aria-expanded={menuOpen} aria-controls="mobile-nav" onClick={() => setMenuOpen((value) => !value)}><Menu size={20} aria-hidden="true"/></button>
      </div>
    </div><nav id="mobile-nav" className="mobile-nav" hidden={!menuOpen} aria-label={locale === "ja" ? "モバイルナビゲーション" : "Mobile navigation"}>{nav.map((id) => <a key={id} href={pageUrl(locale, id)} aria-current={page.id === id ? "page" : undefined}>{labels[locale][id]}</a>)}<a href={github}>GitHub</a></nav></header>
    <main id="main" className="main">{PageContent && !isThemeBuilder ? <PageContent page={page} locale={locale} theme={theme}/> : <><div className={isThemeBuilder ? "hero hero-builder" : page.id === "home" ? "hero hero-home" : "hero"}>{page.id !== "home" && <p className="eyebrow">{copy.eyebrow}<span className="eyebrow-rule"/></p>}<h1 aria-label={heroLines[page.id]?.[locale] ? copy.heading : undefined}>{heroLines[page.id]?.[locale]?.map((line) => <span className="hero-line" key={line}>{line}</span>) ?? copy.heading}</h1><p className="intro">{copy.body}</p><div className="hero-links">{copy.links.map((link) => <a key={link.label} href={link.target ? pageUrl(locale, link.target) : link.external}>{link.label}<span aria-hidden="true">↗</span></a>)}</div></div>
      {PageContent ? <PageContent page={page} locale={locale} theme={theme}/> : page.id === "home" ? <HomeContent locale={locale}/> : page.id === "philosophy" ? <PhilosophyContent locale={locale}/> : <section className="foundation" aria-label={locale === "ja" ? "デザインシステムの構造" : "Design system structure"}><p className="section-index">01 / 04</p><div><h2>{locale === "ja" ? "思想から画面へ。" : "From principles to screens."}</h2><p>{locale === "ja" ? "Foundation、Components、Patterns、Pages。4つの層が、一貫した実装を支えます。" : "Foundation, Components, Patterns, Pages. Four layers support consistent implementation."}</p><ol><li>Foundation</li><li>Components</li><li>Patterns</li><li>Pages</li></ol></div></section>}</>}
    </main><footer className="footer"><span>Flow Design</span><span>{locale === "ja" ? "目的からゴールまでをデザインする。" : "Design the journey, not just the interface."}</span></footer>
    {searchLoaded && <Suspense fallback={null}><LazySearch open={searchOpen} onOpenChange={changeSearchOpen} locale={locale}/></Suspense>}
  </>
}
