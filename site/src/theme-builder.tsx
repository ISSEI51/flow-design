import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react"
import { ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SurfaceElement } from "@/lib/surface"
import type { Locale } from "./content"
import { useHydrated } from "./hydration"
import { ManagedPreview } from "./managed-preview"
import { chartResults, clearSettings, colorNames, contrastResults, defaultSettings, editColor, effectiveColors, exportCss, loadSettings, previewTokens, saveSettings, type ColorName, type Mode, type ThemeSettings } from "./theme-tokens"
import "./theme-builder.css"

const previewChoices = [
  { id: "button", ja: "Components · Button", en: "Components · Button" },
  { id: "search-filter", ja: "Patterns · Search & Filter", en: "Patterns · Search & Filter" },
  { id: "pages-strategic-dashboard", ja: "Pages · Strategic Dashboard", en: "Pages · Strategic Dashboard" },
  { id: "reference-app", ja: "Reference Application", en: "Reference Application" },
] as const
const primaryFields: ColorName[] = ["primary", "primary-foreground", "background", "foreground", "muted", "muted-foreground"]
const advancedFields: ColorName[] = colorNames.filter((name) => !primaryFields.includes(name))
const names: Record<ColorName, { ja: string; en: string }> = Object.fromEntries(colorNames.map((name) => [name, { ja: name.replaceAll("-", " "), en: name.replaceAll("-", " ") }])) as Record<ColorName, { ja: string; en: string }>
const hex = /^#[0-9a-f]{6}$/i

function contrastDetail(result: ReturnType<typeof contrastResults>[number], locale: Locale): string {
  if (result.pass) return locale === "ja" ? "適合" : "Pass"
  const candidate = result.suggestion
  if (!candidate) return locale === "ja" ? `${result.required}:1 以上になるよう色を調整` : `Adjust colors to reach ${result.required}:1`
  return locale === "ja"
    ? `要修正 · ${result.required}:1 以上。候補: --${candidate.name}: ${candidate.color}（${candidate.covers.length} 組を確認）`
    : `Adjust to ${result.required}:1. Candidate: --${candidate.name}: ${candidate.color} (${candidate.covers.length} checked pairs)`
}
function chartDetail(result: ReturnType<typeof chartResults>[number], locale: Locale): string {
  if (result.pass) return locale === "ja" ? "適合" : "Pass"
  const candidate = result.suggestion
  if (!candidate) return locale === "ja" ? `色差と明度差 ${result.lightness.toFixed(1)} を確認` : `Adjust color or lightness (ΔL ${result.lightness.toFixed(1)})`
  return locale === "ja" ? `要修正 · 候補: --${candidate.name}: ${candidate.color}` : `Candidate: --${candidate.name}: ${candidate.color}`
}

