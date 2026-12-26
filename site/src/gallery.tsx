import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react"
import { ArrowLeft, ArrowRight, ArrowUpRight, Maximize2, Minimize2, RotateCcw, ZoomIn } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SurfaceElement, useSurface } from "@/lib/surface"
import { galleryPages, pages, pageUrl, type Locale, type SitePage } from "./content"
import { narrowGallery, useHydrated } from "./hydration"
import { ManagedPreview } from "./managed-preview"
import type { PreviewSurface } from "./preview-contract"
import type { SiteTheme } from "./preferences"
import { PageBackground } from "./page-background"
import { SiteSelect } from "./site-select"
import "./gallery.css"

type PreviewHandle = { reset: () => void }
type Device = "desktop" | "tablet" | "mobile"
type Brand = "neutral" | "blue" | "violet"
type Area = { width: number; height: number }
const widths: Record<Device, number> = { desktop: 1440, tablet: 768, mobile: 390 }
const deviceNames: Record<Device, string> = { desktop: "Desktop", tablet: "Tablet", mobile: "Mobile" }
// Desktop and Tablet keep their nominal viewport width. Mobile uses the available width between 320 and 390 px, so a phone shows it at 100%.
const viewportWidth = (device: Device, available: number) => device === "mobile" ? Math.max(320, Math.min(widths.mobile, available)) : widths[device]
// The stage content box, without its border and scrollbars, is the area available to the preview.
function stageArea(element: HTMLElement): Area {
  const style = getComputedStyle(element)
  const borderX = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
  const borderY = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)
  const rect = element.getBoundingClientRect()
  const verticalScrollbar = Math.max(0, element.offsetWidth - borderX - element.clientWidth)
  const horizontalScrollbar = Math.max(0, element.offsetHeight - borderY - element.clientHeight)
  return { width: Math.max(0, Math.floor(rect.width - borderX - verticalScrollbar)), height: Math.max(0, Math.floor(rect.height - borderY - horizontalScrollbar)) }
}
const categories = ["dashboard", "data-management", "analytics", "workflows", "settings", "authentication", "administration"] as const
const categoryNames: Record<string, { ja: string; en: string }> = {
  dashboard: { ja: "ダッシュボード", en: "Dashboard" },
  "data-management": { ja: "データ管理", en: "Data Management" },
  analytics: { ja: "分析", en: "Analytics" },
  workflows: { ja: "業務フロー", en: "Workflows" },
  settings: { ja: "設定", en: "Settings" },
  authentication: { ja: "認証と導入", en: "Authentication & Onboarding" },
  administration: { ja: "管理", en: "Administration" },
}
const imageUrl = (item: SitePage, locale: Locale) => `/flow-design/${locale === "en" && item.gallery?.imageEn ? item.gallery.imageEn : `gallery-images/${item.gallery?.previewId}.jpg`}`
const app = galleryPages.find((item) => item.gallery?.previewId === "reference-app")!
// The body of each single Page only repeats its heading. The Reference Application body says what connects the 20 pages.
const showsBody = (page: SitePage) => page.gallery?.previewId === "reference-app"
const referenceImageUrl = (locale: Locale, theme: SiteTheme) => `/flow-design/images/reference-application-dashboard${locale === "en" ? "-en" : ""}${theme === "dark" ? "-dark" : ""}.png`

