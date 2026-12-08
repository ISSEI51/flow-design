import { lazy, Suspense, useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowUpRight, Maximize2, RotateCcw } from "lucide-react"
import { galleryPages, pages, pageUrl, type Locale, type SitePage } from "./content"
import "./gallery.css"

const ManagedPreview = lazy(() => import("./managed-preview").then((module) => ({ default: module.ManagedPreview })))
type PreviewHandle = { reset: () => void }
type Device = "desktop" | "tablet" | "mobile"
type Brand = "neutral" | "blue" | "violet"
const widths: Record<Device, number> = { desktop: 1440, tablet: 768, mobile: 390 }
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

export function GalleryIndex({ locale }: { locale: Locale }) {
  const [category, setCategory] = useState("all")
  const shown = galleryPages.filter((item) => item !== app && (category === "all" || item.gallery?.category === category))
  return <div className="gallery-index">
    <header className="gallery-heading"><p>Gallery</p><h1 aria-label={locale === "ja" ? "完成した画面を体験する。" : undefined}>{locale === "ja" ? <><span>完成した画面を</span><span>体験する。</span></> : "Explore working screens."}</h1><p>{locale === "ja" ? "画面を見て、操作して、設計の理由を確かめる。" : "See the screens, use them, and understand their design."}</p></header>
    <a className="gallery-feature" href={pageUrl(locale, app.id)}>
      <div className="gallery-feature-copy"><span>Reference Application</span><h2 aria-label={locale === "ja" ? "20の画面が、ひとつの仕事につながる。" : undefined}>{locale === "ja" ? <><span>20の画面が、</span><span>ひとつの仕事に</span><span>つながる。</span></> : "Twenty screens. One connected journey."}</h2><p>{locale === "ja" ? "架空の業務アプリで、登録から分析までを体験できます。" : "Explore a fictional business application, from records to analysis."}</p><strong>{locale === "ja" ? "アプリを体験する" : "Explore the application"}<ArrowUpRight size={18} aria-hidden="true" /></strong></div>
      <img src={imageUrl(app, locale)} alt={locale === "ja" ? "Reference Application の画面" : "Reference Application screen"} loading="eager" />
    </a>
    <section className="gallery-collection" aria-label={locale === "ja" ? "20種類の画面" : "20 pages"}>
      <div className="gallery-collection-heading"><h2>{locale === "ja" ? "画面を探す" : "Browse pages"}</h2><span>{shown.length} / 20</span></div>
      <div className="gallery-filters" role="group" aria-label={locale === "ja" ? "カテゴリで絞り込む" : "Filter by category"}>
        <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")}>{locale === "ja" ? "すべて" : "All"}</button>
        {categories.map((id) => <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>{categoryNames[id][locale]}</button>)}
      </div>
      <div className="gallery-grid">{shown.map((item) => <a className="gallery-card" key={item.id} href={pageUrl(locale, item.id)}><div className="gallery-card-image"><img src={imageUrl(item, locale)} alt="" loading="lazy" /></div><div className="gallery-card-caption"><div><span>{categoryNames[item.gallery!.category][locale]}</span><h3>{item[locale].heading}</h3></div><ArrowUpRight size={19} aria-hidden="true" /></div></a>)}</div>
    </section>
  </div>
}

