import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Separator } from "@/components/ui/separator"
import { SiteSelect } from "./site-select"
import { GlassProvider } from "@/glass/glass"
import { CopyButton } from "./copy-button"
import { ManagedPreview, previewBrandTokens, type ManagedPreviewProps } from "./managed-preview"
import { isPreviewTokens } from "./preview-contract"
import previewCss from "./preview-theme.css?inline"
import "./component-preview.css"

export type ComponentPreviewProps = ManagedPreviewProps
type DirectId = "button" | "badge" | "avatar" | "separator"
const directIds = new Set(["button", "badge", "avatar", "separator"])

function ShadowPreview({ theme, tokens, children }: { theme: "light" | "dark"; tokens?: ManagedPreviewProps["tokens"]; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const activeTokenNames = useRef<string[]>([])
  const [mount, setMount] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    const element = host.current
    if (!element) return
    const shadow = element.shadowRoot ?? element.attachShadow({ mode: "open" })
    const style = document.createElement("style")
    // The Registry styles are scoped to the shadow host. The official site's root is untouched.
    style.textContent = previewCss.replaceAll(":root", ":host").replaceAll(/\.dark(?=[\s:{])/g, ":host(.dark)")
    const target = document.createElement("div")
    target.className = "min-h-40 bg-background p-8 text-foreground"
    shadow.append(style, target)
    setMount(target)
    return () => { shadow.replaceChildren() }
  }, [])
  useEffect(() => {
    const element = host.current
    if (!element) return
    element.classList.toggle("dark", theme === "dark")
    element.style.colorScheme = theme
    for (const name of activeTokenNames.current) element.style.removeProperty(name)
    activeTokenNames.current = []
    for (const [name, value] of Object.entries(isPreviewTokens(tokens) ? tokens : {})) { element.style.setProperty(name, value); activeTokenNames.current.push(name) }
  }, [theme, tokens])
  return <div ref={host} className="component-preview-shadow">{/* The previews show the standard surfaces. */}{mount && createPortal(<GlassProvider parts={[]}>{children}</GlassProvider>, mount)}</div>
}

