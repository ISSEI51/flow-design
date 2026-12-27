import { Search } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger, ComboboxValue } from "@/components/ui/combobox"
import { Command, CommandDialog, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { DataTableSearch } from "@/components/ui/data-table"
import { DatePicker, DateRangePicker } from "@/components/ui/date-picker"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerBody, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { FileUploadButton, FileUploadDropzone } from "@/components/ui/file-upload"
import { Input } from "@/components/ui/input"
import { MultiSelect } from "@/components/ui/multi-select"
import { Pagination, PaginationContent, PaginationItem, PaginationLink } from "@/components/ui/pagination"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Toaster, ToastProvider, useToast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Surface, SurfaceGroup } from "@/lib/surface"
import { cn } from "@/lib/utils"
import { GlassProvider } from "@/glass/glass"
import { FormActions } from "@/patterns/form-layout"
import { PasswordInput } from "@/patterns/password-input"
import { VerificationCodeInput } from "@/patterns/verification-code-input"
import { ViewSwitcher } from "@/patterns/view-switcher"

import { setDark } from "./dark-palette"

// docs/web/glass.md の表の部品をすべて表示する検品用の画面（preview/tests/glass.spec.ts の「every part」）。
// window.showParts() で、ページを読み込み直さずに、表示する部品、グループ、配色、背後の色を変える。

const options = [{ value: "a", label: "北海道" }, { value: "b", label: "東北" }, { value: "c", label: "関東" }]
const items = Object.fromEntries(options.map(({ value, label }) => [value, label]))
const day = new Date(2026, 11, 8)

/** 浮く面の中に置く部品。状態の色の文字、リンク、枠のある部品を含む */
function Content() {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-ui">通常の文字</p>
      <p className="text-caption text-muted-foreground">補助の文字</p>
      <p className="text-ui text-destructive">エラーの文字</p>
      <div className="flex flex-wrap gap-2">{(["neutral", "success", "warning", "destructive", "info"] as const).map((v) => <Badge key={v} variant={v}>{v}</Badge>)}</div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm">主</Button><Button size="sm" variant="secondary">副</Button><Button size="sm" variant="outline">枠</Button><Button size="sm" variant="ghost">弱</Button><Button size="sm" variant="link">リンク</Button><Button size="sm" variant="destructive">削除</Button>
      </div>
      <Input aria-label="会社名" defaultValue="青葉システム" />
      <Select items={items} defaultValue="a"><SelectTrigger aria-label="中の地域"><SelectValue /></SelectTrigger></Select>
      <div className="flex items-center gap-4">
        <Checkbox aria-label="オフ" />
        <Checkbox aria-label="オン" defaultChecked />
        <RadioGroup defaultValue="1" aria-label="種類" className="flex-row gap-3"><RadioGroupItem value="1" aria-label="一つ目" /><RadioGroupItem value="2" aria-label="二つ目" /></RadioGroup>
      </div>
      <Tabs defaultValue="1"><TabsList variant="default" aria-label="期間"><TabsTrigger value="1">今月</TabsTrigger><TabsTrigger value="2">先月</TabsTrigger></TabsList></Tabs>
    </div>
  )
}

function Controls() {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button>主</Button><Button variant="secondary">副</Button><Button variant="outline">枠</Button><Button variant="link">リンク</Button><Button variant="destructive">削除</Button>
      </div>
      <Input aria-label="会社名" defaultValue="青葉システム" />
      <Textarea aria-label="備考" defaultValue="備考の文字" />
      <PasswordInput aria-label="パスワード" defaultValue="secret" />
      <VerificationCodeInput aria-label="確認コード" value="12" onValueChange={() => {}} />
      <Select items={items} defaultValue="a"><SelectTrigger aria-label="地域"><SelectValue /></SelectTrigger></Select>
      <Combobox items={options} defaultValue={options[0]}><ComboboxTrigger aria-label="担当の地域"><ComboboxValue /></ComboboxTrigger></Combobox>
      <MultiSelect options={options} defaultValue={["a"]} aria-label="対象の地域" />
      <DatePicker defaultValue={day} aria-describedby="none" />
      <DateRangePicker defaultValue={{ from: day, to: day }} />
      <Tabs defaultValue="1"><TabsList variant="default" aria-label="期間"><TabsTrigger value="1">今月</TabsTrigger><TabsTrigger value="2">先月</TabsTrigger></TabsList></Tabs>
      <ViewSwitcher label="表示" value="table" onValueChange={() => {}} options={[{ value: "table", label: "表" }, { value: "list", label: "一覧" }]} />
      <div className="flex items-center gap-4">
        <Switch aria-label="通知" defaultChecked />
        <Checkbox aria-label="オフ" />
        <Checkbox aria-label="オン" defaultChecked />
        <RadioGroup defaultValue="1" aria-label="種類" className="flex-row gap-3"><RadioGroupItem value="1" aria-label="一つ目" /><RadioGroupItem value="2" aria-label="二つ目" /></RadioGroup>
      </div>
      <Pagination><PaginationContent><PaginationItem><PaginationLink href="#1" isActive>1</PaginationLink></PaginationItem><PaginationItem><PaginationLink href="#2">2</PaginationLink></PaginationItem></PaginationContent></Pagination>
      <FileUploadButton onFilesSelected={() => {}} />
      <FileUploadDropzone onFilesSelected={() => {}} />
    </>
  )
}