export function GalleryDetail({ locale, page }: { locale: Locale; page: SitePage }) {
  const [device, setDevice] = useState<Device>(() => window.matchMedia("(max-width: 600px)").matches ? "mobile" : "desktop")
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 350px)").matches)
  const [theme, setTheme] = useState<"light" | "dark">(() => document.documentElement.classList.contains("dark") ? "dark" : "light")
  const [brand, setBrand] = useState<Brand>("neutral")
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")
  const [full, setFull] = useState(() => new URLSearchParams(window.location.search).get("fullscreen") === "1")
  const preview = useRef<PreviewHandle>(null)
  const item = page.gallery!
  const activeWidth = device === "mobile" && narrow ? 320 : widths[device]
  useEffect(() => { document.body.classList.toggle("gallery-fullscreen-open", full); return () => document.body.classList.remove("gallery-fullscreen-open") }, [full])
  useEffect(() => { const media = window.matchMedia("(max-width: 350px)"); const update = () => setNarrow(media.matches); media.addEventListener("change", update); return () => media.removeEventListener("change", update) }, [])
  const setFullscreen = (value: boolean) => { setFull(value); const url = new URL(window.location.href); value ? url.searchParams.set("fullscreen", "1") : url.searchParams.delete("fullscreen"); window.history.replaceState(null, "", url) }
  const reset = () => { preview.current?.reset(); setBrand("neutral") }
  const allPatterns = item.patternSources
  const docsPage = pages.find((candidate) => candidate.docs?.layer === "page" && candidate.source === page.source)
  const installationPage = item.previewId === "reference-app" ? pages.find((candidate) => candidate.id === "docs-get-started") : docsPage
  return <div className={`gallery-detail${full ? " gallery-fullscreen" : ""}`}>
    <div className="gallery-detail-top"><a href={pageUrl(locale, "gallery")}><ArrowLeft size={17} aria-hidden="true" />{locale === "ja" ? "Galleryに戻る" : "Back to Gallery"}</a><span>{item.previewId === "reference-app" ? "Reference Application" : categoryNames[item.category][locale]}</span></div>
    {!full && <header className="gallery-detail-heading"><h1>{page[locale].heading}</h1><p>{page[locale].body}</p></header>}
    <div className="gallery-toolbar">
      <div className="gallery-segment" role="group" aria-label={locale === "ja" ? "画面幅" : "Viewport"}>{(["desktop", "tablet", "mobile"] as const).map((key) => <button type="button" key={key} aria-pressed={device === key} onClick={() => setDevice(key)}>{key === "desktop" ? "Desktop" : key === "tablet" ? "Tablet" : "Mobile"}</button>)}</div>
      <div className="gallery-toolbar-selects"><label>{locale === "ja" ? "テーマ" : "Theme"}<select value={theme} onChange={(event) => setTheme(event.target.value as "light" | "dark")}><option value="light">Light</option><option value="dark">Dark</option></select></label><label>{locale === "ja" ? "色" : "Color"}<select value={brand} onChange={(event) => setBrand(event.target.value as Brand)}><option value="neutral">Neutral</option><option value="blue">Blue</option><option value="violet">Violet</option></select></label></div>
      <div className="gallery-toolbar-actions"><button type="button" onClick={reset}><RotateCcw size={16} aria-hidden="true" />{locale === "ja" ? "初期化" : "Reset"}</button><button type="button" onClick={() => setFullscreen(!full)}><Maximize2 size={16} aria-hidden="true" />{full ? locale === "ja" ? "閉じる" : "Exit" : locale === "ja" ? "全画面" : "Fullscreen"}</button></div>
    </div>
    <div className="gallery-stage" aria-label={locale === "ja" ? "操作可能な画面" : "Interactive screen"}><div className="gallery-stage-inner" style={{ width: activeWidth }}><Suspense fallback={<p className="gallery-loading">{locale === "ja" ? "画面を読み込んでいます…" : "Loading screen…"}</p>}><ManagedPreview ref={preview} id={item.previewId} locale={locale} theme={theme} brand={brand} width={activeWidth} onStatus={setStatus} /></Suspense></div></div>
    <p className="gallery-status" role="status">{status === "loading" ? locale === "ja" ? "画面を読み込んでいます…" : "Loading screen…" : status === "error" ? locale === "ja" ? "画面を読み込めませんでした。初期化をお試しください。" : "The screen could not load. Try Reset." : locale === "ja" ? `${activeWidth}px の画面で操作できます。` : `Interactive at ${activeWidth}px.`}</p>
    {!full && <div className="gallery-detail-notes"><section><h2>{locale === "ja" ? "設計の要点" : "Design notes"}</h2><p>{item.note[locale]}</p><a href={pageUrl(locale, installationPage?.id ?? "docs")}>{locale === "ja" ? "Docsで導入方法を見る" : "Read installation in Docs"}<ArrowUpRight size={16} aria-hidden="true" /></a><a href={`https://github.com/ISSEI51/flow-design/blob/main/${page.source}`} target="_blank" rel="noreferrer">{locale === "ja" ? "Pageの設計資料" : "Page design reference"}<ArrowUpRight size={16} aria-hidden="true" /></a></section><section><h2>{locale === "ja" ? "使用するPatterns" : "Patterns used"}</h2>{allPatterns.length ? <ul>{allPatterns.map((source) => { const pattern = pages.find((candidate) => candidate.docs?.layer === "pattern" && candidate.source === source); return <li key={source}><a href={pattern ? pageUrl(locale, pattern.id) : `https://github.com/ISSEI51/flow-design/blob/main/${source}`} target={pattern ? undefined : "_blank"} rel={pattern ? undefined : "noreferrer"}>{pattern?.[locale].heading ?? source.split("/").at(-1)?.replace(".md", "").replaceAll("-", " ")}<ArrowUpRight size={15} aria-hidden="true" /></a></li> })}</ul> : <a href={pageUrl(locale, "docs")}>{locale === "ja" ? "DocsでPatternsを見る" : "Explore Patterns in Docs"}<ArrowUpRight size={16} aria-hidden="true" /></a>}</section></div>}
  </div>
}