function Code({ value, locale }: { value: string; locale: "ja" | "en" }) {
  const pieces = value.split(/("[^"]*"|\b(?:import|from|true|false)\b|<[\w/]+|\/>)/g)
  return <div className="component-preview-code"><CopyButton code={value} label={locale === "ja" ? "コードをコピー" : "Copy code"} locale={locale}/><pre><code>{pieces.map((piece, index) => <span key={index} className={piece.startsWith('"') ? "code-string" : /^(import|from|true|false|<)/.test(piece) ? "code-keyword" : undefined}>{piece}</span>)}</code></pre></div>
}

function DirectPreview(props: ComponentPreviewProps & { id: DirectId }) {
  const [tab, setTab] = useState<"preview" | "code">("preview")
  const [variant, setVariant] = useState("default")
  const [size, setSize] = useState("default")
  const [disabled, setDisabled] = useState(false)
  const [focusableWhenDisabled, setFocusableWhenDisabled] = useState(false)
  const [loading, setLoading] = useState(false)
  const [orientation, setOrientation] = useState<"horizontal" | "vertical">("horizontal")
  const [decorative, setDecorative] = useState(false)
  const label = props.locale === "ja" ? "操作を試す" : "Try the action"
  const badgeLabel = props.locale === "ja" ? "確認済み" : "Verified"
  const code = props.id === "button"
    ? `import { Button } from "@/components/ui/button"\n\n<Button${variant !== "default" ? ` variant="${variant}"` : ""}${size !== "default" ? ` size="${size}"` : ""}${disabled ? " disabled" : ""}${focusableWhenDisabled ? " focusableWhenDisabled" : ""}${loading ? " loading" : ""}>${label}</Button>`
    : props.id === "badge" ? `import { Badge } from "@/components/ui/badge"\n\n<Badge variant="${variant === "default" ? "neutral" : variant}">${badgeLabel}</Badge>`
    : props.id === "avatar" ? `import { Avatar, AvatarFallback } from "@/components/ui/avatar"\n\n<Avatar label="${props.locale === "ja" ? "山田 花子" : "Hanako Yamada"}"><AvatarFallback>${props.locale === "ja" ? "山" : "HY"}</AvatarFallback></Avatar>`
    : `import { Separator } from "@/components/ui/separator"\n\n<Separator orientation="${orientation}"${decorative ? " decorative" : ""} />`
  const reset = () => { setVariant("default"); setSize("default"); setDisabled(false); setFocusableWhenDisabled(false); setLoading(false); setOrientation("horizontal"); setDecorative(false) }
  const buttonVariants = ["default", "secondary", "outline", "ghost", "destructive", "link"]
  const badgeVariants = ["neutral", "success", "warning", "destructive", "info"]
  return <section className="component-preview" aria-label={props.locale === "ja" ? `${props.id} のプレビュー` : `${props.id} preview`}>
    <div className="component-preview-toolbar"><div role="tablist" aria-label={props.locale === "ja" ? "表示" : "View"}><Button variant="ghost" size="xs" className="rounded-full" role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")}>{props.locale === "ja" ? "プレビュー" : "Preview"}</Button><Button variant="ghost" size="xs" className="rounded-full" role="tab" aria-selected={tab === "code"} onClick={() => setTab("code")}>{props.locale === "ja" ? "コード" : "Code"}</Button></div><Button variant="outline" size="xs" className="rounded-full" onClick={reset}>{props.locale === "ja" ? "初期化" : "Reset"}</Button></div>
    {tab === "preview" ? <><div className="component-preview-controls">
      {(props.id === "button" || props.id === "badge") && <SiteSelect label={props.locale === "ja" ? "種類" : "Variant"} value={variant} onValueChange={setVariant} options={(props.id === "button" ? buttonVariants : badgeVariants).map((value) => ({ value, label: value }))}/>}
      {props.id === "button" && <><SiteSelect label={props.locale === "ja" ? "サイズ" : "Size"} value={size} onValueChange={setSize} options={["xs", "sm", "default", "lg"].map((value) => ({ value, label: value }))}/><label><input type="checkbox" checked={disabled} onChange={(event) => { setDisabled(event.target.checked); if (!event.target.checked) setFocusableWhenDisabled(false) }}/>{props.locale === "ja" ? "無効" : "Disabled"}</label><label><input type="checkbox" checked={focusableWhenDisabled} disabled={!disabled} onChange={(event) => setFocusableWhenDisabled(event.target.checked)}/>{props.locale === "ja" ? "無効時もフォーカス可能" : "Focusable disabled"}</label><label><input type="checkbox" checked={loading} onChange={(event) => setLoading(event.target.checked)}/>{props.locale === "ja" ? "読み込み中" : "Loading"}</label></>}
      {props.id === "separator" && <><SiteSelect label={props.locale === "ja" ? "向き" : "Orientation"} value={orientation} onValueChange={setOrientation} options={(["horizontal", "vertical"] as const).map((value) => ({ value, label: value }))}/><label><input type="checkbox" checked={decorative} onChange={(event) => setDecorative(event.target.checked)}/>{props.locale === "ja" ? "装飾用" : "Decorative"}</label></>}
    </div><ShadowPreview theme={props.theme} tokens={{ ...previewBrandTokens[props.brand ?? "neutral"], ...props.tokens }}><div className="flex min-h-24 items-center justify-center gap-6">{props.id === "button" ? <Button variant={variant as "default"} size={size as "default"} disabled={disabled} focusableWhenDisabled={focusableWhenDisabled} loading={loading}>{label}</Button> : props.id === "badge" ? <Badge variant={(variant === "default" ? "neutral" : variant) as "neutral"}>{badgeLabel}</Badge> : props.id === "avatar" ? <Avatar label={props.locale === "ja" ? "山田 花子" : "Hanako Yamada"}><AvatarFallback>{props.locale === "ja" ? "山" : "HY"}</AvatarFallback></Avatar> : <div className={orientation === "vertical" ? "flex h-16" : "w-full"}><Separator orientation={orientation} decorative={decorative}/></div>}</div></ShadowPreview></> : <Code value={code} locale={props.locale}/ >}
  </section>
}

export function ComponentPreview(props: ComponentPreviewProps) {
  return directIds.has(props.id) ? <DirectPreview key={props.id} {...props} id={props.id as DirectId}/> : <ManagedPreview {...props}/>
}
