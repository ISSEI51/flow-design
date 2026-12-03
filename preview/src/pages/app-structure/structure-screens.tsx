import { useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react"
import { Download, Mail, Pencil, Plus, Search } from "lucide-react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldOptionalMark, FieldRequiredMark } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useToast } from "@/components/ui/toast"
import { PageColumns, PageLayout } from "@/patterns/page-layout"
import { TableScrollArea } from "@/patterns/table-scroll-area"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import {
  Section,
  SectionActions,
  SectionDescription,
  SectionHeader,
  SectionHeading,
  SectionStack,
  SectionTitle,
} from "@/patterns/section-layout"

import {
  customers,
  formatDate,
  formatYen,
  owners,
  regions,
  statusLabel,
  type ContractStatus,
  type Customer,
} from "../../data/data-display/customers"
import { RegionBarChart, RevenueLineChart } from "../data-display/charts"
import { usePatternCopy } from "./locale"
import { usePreviewLocale, type PreviewLocale } from "../../preview-locale"

// App Structure の検証用の画面。正式な Pages の実装ではない。
// 画面の目的に合わせて PageLayout の幅を選び、Page Header と Section Layout で内容を組み立てる。

export type Go = (page: string, extra?: Record<string, string>) => (event: MouseEvent) => void
export type Href = (page: string, extra?: Record<string, string>) => string

const statusVariant: Record<ContractStatus, "success" | "info" | "warning" | "neutral"> = {
  active: "success",
  trial: "info",
  paused: "warning",
  cancelled: "neutral",
}

const listRows = customers.slice(0, 40)
const today = "2026-11-25"
const englishStatus: Record<ContractStatus, string> = { active: "Active", trial: "Trial", paused: "Paused", cancelled: "Cancelled" }
const englishRegions: Record<string, string> = {
  "北海道": "Hokkaido", "東北": "Tohoku", "関東": "Kanto", "中部": "Chubu", "近畿": "Kinki", "中国": "Chugoku", "四国": "Shikoku", "九州・沖縄": "Kyushu and Okinawa",
}
const englishIndustries: Record<string, string> = {
  "製造業": "Manufacturing", "情報通信業": "Information and communications", "卸売業": "Wholesale",
  "卸売業、小売業": "Wholesale and retail", "運輸業": "Transportation", "小売業": "Retail",
  "建設業": "Construction", "医療、福祉": "Healthcare and social services", "金融業、保険業": "Finance and insurance",
  "不動産業": "Real estate", "サービス業": "Services",
  "教育、学習支援業": "Education and learning support", "運輸業、郵便業": "Transportation and postal services",
}
const displayRegion = (value: string, locale: PreviewLocale) => locale === "en" ? englishRegions[value] ?? value : value
const displayIndustry = (value: string, locale: PreviewLocale) => locale === "en" ? englishIndustries[value] ?? value : value
const displayStatus = (value: ContractStatus, locale: PreviewLocale) => locale === "en" ? englishStatus[value] : statusLabel[value]
const displayYen = (value: number, locale: PreviewLocale) => locale === "en" ? new Intl.NumberFormat("en-US", { style: "currency", currency: "JPY", maximumFractionDigits: 0 }).format(value) : formatYen(value)
const displayDate = (iso: string, locale: PreviewLocale) => locale === "en" ? new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)) : formatDate(iso)
// 件数は絞り込んだすべての契約から求め、一覧は先頭の 6 件だけを表示する（残りの件数とリンクを示す）。
const renewalsAll = customers
  .filter((c) => c.status === "active" && c.renewalDate !== null && c.renewalDate >= today && c.renewalDate <= "2026-12-25")
  .sort((a, b) => a.renewalDate!.localeCompare(b.renewalDate!))
const renewals = renewalsAll.slice(0, 6)

// プレビューでは実行しない操作。押しても何も起きない状態にせず、実行しないことを伝える。
function usePreviewOnly() {
  const { toast } = useToast()
  const locale = usePreviewLocale()
  return (action: string) => () => toast({ title: locale === "en" ? `${action} is not available in this demo.` : `${action}は、この検証用の画面では実行しない` })
}

function TextLink({ href, onClick, children }: { href: string; onClick: (e: MouseEvent) => void; children: ReactNode }) {
  return (
    <a href={href} onClick={onClick} className="rounded-xs font-medium underline-offset-4 outline-none hover:underline focus-visible:focus-ring">
      {children}
    </a>
  )
}

