import { useState } from "react"

import { PageColumns } from "@/patterns/page-layout"
import { cn } from "@/lib/utils"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { Bullets, Code, S, Schematic, SchematicLines, ShellFrame } from "./parts"
import { usePatternCopy } from "./locale"
import { usePreviewLocale } from "../../preview-locale"

const widthTable = [
  { id: "full", name: "Full Width", px: null, use: "一覧、Table" },
  { id: "wide", name: "Wide", px: 1440, use: "分析、ダッシュボード" },
  { id: "standard", name: "Standard", px: 960, use: "詳細、設定" },
  { id: "focused", name: "Focused", px: 640, use: "登録、編集、フォーム" },
  { id: "compact", name: "Compact", px: 400, use: "ログイン、認証" },
] as const
const widthUsesEn: Record<(typeof widthTable)[number]["id"], string> = {
  full: "Lists and tables",
  wide: "Analytics and dashboards",
  standard: "Details and settings",
  focused: "Creation, editing, and forms",
  compact: "Sign-in and authentication",
}

function WidthBars() {
  const localizedCopy = usePatternCopy()
  // 1920px の画面に対する割合で示す
  return (
    <div role="img" aria-label={localizedCopy("5 種類の最大幅を、1920px の画面に対する割合で示した図", "Diagram comparing five maximum widths with a 1920px screen")} className="flex flex-col gap-3">
      {widthTable.map((w) => (
        <div key={w.id} className="grid grid-cols-[7rem_1fr] items-center gap-4 text-ui">
          <span className="font-medium">{w.name}</span>
          <div className="h-6 rounded-xs bg-sidebar">
            <div className="h-6 rounded-xs bg-muted-foreground/40" style={{ width: w.px ? `${(w.px / 1920) * 100}%` : "100%" }} />
          </div>
        </div>
      ))}
    </div>
  )
}

const sizes = [
  { value: "100%", label: "幅いっぱい" },
  { value: "720px", label: "720px" },
  { value: "420px", label: "420px" },
]

function ColumnsDemo() {
  const localizedCopy = usePatternCopy()
  const [size, setSize] = useState("100%")
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-wrap gap-x-4 text-ui">
        <legend className="mb-2 font-medium">{localizedCopy("内容の領域の幅（Sidebar の開閉で変わる幅を想定）", "Content container width (changes when the Sidebar expands or collapses)")}</legend>
        {sizes.map((s) => (
          <label key={s.value} className="flex min-h-10 cursor-pointer items-center gap-2">
            <input type="radio" name="columns-width" checked={size === s.value} onChange={() => setSize(s.value)} className="size-4 accent-[var(--primary)]" />
              {s.value === "100%" ? localizedCopy("幅いっぱい", "Full width") : s.label}
          </label>
        ))}
      </fieldset>
      {/* 枠の内側に余白を取らず、資料の内容の幅（912px）をそのまま列の領域にする */}
      <div data-testid="columns-demo" className="max-w-full border-y border-border py-6" style={{ width: size }}>
        <PageColumns layout="main-aside">
          <div data-testid="columns-main" className="min-w-0">
            <p className="text-heading">{localizedCopy("メイン", "Main")}</p>
            <p className="mt-2 text-ui text-muted-foreground">{localizedCopy("顧客の契約、連絡先、補足。最も重要な情報なので DOM の先頭に置く。", "Customer contracts, contacts, and details. Put this most important information first in the DOM.")}</p>
          </div>
          <div data-testid="columns-aside" className="min-w-0">
            <p className="text-heading">{localizedCopy("補足", "Aside")}</p>
            <p className="mt-2 text-ui text-muted-foreground">{localizedCopy("次にすること、最近の活動。56rem 未満では、メインの下に並ぶ。", "Next actions and recent activity. Below 56rem, this follows the main content.")}</p>
          </div>
        </PageColumns>
      </div>
    </div>
  )
}