export function GalleryIndex({ locale }: { locale: Locale }) {
  const [category, setCategory] = useState("all")
  const shown = galleryPages.filter((item) => item !== app && (category === "all" || item.gallery?.category === category))
  return <div className="gallery-index">
    <header className="gallery-heading"><p>Gallery</p><h1 aria-label={locale === "ja" ? "完成した画面を体験する。" : undefined}>{locale === "ja" ? <><span>完成した画面を</span><span>体験する。</span></> : "Explore working screens."}</h1></header>
    <a className="gallery-feature" href={pageUrl(locale, app.id)}>
      <div className="gallery-feature-copy"><span>Reference Application</span><h2 aria-label={locale === "ja" ? "20の画面が、ひとつの仕事につながる。" : undefined}>{locale === "ja" ? <><span>20の画面が、</span><span>ひとつの仕事に</span><span>つながる。</span></> : "Twenty screens. One connected journey."}</h2><strong>{locale === "ja" ? "アプリを体験する" : "Explore the application"}<ArrowRight size={18} aria-hidden="true" /></strong></div>
      {/* CSS shows the image of the current theme. The browser does not request the other one, because it is lazy and not displayed. */}
      {(["light", "dark"] as const).map((theme) => <img key={theme} className={`gallery-feature-${theme}`} src={referenceImageUrl(locale, theme)} width="1440" height="900" alt={locale === "ja" ? "Reference Application の画面" : "Reference Application screen"} loading="lazy" />)}
    </a>
    <section className="gallery-collection" aria-label={locale === "ja" ? "20種類の画面" : "20 pages"}>
      <div className="gallery-collection-heading"><h2>{locale === "ja" ? "画面を探す" : "Browse pages"}</h2><span>{shown.length} / 20</span></div>
      <div className="gallery-filters" data-needs-js role="group" aria-label={locale === "ja" ? "カテゴリで絞り込む" : "Filter by category"}>
        <Button variant={category === "all" ? "default" : "outline"} size="sm" className="rounded-full" aria-pressed={category === "all"} onClick={() => setCategory("all")}>{locale === "ja" ? "すべて" : "All"}</Button>
        {categories.map((id) => <Button key={id} variant={category === id ? "default" : "outline"} size="sm" className="rounded-full" aria-pressed={category === id} onClick={() => setCategory(id)}>{categoryNames[id][locale]}</Button>)}
      </div>
      <div className="gallery-grid">{shown.map((item) => <a className="gallery-card" key={item.id} href={pageUrl(locale, item.id)}><div className="gallery-card-image"><img src={imageUrl(item, locale)} alt="" loading="lazy" /></div><div className="gallery-card-caption"><div><span>{categoryNames[item.gallery!.category][locale]}</span><h3>{item[locale].heading}</h3></div><ArrowRight size={19} aria-hidden="true" /></div></a>)}</div>
    </section>
  </div>
}

