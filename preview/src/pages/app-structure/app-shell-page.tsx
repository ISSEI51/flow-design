import { useState } from "react"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { Bullets, Code, S, Schematic, SchematicLines, ShellFrame } from "./parts"
import { cn } from "@/lib/utils"
import { usePatternCopy } from "./locale"

const shells = [
  { id: "sidebar", name: "Sidebar Shell", use: "業務 SaaS、管理画面の標準", useEn: "Default for business SaaS and admin tools", src: "#/structure-app?page=customers" },
  { id: "header", name: "Header Shell", use: "主要な機能が少ないサービス", useEn: "Services with a small set of primary features", src: "#/shell-examples?type=header" },
  { id: "hybrid", name: "Hybrid Shell", use: "大規模な製品で機能群を切り替える", useEn: "Large products with distinct feature groups", src: "#/shell-examples?type=hybrid&page=customers" },
  { id: "minimal", name: "Minimal Shell", use: "ログイン、集中して行う操作", useEn: "Sign-in and focused tasks", src: "#/structure-app?page=login" },
  { id: "bottom", name: "Bottom Navigation", use: "一般消費者向け、主要な機能が 3〜5 個（モバイル）", useEn: "Consumer apps with three to five primary features on mobile", src: "#/shell-examples?type=bottom" },
] as const

function ShellSchematic({ id }: { id: (typeof shells)[number]["id"] }) {
  const localizedCopy = usePatternCopy()
  if (id === "sidebar")
    return (
      <Schematic label={localizedCopy("左に Sidebar、右にメインの内容", "Sidebar on the left, main content on the right")}>
        <div className={S.sidebar} />
        <SchematicLines />
      </Schematic>
    )
  if (id === "header")
    return (
      <Schematic label={localizedCopy("上にヘッダーとナビゲーション、その下にメインの内容", "Header and navigation above the main content")} className="flex-col">
        <div className={S.header} />
        <SchematicLines />
      </Schematic>
    )
  if (id === "hybrid")
    return (
      <Schematic label={localizedCopy("上に機能群を切り替えるヘッダー、その下の左に Sidebar、右にメインの内容", "A header for switching feature groups above a sidebar and main content")} className="flex-col">
        <div className={S.header} />
        <div className="flex flex-1">
          <div className={S.sidebar} />
          <SchematicLines count={3} />
        </div>
      </Schematic>
    )
  if (id === "minimal")
    return (
      <Schematic label={localizedCopy("ナビゲーションがなく、中央に狭い内容", "No navigation, with narrow content centered on the page")} className="flex-col items-center justify-center">
        <div className="flex w-2/5 flex-col gap-2">
          <div className={cn(S.strong, "w-1/2")} />
          <div className={S.line} />
          <div className={S.line} />
          <div className="h-3 rounded-full bg-muted-foreground/40" />
        </div>
      </Schematic>
    )
  return (
    <Schematic label={localizedCopy("モバイルの画面の下に、4 つの機能のナビゲーション", "Navigation for four features at the bottom of a mobile screen")} className="mx-auto w-24 flex-col">
      <SchematicLines count={5} />
      <div className="flex h-6 shrink-0 items-center justify-around bg-sidebar">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cn("size-2 rounded-full", i === 0 ? "bg-muted-foreground" : "bg-border")} />
        ))}
      </div>
    </Schematic>
  )
}

