import { useState } from "react"
import { Building2, CalendarDays, Compass, FileText, House } from "lucide-react"

import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import {
  Sidebar,
  SidebarContent,
  SidebarInset,
  SidebarMenu,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { findNavTrail, SidebarNav, SidebarNavItem } from "@/patterns/sidebar-nav"
import { cn } from "@/lib/utils"

import { structureNav, structureSettingsItem } from "../../data/app-structure"
import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { Bullets, Code, ShellFrame } from "./parts"
import { usePatternCopy } from "./locale"
import { usePreviewLocale } from "../../preview-locale"
import { localizedSettingsItem, localizedStructureLabels, localizedStructureNav } from "./structure-copy"

function FrameState({ currentId, long }: { currentId: string; long: boolean }) {
  const localizedCopy = usePatternCopy()
  const locale = usePreviewLocale()
  const { state } = useSidebar()
  const trail = findNavTrail(localizedStructureNav(structureNav(long), locale), currentId)
  const name = trail?.child?.label ?? trail?.item.label ?? localizedStructureLabels(long, locale)[currentId]
  return (
    <SidebarInset render={<div />} className="min-h-0 overflow-auto">
      <div className="flex min-h-14 items-center gap-2 px-4">
        <SidebarTrigger aria-label={localizedCopy("メニュー", "Menu")} className="-ml-2" />
      </div>
      <div className="px-6 pb-6">
        <p className="text-heading" data-testid="nav-frame-title">
          {name}
        </p>
        <p className="mt-2 text-ui text-muted-foreground">
          {trail?.group.label ? `${trail.group.label} › ` : ""}
          {trail?.child ? `${trail.item.label} › ` : ""}
          {name}{locale === "en" ? " · " : "・"}{state === "expanded" ? localizedCopy("展開（240px）", "Expanded (240px)") : localizedCopy("折りたたみ（64px）", "Collapsed (64px)")}
        </p>
      </div>
    </SidebarInset>
  )
}

// 資料のページの中に置く Sidebar。製品では AppShell が画面全体を使う。
function NavigationDemo() {
  const localizedCopy = usePatternCopy()
  const locale = usePreviewLocale()
  const [currentId, setCurrentId] = useState("customers")
  const [long, setLong] = useState(false)
  const navigate = (id: string, e: React.MouseEvent) => {
    e.preventDefault()
    setCurrentId(id)
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Checkbox id="nav-long" checked={long} onCheckedChange={(v) => setLong(v === true)} />
        <Label htmlFor="nav-long">{localizedCopy("長いメニュー名にする", "Use long menu labels")}</Label>
      </div>
      <div data-testid="nav-demo" className="overflow-hidden rounded-xl border border-border">
        <SidebarProvider className="h-[600px] min-h-0" keyboardShortcut={false}>
          <Sidebar mobileTitle={localizedCopy("メニュー", "Menu")} className="h-full">
            <SidebarContent>
              <SidebarNav aria-label={localizedCopy("メインメニュー", "Main menu")} groups={localizedStructureNav(structureNav(long), locale)} currentId={currentId} onNavigate={navigate} />
              <SidebarMenu className="mt-auto px-3 pb-3">
                <SidebarNavItem item={localizedSettingsItem(structureSettingsItem(long), locale)} currentId={currentId} onNavigate={navigate} />
              </SidebarMenu>
            </SidebarContent>
          </Sidebar>
          <FrameState currentId={currentId} long={long} />
        </SidebarProvider>
      </div>
    </div>
  )
}

function MiniNav({ items, tone }: { items: { label: string; active?: boolean; depth?: number; heading?: boolean }[]; tone: "bad" | "good" }) {
  return (
    <ul className="w-full max-w-60 rounded-md bg-sidebar p-2 text-ui">
      {items.map((it, i) =>
        it.heading ? (
          <li key={i} className="px-3 pt-3 pb-1 text-caption text-muted-foreground">
            {it.label}
          </li>
        ) : (
          <li
            key={i}
            className={cn(
              "flex min-h-9 items-center rounded-sm px-3 text-muted-foreground",
              it.depth === 1 && "pl-8",
              it.depth === 2 && "pl-14",
              it.active && tone === "good" && "bg-sidebar-accent font-semibold text-foreground",
              it.active && tone === "bad" && "bg-primary font-semibold text-primary-foreground"
            )}
          >
            {it.label}
          </li>
        )
      )}
    </ul>
  )
}

export function NavigationPatternPage() {
  const localizedCopy = usePatternCopy()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / App Structure"
        name="Navigation"
        lead={localizedCopy("主要な機能への移動。項目は業務の流れの順に並べ、階層は 2 つまでにする。現在地はニュートラルの面と文字の太さで示す。", "Navigation to primary features. Order items by the workflow, use at most two levels, and show the current location with a neutral surface and font weight.")}
      />

      <Section title={localizedCopy("実際に操作する", "Try the demo")} lead={localizedCopy("子の項目を持つ「契約」と「レポート」の開閉、親への移動、折りたたみ時の Dropdown Menu を確かめる。", "Open and close Contracts and Reports with child items, navigate to a parent page, and try the Dropdown Menu when the sidebar is collapsed.")}>
        <NavigationDemo />
      </Section>

      <Section title={localizedCopy("階層", "Hierarchy")} lead={localizedCopy("フラット → グループ → 2 階層の順に検討する。", "Consider a flat list first, then groups, then two levels.")}>
        <Row label={localizedCopy("フラット", "Flat list")} note={localizedCopy("原則", "Default")}>{localizedCopy("項目が少ない場合は、見出しを付けずに並べる。", "When there are few items, list them without a heading.")}</Row>
        <Row label={localizedCopy("グループ", "Groups")} note={localizedCopy("意味のある分類がある場合", "When categories have meaning")}>{localizedCopy("業務の段階（営業、請求、分析）などで分ける。グループの見出しは、分類に意味がある場合だけ置く。", "Group by workflow stage, such as Sales, Billing, and Analytics. Add a group heading only when the category helps people understand the items.")}</Row>
        <Row label={localizedCopy("2 階層", "Two levels")} note={localizedCopy("最大", "Maximum")}>{localizedCopy("子の項目は文字だけにし、親の文字の位置にそろえる。", "Use text only for child items and align them with the parent label.")}</Row>
        <Compare
          bad={
            <MiniNav
              tone="good"
              items={[
                { label: localizedCopy("マスタ", "Master data") },
                { label: localizedCopy("顧客マスタ", "Customer master"), depth: 1 },
                { label: localizedCopy("取引先", "Accounts"), depth: 2 },
                { label: localizedCopy("担当者", "Contacts"), depth: 2, active: true },
                { label: localizedCopy("商品マスタ", "Product master"), depth: 1 },
              ]}
            />
          }
          badNote={localizedCopy("3 階層以上は、現在地と移動先を覚える負荷が増える。3 つ目の階層が必要な場合は、画面の中の Tabs や Hybrid Shell で情報の構造を見直す。", "Three or more levels increase the effort of remembering the current location and destination. If a third level seems necessary, reconsider the structure with in-page Tabs or a Hybrid Shell.")}
          good={
            <MiniNav
              tone="good"
              items={[
                { label: localizedCopy("顧客", "Customers"), active: true },
                { label: localizedCopy("商談", "Deals") },
                { label: localizedCopy("契約", "Contracts") },
                { label: localizedCopy("更新が近い契約", "Contracts nearing renewal"), depth: 1 },
                { label: localizedCopy("解約の申し込み", "Cancellation requests"), depth: 1 },
              ]}
            />
          }
          goodNote={localizedCopy("2 階層まで。取引先と担当者は、顧客の詳細の Tabs で切り替える。", "Use at most two levels. Switch between accounts and contacts with Tabs on the customer detail page.")}
        />
      </Section>

      <Section title={localizedCopy("並び順", "Ordering")} lead={localizedCopy("機能を分類するのではなく、業務の流れとユーザーが考える順に並べる。", "Order items by the workflow and the sequence users expect, rather than by internal feature categories.")}>
        <Compare
          bad={
            <MiniNav
              tone="good"
              items={[
                { label: localizedCopy("マスタ管理", "Master data management"), heading: true },
                { label: localizedCopy("顧客", "Customers") },
                { label: localizedCopy("商品", "Products") },
                { label: localizedCopy("伝票", "Transactions"), heading: true },
                { label: localizedCopy("請求書", "Invoices") },
                { label: localizedCopy("見積もり", "Quotes") },
                { label: localizedCopy("契約", "Contracts") },
              ]}
            />
          }
          badNote={localizedCopy("システムの内部の構造（マスタ、伝票）で分類すると、次の作業がどこにあるかを考えさせる。", "Grouping by the system's internal structure (master records and transactions) makes people work out where their next task belongs.")}
          good={
            <MiniNav
              tone="good"
              items={[
                { label: localizedCopy("ホーム", "Home") },
                { label: localizedCopy("営業", "Sales"), heading: true },
                { label: localizedCopy("見込み客", "Leads") },
                { label: localizedCopy("顧客", "Customers"), active: true },
                { label: localizedCopy("商談", "Deals") },
                { label: localizedCopy("見積もり", "Quotes") },
                { label: localizedCopy("契約", "Contracts") },
                { label: localizedCopy("請求", "Billing"), heading: true },
                { label: localizedCopy("請求書", "Invoices") },
                { label: localizedCopy("入金", "Payments") },
              ]}
            />
          }
          goodNote={localizedCopy("見込み客 → 顧客 → 商談 → 見積もり → 契約 → 請求 → 入金の流れに沿う。毎日最初に見るホームは、使用頻度が極端に高いため先頭に置く（合理的な例外）。", "Follow the flow from leads to customers, deals, quotes, contracts, billing, and payments. Home comes first because people use it much more often each day.")}
        />
      </Section>

      <Section title={localizedCopy("視覚表現", "Visual presentation")}>
        <Row label={localizedCopy("主要な項目", "Primary items")}>{localizedCopy("アイコンと文字を併用する（アイコン 20px、文字 14px、高さ 44px、タッチ操作では 48px）。", "Use both an icon and text (20px icon, 14px text, 44px height, or 48px for touch input).")}</Row>
        <Row label={localizedCopy("子の項目", "Child items")}>{localizedCopy("文字だけ。親の文字の位置にそろえる。", "Text only, aligned with the parent label.")}</Row>
        <Row label={localizedCopy("子が現在地の親", "Parent of the current child")} note={localizedCopy("上の例の「契約」で確かめる", "Inspect Contracts in the example above")}>
          {localizedCopy("子を表示している間は、親は面なしで文字を太さ 500 にする。子を閉じると、親を太さ 600 で示し（面は付けない）、aria-current=\"true\" を付ける。親のページ自体が現在地の場合だけ、親を現在地の面（太さ 600、aria-current=\"page\"）にする。", "While children are shown, the parent has no filled surface and uses font weight 500. When children are closed, show the parent at weight 600 without a filled surface and set aria-current=\"true\". Only when the parent page itself is current should it receive the current-page surface, weight 600, and aria-current=\"page\".")}
        </Row>
        <Compare
          bad={<MiniNav tone="bad" items={[{ label: localizedCopy("顧客", "Customers"), active: true }, { label: localizedCopy("商談", "Deals") }, { label: localizedCopy("契約", "Contracts") }]} />}
          badNote={localizedCopy("ブランドカラーで全面を塗ると、画面の中で最も強い要素になり、主要な操作（Primary のボタン）と区別できない。", "Filling the whole item with the brand color makes it the strongest element on the screen and hard to distinguish from a primary action button.")}
          good={<MiniNav tone="good" items={[{ label: localizedCopy("顧客", "Customers"), active: true }, { label: localizedCopy("商談", "Deals") }, { label: localizedCopy("契約", "Contracts") }]} />}
          goodNote={localizedCopy("現在地は sidebar-accent の面と文字の太さ 600 で示し、aria-current=\"page\" を付ける。", "Show the current item with the sidebar-accent surface, font weight 600, and aria-current=\"page\".")}
        />
      </Section>

      <Section title={localizedCopy("開閉", "Expand and collapse")}>
        <Row label={localizedCopy("現在地を含むグループ", "Group containing the current page")}>{localizedCopy("現在地がグループに入ったときに開く。グループの中で移動しても、利用者が閉じた状態は変えない。", "Open it when the current page enters the group. If users close it, preserve that choice while they navigate within the group.")}</Row>
        <Row label={localizedCopy("ほかのグループ", "Other groups")}>{localizedCopy("利用者が任意に開閉できる。", "Users can expand and collapse them freely.")}</Row>
        <Row label={localizedCopy("親への移動と子の開閉", "Parent navigation and child expansion")}>{localizedCopy("親が自身のページを持つ場合、親はリンク、右のボタン（aria-expanded）は子の開閉。持たない場合、親は開閉のボタン。", "If the parent has its own page, use a link for the parent and a separate button on the right to expand children (aria-expanded). If it has no page, use the parent as the expansion button.")}</Row>
        <Row label={localizedCopy("折りたたみ時", "When collapsed")}>{localizedCopy("親を Dropdown Menu のボタンにし、右側に子の項目を表示する（既存の Dropdown Menu の操作）。", "Use the parent as a Dropdown Menu trigger and show child items to its right, following the existing Dropdown Menu behavior.")}</Row>
      </Section>

      <Section title="Bottom Navigation" lead={localizedCopy("一般消費者向けのサービスで、主要な機能が 3〜5 個あり、機能の間を頻繁に移動する場合だけ使う。業務アプリケーションのモバイルは、左から開く Sheet を標準とする。", "Use it only for consumer services with three to five primary features that people switch between often. On mobile, business apps use a Sheet that opens from the left.")}>
        <ShellFrame src="#/shell-examples?type=bottom" title={localizedCopy("Bottom Navigation の例", "Bottom Navigation example")} testId="bottom-frame" defaultDevice="mobile" />
        <div className="mt-8">
          <Compare
            bad={
              <div className="flex w-full max-w-80 justify-around rounded-md bg-sidebar py-3">
                {[House, Building2, FileText, House, Building2, FileText].map((Icon, i) => (
                  <Icon key={i} aria-hidden="true" className={cn("size-5", i === 0 ? "text-foreground" : "text-muted-foreground")} />
                ))}
              </div>
            }
            badNote={localizedCopy("6 個以上の項目や、アイコンだけの項目は、意味を覚える負荷が増える。現在地が色の違いだけでは伝わらない。", "Six or more items, or icon-only items, make their meaning harder to remember. Color alone should not indicate the current page.")}
            good={
              <div className="flex w-full max-w-80 justify-around rounded-md bg-sidebar py-2 text-caption text-muted-foreground">
                {[
                  [House, localizedCopy("ホーム", "Home"), true],
                  [Compass, localizedCopy("さがす", "Explore"), false],
                  [CalendarDays, localizedCopy("予約", "Reservations"), false],
                ].map(([Icon, label, active]) => {
                  const I = Icon as typeof House
                  return (
                    <span key={label as string} className={cn("flex flex-col items-center gap-1", active && "font-semibold text-foreground")}>
                      <span className={cn("flex h-7 w-12 items-center justify-center rounded-full", active && "bg-sidebar-accent")}>
                        <I aria-hidden="true" className="size-5" />
                      </span>
                      {label as string}
                    </span>
                  )
                })}
              </div>
            }
            goodNote={localizedCopy("3〜5 個。アイコンと短いラベルを併用し、現在地は面と太さで示す。下端に Safe Area の余白を取る。", "Use three to five items with icons and short labels. Show the current item with a surface and font weight. Leave Safe Area space at the bottom.")}
          />
        </div>
      </Section>

      <Section title={localizedCopy("現在地の判定", "Determining the current page")} lead={localizedCopy("特定のルーティングのライブラリに依存させない。製品が自分のルーターから項目の id を求め、currentId に渡す。", "Do not depend on a specific routing library. The product derives the item ID from its router and passes it as currentId.")}>
        <Code>{`// React Router の例。リンクの要素は renderLink で差し替える
const { pathname } = useLocation()
const currentId = pathname.startsWith("/customers") ? "customers" : pathname.slice(1)

<SidebarNav
  groups={groups}
  currentId={currentId}
  renderLink={({ href }) => <Link to={href} />}
/>`.replace("React Router の例。リンクの要素は renderLink で差し替える", localizedCopy("React Router の例。リンクの要素は renderLink で差し替える", "React Router example: replace link elements with renderLink"))}</Code>
      </Section>

      <Section title={localizedCopy("製品の責務", "Product responsibilities")}>
        <Bullets
          items={[
            localizedCopy("項目の一覧（groups）と並び順。業務の流れに沿って決める", "Choose the items (groups) and their order based on the workflow."),
            localizedCopy("現在地の判定（currentId）。詳細や登録の画面は、親の一覧の項目を現在地にする", "Determine the active item (currentId). On detail and create pages, keep the parent list item active."),
            localizedCopy("権限による項目の表示と非表示。押せない項目を並べるより、使えない項目は表示しない", "Show or hide items according to permissions. Omit unavailable items instead of listing disabled controls."),
            localizedCopy("件数などの badge の値の取得", "Provide badge values such as counts."),
          ]}
        />
      </Section>
    </article>
  )
}