function CustomerCrumbs({ href, go, current }: { href: Href; go: Go; current: string }) {
  const localizedCopy = usePatternCopy()
  return (
    <Breadcrumb aria-label={localizedCopy("パンくずリスト", "Breadcrumb")}>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href={href("customers")} onClick={go("customers")}>
            {localizedCopy("顧客", "Customer")}
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>{current}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}

// ---------------------------------------------------------------- ダッシュボード（Wide）
const periods = [
  { value: "month", label: "今月" },
  { value: "quarter", label: "今四半期" },
  { value: "year", label: "今年度" },
] as const

// 期間で変わる指標（売上）。契約中の顧客、更新、未入金は、基準日の時点の値のため期間で変えない。
const salesByPeriod: Record<string, [string, string]> = {
  month: ["4,820万円", "前月比 +8.0%"],
  quarter: ["1億4,210万円", "前四半期比 +5.2%"],
  year: ["4億1,930万円", "前年度比 +11.4%"],
}

export function DashboardScreen({ href, go, title }: { href: Href; go: Go; title: string }) {
  const localizedCopy = usePatternCopy()
  const locale = usePreviewLocale()
  const [period, setPeriod] = useState<(typeof periods)[number]["value"]>("month")
  const periodLabel = periods.find((p) => p.value === period)!.label
  const englishPeriod = { month: "This month", quarter: "This quarter", year: "This fiscal year" }[period]
  const shownPeriod = locale === "en" ? englishPeriod : periodLabel
  const englishSales = {
    month: ["¥48,200,000", "+8.0% vs. previous month"],
    quarter: ["¥142,100,000", "+5.2% vs. previous quarter"],
    year: ["¥419,300,000", "+11.4% vs. previous fiscal year"],
  }[period]
  const active = customers.filter((c) => c.status === "active").length
  const trial = customers.filter((c) => c.status === "trial").length
  return (
    <PageLayout width="wide" data-testid="screen-dashboard">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{title}</PageHeaderTitle>
          <PageHeaderDescription>{localizedCopy("2026 年 11 月 25 日時点。金額は税抜き。", "As of November 25, 2026. Amounts exclude tax.")}</PageHeaderDescription>
        </PageHeaderContent>
        {/* 分析の画面：ページ全体の条件（期間）をタイトルの右に置く */}
        <PageHeaderActions>
          <Select items={periods.map((p) => ({ ...p, label: locale === "en" ? { month: "This month", quarter: "This quarter", year: "This fiscal year" }[p.value] : p.label }))} value={period} onValueChange={(v) => setPeriod(String(v) as (typeof periods)[number]["value"])}>
            <SelectTrigger aria-label={localizedCopy("期間", "Period")} className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {periods.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {locale === "en" ? { month: "This month", quarter: "This quarter", year: "This fiscal year" }[p.value] : p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </PageHeaderActions>
      </PageHeader>
      <SectionStack>
        <Section>
          <SectionHeader className="sr-only">
            <SectionTitle>{shownPeriod}{localizedCopy("の状況", " status")}</SectionTitle>
          </SectionHeader>
          {/* 指標は余白と文字の強弱で区切る。Card で囲まない */}
          <dl className="grid grid-cols-2 gap-x-8 gap-y-8 @4xl/page:grid-cols-4">
            {[
              [locale === "en" ? `${shownPeriod} revenue` : `${periodLabel}の売上`, ...(locale === "en" ? englishSales! : salesByPeriod[period])],
              [localizedCopy("契約中の顧客", "Customers with active contracts"), locale === "en" ? `${active} customers` : `${active}件`, locale === "en" ? `${trial} in trial` : `試用中 ${trial}件`],
              [localizedCopy("30 日以内に更新", "Renewing within 30 days"), locale === "en" ? `${renewalsAll.length} contracts` : `${renewalsAll.length}件`, localizedCopy("12 月 25 日まで", "By December 25")],
              [localizedCopy("未入金", "Unpaid"), localizedCopy("38万円", "¥380,000"), localizedCopy("3 社", "3 companies")],
            ].map(([k, v, n]) => (
              <div key={k} className="min-w-0" data-testid={`metric-${k}`}>
                <dt className="text-ui text-muted-foreground">{k}</dt>
                <dd className="mt-1 text-metric tabular-nums">{v}</dd>
                <dd className="mt-1 text-caption text-muted-foreground">{n}</dd>
              </div>
            ))}
          </dl>
        </Section>
        <Section divider>
          <SectionHeader>
            <SectionHeading>
              <SectionTitle>{localizedCopy("推移と内訳", "Trends and breakdown")}</SectionTitle>
            </SectionHeading>
          </SectionHeader>
          <PageColumns layout="equal" className="gap-y-12">
            <RevenueLineChart testId="structure-line" />
            <RegionBarChart highlight="関東" testId="structure-bar" />
          </PageColumns>
        </Section>
        <Section divider>
          <SectionHeader>
            <SectionHeading>
              <SectionTitle>{localizedCopy("更新が近い契約", "Contracts nearing renewal")}</SectionTitle>
              <SectionDescription>{localizedCopy("更新日が 12 月 25 日までの契約。担当者が更新の意向を確かめる。", "Contracts renewing by December 25. Their owners should confirm whether customers intend to renew.")}</SectionDescription>
            </SectionHeading>
            <SectionActions>
              <a href={href("customers")} onClick={go("customers")} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                {localizedCopy("顧客の一覧を開く", "Open customer list")}
              </a>
            </SectionActions>
          </SectionHeader>
          <ul>
            {renewals.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border py-3 last:border-b-0">
                <TextLink href={href("customer", { id: c.id })} onClick={go("customer", { id: c.id })}>
                  {c.company}
                </TextLink>
                <span className="text-ui text-muted-foreground tabular-nums">
                  {displayDate(c.renewalDate!, locale)} {localizedCopy("に更新・担当", "renewal · Owner:")} {c.owner}
                </span>
              </li>
            ))}
          </ul>
          {renewalsAll.length > renewals.length && (
            <p className="text-ui text-muted-foreground">
              {locale === "en" ? `${renewalsAll.length - renewals.length} more contracts. ` : `ほか ${renewalsAll.length - renewals.length}件。`}
              <a href={href("renewals")} onClick={go("renewals")} className="ml-1 rounded-xs text-foreground underline underline-offset-4 outline-none focus-visible:focus-ring">
                {localizedCopy("更新が近い契約をすべて見る", "View all contracts nearing renewal")}
              </a>
            </p>
          )}
        </Section>
      </SectionStack>
    </PageLayout>
  )
}

// ---------------------------------------------------------------- 顧客一覧（Full Width）
const statusFilter = [{ value: "all", label: "すべての状態" }, ...Object.entries(statusLabel).map(([value, label]) => ({ value, label }))]

export function CustomersScreen({ href, go, title }: { href: Href; go: Go; title: string }) {
  const localizedCopy = usePatternCopy()
  const locale = usePreviewLocale()
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState<string>("all")
  const rows = listRows.filter((c) => (status === "all" || c.status === status) && c.company.includes(query))
  const previewOnly = usePreviewOnly()
  return (
    <PageLayout width="full" data-testid="screen-customers">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{title}</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button variant="secondary" onClick={previewOnly(localizedCopy("書き出し", "Export"))}>
            <Download />
            {localizedCopy("書き出す", "Export")}
          </Button>
          <a href={href("customer-new")} onClick={go("customer-new")} className={buttonVariants()}>
            <Plus />
            {localizedCopy("顧客を登録", "Add customer")}
          </a>
        </PageHeaderActions>
      </PageHeader>
      <div className="flex min-w-0 flex-col gap-4">
        <div role="search" aria-label={localizedCopy("顧客の絞り込み", "Filter customers")} className="flex flex-wrap gap-3">
          <div className="relative w-full sm:w-80">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label={localizedCopy("会社名で検索", "Search by company name")} placeholder={localizedCopy("会社名で検索", "Search by company name")} className="pl-11" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <Select items={statusFilter.map((option) => ({ ...option, label: option.value === "all" ? localizedCopy("すべての状態", "All statuses") : displayStatus(option.value as ContractStatus, locale) }))} value={status} onValueChange={(v) => setStatus(String(v))}>
            <SelectTrigger aria-label={localizedCopy("状態", "Status")} className="w-full sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {statusFilter.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.value === "all" ? localizedCopy("すべての状態", "All statuses") : displayStatus(o.value as ContractStatus, locale)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-ui text-muted-foreground tabular-nums" aria-live="polite">
          {rows.length}{localizedCopy("件", " results")}
        </p>
        {/* 列が多い表は、表の領域の中だけで横にスクロールする。ページ全体は横にスクロールしない。
            横に続く列があることは、スクロールできる方向の端の影で示す（TableScrollArea。Data Browsing の List & Detail） */}
        <TableScrollArea data-testid="customers-table-scroll">
        <Table data-testid="customers-table" containerClassName="min-w-0">
          <TableHeader>
            <TableRow>
              <TableHead>{localizedCopy("会社名", "Company name")}</TableHead>
              <TableHead>{localizedCopy("状態", "Status")}</TableHead>
              <TableHead>{localizedCopy("担当", "Owner")}</TableHead>
              <TableHead>{localizedCopy("地域", "Region")}</TableHead>
              <TableHead>{localizedCopy("業種", "Industry")}</TableHead>
              <TableHead align="right">{localizedCopy("月額", "Monthly fee")}</TableHead>
              <TableHead align="right">{localizedCopy("席数", "Seats")}</TableHead>
              <TableHead>{localizedCopy("更新日", "Renewal date")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="whitespace-nowrap">
                  <TextLink href={href("customer", { id: c.id })} onClick={go("customer", { id: c.id })}>
                    {c.company}
                  </TextLink>
                </TableCell>
                <TableCell>
                  <Badge variant={statusVariant[c.status]}>{displayStatus(c.status, locale)}</Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap">{c.owner}</TableCell>
                <TableCell className="whitespace-nowrap">{displayRegion(c.region, locale)}</TableCell>
                <TableCell className="whitespace-nowrap">{displayIndustry(c.industry, locale)}</TableCell>
                <TableCell align="right" className="whitespace-nowrap">
                  {c.monthlyFee === null ? localizedCopy("未設定", "Not set") : displayYen(c.monthlyFee, locale)}
                </TableCell>
                <TableCell align="right">{c.seats}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{c.renewalDate ? displayDate(c.renewalDate, locale) : localizedCopy("未定", "Not scheduled")}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </TableScrollArea>
      </div>
    </PageLayout>
  )
}

// ---------------------------------------------------------------- 顧客詳細（Standard）
function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-8 gap-y-4 @2xl/page:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-ui text-muted-foreground">{k}</dt>
          <dd className="mt-1 text-body [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

// 状態と更新日から、担当者が次にすることを決める。
function nextAction(c: Customer, locale: PreviewLocale) {
  if (locale === "en") {
    if (c.status === "cancelled") return "Cancelled. If the customer wants to return, register a new contract."
    if (c.status === "paused") return "Paused. The owner should confirm when service will resume."
    if (c.status === "trial") return "In trial. Confirm whether the customer wants a contract before the trial ends."
    if (!c.renewalDate) return "No renewal date is scheduled. The owner should confirm the contract plan."
    if (c.renewalDate < today) return `The renewal date (${displayDate(c.renewalDate, locale)}) has passed. Check the renewal process.`
    return `Confirm renewal intent at least 30 days before ${displayDate(c.renewalDate, locale)}.`
  }
  if (c.status === "cancelled") return "解約済み。再契約の相談があった場合は、新しい契約として登録する。"
  if (c.status === "paused") return "休止中。再開の予定を担当者が確かめる。"
  if (c.status === "trial") return "試用中。試用の終了の前に、契約の意向を確かめる。"
  if (!c.renewalDate) return "次の更新日が決まっていない。担当者が契約の予定を確かめる。"
  if (c.renewalDate < today) return `更新日（${formatDate(c.renewalDate)}）を過ぎている。更新の手続きの状況を確かめる。`
  return `${formatDate(c.renewalDate)} の更新の 30 日前までに、更新の意向を確かめる。`
}

export function CustomerScreen({ id, href, go, long }: { id: string | null; href: Href; go: Go; long: boolean }) {
  const localizedCopy = usePatternCopy()
  const locale = usePreviewLocale()
  const previewOnly = usePreviewOnly()
  const found = customers.find((x) => x.id === id)
  if (!found) {
    return (
      <PageLayout width="standard" data-testid="screen-customer-missing">
        <PageHeader breadcrumb={<CustomerCrumbs href={href} go={go} current={localizedCopy("見つからない顧客", "Customer not found")} />}>
          <PageHeaderContent>
            <PageHeaderTitle>{localizedCopy("顧客が見つからない", "Customer not found")}</PageHeaderTitle>
            <PageHeaderDescription>{localizedCopy("削除されたか、URL が誤っている可能性がある。", "The customer may have been deleted, or the URL may be incorrect.")}</PageHeaderDescription>
          </PageHeaderContent>
        </PageHeader>
        <a href={href("customers")} onClick={go("customers")} className={buttonVariants({ variant: "secondary" }) + " self-start"}>
          {localizedCopy("顧客の一覧に戻る", "Back to customer list")}
        </a>
      </PageLayout>
    )
  }
  const c: Customer = found
  const company = long ? locale === "en" ? `${c.company} Northern Japan Sales Division, Sapporo Branch 2, Corporate Sales` : `${c.company} 北日本営業本部 札幌第二営業所 法人営業課` : c.company
  return (
    <PageLayout width="standard" data-testid="screen-customer">
      {/* 一覧から開いた詳細は、戻る先（顧客の一覧）を Breadcrumb で示す */}
      <PageHeader breadcrumb={<CustomerCrumbs href={href} go={go} current={company} />}>
        <PageHeaderContent>
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <PageHeaderTitle>{company}</PageHeaderTitle>
            <Badge variant={statusVariant[c.status]}>{displayStatus(c.status, locale)}</Badge>
          </div>
          <PageHeaderDescription>
            {displayIndustry(c.industry, locale)}{locale === "en" ? " · " : "・"}{displayRegion(c.region, locale)}{localizedCopy("・担当", " · Owner: ")} {c.owner}
          </PageHeaderDescription>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button variant="secondary" onClick={previewOnly(localizedCopy("メールの作成", "Compose email"))}>
            <Mail />
            {localizedCopy("メールを作成", "Compose email")}
          </Button>
          <Button onClick={previewOnly(localizedCopy("編集", "Edit"))}>
            <Pencil />
            {localizedCopy("編集", "Edit")}
          </Button>
        </PageHeaderActions>
      </PageHeader>
      {/* メインと補足。狭い領域では DOM の順（メイン → 補足）に 1 列で並ぶ */}
      <PageColumns layout="main-aside">
        {/* セクションの間は余白（48px）と見出しで区切り、線を足さない */}
        <SectionStack>
          <Section>
            <SectionHeader>
              <SectionTitle>{localizedCopy("契約", "Contract")}</SectionTitle>
            </SectionHeader>
            <Facts
              items={[
                [localizedCopy("月額", "Monthly fee"), c.monthlyFee === null ? localizedCopy("未設定", "Not set") : displayYen(c.monthlyFee, locale)],
                [localizedCopy("席数", "Seats"), locale === "en" ? `${c.seats} seats` : `${c.seats}席`],
                [localizedCopy("次の更新日", "Next renewal date"), c.renewalDate ? displayDate(c.renewalDate, locale) : localizedCopy("未定", "Not scheduled")],
                [localizedCopy("顧客 ID", "Customer ID"), c.id],
              ]}
            />
          </Section>
          <Section>
            <SectionHeader>
              <SectionTitle>{localizedCopy("連絡先", "Contact details")}</SectionTitle>
            </SectionHeader>
            <Facts
              items={[
                [localizedCopy("電話番号", "Phone number"), c.phone],
                [localizedCopy("メールアドレス", "Email address"), c.email],
              ]}
            />
          </Section>
          <Section>
            <SectionHeader>
              <SectionTitle>{localizedCopy("社内メモと履歴", "Internal notes and history")}</SectionTitle>
            </SectionHeader>
            {/* 参照の頻度が低い情報だけを折りたたむ */}
            <Accordion>
              <AccordionItem value="note">
                <AccordionTrigger>{localizedCopy("社内メモ", "Internal notes")}</AccordionTrigger>
                <AccordionContent>{c.note ? localizedCopy(c.note, "Invoices close at month end and are mailed on the 10th of the following month. Notify the customer before changing the account owner.") : localizedCopy("メモはまだない。", "No notes yet.")}</AccordionContent>
              </AccordionItem>
              <AccordionItem value="history">
                <AccordionTrigger>{localizedCopy("変更履歴", "Change history")}</AccordionTrigger>
                <AccordionContent>{localizedCopy("2026 年 10 月 28 日に、追加の 20 席の契約を締結した。", "An agreement for 20 additional seats was signed on October 28, 2026.")}</AccordionContent>
              </AccordionItem>
            </Accordion>
          </Section>
        </SectionStack>
        {/* 補足の列は、見出しを 1 段下げ（h3・20px）、メインより弱く示す。h2 は支援技術にだけ示す */}
        <aside aria-labelledby="customer-aside-title" data-testid="customer-aside">
          <Section titleId="customer-aside-title">
            <SectionHeader className="sr-only">
              <SectionTitle>{localizedCopy("補足の情報", "Additional information")}</SectionTitle>
            </SectionHeader>
            <SectionStack spacing="group">
              <Section>
                <SectionHeader>
                  <SectionTitle>{localizedCopy("次にすること", "Next action")}</SectionTitle>
                </SectionHeader>
                <p className="text-ui" data-testid="next-action">
                  {nextAction(c, locale)}
                </p>
              </Section>
              <Section>
                <SectionHeader>
                  <SectionTitle>{localizedCopy("最近の活動", "Recent activity")}</SectionTitle>
                </SectionHeader>
                <ul className="flex flex-col gap-4">
                  {[
                    ["2026/11/20", locale === "en" ? `${c.owner} called about the contract.` : `${c.owner}が、契約について電話で連絡した`],
                    ["2026/11/12", localizedCopy("11 月分の請求書を送付した", "Sent the November invoice")],
                  ].map(([d, t]) => (
                    <li key={d}>
                      <p className="text-caption text-muted-foreground tabular-nums">{d}</p>
                      <p className="mt-1 text-ui">{t}</p>
                    </li>
                  ))}
                </ul>
              </Section>
            </SectionStack>
          </Section>
        </aside>
      </PageColumns>
    </PageLayout>
  )
}

// ---------------------------------------------------------------- 顧客登録（Focused）
const industryOptions = ["卸売業", "製造業", "運輸業", "情報通信業", "小売業"].map((v) => ({ value: v, label: v }))
const regionOptions = regions.map((v) => ({ value: v, label: v }))
const ownerOptions = owners.map((v) => ({ value: v, label: v }))

export function CustomerNewScreen({ href, go, onCreated }: { href: Href; go: Go; onCreated: (company: string) => void }) {
  const localizedCopy = usePatternCopy()
  const locale = usePreviewLocale()
  const [error, setError] = useState<string | null>(null)
  const companyRef = useRef<HTMLInputElement>(null)
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const company = String(new FormData(e.currentTarget).get("company") ?? "").trim()
    if (!company) {
      setError(localizedCopy("会社名を入力してください", "Enter a company name."))
      companyRef.current?.focus()
      return
    }
    onCreated(company)
  }
  return (
    <PageLayout width="focused" data-testid="screen-customer-new">
      <PageHeader breadcrumb={<CustomerCrumbs href={href} go={go} current={localizedCopy("顧客を登録", "Add customer")} />}>
        <PageHeaderContent>
          <PageHeaderTitle>{localizedCopy("顧客を登録", "Add customer")}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      {/* 入力は順序のある手続きのため 1 列にする */}
      <form noValidate onSubmit={submit} className="flex flex-col gap-12">
        <Section>
          <SectionHeader>
            <SectionTitle>{localizedCopy("会社の情報", "Company information")}</SectionTitle>
          </SectionHeader>
          <FieldGroup>
            <Field invalid={error !== null}>
              <FieldLabel>
                {localizedCopy("会社名", "Company name")}
                <FieldRequiredMark />
              </FieldLabel>
              <Input ref={companyRef} name="company" autoComplete="organization" onChange={() => setError(null)} />
              {error && <FieldError match>{error}</FieldError>}
            </Field>
            <Field>
              <FieldLabel>{localizedCopy("業種", "Industry")}</FieldLabel>
              <Select items={industryOptions.map((option) => ({ ...option, label: displayIndustry(option.label, locale) }))} name="industry" defaultValue="卸売業">
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {industryOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {displayIndustry(o.label, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>{localizedCopy("地域", "Region")}</FieldLabel>
              <Select items={regionOptions.map((option) => ({ ...option, label: displayRegion(option.label, locale) }))} name="region" defaultValue="関東">
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {regionOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {displayRegion(o.label, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </FieldGroup>
        </Section>
        <Section>
          <SectionHeader>
            <SectionTitle>{localizedCopy("担当", "Owner")}</SectionTitle>
          </SectionHeader>
          <FieldGroup>
            <Field>
              <FieldLabel>{localizedCopy("社内の担当者", "Internal account owner")}</FieldLabel>
              <Select items={ownerOptions} name="owner" defaultValue={owners[0]}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ownerOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>
                {localizedCopy("先方の連絡先のメールアドレス", "Customer contact email address")}
                <FieldOptionalMark>{localizedCopy("任意", "Optional")}</FieldOptionalMark>
              </FieldLabel>
              <Input type="email" name="email" autoComplete="email" />
            </Field>
          </FieldGroup>
        </Section>
        {/* 使う頻度が低い詳細の設定だけを折りたたむ。閉じても入力した値は残る（Accordion の keepMounted） */}
        <Accordion>
          <AccordionItem value="billing">
            <AccordionTrigger level={2}>{localizedCopy("請求の設定", "Billing settings")}</AccordionTrigger>
            <AccordionContent>
              <FieldGroup className="pt-2">
                <Field>
                  <FieldLabel>
                    {localizedCopy("請求書の送付先", "Invoice recipient")}
                    <FieldOptionalMark>{localizedCopy("任意", "Optional")}</FieldOptionalMark>
                  </FieldLabel>
                  <Input type="email" name="billingEmail" data-testid="billing-email" />
                  <FieldDescription>{localizedCopy("未入力の場合は、先方の連絡先に送る", "If blank, send it to the customer contact.")}</FieldDescription>
                </Field>
                <Field orientation="horizontal">
                  <Checkbox name="paper" />
                  <FieldLabel>{localizedCopy("紙の請求書も郵送する", "Also mail a paper invoice")}</FieldLabel>
                </Field>
              </FieldGroup>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
        <div className="flex flex-wrap justify-end gap-2">
          <a href={href("customers")} onClick={go("customers")} className={buttonVariants({ variant: "ghost" })}>
            {localizedCopy("キャンセル", "Cancel")}
          </a>
          <Button type="submit">{localizedCopy("登録する", "Add customer")}</Button>
        </div>
      </form>
    </PageLayout>
  )
}

// ---------------------------------------------------------------- 設定（Standard + Tabs）
export function SettingsScreen({ title }: { title: string }) {
  const localizedCopy = usePatternCopy()
  const { toast } = useToast()
  const save = (e: FormEvent) => {
    e.preventDefault()
    toast({ variant: "success", title: localizedCopy("設定を保存しました", "Settings saved.") })
  }
  return (
    <PageLayout width="standard" data-testid="screen-settings">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{title}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      {/* 設定：タイトルの下に Tabs を置き、同じ対象（製品の設定）の情報を切り替える */}
      <Tabs defaultValue="general">
        <TabsList aria-label={localizedCopy("設定の種類", "Settings categories")}>
          <TabsTrigger value="general">{localizedCopy("一般", "General")}</TabsTrigger>
          <TabsTrigger value="notifications">{localizedCopy("通知", "Notifications")}</TabsTrigger>
          <TabsTrigger value="plans">{localizedCopy("プラン", "Plan")}</TabsTrigger>
        </TabsList>
        <TabsContent value="general">
          <form onSubmit={save} className="flex max-w-[40rem] flex-col gap-12">
            <Section>
              <SectionHeader>
                <SectionTitle>{localizedCopy("会社の情報", "Company information")}</SectionTitle>
              </SectionHeader>
              <FieldGroup>
                <Field>
                  <FieldLabel>{localizedCopy("会社名", "Company name")}</FieldLabel>
                  <Input defaultValue={localizedCopy("株式会社フロー", "Flow Co., Ltd.")} />
                </Field>
                <Field>
                  <FieldLabel>{localizedCopy("請求書の差出人のメールアドレス", "Invoice sender email address")}</FieldLabel>
                  <Input type="email" defaultValue="billing@flow.example.com" />
                  <FieldDescription>{localizedCopy("顧客に送る請求書の差出人になる", "Used as the sender address on invoices sent to customers.")}</FieldDescription>
                </Field>
              </FieldGroup>
            </Section>
            <div className="flex justify-end">
              <Button type="submit">{localizedCopy("保存する", "Save")}</Button>
            </div>
          </form>
        </TabsContent>
        <TabsContent value="notifications">
          <Section className="max-w-[40rem]">
            <SectionHeader>
              <SectionHeading>
                <SectionTitle>{localizedCopy("メールの通知", "Email notifications")}</SectionTitle>
                <SectionDescription>{localizedCopy("担当している顧客について、担当者に送る。", "Send to the owner of the customer.")}</SectionDescription>
              </SectionHeading>
            </SectionHeader>
            <FieldGroup>
              <Field orientation="horizontal">
                <Switch defaultChecked />
                <FieldLabel>{localizedCopy("契約の更新日の 30 日前", "30 days before the contract renewal date")}</FieldLabel>
              </Field>
              <Field orientation="horizontal">
                <Switch />
                <FieldLabel>{localizedCopy("入金の確認", "Payment confirmation")}</FieldLabel>
              </Field>
            </FieldGroup>
          </Section>
        </TabsContent>
        <TabsContent value="plans">
          {/* 独立した選択肢の比較：プランは Card で並べる理由がある（Section Layout の Card の判断基準） */}
          <Section>
            <SectionHeader>
              <SectionTitle>{localizedCopy("プランの比較", "Compare plans")}</SectionTitle>
            </SectionHeader>
            <PageColumns layout="equal" columns={3}>
              {[
                [localizedCopy("ライト", "Light"), localizedCopy("10 席まで", "Up to 10 seats"), localizedCopy("月額 9,800円", "¥9,800 per month")],
                [localizedCopy("スタンダード", "Standard"), localizedCopy("50 席まで", "Up to 50 seats"), localizedCopy("月額 39,800円", "¥39,800 per month")],
                [localizedCopy("エンタープライズ", "Enterprise"), localizedCopy("席数の上限なし", "No seat limit"), localizedCopy("個別に見積もり", "Custom quote")],
              ].map(([n, s, p]) => (
                <Card key={n} size="sm">
                  <CardHeader>
                    <CardTitle>{n}</CardTitle>
                    <CardDescription>{s}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <p className="text-ui tabular-nums">{p}</p>
                  </CardContent>
                </Card>
              ))}
            </PageColumns>
          </Section>
        </TabsContent>
      </Tabs>
    </PageLayout>
  )
}

// ---------------------------------------------------------------- まだ作っていない画面
export function PlaceholderScreen({ title }: { title: string }) {
  const localizedCopy = usePatternCopy()
  return (
    <PageLayout width="full" data-testid="screen-placeholder">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{title}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <p className="text-ui text-muted-foreground">{localizedCopy("この画面の内容は、Data Browsing などの Patterns の段階で作る。", "This screen will be implemented in a later Patterns phase, such as Data Browsing.")}</p>
    </PageLayout>
  )
}

// ---------------------------------------------------------------- ログイン（Minimal Shell + Compact）
export function LoginScreen({ onSignIn }: { onSignIn: () => void }) {
  const localizedCopy = usePatternCopy()
  const previewOnly = usePreviewOnly()
  return (
    <PageLayout width="compact" align="center" data-testid="screen-login">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{localizedCopy("ログイン", "Sign in")}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <form
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault()
          onSignIn()
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel>{localizedCopy("メールアドレス", "Email address")}</FieldLabel>
            <Input type="email" name="email" autoComplete="username" defaultValue="hanako.sato@example.com" />
          </Field>
          <Field>
            <FieldLabel>{localizedCopy("パスワード", "Password")}</FieldLabel>
            <Input type="password" name="password" autoComplete="current-password" defaultValue="preview-only" />
          </Field>
        </FieldGroup>
        <Button type="submit" className="w-full">
          {localizedCopy("ログイン", "Sign in")}
        </Button>
        <a href="#/structure-app?page=login" onClick={(e) => { e.preventDefault(); previewOnly(localizedCopy("パスワードの再設定", "Reset password"))() }} className="self-center rounded-xs text-ui underline underline-offset-4 outline-none focus-visible:focus-ring">
          {localizedCopy("パスワードを忘れた場合", "Forgot your password?")}
        </a>
      </form>
    </PageLayout>
  )
}