export function PageLayoutPage() {
  const localizedCopy = usePatternCopy()
  const locale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / App Structure"
        name="Page Layout"
        lead={localizedCopy("ページの内容の最大幅、配置、余白、列の構成、スクロールを決める。最大幅は、画面の目的と、読む・入力する・比べるの違いから選ぶ。", "Page Layout defines maximum content width, alignment, padding, columns, and scrolling. Choose the maximum width according to whether people need to read, enter, or compare information.")}
      />

      <Section title={localizedCopy("最大幅", "Maximum width")} lead={localizedCopy("5 種類を標準とする。製品は CSS 変数（--page-width-wide など）で上書きでき、ページごとには maxWidth で変えられる。", "Five widths are standard. A product can override them with CSS variables such as --page-width-wide, or set maxWidth for an individual page.")}>
        <WidthBars />
        <table className="mt-8 w-full text-left text-ui">
          <thead className="text-muted-foreground">
            <tr className="border-b border-border">
              <th scope="col" className="h-table-row pr-4 font-medium">{localizedCopy("種類", "Type")}</th>
              <th scope="col" className="h-table-row pr-4 text-right font-medium">{localizedCopy("最大幅", "Maximum width")}</th>
              <th scope="col" className="h-table-row font-medium">{localizedCopy("主な用途", "Typical use")}</th>
            </tr>
          </thead>
          <tbody>
            {widthTable.map((w) => (
              <tr key={w.id} className="border-b border-border">
                <td className="h-table-row pr-4">
                  {w.name}
                  <code className="ml-2 text-caption text-muted-foreground">width="{w.id}"</code>
                </td>
                <td className="pr-4 text-right tabular-nums">{w.px ? `${w.px.toLocaleString(locale === "en" ? "en-US" : "ja-JP")}px` : localizedCopy("上限なし", "No maximum")}</td>
                <td>{localizedCopy(w.use, widthUsesEn[w.id])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title={localizedCopy("最大幅と余白の適用範囲", "Where width and padding apply")}>
        <Row label={localizedCopy("ページの余白", "Page padding")}>{localizedCopy("PageLayout の要素（data-slot=\"page-layout\"）が持つ。デスクトップ（768px 以上）は 24px、モバイルは 16px。上の余白も同じ値にする。", "The PageLayout element (data-slot=\"page-layout\") supplies it: 24px on desktop widths of at least 768px and 16px on mobile. Use the same value above the content.")}</Row>
        <Row label={localizedCopy("最大幅", "Maximum width")}>{localizedCopy("内側の要素（data-slot=\"page-layout-content\"）が持つ。ページの余白を除いた内容の幅である。", "The inner element (data-slot=\"page-layout-content\") owns it. It describes content width after page padding is excluded.")}</Row>
        <Row label={localizedCopy("配置", "Alignment")}>{localizedCopy("Sidebar のある業務画面は左寄せ（align=\"start\"）。ページの間で内容の開始位置がそろう。独立した画面（ログインなど）は中央寄せ（align=\"center\"）。", "Align business screens with a Sidebar to the start (align=\"start\") so content starts at the same position across pages. Center independent screens such as sign-in (align=\"center\").")}</Row>
        <ShellFrame src="#/shell-examples?type=layout&width=standard" title={localizedCopy("ページ幅の切り替え", "Change page width")} testId="layout-frame" height={560} />
      </Section>

      <Section title={localizedCopy("列の構成", "Columns")} lead={localizedCopy("内容の関係で 1 列と複数列を使い分ける。列の数は、画面の幅ではなく内容の領域の幅（Container Query）で切り替える。Sidebar を開閉すると、同じ画面の幅でも内容の幅が変わるため。", "Choose one or more columns based on the relationship between content. Switch by the content container width (Container Query), not viewport width, because opening the Sidebar changes available content width.")}>
        <ColumnsDemo />
        <Row label={localizedCopy("DOM の順序", "DOM order")}>{localizedCopy("狭い領域では DOM の順序のとおり 1 列に並べる。視覚の順序だけを入れ替えない（order、grid の配置）。重要な情報を DOM の先頭に置く。", "In narrow containers, stack content in DOM order. Do not change only its visual order with CSS order or grid placement. Put the most important content first in the DOM.")}</Row>
      </Section>

      <Section title={localizedCopy("スクロール", "Scrolling")}>
        <Row label={localizedCopy("縦のスクロール", "Vertical scrolling")}>{localizedCopy("原則として 1 つ（メインの領域）。Sidebar、Sheet、Table など必要な場合だけ独立したスクロールを許容する。", "Usually use one vertical scroll region: main. Allow separate scrolling only where needed, such as a Sidebar, Sheet, or Table.")}</Row>
        <Row label={localizedCopy("横のスクロール", "Horizontal scrolling")}>{localizedCopy("ページ全体の横スクロールは禁止。列の多い Table などは、その領域の中で横にスクロールする。", "Do not scroll the entire page horizontally. Scroll a wide Table within its own region.")}</Row>
        <Row label={localizedCopy("固定の要素", "Fixed elements")}>{localizedCopy("固定したヘッダーとフッターを安易に重ねない。Sticky の領域を使う場合は、フォーカスした要素が隠れないようにする（Page Header を参照）。", "Avoid overlaying content with fixed headers and footers. If using a sticky region, keep focused controls visible (see Page Header).")}</Row>
        <Compare
          bad={
            <Schematic label={localizedCopy("ページの中に縦のスクロールの領域が 3 つある", "Three vertical scroll regions inside one page")} className="w-full gap-2 p-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="relative flex-1 overflow-hidden rounded-xs border border-border">
                  <SchematicLines count={6} />
                  <div className="absolute top-2 right-1 h-8 w-1 rounded-full bg-muted-foreground/40" />
                </div>
              ))}
            </Schematic>
          }
          badNote={localizedCopy("スクロールの領域が入れ子や並列になると、ホイールやスワイプの操作がどこに効くかわからなくなる。", "With nested or parallel scroll regions, people cannot tell where a wheel or swipe will scroll.")}
          good={
            <Schematic label={localizedCopy("ページの縦のスクロールは 1 つで、表だけが横にスクロールする", "One vertical scroll region for the page, with horizontal scrolling only inside the table")} className="w-full">
              <div className={S.sidebar} />
              <div className="flex flex-1 flex-col gap-2 p-3">
                <div className={cn(S.strong, "w-1/3")} />
                <div className="overflow-hidden rounded-xs border border-border p-2">
                  <div className="h-10 w-[140%] rounded-xs bg-sidebar" />
                </div>
                <div className={S.line} />
              </div>
            </Schematic>
          }
          goodNote={localizedCopy("縦はメインの領域だけ。表は領域の中で横にスクロールする。", "Only main scrolls vertically. The table scrolls horizontally within its own region.")}
        />
      </Section>

      <Section title={localizedCopy("実装例", "Implementation example")}>
        <Code>{`<PageLayout width="standard">
  <PageHeader>…</PageHeader>
  <PageColumns layout="main-aside">
    <div>メイン</div>
    <aside aria-label="補足の情報">補足</aside>
  </PageColumns>
</PageLayout>

/* 製品全体で最大幅を変える */
:root { --page-width-standard: 64rem; }`
          .replace("補足の情報", localizedCopy("補足の情報", "Additional information"))
          .replace("メイン", localizedCopy("メイン", "Main"))
          .replace("補足", localizedCopy("補足", "Aside"))
          .replace("製品全体で最大幅を変える", localizedCopy("製品全体で最大幅を変える", "Change the maximum width across the product"))}</Code>
      </Section>

      <Section title={localizedCopy("製品の責務", "Product responsibilities")}>
        <Bullets items={[localizedCopy("画面の目的に合う最大幅の選択", "Choose a maximum width that suits the page's purpose."), localizedCopy("製品全体で最大幅を変える場合の CSS 変数の上書き", "Override CSS variables when changing maximum widths across the product."), localizedCopy("列の順序（DOM の順序）を、情報の重要度の順にすること", "Order columns in the DOM by the importance of their information.")]} />
      </Section>
    </article>
  )
}