function Toasts() {
  const { toast } = useToast()
  const shown = useRef(false)
  useEffect(() => {
    if (shown.current) return
    shown.current = true
    for (const variant of ["success", "warning", "destructive", "info"] as const) toast({ variant, title: `通知 ${variant}`, description: "説明の文字", timeout: 0 })
  }, [toast])
  return null
}

/** 画面の下に固定した操作ボタンの下を、内容が通る */
const form = <><Content /><Content /><FormActions sticky><Button variant="secondary">戻る</Button><Button variant="outline">確認</Button><Button>保存</Button></FormActions></>

const command = <Command items={options}><CommandInput /><CommandList>{(item: (typeof options)[0]) => <CommandItem key={item.value} value={item}>{item.label}</CommandItem>}</CommandList></Command>

/** 操作部品と重なり、DOM では操作部品より前に置いた要素。DataTableSearch と、製品が作る欄。検品は、要素の下か上にある欄の名前で区別する */
const icon = "pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
function Overlaid({ surface }: { surface?: Surface }) {
  const input = (name: string, disabled = false) => <Input aria-label={name} className="pl-12" disabled={disabled} surface={surface} />
  const select = (name: string, disabled = false) => <Select items={items} defaultValue="a" disabled={disabled}><SelectTrigger aria-label={name} className="pl-12" surface={surface}><SelectValue /></SelectTrigger></Select>
  const combobox = (name: string) => <Combobox items={options} defaultValue={options[0]} surface={surface}><ComboboxTrigger aria-label={name} className="pl-12"><ComboboxValue /></ComboboxTrigger></Combobox>
  /** 欄をすぐ後の要素にしない。glass.css の、欄の条件と、すぐ後の欄の条件を分けて確かめる */
  const between = <span hidden>補足</span>
  /** 1 つの親に、アイコンと欄を 2 組並べる */
  const pair = (first: React.ReactNode, second: React.ReactNode) => (
    <div className="relative grid grid-cols-2 items-start gap-2">
      <Search aria-hidden="true" className={cn(icon, "top-6")} />{first}
      <Search aria-hidden="true" className={cn(icon, "top-6 left-[calc(50%+1.25rem)]")} />{second}
    </div>
  )
  return (
    <div data-testid="overlaid" className="grid w-[56rem] grid-cols-3 items-start gap-4 p-6">
      <DataTableSearch value="" onValueChange={() => {}} placeholder="会社名で検索" />
      <div className="relative"><Search aria-hidden="true" className={icon} />{input("行き先")}</div>
      <div className="relative"><span className={icon}><Search aria-hidden="true" className="size-5" /></span><Textarea aria-label="備考" className="pl-12" surface={surface} /></div>
      <div className="relative"><Search aria-hidden="true" className={icon} />{select("地域")}</div>
      <div className="relative"><Search aria-hidden="true" className={icon} />{combobox("担当の地域")}</div>
      {/* アイコンと欄の間に、製品が置く見えない input。部品ではないため、すぐ後の欄として扱わない */}
      <div className="relative"><Search aria-hidden="true" className={icon} /><input type="hidden" disabled />{input("無効な hidden の input の後の欄")}</div>
      <div className="relative"><Search aria-hidden="true" className={icon} /><input type="file" aria-label="添付" tabIndex={-1} className="pointer-events-none absolute size-px opacity-0" />{input("absolute の file の input の後の欄")}</div>
      <div className="relative"><Search aria-hidden="true" className={icon} />{input("無効な欄", true)}</div>
      <div className="relative"><Search aria-hidden="true" className={icon} />{between}{input("間に要素がある無効な欄", true)}</div>
      <div className="relative"><Search aria-hidden="true" className={icon} />{between}{select("無効な Select", true)}</div>
      {/* disabled の fieldset の中では、Input と Textarea は半透明になり、Select と Combobox はならない */}
      <fieldset disabled><div className="relative"><Search aria-hidden="true" className={icon} />{between}{input("fieldset の Input")}</div></fieldset>
      <fieldset disabled><div className="relative"><Search aria-hidden="true" className={icon} />{between}<Textarea aria-label="fieldset の Textarea" className="pl-12" surface={surface} /></div></fieldset>
      <fieldset disabled>{pair(input("fieldset の 1 つ目の Input"), select("fieldset の 2 つ目の Select"))}</fieldset>
      <fieldset disabled>{pair(<Textarea aria-label="fieldset の 1 つ目の Textarea" className="pl-12" surface={surface} />, combobox("fieldset の 2 つ目の Combobox"))}</fieldset>
      {/* 1 つの親に、無効な欄と有効な欄 */}
      {pair(input("無効、有効の順の 1", true), input("無効、有効の順の 2"))}
      {pair(input("有効、無効の順の 1"), input("有効、無効の順の 2", true))}
      {pair(<Textarea aria-label="無効な Textarea、その後に欄" className="pl-12" disabled surface={surface} />, input("Textarea の後の欄"))}
      {pair(select("無効な Select、その後に欄", true), input("Select の後の欄"))}
      {pair(<Input aria-label="標準の面の無効な欄、その後に欄" className="pl-12" disabled surface="solid" />, input("標準の面の後の欄"))}
      {/* 背景の後に、位置を指定した欄。fixed の欄は、contain で親の中に置く */}
      {(["relative", "absolute", "fixed", "sticky"] as const).map((position) => (
        <div key={position} className="relative h-12 [contain:layout]"><div className="absolute inset-0 rounded-md bg-muted" />{between}<Input aria-label={`${position} の欄`} className={position} surface={surface} /></div>
      ))}
      {(["relative", "absolute", "fixed", "sticky"] as const).map((position) => (
        <div key={position} className="relative [contain:layout]"><div className="absolute top-0 left-0 h-12 w-1/2 rounded-md bg-muted" /><Input aria-label={`${position} の欄、その後に欄`} className={cn(position, "w-1/2")} surface={surface} /><Input aria-label="後の欄" className="ml-[50%] w-1/2" surface={surface} /></div>
      ))}
    </div>
  )
}

