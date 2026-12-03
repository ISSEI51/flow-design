import { useState } from "react"
import { Download, Pencil, Plus } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageLayout } from "@/patterns/page-layout"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader as DocHeader } from "../../layout/page-header"
import { Bullets, Code, Example } from "./parts"
import { usePatternCopy } from "./locale"

// 資料の中の例は、文書の見出しの階層（h1 は資料のタイトル）に合わせて h3 にする。製品では h1。
const T = (props: { children: string }) => <PageHeaderTitle as="h3" {...props} />

const periods = [
  { value: "month", label: "今月" },
  { value: "quarter", label: "今四半期" },
]

const widths = [
  { value: "320", label: "320px" },
  { value: "480", label: "480px" },
  { value: "720", label: "720px" },
  { value: "full", label: "幅いっぱい" },
]

function ResponsiveDemo() {
  const localizedCopy = usePatternCopy()
  const [width, setWidth] = useState("480")
  const [long, setLong] = useState(true)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-ui">
        <fieldset className="flex flex-wrap gap-x-4">
          <legend className="sr-only">{localizedCopy("領域の幅", "Container width")}</legend>
          {widths.map((w) => (
            <label key={w.value} className="flex min-h-10 cursor-pointer items-center gap-2">
              <input type="radio" name="ph-width" checked={width === w.value} onChange={() => setWidth(w.value)} className="size-4 accent-[var(--primary)]" />
              {w.value === "full" ? localizedCopy("幅いっぱい", "Full width") : w.label}
            </label>
          ))}
        </fieldset>
        <label className="flex min-h-10 cursor-pointer items-center gap-2">
          <input type="checkbox" checked={long} onChange={(e) => setLong(e.target.checked)} className="size-4 accent-[var(--primary)]" />
          {localizedCopy("長いタイトル", "Long title")}
        </label>
      </div>
      <div data-testid="ph-responsive" className="max-w-full rounded-xl border border-border py-6" style={{ width: width === "full" ? "100%" : `${width}px` }}>
        <PageLayout width="full">
          <PageHeader>
            <PageHeaderContent>
              <T>{long ? localizedCopy("北日本精密機械工業株式会社 札幌第二工場 生産管理部の契約", "Contract for the Production Management Department, Sapporo No. 2 Plant, Northern Japan Precision Machinery Co., Ltd.") : localizedCopy("顧客", "Customers")}</T>
            </PageHeaderContent>
            <PageHeaderActions>
              <Button variant="secondary">
                <Download />
                {localizedCopy("書き出す", "Export")}
              </Button>
              <Button>
                <Plus />
                {localizedCopy("顧客を登録", "Add customer")}
              </Button>
            </PageHeaderActions>
          </PageHeader>
        </PageLayout>
      </div>
    </div>
  )
}

function StickyDemo() {
  const localizedCopy = usePatternCopy()
  return (
    <div data-testid="ph-sticky" className="h-96 overflow-y-auto rounded-xl border border-border">
      <PageLayout width="full">
        <PageHeader sticky>
          <PageHeaderContent>
            <T>{localizedCopy("11 月の請求の確認", "Review November invoices")}</T>
            <PageHeaderDescription>{localizedCopy("未確認 12 件・確認済み 36 件", "12 unreviewed · 36 reviewed")}</PageHeaderDescription>
          </PageHeaderContent>
          <PageHeaderActions>
            <Button>{localizedCopy("確認済みにする", "Mark as reviewed")}</Button>
          </PageHeaderActions>
        </PageHeader>
        <ul className="flex flex-col">
          {Array.from({ length: 20 }, (_, i) => (
            <li key={i} className="flex items-center justify-between gap-4 border-b border-border py-3 last:border-b-0">
              <span className="text-ui">{localizedCopy("請求書 INV-2026-11", "Invoice INV-2026-11")}{String(i + 1).padStart(2, "0")}</span>
              <Button variant="ghost" size="sm">
                {localizedCopy("開く", "Open")}
              </Button>
            </li>
          ))}
        </ul>
      </PageLayout>
    </div>
  )
}

