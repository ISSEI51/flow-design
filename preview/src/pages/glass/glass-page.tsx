import { useState } from "react"
import { Download, Plus } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { GlassProvider } from "@/glass/glass"
import { GlassBackground } from "@/glass/glass-background"
import type { SurfaceGroup } from "@/lib/surface"
import { ViewSwitcher } from "@/patterns/view-switcher"

import { PageHeader } from "../../layout/page-header"
import { Row, Section } from "../../layout/section"
import { usePreviewLocale } from "../../preview-locale"

const groups: readonly { id: SurfaceGroup; ja: string; en: string }[] = [
  { id: "sidebar", ja: "Sidebar", en: "Sidebar" },
  { id: "header", ja: "ヘッダー", en: "Header" },
  { id: "menu", ja: "メニューと Dialog", en: "Menus and dialogs" },
  { id: "control", ja: "操作部品", en: "Controls" },
]

const behindClass = { none: "", planes: "", parts: "", black: "bg-black", white: "bg-white", chart: "bg-[repeating-linear-gradient(90deg,#2563eb_0_3rem,transparent_3rem_5rem)]" }
type Behind = keyof typeof behindClass

export function GlassPage() {
  const en = usePreviewLocale() === "en"
  const t = (ja: string, english: string) => (en ? english : ja)
  const [parts, setParts] = useState<SurfaceGroup[]>(groups.map((group) => group.id))
  const [behind, setBehind] = useState<Behind>("none")
  const behindNames: Record<Behind, string> = {
    none: t("なし", "None"),
    planes: t("灰色の面", "Grey planes"),
    parts: t("部品", "Parts"),
    chart: t("グラフの棒", "Chart bars"),
    black: t("黒", "Black"),
    white: t("白", "White"),
  }
  return (
    <>
      <PageHeader name="Glass" eyebrow="Foundation" lead={t("部品の面を、背後の内容がぼけて透けるガラスの面で表示する。", "Shows the surfaces of the parts as glass that lets the blurred content behind it through.")} />
      <Section title={t("設定", "Settings")}>
        <Row label={t("ガラスで表示するグループ", "Groups with glass")}>
          {groups.map((group) => (
            <label key={group.id} className="flex min-h-10 items-center gap-3 text-ui">
              <Checkbox
                checked={parts.includes(group.id)}
                onCheckedChange={(checked) => setParts((now) => (checked ? [...now, group.id] : now.filter((id) => id !== group.id)))}
              />
              {en ? group.en : group.ja}
            </label>
          ))}
        </Row>
        <Row label={t("背後の内容", "Behind the glass")}>
          <Tabs value={behind} onValueChange={(value) => setBehind(value as Behind)}>
            <TabsList variant="default" aria-label={t("背後の内容", "Behind the glass")}>
              {(Object.keys(behindClass) as Behind[]).map((id) => (
                <TabsTrigger key={id} value={id}>{behindNames[id]}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </Row>
      </Section>
      <GlassProvider parts={parts}>
        <GlassParts t={t} behind={behind} />
      </GlassProvider>
    </>
  )
}

/** ガラスの背後に置く部品。面が大きく、色の濃いもの */
function PartsBehind({ t }: { t: (ja: string, english: string) => string }) {
  return (
    <GlassProvider parts={[]}>
      <div inert className="absolute inset-0 -z-1 grid grid-cols-2 content-start gap-2 overflow-hidden px-2 pt-20">
        <Button className="h-20">{t("登録", "Add")}</Button>
        <Button variant="destructive" className="h-20">{t("削除", "Delete")}</Button>
        {(["success", "warning", "destructive", "info"] as const).map((variant) => (
          <Alert key={variant} variant={variant}>
            <AlertTitle>{t("取り込みの結果", "Import result")}</AlertTitle>
            <AlertDescription>{t("12 件を確認してください。", "Check 12 records.")}</AlertDescription>
          </Alert>
        ))}
        <div className="h-20 bg-primary" />
        <div className="h-20 bg-foreground" />
      </div>
    </GlassProvider>
  )
}

function GlassParts({ t, behind }: { t: (ja: string, english: string) => string; behind: Behind }) {
  const { toast } = useToast()
  const [view, setView] = useState("table")
  const regions = [t("北海道", "Hokkaido"), t("東北", "Tohoku"), t("関東", "Kanto")]
  return (
    <>
      <Section title={t("操作部品", "Controls")}>
        <div data-testid="glass-controls" className="relative isolate flex flex-col gap-6 overflow-hidden rounded-xl border border-border p-6">
          {behind === "planes" && <GlassBackground />}
          <div className="flex flex-wrap items-center gap-3">
            <Button><Plus />{t("登録", "Add")}</Button>
            <Button variant="secondary"><Download />{t("書き出す", "Export")}</Button>
            <Button variant="outline">{t("編集", "Edit")}</Button>
            <Button variant="ghost">{t("取り消す", "Cancel")}</Button>
            <Button variant="destructive">{t("削除", "Delete")}</Button>
            <Button variant="secondary" disabled>{t("押せない", "Disabled")}</Button>
            <Button loading>{t("保存", "Save")}</Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input aria-label={t("会社名", "Company")} defaultValue={t("株式会社フロー", "Flow Inc.")} />
            <Input aria-label={t("メール", "Email")} aria-invalid placeholder="name@example.com" />
            <Input aria-label={t("契約番号", "Contract number")} readOnly value="FD-2041" />
            <Select defaultValue="0" items={Object.fromEntries(regions.map((name, i) => [`${i}`, name]))}>
              <SelectTrigger aria-label={t("地域", "Region")}><SelectValue /></SelectTrigger>
              <SelectContent>{regions.map((name, i) => <SelectItem key={i} value={`${i}`}>{name}</SelectItem>)}</SelectContent>
            </Select>
            <div><DatePicker /></div>
            <Textarea aria-label={t("メモ", "Notes")} placeholder={t("メモ", "Notes")} />
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <Tabs defaultValue="15">
              <TabsList variant="default" aria-label={t("期間", "Period")}>
                <TabsTrigger value="15">{t("15 か月", "15 months")}</TabsTrigger>
                <TabsTrigger value="7">{t("7 か月", "7 months")}</TabsTrigger>
              </TabsList>
            </Tabs>
            <ViewSwitcher value={view} onValueChange={setView} label={t("表示形式", "View")} options={[{ value: "table", label: t("表", "Table") }, { value: "card", label: t("カード", "Cards") }]} />
            <Switch aria-label={t("通知", "Notifications")} defaultChecked />
            <Switch aria-label={t("要約", "Summary")} />
            <Checkbox aria-label={t("同意", "Agree")} defaultChecked />
            <Checkbox aria-label={t("購読", "Subscribe")} />
            <RadioGroup defaultValue="a" className="flex-row gap-6" aria-label={t("区分", "Type")}>
              <RadioGroupItem value="a" aria-label="A" />
              <RadioGroupItem value="b" aria-label="B" />
            </RadioGroup>
          </div>
        </div>
      </Section>
      <Section title={t("メニューと Dialog", "Menus and dialogs")}>
        <div data-testid="glass-menus" className={`relative isolate flex min-h-[26rem] flex-wrap content-start items-start gap-3 overflow-hidden rounded-xl border border-border p-6 ${behindClass[behind]}`}>
          {behind === "planes" && <GlassBackground />}
          {behind === "parts" && <PartsBehind t={t} />}
          <Popover>
            <PopoverTrigger render={<Button variant="secondary" />}>{t("絞り込み", "Filters")}</PopoverTrigger>
            <PopoverContent align="start" aria-label={t("絞り込み", "Filters")}>
              <PopoverTitle>{t("絞り込み", "Filters")}</PopoverTitle>
              <PopoverDescription>{t("地域で絞り込みます。", "Filter by region.")}</PopoverDescription>
              <div className="mt-3 flex flex-col gap-3">
                {regions.map((name) => <label key={name} className="flex items-center gap-3 text-ui"><Checkbox />{name}</label>)}
              </div>
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger render={<Button variant="secondary" />}>{t("標準の面", "Solid surface")}</PopoverTrigger>
            <PopoverContent align="start" surface="solid" aria-label={t("標準の面", "Solid surface")}>
              <PopoverTitle>{t("標準の面", "Solid surface")}</PopoverTitle>
            </PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="secondary" />}>{t("操作", "Actions")}</DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem>{t("編集", "Edit")}</DropdownMenuItem>
              <DropdownMenuItem>{t("複製", "Duplicate")}</DropdownMenuItem>
              <DropdownMenuItem variant="destructive">{t("削除", "Delete")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Dialog>
            <DialogTrigger render={<Button variant="secondary" />}>Dialog</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t("担当者を変更", "Change owner")}</DialogTitle>
                <DialogDescription>{t("担当の地域を選びます。", "Choose the region of the owner.")}</DialogDescription>
              </DialogHeader>
              <Select defaultValue="0" items={Object.fromEntries(regions.map((name, i) => [`${i}`, name]))}>
                <SelectTrigger aria-label={t("担当の地域", "Region of the owner")}><SelectValue /></SelectTrigger>
                <SelectContent>{regions.map((name, i) => <SelectItem key={i} value={`${i}`}>{name}</SelectItem>)}</SelectContent>
              </Select>
            </DialogContent>
          </Dialog>
          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="secondary" />}>Alert Dialog</AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("顧客を削除しますか", "Delete this customer?")}</AlertDialogTitle>
                <AlertDialogDescription>{t("この操作は取り消せません。", "This action cannot be undone.")}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("キャンセル", "Cancel")}</AlertDialogCancel>
                <AlertDialogAction>{t("削除", "Delete")}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button variant="secondary" onClick={() => toast({ variant: "success", title: t("保存しました", "Saved") })}>Toast</Button>
          <Tooltip>
            <TooltipTrigger render={<Button variant="secondary" />}>Tooltip</TooltipTrigger>
            <TooltipContent>{t("補足", "More details")}</TooltipContent>
          </Tooltip>
        </div>
      </Section>
    </>
  )
}