export function GalleryDetail({ locale, page, theme: siteTheme }: { locale: Locale; page: SitePage; theme: SiteTheme }) {
  const hydrated = useHydrated()
  // What the preview starts with: Mobile on a narrow screen, the theme of the site, and full screen from the URL. setBrowserValues writes
  // the first two into the first HTML.
  const initial = useMemo(() => hydrated ? {
    device: window.matchMedia(narrowGallery).matches ? "mobile" as const : "desktop" as const,
    theme: siteTheme, full: new URLSearchParams(window.location.search).get("fullscreen") === "1",
  } : { device: "desktop" as const, theme: siteTheme, full: false }, [hydrated])
  const [chosenDevice, setDevice] = useState<Device>()
  const device = chosenDevice ?? initial.device
  const [chosenTheme, setTheme] = useState<SiteTheme>()
  const theme = chosenTheme ?? initial.theme
  const [brand, setBrand] = useState<Brand>("neutral")
  const [surface, setSurface] = useState<PreviewSurface>("glass")
  // Where GlassProvider shows the standard surface on this page (reduced transparency, more contrast), it does so in the preview too.
  const glassAvailable = useSurface("control") === "glass"
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")
  const [chosenFull, setFull] = useState<boolean>()
  const full = chosenFull ?? initial.full
  const [actualSize, setActualSize] = useState(false)
  const [area, setArea] = useState<Area | null>(null)
  const preview = useRef<PreviewHandle>(null)
  const stage = useRef<HTMLDivElement>(null)
  const fullButton = useRef<HTMLButtonElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  const item = page.gallery!
  useLayoutEffect(() => {
    const element = stage.current
    if (!element) return
    const update = () => { const next = stageArea(element); setArea((current) => current?.width === next.width && current.height === next.height ? current : next) }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  // The iframe keeps the selected viewport (activeWidth × frameHeight). When that viewport is wider than the stage,
  // it is scaled down to fit unless the user chooses actual size; the outer box is the scaled size.
  const activeWidth = viewportWidth(device, area?.width ?? widths[device])
  const fitScale = area && area.width > 0 && area.width < activeWidth ? area.width / activeWidth : 1
  const scaled = fitScale < 1 && !actualSize
  const scale = scaled ? fitScale : 1
  const frameHeight = area && area.height > 0 ? Math.floor(area.height / scale) : 640
  const outerWidth = scaled ? area!.width : activeWidth
  const outerHeight = scaled ? Math.floor(frameHeight * scale) : frameHeight
  const percent = scaled ? Math.floor(scale * 100) : 100
  const frameStyle = area ? { width: outerWidth, height: outerHeight, "--gallery-frame-height": `${frameHeight}px`, "--gallery-frame-scale": String(scale) } as CSSProperties : undefined
  useEffect(() => { document.body.classList.toggle("gallery-fullscreen-open", full); return () => document.body.classList.remove("gallery-fullscreen-open") }, [full])
  const setFullscreen = (value: boolean) => { setFull(value); const url = new URL(window.location.href); value ? url.searchParams.set("fullscreen", "1") : url.searchParams.delete("fullscreen"); window.history.replaceState(null, "", url) }
  // Escape closes full screen when focus is on the Gallery controls or the page body (key presses inside the preview frame stay in the frame).
  // The toggle button stays in the toolbar in both modes, so focus returns to it.
  useEffect(() => {
    if (!full) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as Node | null
      if (event.key !== "Escape" || event.defaultPrevented || !(target === document.body || detail.current?.contains(target))) return
      setFullscreen(false)
      fullButton.current?.focus()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [full])
  const reset = () => { preview.current?.reset(); setBrand("neutral"); setSurface("glass") }
  // At actual size a wider viewport scrolls sideways inside the stage. The stage then takes focus, and the Left and
  // Right Arrow keys (40 px, the usual line step), Home, and End move it. The stage handles these keys itself because
  // WebKit's native keyboard scrolling of the focused stage did not move on some presses.
  const scrolls = !scaled && fitScale < 1
  const onStageKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const element = event.currentTarget
    if (event.target !== element || event.altKey || event.ctrlKey || event.metaKey) return
    const left = event.key === "Home" ? 0 : event.key === "End" ? element.scrollWidth : event.key === "ArrowLeft" ? element.scrollLeft - 40 : event.key === "ArrowRight" ? element.scrollLeft + 40 : null
    if (left === null) return
    event.preventDefault()
    element.scrollTo({ left, behavior: "instant" })
  }
  // The toolbar shows the viewport size, the scale, and the Actual size control, so a scaled stage needs no status text.
  // At actual size the stage can scroll sideways without a visible scrollbar, and its keyboard keys are not visible.
  const readyText = scrolls
    ? locale === "ja" ? "右側は横にスクロールして確認します。キーボードでは画面の表示領域にフォーカスし、左右の矢印キー、Home、End で移動します。" : "Scroll sideways to see the right side. With a keyboard, focus the screen area and use the Left and Right Arrow keys, Home, or End."
    : ""
  const allPatterns = item.patternSources
  const docsPage = pages.find((candidate) => candidate.docs?.layer === "page" && candidate.source === page.source)
  const installationPage = item.previewId === "reference-app" ? pages.find((candidate) => candidate.id === "docs-get-started") : docsPage
  return <div ref={detail} className={`gallery-detail${full ? " gallery-fullscreen" : ""}`}>
    {full && <PageBackground/>}
    <div className="gallery-detail-top"><a href={pageUrl(locale, "gallery")}><ArrowLeft size={17} aria-hidden="true" />{locale === "ja" ? "Gallery に戻る" : "Back to Gallery"}</a><span>{item.previewId === "reference-app" ? "Reference Application" : categoryNames[item.category][locale]}</span></div>
    {!full && <header className="gallery-detail-heading"><h1>{page[locale].heading}</h1>{showsBody(page) && <p>{page[locale].body}</p>}</header>}
    <SurfaceElement as="div" group="header" className={`gallery-toolbar${full ? " border bg-popover shadow-popover" : ""}`} data-needs-js>
      <div className="gallery-viewport">
        <SurfaceElement as="div" group="control" className="gallery-segment border border-input bg-background" role="group" aria-label={locale === "ja" ? "画面幅" : "Viewport"}>{(["desktop", "tablet", "mobile"] as const).map((key) => <button type="button" key={key} aria-pressed={device === key} onClick={() => setDevice(key)}>{deviceNames[key]}</button>)}</SurfaceElement>
        <span className="gallery-viewport-size">{area && `${activeWidth} × ${frameHeight} px · ${percent}%`}</span>
      </div>
      <div className="gallery-toolbar-selects">
        <SiteSelect label={locale === "ja" ? "テーマ" : "Theme"} value={theme} onValueChange={setTheme} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]}/>
        <SiteSelect label={locale === "ja" ? "色" : "Color"} value={brand} onValueChange={setBrand} options={[{ value: "neutral", label: "Neutral" }, { value: "blue", label: "Blue" }, { value: "violet", label: "Violet" }]}/>
        <SiteSelect label={locale === "ja" ? "面" : "Surface"} value={glassAvailable ? surface : "solid"} disabled={!glassAvailable} onValueChange={setSurface} options={[{ value: "solid", label: locale === "ja" ? "標準" : "Standard" }, { value: "glass", label: locale === "ja" ? "ガラス" : "Glass" }]}/>
      </div>
      <div className="gallery-toolbar-actions"><Button variant={!scaled && fitScale < 1 ? "default" : "outline"} size="sm" className="gallery-zoom rounded-full" aria-pressed={!scaled} aria-disabled={fitScale >= 1 || undefined} title={fitScale >= 1 ? locale === "ja" ? "画面全体がすでに実寸で収まっています" : "The whole viewport already fits at actual size" : undefined} onClick={() => { if (fitScale < 1) setActualSize(!actualSize) }}><ZoomIn size={16} aria-hidden="true" />{locale === "ja" ? "実寸" : "Actual size"}</Button><Button variant="outline" size="sm" className="rounded-full" onClick={reset}><RotateCcw size={16} aria-hidden="true" />{locale === "ja" ? "初期化" : "Reset"}</Button><Button variant="outline" size="sm" className="rounded-full" ref={fullButton} onClick={() => setFullscreen(!full)}>{full ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}{full ? locale === "ja" ? "閉じる" : "Exit" : locale === "ja" ? "全画面" : "Fullscreen"}</Button></div>
    </SurfaceElement>
    <div ref={stage} className="gallery-stage" role="region" aria-label={locale === "ja" ? "操作可能な画面" : "Interactive screen"} tabIndex={scrolls ? 0 : undefined} onKeyDown={scrolls ? onStageKeyDown : undefined}><noscript><img className="gallery-stage-image" src={imageUrl(page, locale)} alt={page[locale].heading} /></noscript><div className="gallery-stage-inner" data-needs-js data-unmeasured={area ? undefined : ""} style={frameStyle}><ManagedPreview ref={preview} id={item.previewId} locale={locale} theme={theme} brand={brand} surface={surface} width={area ? activeWidth : undefined} onStatus={setStatus} /></div></div>
    <p className="gallery-status" data-needs-js role="status">{status === "loading" ? locale === "ja" ? "画面を読み込んでいます…" : "Loading screen…" : status === "error" ? locale === "ja" ? "画面を読み込めませんでした。" : "The screen could not load." : readyText}</p>
    {!full && <div className="gallery-detail-notes"><section><h2>{locale === "ja" ? "設計の要点" : "Design notes"}</h2><p>{item.note[locale]}</p><a href={pageUrl(locale, installationPage?.id ?? "docs")}>{locale === "ja" ? "Docs で導入方法を見る" : "Read installation in Docs"}<ArrowRight size={16} aria-hidden="true" /></a><a href={pageUrl(locale, "docs-glass")}>{locale === "ja" ? "Docs でガラスの使い方を見る" : "Read about glass in Docs"}<ArrowRight size={16} aria-hidden="true" /></a><a href={`https://github.com/ISSEI51/flow-design/blob/main/${page.source}`} target="_blank" rel="noreferrer">{locale === "ja" ? "Page の設計資料" : "Page design reference"}<ArrowUpRight size={16} aria-hidden="true" /></a></section><section><h2>{locale === "ja" ? "使用する Patterns" : "Patterns used"}</h2>{allPatterns.length ? <ul>{allPatterns.map((source) => { const pattern = pages.find((candidate) => candidate.docs?.layer === "pattern" && candidate.source === source); return <li key={source}><a href={pattern ? pageUrl(locale, pattern.id) : `https://github.com/ISSEI51/flow-design/blob/main/${source}`} target={pattern ? undefined : "_blank"} rel={pattern ? undefined : "noreferrer"}>{pattern?.[locale].heading ?? source.split("/").at(-1)?.replace(".md", "").replaceAll("-", " ")}{pattern ? <ArrowRight size={15} aria-hidden="true" /> : <ArrowUpRight size={15} aria-hidden="true" />}</a></li> })}</ul> : <a href={pageUrl(locale, "docs")}>{locale === "ja" ? "Docs で Patterns を見る" : "Explore Patterns in Docs"}<ArrowRight size={16} aria-hidden="true" /></a>}</section></div>}
  </div>
}