export function AppShellPage() {
  const localizedCopy = usePatternCopy()
  const [shell, setShell] = useState<(typeof shells)[number]["id"]>("sidebar")
  const current = shells.find((s) => s.id === shell)!
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / App Structure"
        name="App Shell"
        lead={localizedCopy("製品の画面全体の骨組み。ナビゲーション、メインの内容、スクロールの領域の関係を決める。業務アプリケーションは Sidebar Shell を標準にする。", "The overall structure of a product screen. It defines how navigation, main content, and scrolling relate. Sidebar Shell is the default for business applications.")}
      />

      <Section title={localizedCopy("構造の使い分け", "Choosing a shell")} lead={localizedCopy("機能の数と、機能の間を移動する頻度で選ぶ。4 種類は 1 つの部品の Variant ではなく、同じ部品（AppShell、Sidebar、AppShellHeader）の組み合わせで作る。", "Choose based on the number of features and how often people switch between them. The four shells are composed from AppShell, Sidebar, and AppShellHeader; they are not variants of one component.")}>
        <div className="grid gap-x-8 gap-y-10 sm:grid-cols-2">
          {shells.map((s) => (
            <div key={s.id} className="min-w-0">
              <ShellSchematic id={s.id} />
              <h3 className="mt-4 text-ui font-semibold">
                {s.name}
                {s.id === "sidebar" && <span className="ml-2 font-normal text-muted-foreground">{localizedCopy("標準", "Default")}</span>}
              </h3>
              <p className="mt-1 text-ui text-muted-foreground">{localizedCopy(s.use, s.useEn)}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title={localizedCopy("実際に操作する", "Try the demo")} lead={localizedCopy("Sidebar の開閉、ページの移動、モバイルのメニューを確かめる。iframe の中は、選んだ幅の画面として描画する。", "Open and collapse the sidebar, move between pages, and try the mobile menu. The iframe renders at the selected viewport width.")}>
        <fieldset className="mb-6 flex flex-wrap gap-x-6 gap-y-2 text-ui">
          <legend className="mb-2 text-ui font-medium">{localizedCopy("構造", "Shell")}</legend>
          {shells.map((s) => (
            <label key={s.id} className="flex min-h-10 cursor-pointer items-center gap-2">
              <input type="radio" name="shell" value={s.id} checked={shell === s.id} onChange={() => setShell(s.id)} className="size-4 accent-[var(--primary)]" />
              {s.name}
            </label>
          ))}
        </fieldset>
        <ShellFrame key={current.id} src={current.src} title={current.name} testId="shell-frame" defaultDevice={current.id === "bottom" ? "mobile" : "desktop"} />
      </Section>

      <Section title={localizedCopy("Sidebar Shell の標準", "Sidebar Shell defaults")} lead={localizedCopy("寸法と面は Sidebar（Components）の仕様をそのまま使う。", "Use the dimensions and surfaces defined by the Sidebar component.")}>
        <Row label="Sidebar">{localizedCopy("展開時 240px、折りたたみ時 64px。背景は sidebar（薄いニュートラル）で、メインとの境界線は引かない。", "240px when expanded and 64px when collapsed. Use the light neutral sidebar surface without a border against the main content.")}</Row>
        <Row label={localizedCopy("グローバルヘッダー", "Global header")}>{localizedCopy("全画面に共通の操作（検索、お知らせ、機能群の切り替え）がある場合だけ置く。デスクトップで不要な場合も、モバイルではメニューを開くボタンのために置く（md:hidden）。", "Add one only when actions such as search, notifications, or switching feature groups apply across the product. Even if desktop does not need one, mobile needs a button to open the menu (md:hidden).")}</Row>
        <Row label={localizedCopy("下部", "Footer")}>{localizedCopy("製品の設定とアカウントを Sidebar の下部に置く。", "Place product settings and the account menu at the bottom of the sidebar.")}</Row>
        <Row label={localizedCopy("スクロール", "Scrolling")}>{localizedCopy("ページ全体（document）はスクロールさせない。メインの領域（main）と、Sidebar のメニュー（SidebarContent）が、それぞれ独立して縦にスクロールする。", "Do not scroll the whole document. The main region and SidebarContent each scroll vertically within their own area.")}</Row>
      </Section>

      <Section title={localizedCopy("スクロールの領域", "Scrolling regions")}>
        <Compare
          bad={
            <Schematic label={localizedCopy("ページ全体がスクロールし、固定したヘッダーとフッターが内容に重なる", "The entire page scrolls, allowing a fixed header and footer to cover content")} className="w-full flex-col">
              <div className="h-5 shrink-0 bg-sidebar shadow-menu" />
              <SchematicLines count={4} />
              <div className="h-5 shrink-0 bg-sidebar" />
            </Schematic>
          }
          badNote={localizedCopy("position: fixed のヘッダーとフッターを重ねると、内容とフォーカスした要素が隠れる。スクロールの領域が増えると、どこをスクロールしているかわからなくなる。", "Overlaying a position: fixed header and footer can hide content and focused controls. Multiple scroll regions also make it unclear where scrolling will occur.")}
          good={
            <Schematic label={localizedCopy("ヘッダーとナビゲーションは固定の領域、メインの領域だけがスクロールする", "The header and navigation stay in fixed layout regions; only the main region scrolls")} className="w-full">
              <div className={S.sidebar} />
              <div className="flex flex-1 flex-col">
                <SchematicLines count={3} className="overflow-hidden" />
                <div className="mx-3 mb-2 h-1 rounded-full bg-muted-foreground/30" />
              </div>
            </Schematic>
          }
          goodNote={localizedCopy("ナビゲーションはレイアウトの中に置き、内容に重ねない。縦にスクロールするのはメインの領域だけ。", "Keep navigation within the layout so it does not cover content. Only the main region scrolls vertically.")}
        />
      </Section>

      <Section title={localizedCopy("モバイル", "Mobile")}>
        <Row label={localizedCopy("業務アプリケーション", "Business applications")}>{localizedCopy("左から開く Sheet でナビゲーションを表示する（Sidebar のモバイルの表示）。項目を選んで移動したら閉じる。", "Show navigation in a Sheet that opens from the left, as in Sidebar's mobile presentation. Close it after the user selects a destination.")}</Row>
        <Row label={localizedCopy("一般消費者向け", "Consumer applications")}>{localizedCopy("主要な機能が 3〜5 個で、機能の間を頻繁に移動する場合は、Bottom Navigation を使ってよい（Navigation を参照）。", "Use Bottom Navigation only when there are three to five primary features and people switch between them frequently (see Navigation).")}</Row>
        <Row label="Safe Area">{localizedCopy("ヘッダーの上、Bottom Navigation の下、左右に env(safe-area-inset-*) の余白を取る。値は CSS 変数 --app-safe-top などで上書きできる。製品の HTML の viewport に viewport-fit=cover が必要。", "Allow space for env(safe-area-inset-*) above the header, below Bottom Navigation, and on both sides. CSS variables such as --app-safe-top can override the values. The product's viewport meta tag needs viewport-fit=cover.")}</Row>
        <Row label={localizedCopy("高さ", "Height")}>{localizedCopy("画面の高さは 100dvh。モバイルのブラウザのアドレスバーの表示と非表示に追従する。", "Use 100dvh for the screen height so it follows changes to the mobile browser's address bar.")}</Row>
        <Row label={localizedCopy("ソフトウェアキーボード", "Software keyboard")}>{localizedCopy("Bottom Navigation は、タッチ操作の端末で文字の入力欄にフォーカスがある間は隠す。固定の要素が入力欄とキーボードの間に残らない。", "Hide Bottom Navigation while a text field has focus on a touch device. No fixed element should remain between the field and the keyboard.")}</Row>
      </Section>

      <Section title={localizedCopy("操作とアクセシビリティ", "Interaction and accessibility")}>
        <Row label={localizedCopy("ランドマーク", "Landmarks")}>{localizedCopy("header（グローバルヘッダー）、nav（メインメニュー）、main を 1 つずつ置く。Sidebar の中のナビゲーションは nav の「メインメニュー」。", "Provide one header (global header), one nav (main menu), and one main. Label navigation in the sidebar as “Main menu.”")}</Row>
        <Row label={localizedCopy("スキップリンク", "Skip link")}>{localizedCopy("最初の Tab で「メインコンテンツへ移動」を表示する。押すと main にフォーカスが移り、次の Tab で内容の最初の操作に移る。URL のハッシュは変えない（ハッシュでルーティングする製品でも使える）。", "The first Tab reveals “Skip to main content.” Activating it focuses main; the next Tab moves to the first control in the content. Do not change the URL hash, so hash routers can use this pattern.")}</Row>
        <Row label={localizedCopy("移動の後のフォーカス", "Focus after navigation")}>{localizedCopy("AppShellMain の pageKey が変わったら、メインの領域を先頭までスクロールし、ページの見出し（h1）にフォーカスを移す。モバイルのメニューから移動した場合は、メニューが閉じてから移す。", "When AppShellMain's pageKey changes, scroll main to the top and focus the page heading (h1). After navigation from the mobile menu, wait until the menu closes before moving focus.")}</Row>
        <Row label={localizedCopy("Sidebar の開閉", "Sidebar controls")}>{localizedCopy("展開と折りたたみは SidebarTrigger、SidebarRail（ポインターだけ）、Ctrl / ⌘ + B。開閉の状態の保存は製品が行う。", "Use SidebarTrigger, SidebarRail (pointer only), and Ctrl / ⌘ + B to expand or collapse the sidebar. The product persists the state.")}</Row>
        <Row label={localizedCopy("SSR と Hydration", "SSR and hydration")}>{localizedCopy("サーバーでは window と document を参照しない。サーバーの HTML はデスクトップの表示で、Hydration の後にモバイルの表示へ切り替わる。モバイルの幅では、Hydration の前も CSS で Sidebar を隠す。", "Do not access window or document on the server. Server HTML starts in desktop mode, then switches to mobile after hydration. CSS hides the sidebar at mobile widths even before hydration.")}</Row>
      </Section>

      <Section title={localizedCopy("実装例", "Implementation example")}>
        <Code>{`<AppShell sidebarOpen={open} onSidebarOpenChange={save}>
  <Sidebar>…<SidebarNav groups={groups} currentId={currentId} onNavigate={go} />…</Sidebar>
  <AppShellBody>
    <AppShellHeader className="md:hidden">
      <SidebarTrigger />
      製品名
    </AppShellHeader>
    <AppShellMain pageKey={location.pathname}>
      <PageLayout width="full">…</PageLayout>
    </AppShellMain>
  </AppShellBody>
</AppShell>`.replace("製品名", localizedCopy("製品名", "Product name"))}</Code>
      </Section>

      <Section title={localizedCopy("製品の責務", "Product responsibilities")}>
        <Bullets
          items={[
            localizedCopy("ルーティング、現在地の判定（currentId）、認証、権限、データの取得", "Routing, determining the active item (currentId), authentication, authorization, and data retrieval"),
            localizedCopy("Sidebar の開閉の状態の保存（cookie、localStorage、サーバー）", "Persisting sidebar expansion state in a cookie, localStorage, or on the server"),
            localizedCopy("戻る・進むでのスクロールの復元。document ではなく main がスクロールするため、ルーターの既定の復元は効かない。useAppShell().mainRef の scrollTop を保存し、戻ったときに設定する", "Restoring scroll position on back and forward navigation. Because main scrolls instead of document, the router's default restoration does not apply. Save useAppShell().mainRef.scrollTop and restore it on return."),
            localizedCopy("viewport の meta の viewport-fit=cover と、必要に応じて interactive-widget", "The viewport meta tag's viewport-fit=cover and, when needed, interactive-widget"),
            localizedCopy("ページの移動の前の未保存の変更の確認（Forms & Workflows で扱う）", "Confirming unsaved changes before navigation (covered in Forms & Workflows)"),
          ]}
        />
      </Section>
    </article>
  )
}
