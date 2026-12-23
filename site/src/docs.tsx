import { Fragment, useEffect, useLayoutEffect, useState, type ComponentType } from "react"
import { pages, pageUrl, type Locale, type SitePage } from "./content"
import { DiagramFigures } from "./diagram-figure"
import diagramManifest from "../content/diagrams.json"
import type { SiteTheme } from "./preferences"
import "./docs.css"

type RegistryRecord = {
  name: string
  document: string
  auxiliary: boolean
  files: { path: string; target: string }[]
  registryDependencies: string[]
  npmDependencies: string[]
  install: null | { command: string; namespace: string; url: string; version: string }
}
type PreviewProps = { id: string; locale: Locale; theme: "light" | "dark"; brand?: "neutral" | "blue" | "violet"; width?: number; onStatus?: (status: "loading" | "ready" | "error") => void }
const previewModules = import.meta.glob("./managed-preview.tsx")
const componentPreviewModules = import.meta.glob("./component-preview.tsx")
const componentPreviewIds = new Set(["button", "badge", "avatar", "separator"])
const registryCatalogPresent = Object.keys(import.meta.glob("../../registry/metadata/catalog.json")).length > 0
const releaseManifestPresent = Object.keys(import.meta.glob("../../registry/releases/manifest.json")).length > 0
// The released CLI version, the same value that scripts/registry/publish-artifacts.mjs puts in each catalog install command.
// It is null before the first release, and the install steps are then not shown.
const releasedCli = (() => {
  const latest = Object.values(import.meta.glob<string | null>("../../registry/releases/manifest.json", { eager: true, import: "latest" }))[0]
  const cli = Object.values(import.meta.glob<string | null>("../../registry/releases/manifest.json", { eager: true, import: "cli" }))[0]
  return latest && cli ? cli : null
})()
// The Vite config expands this marker from the Docs entries in pages.json.
declare const __DOCS_DETAIL_SOURCES__: Record<string, () => Promise<string>>
const sourceModules = __DOCS_DETAIL_SOURCES__
const groups = ["component", "pattern", "page"] as const
const groupName = { component: "Components", pattern: "Patterns", page: "Pages" }
const japaneseGroupName = { component: "コンポーネント", pattern: "パターン", page: "ページ" }
const japaneseCategory: Record<string, string> = {
  Forms: "フォーム", Feedback: "フィードバック", Overlays: "オーバーレイ", "Navigation & Layout": "ナビゲーションとレイアウト",
  Advanced: "高度な部品", "Data Display": "データ表示", "App Structure": "アプリ構造", "Data Browsing": "データ閲覧",
  "Forms & Workflows": "フォームとワークフロー", "Data Analysis": "データ分析", "System & Account": "システムとアカウント",
  Dashboard: "ダッシュボード", "Data Management": "データ管理", Analytics: "分析", Workflows: "ワークフロー",
  Settings: "設定", "Authentication & Onboarding": "認証と利用開始", Administration: "管理",
}
const categoryName = (group: string, locale: Locale) => locale === "ja" ? japaneseCategory[group] ?? group : group
const repo = "https://github.com/ISSEI51/flow-design/blob/main/"
const hasThemeBuilderRoute = pages.some((page) => page.id === "theme-builder")