export function PageHeaderPatternPage() {
  const localizedCopy = usePatternCopy()
  return (
    <article>
      <DocHeader
        eyebrow="Patterns / App Structure"
        name="Page Header"
        lead={localizedCopy("ページの目的（タイトル）と、ページ全体に対する操作をまとめる。左にタイトル、右に操作を置き、背景はメインの内容と同じにする。", "Group the page title and actions that apply to the whole page. Put the title on the left and actions on the right, using the same background as the main content.")}
      />

      <Section title={localizedCopy("構造", "Structure")}>
        <Row label={localizedCopy("タイトル", "Title")}>{localizedCopy("28px / 600 の h1。ページの目的を示す。", "An h1 at 28px and weight 600 that states the purpose of the page.")}</Row>
        <Row label={localizedCopy("補足の説明", "Description")}>{localizedCopy("14px。必要な場合だけ置く。タイトルとの間は 8px。", "Use 14px text only when needed, with 8px of space below the title.")}</Row>
        <Row label={localizedCopy("操作", "Actions")}>{localizedCopy("右に置き、間は 8px。主要な操作（Primary）は原則 1 つで、不要な場合は置かない。補助の操作は Secondary か Ghost。", "Place actions on the right, 8px apart. Usually provide at most one primary action and omit it when unnecessary. Use Secondary or Ghost for supporting actions.")}</Row>
        <Row label={localizedCopy("内容との間", "Space before content")}>{localizedCopy("32px（PageLayout が取る）。境界線と Card は使わない。", "PageLayout supplies 32px. Do not add a border or Card.")}</Row>
        <Row label="Breadcrumb">{localizedCopy("階層や現在地がわかりにくい場合だけ、タイトルの上に置く。", "Place it above the title only when the hierarchy or current location would otherwise be unclear.")}</Row>
      </Section>

      <Section title={localizedCopy("使用例", "Examples")}>
        <div className="flex flex-col gap-6">
          <Example label={localizedCopy("一覧：ページ名と登録の操作", "List: page title and create action")} testId="ph-list">
            <PageHeader>
              <PageHeaderContent>
                <T>{localizedCopy("顧客", "Customers")}</T>
              </PageHeaderContent>
              <PageHeaderActions>
                <Button variant="secondary">
                  <Download />
                  {localizedCopy("書き出す", "Export")}
                </Button>
                <Button>
                  <Plus />
                  {localizedCopy("顧客を登録", "Add customer")}
                </Button>
              </PageHeaderActions>
            </PageHeader>
          </Example>
          <Example label={localizedCopy("詳細：対象の名前、ステータス、編集の操作。一覧への戻り先を Breadcrumb で示す", "Detail: entity name, status, and edit action. Use a Breadcrumb to show the route back to the list.")} testId="ph-detail">
            <PageHeader
              breadcrumb={
                <Breadcrumb aria-label={localizedCopy("パンくずリスト", "Breadcrumb")}>
                  <BreadcrumbList>
                    <BreadcrumbItem>
                      <BreadcrumbLink href="#/page-header" onClick={(e) => e.preventDefault()}>
                        {localizedCopy("顧客", "Customers")}
                      </BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                      <BreadcrumbPage>{localizedCopy("株式会社山田商事", "Yamada Trading Co., Ltd.")}</BreadcrumbPage>
                    </BreadcrumbItem>
                  </BreadcrumbList>
                </Breadcrumb>
              }
            >
              <PageHeaderContent>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <T>{localizedCopy("株式会社山田商事", "Yamada Trading Co., Ltd.")}</T>
                  <Badge variant="success">{localizedCopy("契約中", "Active")}</Badge>
                </div>
                <PageHeaderDescription>{localizedCopy("卸売業・関東・担当 佐藤 花子", "Wholesale · Kanto · Owner: Hanako Sato")}</PageHeaderDescription>
              </PageHeaderContent>
              <PageHeaderActions>
                <Button>
                  <Pencil />
                  {localizedCopy("編集", "Edit")}
                </Button>
              </PageHeaderActions>
            </PageHeader>
          </Example>
          <Example label={localizedCopy("設定：タイトルと Tabs", "Settings: title and Tabs")} testId="ph-settings">
            <div className="flex flex-col gap-6">
              <PageHeader>
                <PageHeaderContent>
                  <T>{localizedCopy("設定", "Settings")}</T>
                </PageHeaderContent>
              </PageHeader>
              <Tabs defaultValue="general">
                <TabsList aria-label={localizedCopy("設定の種類", "Settings categories")}>
                  <TabsTrigger value="general">{localizedCopy("一般", "General")}</TabsTrigger>
                  <TabsTrigger value="notifications">{localizedCopy("通知", "Notifications")}</TabsTrigger>
                  <TabsTrigger value="members">{localizedCopy("メンバー", "Members")}</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </Example>
          <Example label={localizedCopy("分析：タイトルと期間などの条件", "Analytics: title and period filter")} testId="ph-analytics">
            <PageHeader>
              <PageHeaderContent>
                <T>{localizedCopy("売上のレポート", "Sales report")}</T>
                <PageHeaderDescription>{localizedCopy("金額は税抜き。前日までの確定分。", "Amounts exclude tax and include confirmed results through yesterday.")}</PageHeaderDescription>
              </PageHeaderContent>
              <PageHeaderActions>
                <Select items={periods.map((period) => ({ ...period, label: period.value === "month" ? localizedCopy("今月", "This month") : localizedCopy("今四半期", "This quarter") }))} defaultValue="month">
                  <SelectTrigger aria-label={localizedCopy("期間", "Period")} className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {periods.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                    {p.value === "month" ? localizedCopy("今月", "This month") : localizedCopy("今四半期", "This quarter")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </PageHeaderActions>
            </PageHeader>
          </Example>
        </div>
      </Section>

      <Section title={localizedCopy("レスポンシブ", "Responsive behavior")} lead={localizedCopy("操作がタイトルの右に収まる場合は右に、収まらない場合はタイトルの下に置く。判断は画面の幅ではなく Page Header の領域の幅で行い、タイトルに 20rem を残せない場合に下へ移す。操作は隠さない。", "Keep actions to the right of the title when they fit; otherwise move them below it. Decide from the Page Header's container width, not the viewport width. Move them when less than 20rem would remain for the title. Keep all actions visible.")}>
        <ResponsiveDemo />
      </Section>

      <Section title={localizedCopy("スクロール", "Scrolling")} lead={localizedCopy("通常は内容と一緒にスクロールする。常に確認する情報や頻繁な操作がある場合だけ Sticky にする。固定している間だけ下に細い境界線を引き、フォーカスした要素が Page Header の下に隠れないよう、スクロールの領域に scroll-padding-top を設定する。", "Usually scroll the header with the content. Make it sticky only when people must continually see its information or use its actions. Show a thin bottom border only while sticky, and set scroll-padding-top on the scroll region so focused controls remain visible.")}>
        <StickyDemo />
      </Section>

      <Section title={localizedCopy("アンチパターン", "Anti-patterns")}>
        <Compare
          bad={
            <PageHeader className="w-full">
              <PageHeaderContent>
                <T>{localizedCopy("顧客管理", "Customer management")}</T>
                <PageHeaderDescription>{localizedCopy("顧客の情報を管理できます。", "Manage customer information.")}</PageHeaderDescription>
              </PageHeaderContent>
            </PageHeader>
          }
          badNote={localizedCopy("タイトルを繰り返すだけの説明は、読む量を増やすだけで判断の役に立たない（原則 04）。", "A description that only repeats the title adds reading without helping a decision (principle 04).")}
          good={
            <PageHeader className="w-full">
              <PageHeaderContent>
                <T>{localizedCopy("顧客", "Customers")}</T>
              </PageHeaderContent>
            </PageHeader>
          }
          goodNote={localizedCopy("タイトルだけで目的がわかる場合は、説明を置かない。", "Omit the description when the title already conveys the purpose.")}
        />
        <Compare
          bad={
            <PageHeader className="w-full">
              <PageHeaderContent>
                <T>{localizedCopy("顧客", "Customers")}</T>
              </PageHeaderContent>
              <PageHeaderActions>
                <Button>{localizedCopy("書き出す", "Export")}</Button>
                <Button>{localizedCopy("取り込む", "Import")}</Button>
                <Button>{localizedCopy("顧客を登録", "Add customer")}</Button>
              </PageHeaderActions>
            </PageHeader>
          }
          badNote={localizedCopy("Primary が複数あると、最初にすべき操作がわからない。", "Multiple primary actions make it unclear which action to take first.")}
          good={
            <PageHeader className="w-full">
              <PageHeaderContent>
                <T>{localizedCopy("顧客", "Customers")}</T>
              </PageHeaderContent>
              <PageHeaderActions>
                <Button variant="ghost">{localizedCopy("取り込む", "Import")}</Button>
                <Button variant="secondary">{localizedCopy("書き出す", "Export")}</Button>
                <Button>{localizedCopy("顧客を登録", "Add customer")}</Button>
              </PageHeaderActions>
            </PageHeader>
          }
          goodNote={localizedCopy("主要な操作は 1 つ。補助の操作は Secondary と Ghost にし、主要な操作を最後（右端）に置く。", "Use one primary action. Make supporting actions Secondary or Ghost, with the primary action last on the right.")}
        />
        <Row label={localizedCopy("Breadcrumb の機械的な追加", "Adding Breadcrumbs mechanically")}>{localizedCopy("Sidebar で現在地がわかる最上位のページ（顧客の一覧など）には置かない。詳細や登録など、戻り先を示す必要があるページにだけ置く。", "Do not add a Breadcrumb to a top-level page whose current location is clear in the Sidebar, such as the customer list. Add one only where a detail or create page needs to show the route back.")}</Row>
        <Row label={localizedCopy("Card と境界線", "Cards and borders")}>{localizedCopy("Page Header を Card で囲んだり、下に常に線を引いたりしない。背景はメインの内容と同じ。", "Do not wrap Page Header in a Card or always draw a line below it. Use the same background as the main content.")}</Row>
      </Section>

      <Section title={localizedCopy("実装例", "Implementation example")}>
        <Code>{`<PageHeader breadcrumb={<Breadcrumb>…</Breadcrumb>}>
  <PageHeaderContent>
    <PageHeaderTitle>株式会社山田商事</PageHeaderTitle>
    <PageHeaderDescription>卸売業・担当 佐藤 花子</PageHeaderDescription>
  </PageHeaderContent>
  <PageHeaderActions>
    <Button variant="secondary">メールを作成</Button>
    <Button>編集</Button>
  </PageHeaderActions>
</PageHeader>`
          .replace("株式会社山田商事", localizedCopy("株式会社山田商事", "Yamada Trading Co., Ltd."))
          .replace("卸売業・担当 佐藤 花子", localizedCopy("卸売業・担当 佐藤 花子", "Wholesale · Owner: Hanako Sato"))
          .replace("メールを作成", localizedCopy("メールを作成", "Compose email"))
          .replace("編集", localizedCopy("編集", "Edit"))}</Code>
      </Section>

      <Section title={localizedCopy("製品の責務", "Product responsibilities")}>
        <Bullets items={[localizedCopy("ページのタイトルの文言と、document.title の更新", "Choose the page title and update document.title."), localizedCopy("Breadcrumb の階層とリンク先（ルーティング）", "Define the Breadcrumb hierarchy and destinations in the router."), localizedCopy("操作の権限による表示", "Show actions according to permissions."), localizedCopy("Sticky にするかどうかの判断", "Decide whether the header should be sticky.")]} />
      </Section>
    </article>
  )
}