function ColorField({ name, value, locale, onChange }: { name: ColorName; value: string; locale: Locale; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const valid = hex.test(draft)
  return <div className="tb-color-field">
    <label htmlFor={`tb-${name}`}>{names[name][locale]}</label>
    <div className="tb-color-inputs">
      <input type="color" aria-label={`${name} ${locale === "ja" ? "色" : "color"}`} value={value} onChange={(event) => onChange(event.target.value)} />
      <SurfaceElement as="input" group="control" className="bg-background" id={`tb-${name}`} type="text" value={draft} maxLength={7} spellCheck={false} aria-invalid={!valid} aria-describedby={!valid ? `tb-${name}-error` : undefined} onChange={(event: ChangeEvent<HTMLInputElement>) => { const next = event.target.value; setDraft(next); if (hex.test(next)) onChange(next.toLowerCase()) }} />
    </div>
    {!valid && <span className="tb-field-error" id={`tb-${name}-error`}>{locale === "ja" ? "#rrggbb の形式で入力してください。" : "Enter a #rrggbb color."}</span>}
  </div>
}

export function ThemeBuilder({ locale }: { locale: Locale }) {
  const hydrated = useHydrated()
  // The first HTML has the default settings and width. Below 600 px the preview starts with the available width, which setBrowserValues
  // writes into the first HTML.
  const initial = useMemo(() => hydrated ? { settings: loadSettings(), width: window.innerWidth < 600 ? "auto" as const : 760 } : { settings: defaultSettings(), width: 760 }, [hydrated])
  const [edited, setEdited] = useState<ThemeSettings>()
  const settings = edited ?? initial.settings
  const setSettings = (change: (current: ThemeSettings) => ThemeSettings) => setEdited((current) => change(current ?? initial.settings))
  const [mode, setMode] = useState<Mode>("light")
  const [item, setItem] = useState<string>(previewChoices[0].id)
  const [chosenWidth, setWidth] = useState<number | "auto">()
  const width = chosenWidth ?? initial.width
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")
  const [message, setMessage] = useState("")
  const [previewGeneration, setPreviewGeneration] = useState(0)
  const skipSave = useRef(false)
  useEffect(() => { if (!edited) return; if (skipSave.current) { skipSave.current = false; return } saveSettings(edited) }, [edited])
  const resolved = useMemo(() => effectiveColors(settings, mode), [settings, mode])
  const results = useMemo(() => contrastResults(resolved), [resolved])
  const failed = results.filter((result) => !result.pass)
  const series = useMemo(() => chartResults(resolved), [resolved])
  const failedSeries = series.filter((result) => !result.pass)
  const tokens = useMemo(() => previewTokens(settings, mode), [settings, mode])
  const setColor = (name: ColorName, value: string) => setSettings((current) => editColor(current, mode, name, value))
  const reset = () => { const defaults = defaultSettings(); skipSave.current = true; clearSettings(); setEdited(defaults); setPreviewGeneration((current) => current + 1); setStatus("loading"); setMessage(locale === "ja" ? "初期値に戻しました。" : "Defaults restored.") }
  const copy = async () => {
    try { await navigator.clipboard.writeText(exportCss(settings)); setMessage(locale === "ja" ? "CSS をコピーしました。" : "CSS copied.") }
    catch { setMessage(locale === "ja" ? "コピーできませんでした。ダウンロードを使用してください。" : "Copy failed. Use the download instead.") }
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([exportCss(settings)], { type: "text/css;charset=utf-8" }))
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "flow-design-theme.css"; anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
    setMessage(locale === "ja" ? "CSS ファイルをダウンロードしました。" : "CSS file downloaded.")
  }
  return <section className="tb" aria-label="Theme Builder" data-needs-js data-missing={locale === "ja" ? "Theme Builder を読み込めませんでした。" : "Theme Builder could not load."}>
    <div className="tb-intro"><div><p className="tb-kicker">01 / {locale === "ja" ? "設定" : "Configure"}</p><h2>{locale === "ja" ? "基本の設定" : "Start with the essentials"}</h2><p>{locale === "ja" ? "ブランド、書体、角丸を決めてから、必要な色を調整します。余白と操作領域は Flow Design の基準を維持します。" : "Set brand, type, and radius first. Refine individual colors when needed. Spacing and control sizes retain Flow Design defaults."}</p></div>
      <SurfaceElement as="div" group="control" className="tb-mode bg-background" role="group" aria-label={locale === "ja" ? "編集中のテーマ" : "Theme being edited"}><button type="button" aria-pressed={mode === "light"} onClick={() => setMode("light")}>{locale === "ja" ? "ライト" : "Light"}</button><button type="button" aria-pressed={mode === "dark"} onClick={() => setMode("dark")}>{locale === "ja" ? "ダーク" : "Dark"}</button></SurfaceElement>
    </div>
    <div className="tb-grid"><div className="tb-editor">
      <div className="tb-fields">{primaryFields.map((name) => <ColorField key={`${mode}-${name}`} name={name} value={resolved[name]} locale={locale} onChange={(value) => setColor(name, value)} />)}</div>
      <div className="tb-options"><label>{locale === "ja" ? "書体" : "Font"}<span className="tb-select"><SurfaceElement as="select" group="control" className="bg-background" value={settings.font} onChange={(event: ChangeEvent<HTMLSelectElement>) => setSettings((current) => ({ ...current, font: event.target.value as ThemeSettings["font"] }))}><option value="system">System sans</option><option value="arial">Arial</option><option value="serif">Georgia</option><option value="mono">System mono</option></SurfaceElement><ChevronDown size={18} aria-hidden="true"/></span></label><label>{locale === "ja" ? "角丸の基準" : "Base radius"}<span className="tb-range"><input type="range" min="0.25" max="1.125" step="0.125" value={settings.radius} onChange={(event) => setSettings((current) => ({ ...current, radius: Number(event.target.value) }))} /><output>{Math.round(settings.radius * 16)}px</output></span></label></div>
      <details className="tb-advanced"><summary>{locale === "ja" ? "詳細な色を調整" : "Refine individual colors"}<span>{advancedFields.length}</span></summary><p>{locale === "ja" ? "状態色、チャート、境界線、サイドバーを編集できます。チャートは色以外のラベルや線種でも区別してください。" : "Edit status, chart, boundary, and sidebar colors. Keep chart labels and distinct line styles as well as color."}</p><div className="tb-fields">{advancedFields.map((name) => <ColorField key={`${mode}-${name}`} name={name} value={resolved[name]} locale={locale} onChange={(value) => setColor(name, value)} />)}</div></details>
      <div className="tb-actions"><Button variant="outline" className="rounded-full" onClick={reset}>{locale === "ja" ? "初期値に戻す" : "Restore defaults"}</Button></div>
    </div><div className="tb-inspection">
      <section className="tb-panel" aria-labelledby="tb-contrast-title"><p className="tb-kicker">02 / {locale === "ja" ? "検証" : "Check"}</p><h3 id="tb-contrast-title">{locale === "ja" ? "色のコントラスト" : "Color contrast"}</h3><p>{locale === "ja" ? `${results.length + series.length} 組を検査 · ${failed.length + failedSeries.length} 組に修正が必要` : `${results.length + series.length} pairs checked · ${failed.length + failedSeries.length} need adjustment`}</p><p className="tb-caution">{locale === "ja" ? "この結果は色のコントラストと系列の識別性のみです。アクセシビリティ全体の適合を示しません。" : "This checks color contrast and series distinction only; it does not certify overall accessibility."}</p><ul className="tb-results">{results.map((result) => <li key={`${result.a}-${result.b}`} className={result.pass ? "" : "tb-fail"}><span>{result.a} / {result.b}</span><strong>{result.ratio.toFixed(2)}:1</strong><span>{contrastDetail(result, locale)}</span></li>)}</ul><h4>{locale === "ja" ? "チャート系列の区別" : "Chart series distinction"}</h4><ul className="tb-results">{series.map((result) => <li key={`${result.a}-${result.b}`} className={result.pass ? "" : "tb-fail"}><span>{result.a} / {result.b}</span><strong>ΔE {result.minDeltaE.toFixed(1)}</strong><span>{chartDetail(result, locale)}</span></li>)}</ul></section>
      <section className="tb-panel" aria-labelledby="tb-export-title"><p className="tb-kicker">03 / {locale === "ja" ? "出力" : "Export"}</p><h3 id="tb-export-title">CSS Variables</h3><p>{locale === "ja" ? "既存の theme.css の後に読み込んでください。ライトとダークの設定を一緒に出力します。" : "Import after the existing theme.css. The file contains both light and dark settings."}</p><div className="tb-actions"><Button variant="default" className="rounded-full" onClick={copy}>{locale === "ja" ? "CSS をコピー" : "Copy CSS"}</Button><Button variant="outline" className="rounded-full" onClick={download}>{locale === "ja" ? "CSS をダウンロード" : "Download CSS"}</Button></div><p className="tb-message" role="status">{message}</p></section>
    </div></div>
    <section className="tb-preview-section" aria-labelledby="tb-preview-title"><div className="tb-preview-heading"><div><p className="tb-kicker">04 / {locale === "ja" ? "プレビュー" : "Preview"}</p><h2 id="tb-preview-title">{locale === "ja" ? "実際の画面で確認" : "Inspect the real interface"}</h2><p>{locale === "ja" ? "Registry の実装を分離されたプレビューで表示します。" : "The Registry implementation runs inside an isolated preview."}</p></div><div className="tb-preview-controls"><label>{locale === "ja" ? "対象" : "Item"}<span className="tb-select"><SurfaceElement as="select" group="control" className="bg-background" value={item} onChange={(event: ChangeEvent<HTMLSelectElement>) => { setItem(event.target.value); setStatus("loading") }}>{previewChoices.map((choice) => <option value={choice.id} key={choice.id}>{choice[locale]}</option>)}</SurfaceElement><ChevronDown size={18} aria-hidden="true"/></span></label><label>{locale === "ja" ? "幅" : "Width"}<span className="tb-select"><SurfaceElement as="select" group="control" className="bg-background" id="tb-preview-width" value={width} onChange={(event: ChangeEvent<HTMLSelectElement>) => setWidth(event.target.value === "auto" ? "auto" : Number(event.target.value))}><option value="auto">{locale === "ja" ? "表示幅に合わせる" : "Fit available width"}</option><option value={760}>Desktop · 760px</option><option value={390}>Mobile · 390px</option><option value={320}>Mobile · 320px</option></SurfaceElement><ChevronDown size={18} aria-hidden="true"/></span></label></div></div><p className="tb-preview-status" role="status">{status === "loading" ? (locale === "ja" ? "プレビューを読み込み中" : "Loading preview") : status === "error" ? (locale === "ja" ? "プレビューを読み込めませんでした" : "Preview could not load") : (locale === "ja" ? "プレビュー準備完了" : "Preview ready")}</p><ManagedPreview key={previewGeneration} id={item} locale={locale} theme={mode} width={width === "auto" ? undefined : width} tokens={tokens} onStatus={setStatus} /></section>
  </section>
}