function sourceLead(markdown: string): string[] {
  const firstSection = markdown.split(/^## /m)[1]?.split(/^## /m)[0] ?? ""
  return firstSection.split("\n").slice(1).map((line) => line.trim())
    .filter((line) => line && !/^(#|\||<|```|!)/.test(line))
    .map((line) => line.replace(/^- /, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[`*]/g, ""))
    .filter((line) => line.length > 20).slice(0, 3)
}

type GuideSection = { title: string; sourceHeading: string; text: string; example?: string; rows?: { avoid: string; reason: string; instead: string }[] }

function GuidelineRows({ rows }: { rows: NonNullable<GuideSection["rows"]> }) {
  return <><div className="docs-props docs-guidelines"><table><thead><tr><th scope="col">Avoid</th><th scope="col">Why</th><th scope="col">Use instead</th></tr></thead><tbody>{rows.map((row, index) => <tr key={index}><th scope="row">{row.avoid}</th><td>{row.reason}</td><td>{row.instead}</td></tr>)}</tbody></table></div><div className="docs-guideline-cards">{rows.map((row, index) => <dl key={index}><dt>Avoid</dt><dd>{row.avoid}</dd><dt>Why</dt><dd>{row.reason}</dd><dt>Use instead</dt><dd>{row.instead}</dd></dl>)}</div></>
}

function CodeExample({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(false)
  const parts = code.split(/("(?:[^"\\]|\\.)*"|\b(?:import|from|type|export|function|return|const|boolean)\b|<\/?[A-Z][A-Za-z]*)/g)
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setCopyError(false) }
    catch { setCopied(false); setCopyError(true) }
  }
  return <div className="docs-code"><pre><code>{parts.map((part, index) => <span key={index} className={/^"/.test(part) ? "docs-code-string" : /^(?:import|from|type|export|function|return|const|boolean)$/.test(part) ? "docs-code-keyword" : /^<\/?[A-Z]/.test(part) ? "docs-code-tag" : undefined}>{part}</span>)}</code></pre><button type="button" onClick={() => { void copy() }}>{copied ? "Copied" : "Copy code"}</button>{copyError && <p className="docs-copy-error" role="alert">Could not copy the code. Select it and copy manually.</p>}</div>
}

function SourceSections({ page, locale }: { page: SitePage; locale: Locale }) {
  const source = page.source
  const [markdown, setMarkdown] = useState<string | null>(null)
  const [guide, setGuide] = useState<GuideSection[] | null>(null)
  useEffect(() => {
    if (locale !== "ja") return
    setMarkdown(null)
    const load = sourceModules[`../../${source}`]
    let active = true
    if (load) load().then((value) => { if (active) setMarkdown(String(value)) }).catch(() => { if (active) setMarkdown(null) })
    return () => { active = false }
  }, [source, locale])
  useEffect(() => {
    if (locale !== "en") return
    setGuide(null)
    let active = true
    fetch(`${import.meta.env.BASE_URL}docs-guide/${page.id}.json`).then((response) => {
      if (!response.ok) throw new Error("English guidance unavailable")
      return response.json() as Promise<GuideSection[]>
    }).then((sections) => { if (active) setGuide(sections) }).catch(() => { if (active) setGuide(null) })
    return () => { active = false }
  }, [page.id, locale])
  const headings = markdown?.split("\n").filter((line) => /^##? /.test(line)).slice(1, 22).map((line) => line.replace(/^#+ /, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")) ?? []
  const lead = markdown ? sourceLead(markdown) : []
  return <section className="docs-section" aria-labelledby="docs-specification"><h2 id="docs-specification">{locale === "ja" ? "設計仕様" : "Design specification"}</h2>
    <p>{locale === "ja" ? "確定済みの設計資料には、利用条件、構造、状態、API と検品の詳細があります。" : "The following guidance follows the established source specification. Open the source for its complete tables and validation details."}</p>
    {locale === "ja" && lead.length > 0 && <div className="docs-source-lead">{lead.map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>}
    {locale === "ja" && headings.length > 0 && <div className="docs-topics"><h3>主な見出し</h3><ul>{headings.map((heading, index) => <li key={`${heading}-${index}`}>{heading}</li>)}</ul></div>}
    {locale === "en" && <div className="docs-guide">{guide?.map((section) => <section key={section.title}><h3>{section.title}</h3><p>{section.text}</p>{section.rows && <GuidelineRows rows={section.rows}/>}{section.example && <CodeExample code={section.example}/>}</section>)}</div>}
    <DiagramFigures source={source} locale={locale} diagrams={diagramManifest.diagrams}/>
    <a href={`${repo}${source}`} target="_blank" rel="noreferrer">{locale === "ja" ? "確定済みの資料を読む ↗" : "Read the source specification (Japanese) ↗"}</a>
  </section>
}

type ApiRecord = { files: string[]; symbols: { name: string; kind: string; file: string }[]; props: { name: string; signature: string; file: string }[]; defaults: { symbol: string; name: string; expression: string; file: string }[] }
function ApiSources({ page, locale }: { page: SitePage; locale: Locale }) {
  const [api, setApi] = useState<ApiRecord | null>(null)
  useEffect(() => {
    let active = true
    fetch(`${import.meta.env.BASE_URL}docs-api/${page.id}.json`).then((response) => {
      if (!response.ok) throw new Error("API index unavailable")
      return response.json() as Promise<ApiRecord>
    }).then((value) => { if (active) setApi(value) }).catch(() => { if (active) setApi(null) })
    return () => { active = false }
  }, [page.id])
  if (!api) return null
  return <div className="docs-api-sources"><h3>{locale === "ja" ? "実装ファイル" : "Implementation files"}</h3><ul>{api.files.map((file) => <li key={file}><a href={`${repo}${file}`} target="_blank" rel="noreferrer"><code>{file}</code> ↗</a></li>)}</ul>
    {api.symbols.length > 0 && <><h3>{locale === "ja" ? "公開シンボル" : "Exported symbols"}</h3><ul className="docs-symbols">{api.symbols.map((symbol) => <li key={`${symbol.file}:${symbol.name}`}><code>{symbol.name}</code></li>)}</ul></>}
    {api.props.length > 0 && <><h3>{locale === "ja" ? "ソースで宣言された Props" : "Props declared in source"}</h3><p>{locale === "ja" ? "継承した Props と union の条件は実装ファイルの型定義で確認してください。" : "Check the complete source type for inherited props and union alternatives."}</p><div className="docs-props"><table><thead><tr><th scope="col">Prop</th><th scope="col">{locale === "ja" ? "宣言" : "Declaration"}</th></tr></thead><tbody>{api.props.map((prop, index) => <tr key={`${prop.file}:${prop.name}:${index}`}><th scope="row"><code>{prop.name}</code></th><td><code>{prop.signature}</code></td></tr>)}</tbody></table></div></>}
    {api.defaults.length > 0 && <><h3>{locale === "ja" ? "公開関数で宣言された既定値" : "Defaults declared by exported functions"}</h3><div className="docs-props"><table><thead><tr><th scope="col">{locale === "ja" ? "関数" : "Function"}</th><th scope="col">Prop</th><th scope="col">{locale === "ja" ? "既定値" : "Default"}</th></tr></thead><tbody>{api.defaults.map((entry, index) => <tr key={`${entry.file}:${entry.symbol}:${entry.name}:${index}`}><th scope="row"><code>{entry.symbol}</code></th><td><code>{entry.name}</code></td><td><code>{entry.expression}</code></td></tr>)}</tbody></table></div></>}
  </div>
}

// Step text marks file names and CSS identifiers with backticks; they render as code.
function InlineCode({ text }: { text: string }) {
  return <>{text.split(/`([^`]+)`/).map((part, index) => index % 2 ? <code key={index}>{part}</code> : part)}</>
}

// The catalog target starts with src/. The CLI drops src/ in a project without it (the Next.js template),
// so the path is shown from the @/ alias, which points to the source root in both shadcn templates.
const installedPath = (target: string) => target.replace(/^src\//, "@/")

// A long command line wraps after a space, "/" or "=" (a <wbr> after each run of "/" or "="), as a URL or a path wraps. A word with
// a hyphen (@flow-design/, --no-monorepo, multi-step-registration) is an inline block (docs-code-word in docs.css): it moves to the
// next line as a whole, because a browser would otherwise break it after the hyphen. Only a word wider than a line (at 320 px)
// breaks inside, so that the command never scrolls: after a hyphen when it has one (multi-step- / registration), otherwise where
// the line ends (issei51.github.i / o). <wbr> and the spans add no text, so the copied and selected text is the command.
const keepHyphenatedNames = (part: string) => part.split(/(\s+)/).map((piece, index) => piece.includes("-") ? <span key={index} className="docs-code-word">{piece}</span> : piece).filter((piece) => piece !== "")
const breakAfterSeparators = (line: string) => line.split(/(?<=[/=])(?![/=])/).filter(Boolean).map((part, index) => <Fragment key={index}>{index > 0 && <wbr/>}{keepHyphenatedNames(part)}</Fragment>)

function CopyBlock({ code, locale, step }: { code: string; locale: Locale; step?: number }) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setCopyError(false) }
    catch { setCopied(false); setCopyError(true) }
  }
  const text = copied ? (locale === "ja" ? "コピーしました" : "Copied") : (locale === "ja" ? "コピー" : "Copy")
  // Get Started has one button per step, so each accessible name says which step it copies.
  const label = step === undefined ? undefined : locale === "ja" ? `手順 ${step} を${text}` : `${text} step ${step}`
  // One block per command line, so that a long line wraps under its own start (docs.css). The "\n" between the lines keeps
  // the text content equal to the command, for a manual copy.
  return <div className="docs-code"><pre><code className="docs-code-lines">{code.split("\n").map((line, index) => <Fragment key={index}>{index > 0 && "\n"}<span className="docs-code-line">{breakAfterSeparators(line)}</span></Fragment>)}</code></pre><button type="button" aria-label={label} onClick={() => { void copy() }}>{text}</button>{copyError && <p className="docs-copy-error" role="alert">{locale === "ja" ? "コピーできませんでした。テキストを選択して手動でコピーしてください。" : "Could not copy. Select the text and copy it manually."}</p>}</div>
}

function Installation({ page, locale }: { page: SitePage; locale: Locale }) {
  const [item, setItem] = useState<RegistryRecord | null>(null)
  useEffect(() => {
    if (!registryCatalogPresent) return
    let active = true
    fetch(`${import.meta.env.BASE_URL}r/catalog.json`).then((response) => {
      if (!response.ok) throw new Error("Catalog unavailable")
      return response.json() as Promise<{ items: RegistryRecord[] }>
    }).then((catalog) => {
      if (active) setItem(catalog.items.find((candidate) => candidate.auxiliary === false && candidate.document === page.source) ?? null)
    }).catch(() => { if (active) setItem(null) })
    return () => { active = false }
  }, [page.source])
  return <section className="docs-section" aria-labelledby="docs-installation"><h2 id="docs-installation">{locale === "ja" ? "導入" : "Installation"}</h2>
    {item?.install ? <><p>{locale === "ja" ? <>初めて導入するときは、先に<a href={pageUrl(locale, "docs-get-started")}>はじめる</a>の手順で Registry を登録します。</> : <>Before your first install, register the Registry as shown in <a href={pageUrl(locale, "docs-get-started")}>Get Started</a>.</>}</p><CopyBlock code={item.install.command} locale={locale}/><p>{locale === "ja" ? "バージョン" : "Version"}: <code>{item.install.version}</code></p></> : <p>{locale === "ja" ? "このアイテムの CLI 導入コマンドは、Registry の検品が完了してから表示します。" : "The CLI installation command appears after Registry validation for this item."}</p>}
    {item && <><p>{locale === "ja" ? "導入ファイル" : "Installed files"}: {item.files.map((file) => installedPath(file.target)).join(", ")}</p>{item.registryDependencies.length > 0 && <p>Registry dependencies: {item.registryDependencies.join(", ")}</p>}{item.npmDependencies.length > 0 && <p>npm dependencies: {item.npmDependencies.join(", ")}</p>}</>}
  </section>
}

function Preview({ page, locale, theme }: { page: SitePage; locale: Locale; theme: SiteTheme }) {
  const isDirect = componentPreviewIds.has(page.docs?.previewId ?? "")
  const [Component, setComponent] = useState<ComponentType<PreviewProps> | null>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")
  const [brand, setBrand] = useState<"neutral" | "blue" | "violet">("neutral")
  const [width, setWidth] = useState(960)
  useEffect(() => {
    let active = true
    setComponent(null)
    setStatus("loading")
    const load = isDirect ? componentPreviewModules["./component-preview.tsx"] : previewModules["./managed-preview.tsx"]
    if (load) load().then((module) => {
      if (!active) return
      const adapter = isDirect ? (module as { ComponentPreview?: ComponentType<PreviewProps> }).ComponentPreview : (module as { ManagedPreview?: ComponentType<PreviewProps> }).ManagedPreview
      if (!adapter) throw new Error("Preview adapter export unavailable")
      setComponent(() => adapter)
      if (isDirect) setStatus("ready")
    }).catch(() => { if (active) setStatus("error") })
    return () => { active = false }
  }, [page.docs?.previewId, isDirect])
  if (!page.docs?.previewId) return null
  return <section className="docs-section" aria-labelledby="docs-preview"><h2 id="docs-preview">{locale === "ja" ? "プレビュー" : "Preview"}</h2>
    {Component ? <><div className="docs-preview-controls">{!isDirect && <label>{locale === "ja" ? "表示幅" : "Preview width"}<select value={width} onChange={(event) => setWidth(Number(event.target.value))}><option value={960}>{locale === "ja" ? "デスクトップ" : "Desktop"} · 960px</option><option value={768}>{locale === "ja" ? "タブレット" : "Tablet"} · 768px</option><option value={390}>{locale === "ja" ? "モバイル" : "Mobile"} · 390px</option><option value={320}>{locale === "ja" ? "モバイル" : "Mobile"} · 320px</option></select></label>}<label>{locale === "ja" ? "ブランド" : "Brand"}<select value={brand} onChange={(event) => setBrand(event.target.value as typeof brand)}><option value="neutral">{locale === "ja" ? "ニュートラル" : "Neutral"}</option><option value="blue">{locale === "ja" ? "青" : "Blue"}</option><option value="violet">{locale === "ja" ? "紫" : "Violet"}</option></select></label></div><p className="docs-status" role={status === "error" ? "alert" : "status"}>{status === "ready" ? (locale === "ja" ? "プレビューを操作できます。" : "Preview ready.") : status === "error" ? (locale === "ja" ? "プレビューを読み込めませんでした。" : "Preview could not be loaded.") : (locale === "ja" ? "プレビューを読み込み中です。" : "Loading preview.")}</p><Component id={page.docs.previewId} locale={locale} theme={theme} brand={brand} {...(isDirect ? {} : { width, onStatus: setStatus })}/></> : status === "error" ? <p role="alert">{locale === "ja" ? "プレビューを読み込めませんでした。" : "Preview could not be loaded."}</p> : <p>{locale === "ja" ? "操作可能なプレビューは接続後に表示します。" : "The interactive preview will appear after adapter integration."}</p>}
  </section>
}

function ItemPage({ page, locale, theme }: { page: SitePage; locale: Locale; theme: SiteTheme }) {
  const copy = page[locale]
  const related = pages.filter((candidate) => candidate.docs?.layer === page.docs?.layer && candidate.docs?.group === page.docs?.group && candidate.id !== page.id).slice(0, 5)
  const [references, setReferences] = useState<SitePage[]>([])
  useEffect(() => {
    const load = sourceModules[`../../${page.source}`]
    let active = true
    setReferences([])
    if (load) load().then((value) => {
      const markdown = String(value)
      const found = pages.filter((candidate) => {
        if (!candidate.docs || candidate.id === page.id || candidate.docs.layer === page.docs?.layer) return false
        const name = candidate.en.heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        return new RegExp(`(^|[^A-Za-z0-9])${name}(?=$|[^A-Za-z0-9])`).test(markdown)
      })
      if (active) setReferences(found)
    }).catch(() => { if (active) setReferences([]) })
    return () => { active = false }
  }, [page.id, page.source])
  return <article className="docs-detail">
    <nav className="docs-breadcrumb" aria-label={locale === "ja" ? "パンくずリスト" : "Breadcrumb"}><a href={pageUrl(locale, "docs")}>Docs</a><span aria-hidden="true">/</span><a href={`${pageUrl(locale, "docs")}#${page.docs?.layer}s`}>{locale === "ja" ? japaneseGroupName[page.docs!.layer] : groupName[page.docs!.layer]}</a><span aria-hidden="true">/</span><span>{categoryName(page.docs!.group, locale)}</span><span aria-hidden="true">/</span><span aria-current="page">{copy.heading}</span></nav>
    <header className="docs-heading"><p className="section-index">{categoryName(page.docs!.group, locale)}</p><h1>{copy.heading}</h1><p>{copy.body}</p></header>
    <div className="docs-body"><div>
      <section className="docs-section" aria-labelledby="docs-overview"><h2 id="docs-overview">{locale === "ja" ? "利用判断" : "When to use"}</h2><p>{copy.usage}</p></section>
      <Preview page={page} locale={locale} theme={theme}/>
      <Installation page={page} locale={locale}/>
      <SourceSections page={page} locale={locale}/>
      <section className="docs-section" aria-labelledby="docs-api"><h2 id="docs-api">{page.docs?.layer === "page" ? (locale === "ja" ? "統合" : "Integration") : (locale === "ja" ? "API リファレンス" : "API Reference")}</h2><p>{page.docs?.layer === "page" ? (locale === "ja" ? "Page は型付きのデータ、コールバック、状態を受け取ります。認証、API、ルーターは製品側の責務です。" : "Pages receive typed data, callbacks, and state. Authentication, APIs, and routing belong to the product.") : (locale === "ja" ? "公開 props と型は Registry のソースで確認してください。" : "Use the Registry source as the authority for public props and types.")}</p><ApiSources page={page} locale={locale}/><a href={`${repo}${page.source}`} target="_blank" rel="noreferrer">{locale === "ja" ? "API と利用条件の資料 ↗" : "API and usage specification (Japanese) ↗"}</a></section>
      <section className="docs-section" aria-labelledby="docs-related"><h2 id="docs-related">{locale === "ja" ? "関連項目" : "Related"}</h2>{references.length > 0 && <><h3>{locale === "ja" ? "資料で参照する部品と構成" : "Components and patterns referenced by the source"}</h3><ul className="docs-related">{references.map((candidate) => <li key={candidate.id}><a href={pageUrl(locale, candidate.id)}>{candidate[locale].heading} <span aria-hidden="true">→</span></a></li>)}</ul></>}<h3>{locale === "ja" ? "同じ分類" : "In the same group"}</h3><ul className="docs-related">{related.map((candidate) => <li key={candidate.id}><a href={pageUrl(locale, candidate.id)}>{candidate[locale].heading} <span aria-hidden="true">→</span></a></li>)}</ul></section>
    </div><aside className="docs-aside"><p>{locale === "ja" ? "このページ" : "On this page"}</p><a href="#docs-overview">{locale === "ja" ? "利用判断" : "When to use"}</a>{page.docs?.previewId && <a href="#docs-preview">{locale === "ja" ? "プレビュー" : "Preview"}</a>}<a href="#docs-installation">{locale === "ja" ? "導入" : "Installation"}</a><a href="#docs-specification">{locale === "ja" ? "設計仕様" : "Specification"}</a><a href="#docs-api">{page.docs?.layer === "page" ? (locale === "ja" ? "統合" : "Integration") : (locale === "ja" ? "API リファレンス" : "API Reference")}</a><a href="#docs-related">{locale === "ja" ? "関連項目" : "Related"}</a></aside></div>
  </article>
}

function IndexPage({ page, locale }: { page: SitePage; locale: Locale }) {
  // The index is rendered after the browser first resolves a direct fragment URL.
  // Repeat the native fragment scroll once the target sections exist in the DOM.
  useLayoutEffect(() => {
    let frame = 0
    const focusFragment = () => {
      window.cancelAnimationFrame(frame)
      let fragment: string
      try { fragment = decodeURIComponent(window.location.hash.slice(1)) }
      catch { return }
      if (!["foundation", "components", "patterns", "pages"].includes(fragment)) return
      frame = window.requestAnimationFrame(() => {
        const target = document.getElementById(fragment)
        target?.scrollIntoView({ block: "start", behavior: "instant" })
        target?.querySelector<HTMLElement>(fragment === "foundation" ? "a" : "h2")?.focus({ preventScroll: true })
      })
    }
    focusFragment()
    window.addEventListener("hashchange", focusFragment)
    return () => { window.removeEventListener("hashchange", focusFragment); window.cancelAnimationFrame(frame) }
  }, [])
  return <div className="docs-index"><header><h1>{locale === "ja" ? "設計から実装まで。" : "From design to implementation."}</h1><p>{page[locale].body}</p></header>
    <nav id="foundation" className="docs-entry-links" aria-label={locale === "ja" ? "導入と基礎" : "Start and foundation"}>{(["docs-get-started", "docs-design-tokens", "docs-registry", "changelog"] as const).map((id) => <a key={id} href={pageUrl(locale, id)}><span>{pages.find((page) => page.id === id)?.[locale].heading}</span><span aria-hidden="true">→</span></a>)}{hasThemeBuilderRoute && <a href={pageUrl(locale, "theme-builder")}><span>Theme Builder</span><span aria-hidden="true">→</span></a>}</nav>
    <nav className="docs-entry-links" aria-label="Agent Skills"><a href={pageUrl(locale, "docs-agent-skills")}><span>Agent Skills</span><span aria-hidden="true">↗</span></a></nav>
    {groups.map((group) => {
      const items = pages.filter((page) => page.docs?.layer === group)
      const sections = [...new Set(items.map((page) => page.docs!.group))]
      return <section id={`${group}s`} className="docs-index-group" key={group} aria-labelledby={`docs-index-${group}`}><div className="docs-index-intro"><h2 id={`docs-index-${group}`} tabIndex={-1}>{locale === "ja" ? japaneseGroupName[group] : groupName[group]}</h2><p>{group === "component" ? (locale === "ja" ? "39 種類の操作と表示の部品。" : "39 controls and display elements.") : group === "pattern" ? (locale === "ja" ? "27 種類の画面を組み立てる方法。" : "27 ways to connect components into a workflow.") : (locale === "ja" ? "20 種類の業務画面の参照実装。" : "20 reference implementations for product screens.")}</p></div><div>{sections.map((section) => <div className="docs-subgroup" key={section}><h3>{categoryName(section, locale)}</h3><ul>{items.filter((page) => page.docs?.group === section).map((page) => <li key={page.id}><a href={pageUrl(locale, page.id)}>{page[locale].heading}<span aria-hidden="true">→</span></a></li>)}</ul></div>)}</div></section>
    })}
    <section className="docs-index-diagrams" aria-label={locale === "ja" ? "Web の構成図" : "Web architecture diagrams"}><DiagramFigures source="docs/web/stack.md" locale={locale} diagrams={diagramManifest.diagrams}/></section>
    <section className="docs-diagram-library" aria-labelledby="docs-diagram-library-title"><h2 id="docs-diagram-library-title">{locale === "ja" ? "その他の図" : "Additional diagrams"}</h2>
      {([['foundation', '基礎', 'Foundation'], ['components', 'コンポーネント', 'Components'], ['patterns', 'パターン', 'Patterns'], ['pages', 'ページ', 'Pages']] as const).map(([group, ja, en]) => {
        const names = diagramManifest.diagrams.filter((diagram) => diagram.sitePlacement === "library" && diagram.group === group).map((diagram) => diagram.name)
        return names.length > 0 && <details key={group}><summary>{locale === "ja" ? ja : en} ({names.length})</summary><DiagramFigures source="" locale={locale} names={names} diagrams={diagramManifest.diagrams}/></details>
      })}
    </section>
  </div>
}

type LocalizedChanges = { ja: string[]; en: string[] }
type Release = {
  version: string; date: string; added: LocalizedChanges; improved: LocalizedChanges; fixed: LocalizedChanges
  breaking: LocalizedChanges; migration: LocalizedChanges; security: LocalizedChanges; affectedItems: string[]
}
const releaseSections: { key: keyof Pick<Release, "added" | "improved" | "fixed" | "breaking" | "migration" | "security">; ja: string; en: string }[] = [
  { key: "added", ja: "追加", en: "Added" }, { key: "improved", ja: "改善", en: "Improved" },
  { key: "fixed", ja: "修正", en: "Fixed" }, { key: "breaking", ja: "互換性のない変更", en: "Breaking changes" },
  { key: "migration", ja: "移行方法", en: "Migration" }, { key: "security", ja: "安全性の修正", en: "Security" },
]
function ChangelogContent({ locale }: { locale: Locale }) {
  const [releases, setReleases] = useState<Release[] | null>(releaseManifestPresent ? null : [])
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!releaseManifestPresent) return
    let active = true
    fetch(`${import.meta.env.BASE_URL}r/changelog.json`).then((response) => {
      if (!response.ok) throw new Error("Changelog unavailable")
      return response.json() as Promise<{ source: string; releases: Release[] }>
    }).then((result) => { if (active) setReleases(result.releases) }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [])
  if (error) return <p role="alert">{locale === "ja" ? "リリース履歴を読み込めませんでした。" : "Release history could not be loaded."}</p>
  if (!releases) return <p role="status">{locale === "ja" ? "リリース履歴を読み込み中です。" : "Loading release history."}</p>
  if (!releases.length) return <p>{locale === "ja" ? "Registry & Gallery の正式なリリースはありません。" : "There are no formal Registry & Gallery releases."}</p>
  return <div className="docs-releases">{releases.map((release) => <section key={release.version} className="docs-release"><header><h2>{release.version}</h2><time dateTime={release.date}>{release.date}</time></header>{releaseSections.map(({ key, ja, en }) => release[key][locale].length > 0 && <div key={key}><h3>{locale === "ja" ? ja : en}</h3><ul>{release[key][locale].map((entry, index) => <li key={index}>{entry}</li>)}</ul></div>)}{release.affectedItems.length > 0 && <div><h3>{locale === "ja" ? "影響する Registry アイテム" : "Affected Registry items"}</h3><p>{release.affectedItems.join(", ")}</p></div>}<a href={`https://github.com/ISSEI51/flow-design/releases/tag/${encodeURIComponent(release.version)}`} target="_blank" rel="noreferrer">{locale === "ja" ? "GitHub Release を開く ↗" : "Open GitHub Release ↗"}</a></section>)}</div>
}

function GeneralPage({ page, locale }: { page: SitePage; locale: Locale }) {
  const copy = page[locale]
  return <article className="docs-general"><p className="section-index">DOCUMENTATION</p><h1>{copy.heading}</h1>{page.id !== "changelog" && <p className="docs-lead">{copy.body}</p>}
    {page.id === "docs-get-started" && copy.steps && <><h2>{locale === "ja" ? "導入する" : "Install"}</h2>{releasedCli ? <ol className="docs-steps">{copy.steps.map((step, index) => <li key={step.code}><p><InlineCode text={step.text}/></p><CopyBlock code={step.code.replaceAll("{cli}", releasedCli)} locale={locale} step={index + 1}/></li>)}</ol> : <p>{locale === "ja" ? "導入手順は、Registry の版を公開してから表示します。" : "The install steps appear after a Registry version is released."}</p>}</>}
    {page.id === "docs-design-tokens" && <><h2>Foundation</h2><p>{locale === "ja" ? "Spacing、Typography、Radius、Color、Border、Elevation、Motion、Sizing の 8 分野を定義しています。ブランド変更後は文字と操作の各状態でコントラストを確かめます。" : "The Foundation defines spacing, typography, radius, color, borders, elevation, motion, and sizing. Check contrast in every interactive state after changing brand colors."}</p><DiagramFigures source={page.source} locale={locale} diagrams={diagramManifest.diagrams}/><a href={`${repo}${page.source}`} target="_blank" rel="noreferrer">{locale === "ja" ? "Design Tokens の仕様 ↗" : "Design Tokens specification (Japanese) ↗"}</a>{hasThemeBuilderRoute && <p><a href={pageUrl(locale, "theme-builder")}>{locale === "ja" ? "Theme Builder で試す →" : "Try Theme Builder →"}</a></p>}</>}
    {page.id === "docs-registry" && <><h2>Registry</h2><p>{locale === "ja" ? "公開版の導入コマンドは、CLI で検品済みのアイテムに表示します。利用条件と公開 API を確認してから導入してください。" : "Install commands appear for items validated with the CLI. Review the usage conditions and public API before installing."}</p><a href={`${repo}docs/web/registry-gallery/foundation.md`} target="_blank" rel="noreferrer">{locale === "ja" ? "Registry 契約 ↗" : "Registry contract ↗"}</a></>}
    {page.id === "changelog" && <><ChangelogContent locale={locale}/><a href="https://github.com/ISSEI51/flow-design/releases" target="_blank" rel="noreferrer">GitHub Releases ↗</a></>}
    {page.id === "docs-get-started" && <section className="docs-agent-skills-link"><h2>{locale === "ja" ? "Agent Skill を使う" : "Use the Agent Skill"}</h2><p>{locale === "ja" ? "エージェントに設計や実装を依頼する場合は、配置方法と確認状況を確認してください。" : "When asking an agent to design or implement, review its placement instructions and verification status."}</p><p><a href={pageUrl(locale, "docs-agent-skills")}>Agent Skills →</a></p></section>}
    <p className="docs-back"><a href={pageUrl(locale, "docs")}>{locale === "ja" ? "← Docs 一覧へ" : "← All docs"}</a></p>
  </article>
}

import AgentSkillsPage from "./agent-skills"

export default function Docs({ page, locale, theme }: { page: SitePage; locale: Locale; theme: SiteTheme }) {
  if (page.id === "docs") return <IndexPage page={page} locale={locale}/>
  if (page.id === "docs-agent-skills") return <AgentSkillsPage page={page} locale={locale}/>
  if (page.docs) return <ItemPage page={page} locale={locale} theme={theme}/>
  return <GeneralPage page={page} locale={locale}/>
}