/** 同じ画面に置く部品は、互いに重ならない位置に置く */
const steps: Record<string, (surface?: Surface) => React.ReactNode> = {
  menus: () => (
    <>
      <div className="absolute top-4 left-4"><Popover open><PopoverTrigger render={<Button variant="secondary" />}>条件</PopoverTrigger><PopoverContent align="start"><PopoverTitle>条件</PopoverTitle><PopoverDescription>説明の文字</PopoverDescription><Content /></PopoverContent></Popover></div>
      <div className="absolute top-4 left-[28rem]"><DropdownMenu open modal={false}><DropdownMenuTrigger render={<Button variant="secondary" />}>操作</DropdownMenuTrigger><DropdownMenuContent align="start"><DropdownMenuItem>編集</DropdownMenuItem><DropdownMenuItem variant="destructive">削除</DropdownMenuItem></DropdownMenuContent></DropdownMenu></div>
      <div className="absolute top-4 left-[44rem] w-48"><Select open modal={false} items={items} defaultValue="b"><SelectTrigger aria-label="地域"><SelectValue /></SelectTrigger><SelectContent>{options.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
      <div className="absolute top-4 left-[60rem] w-64"><Combobox open items={options} defaultValue={options[0]}><ComboboxTrigger aria-label="担当の地域"><ComboboxValue /></ComboboxTrigger><ComboboxContent><ComboboxInput aria-label="検索" placeholder="検索" /><ComboboxList>{(item: (typeof options)[0]) => <ComboboxItem key={item.value} value={item}>{item.label}</ComboboxItem>}</ComboboxList></ComboboxContent></Combobox></div>
      <div className="absolute top-[28rem] left-[32rem]"><Tooltip open><TooltipTrigger render={<Button variant="secondary" />}>対象</TooltipTrigger><TooltipContent>補足の文字</TooltipContent></Tooltip></div>
      <div className="absolute top-[36rem] left-[28rem] w-80">{command}</div>
      <Toasts />
    </>
  ),
  multi: (surface) => <div className="absolute top-4 left-4 w-80"><MultiSelect options={options} defaultValue={["a"]} aria-label="対象の地域" surface={surface} /></div>,
  date: (surface) => <div className="absolute top-4 left-4 w-80"><DatePicker defaultValue={day} surface={surface} /></div>,
  range: (surface) => <div className="absolute top-4 left-4 w-[40rem]"><DateRangePicker defaultValue={{ from: day, to: day }} surface={surface} /></div>,
  dialog: () => <Dialog open><DialogContent><DialogTitle>担当者を変更</DialogTitle><DialogDescription>説明の文字</DialogDescription><Content /></DialogContent></Dialog>,
  alert: () => <AlertDialog open><AlertDialogContent><AlertDialogTitle>削除しますか</AlertDialogTitle><AlertDialogDescription>説明の文字</AlertDialogDescription><Content /><AlertDialogFooter><AlertDialogCancel>戻る</AlertDialogCancel><AlertDialogAction>削除する</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>,
  drawer: () => <Drawer open><DrawerContent><DrawerHeader><DrawerTitle>条件</DrawerTitle><DrawerDescription>説明の文字</DrawerDescription></DrawerHeader><DrawerBody><Content /></DrawerBody></DrawerContent></Drawer>,
  sheet: () => <Sheet open><SheetContent><SheetHeader><SheetTitle>詳細</SheetTitle><SheetDescription>説明の文字</SheetDescription></SheetHeader><SheetBody><Content /></SheetBody></SheetContent></Sheet>,
  command: (surface) => <CommandDialog open surface={surface}>{command}</CommandDialog>,
  controls: () => <div data-testid="controls" className="grid w-[60rem] grid-cols-2 items-start gap-4 p-6"><Controls /></div>,
  table: () => <Table><TableBody><TableRow><TableCell data-testid="cell"><Controls /></TableCell></TableRow></TableBody></Table>,
  combobox: (surface) => <div className="absolute top-4 left-4 w-80"><Combobox open items={options} defaultValue={options[0]} surface={surface}><ComboboxTrigger aria-label="担当の地域"><ComboboxValue /></ComboboxTrigger><ComboboxContent><ComboboxInput aria-label="検索" /></ComboboxContent></Combobox></div>,
  actions: (surface) => <Dialog open><DialogContent surface={surface} className="h-[36rem]"><DialogTitle>条件</DialogTitle><DialogBody data-testid="scroll">{form}</DialogBody></DialogContent></Dialog>,
  "sheet-actions": (surface) => <Sheet open><SheetContent surface={surface}><SheetHeader><SheetTitle>条件</SheetTitle></SheetHeader><SheetBody data-testid="scroll">{form}</SheetBody></SheetContent></Sheet>,
  overlaid: (surface) => <Overlaid surface={surface} />,
  "overlaid-dialog": () => <Dialog open><DialogContent className="sm:max-w-[62rem]"><DialogTitle>条件</DialogTitle><Overlaid /></DialogContent></Dialog>,
  "overlaid-table": () => <Table><TableBody><TableRow><TableCell><Overlaid /></TableCell></TableRow></TableBody></Table>,
  upload: (surface) => <FileUploadButton surface={surface} onFilesSelected={() => {}} />,
}

type View = { step: string; parts?: SurfaceGroup[]; surface?: Surface; dark?: boolean; behind?: string }

export function GlassParts() {
  const [{ step, parts, surface, dark, behind }, setView] = useState<View>({ step: "" })
  useEffect(() => { Object.assign(window, { showParts: setView }) }, [])
  useEffect(() => setDark(!!dark), [dark])
  return (
    <GlassProvider parts={parts}>
      <ToastProvider key={step} limit={4}>
        <div data-step={step} className="relative min-h-dvh" style={{ background: behind }}>{steps[step]?.(surface)}</div>
        <Toaster />
      </ToastProvider>
    </GlassProvider>
  )
}
