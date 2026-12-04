import { useMemo, useRef, useState } from "react"
import {
  Bell,
  CreditCard,
  FilePlus,
  FileText,
  LayoutDashboard,
  Search,
  Settings,
  Trash2,
  User,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { useComboboxSearch } from "@/components/ui/combobox"
import {
  CommandCollection,
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  CommandStatus,
  useCommandShortcut,
  useCommandShortcutLabel,
} from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/components/ui/toast"

import { searchPeople, type Person } from "../../data/advanced"
import { Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { usePreviewLocale } from "../../preview-locale"

type Item = {
  value: string
  label: string
  keywords?: string[]
  icon: LucideIcon
  kind: "page" | "action" | "danger" | "setting" | "person"
  shortcut?: string
}
type Group = { value: string; label: string; items: Item[] }

const baseGroups: Group[] = [
  {
    value: "pages",
    label: "ページ",
    items: [
      { value: "dashboard", label: "ダッシュボード", keywords: ["ホーム", "home"], icon: LayoutDashboard, kind: "page" },
      { value: "customers", label: "顧客一覧", keywords: ["取引先", "クライアント", "customer"], icon: Users, kind: "page" },
      { value: "invoices", label: "請求書", keywords: ["インボイス", "invoice", "せいきゅう"], icon: FileText, kind: "page" },
    ],
  },
  {
    value: "actions",
    label: "操作",
    items: [
      { value: "new-invoice", label: "請求書を作成", keywords: ["新規", "追加"], icon: FilePlus, kind: "action" },
      { value: "new-customer", label: "顧客を登録", keywords: ["新規", "追加"], icon: UserPlus, kind: "action" },
      { value: "delete-customer", label: "選択中の顧客を削除", keywords: ["消す", "delete"], icon: Trash2, kind: "danger" },
    ],
  },
  {
    value: "settings",
    label: "設定",
    items: [
      { value: "profile", label: "プロフィールの設定", keywords: ["アカウント", "名前"], icon: User, kind: "setting" },
      { value: "notifications", label: "通知の設定", keywords: ["メール", "お知らせ"], icon: Bell, kind: "setting" },
      { value: "billing", label: "支払い方法の設定", keywords: ["クレジットカード", "請求先"], icon: CreditCard, kind: "setting" },
      { value: "general", label: "全般の設定", keywords: ["言語", "タイムゾーン"], icon: Settings, kind: "setting" },
    ],
  },
]
const commandEnglish: Record<string, string> = {
  "ページ": "Pages", "ダッシュボード": "Dashboard", "顧客一覧": "Customers", "請求書": "Invoices",
  "操作": "Actions", "請求書を作成": "Create invoice", "顧客を登録": "Register customer", "選択中の顧客を削除": "Delete selected customer",
  "設定": "Settings", "プロフィールの設定": "Profile settings", "通知の設定": "Notification settings", "支払い方法の設定": "Payment settings", "全般の設定": "General settings",
  "ヘルプ": "Help", "使い方の案内": "Usage guide", "担当者": "People",
}
const localizeGroup = (group: Group): Group => ({
  ...group,
  label: commandEnglish[group.label] ?? group.label,
  items: group.items.map((item) => ({ ...item, label: commandEnglish[item.label] ?? item.label })),
})

function CommandItems({ onRun }: { onRun: (item: Item) => void }) {
  return (
    <CommandList>
      {(group: Group) => (
        <CommandGroup key={group.value} items={group.items} heading={group.label}>
          <CommandCollection>
            {(item: Item) => (
              <CommandItem key={item.value} value={item} onSelect={() => onRun(item)}>
                <item.icon />
                <span className="min-w-0 flex-1 [word-break:auto-phrase]">{item.label}</span>
                {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
              </CommandItem>
            )}
          </CommandCollection>
        </CommandGroup>
      )}
    </CommandList>
  )
}

const shortcutKeys = [
  { value: "k", label: "K" },
  { value: "j", label: "J" },
]

// 2 つ目の Command。表示している間は、後から登録されたこちらだけがショートカットに反応する。
function SecondCommand({ shortcutKey }: { shortcutKey: string }) {
  const __previewLocale = usePreviewLocale()
  const [open, setOpen] = useState(false)
  useCommandShortcut(() => setOpen((o) => !o), { key: shortcutKey })
  return (
    <CommandDialog open={open} onOpenChange={setOpen} title={__previewLocale === "en" ? "Search Help" : "ヘルプの検索"}>
      <Command items={[{ value: "help", label: __previewLocale === "en" ? "Help" : "ヘルプ", items: [{ value: "guide", label: __previewLocale === "en" ? "Usage guide" : "使い方の案内", icon: FileText, kind: "page" }] }]}>
        <CommandInput placeholder={__previewLocale === "en" ? "Search Help" : "ヘルプを検索"} aria-label={__previewLocale === "en" ? "Search Help" : "ヘルプを検索"} />
        <CommandItems onRun={() => setOpen(false)} />
      </Command>
    </CommandDialog>
  )
}

export function CommandPage() {
  const __previewLocale = usePreviewLocale()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [shortcutEnabled, setShortcutEnabled] = useState(true)
  const [shortcutKey, setShortcutKey] = useState("k")
  const [second, setSecond] = useState(false)
  const label = useCommandShortcutLabel(shortcutKey)
  // Command を開く前にフォーカスがあった要素。確認の Alert Dialog を閉じた後に、フォーカスを戻す。
  const returnFocus = useRef<HTMLElement | null>(null)
  const [page, setPage] = useState("ダッシュボード")
  const [log, setLog] = useState<string[]>([])
  const [confirm, setConfirm] = useState(false)
  const search = useComboboxSearch<Person>({ search: searchPeople, minLength: 2 })
  const localizedBaseGroups = useMemo(() => __previewLocale === "en" ? baseGroups.map(localizeGroup) : baseGroups, [__previewLocale])

  useCommandShortcut(() => changeOpen(!open), { enabled: shortcutEnabled, key: shortcutKey })

  // 担当者はサーバー側の検索の結果を、検索文字列が 2 文字以上のときだけ「担当者」のグループに加える。
  const groups = useMemo<Group[]>(() => {
    if (search.items.length === 0) return localizedBaseGroups
    return [
      ...localizedBaseGroups,
      {
        value: "people",
        label: __previewLocale === "en" ? "People" : "担当者",
        items: search.items.map((p) => ({ value: p.value, label: p.label, keywords: [p.email, p.team], icon: User, kind: "person" as const })),
      },
    ]
  }, [search.items, localizedBaseGroups, __previewLocale])

  // 実行の処理は製品が行う。ここではページの移動と操作を、画面の状態の変化で模擬する。
  const changeOpen = (o: boolean) => {
    if (o && !open) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setOpen(o)
    if (!o) search.onQueryChange("")
  }
  const run = (item: Item) => {
    changeOpen(false)
    if (item.kind === "danger") {
      // 危険な操作は直接実行せず、Alert Dialog で確かめる。
      setConfirm(true)
      return
    }
    if (item.kind === "page" || item.kind === "setting") setPage(item.label)
    else if (item.kind === "person") setPage(__previewLocale === "en" ? `Person: ${item.label}` : `担当者：${item.label}`)
    else toast({ variant: "success", title: __previewLocale === "en" ? `Opened ${item.label}` : `「${item.label}」を開きました` })
    setLog((l) => [item.label, ...l].slice(0, 5))
  }

  return (
    <article>
      <PageHeader
        name="Command"
        lead={__previewLocale === "en" ? "Quickly navigate to features, pages, and information. It is intended to assist with normal navigation and does not replace it." : "機能、ページ、情報へ素早く移動する。通常のナビゲーションを補助するものであり、置き換えない。"}
      />

      <Section
        title={__previewLocale === "en" ? "Launch" : "起動"}
        lead={__previewLocale === "en" ? "Opens with both the shortcut (Cmd + K on macOS, Ctrl + K otherwise) and the explicit search button. Even those who don't know the shortcut can use it via the button." : "ショートカット（macOS は Cmd + K、それ以外は Ctrl + K）と、明示的な検索ボタンの両方で開く。ショートカットを知らない人も、ボタンから使える。"}
      >
        <Row label={__previewLocale === "en" ? "Search button" : "検索ボタン"} note={__previewLocale === "en" ? "Display the shortcut alongside the button" : "ボタンにショートカットを併記する"}>
          <Button variant="outline" onClick={() => changeOpen(true)} data-testid="command-open" className="min-w-64 justify-start text-muted-foreground">
            <Search />
            <span className="flex-1 text-left">{__previewLocale === "en" ? "Search for pages or actions" : "ページや操作を検索"}</span>
            {/* ショートカットの表示は Hydration の後に決まる（サーバーでは表示しない） */}
            {label && shortcutEnabled && (
              <kbd aria-hidden="true" className="font-sans text-caption" data-testid="command-shortcut-label">
                {label}
              </kbd>
            )}
          </Button>
        </Row>
        <Row label={__previewLocale === "en" ? "Shortcut" : "ショートカット"} note={__previewLocale === "en" ? "Products can be configured and unconfigured" : "製品が設定・解除できる"}>
          <label className="flex min-h-control items-center gap-3 text-ui">
            <Switch checked={shortcutEnabled} onCheckedChange={setShortcutEnabled} data-testid="command-shortcut-toggle" />
            {__previewLocale === "en" ? `Open with ${label ?? "shortcut"}` : `${label ?? "ショートカット"} で開く`}</label>
          <div className="flex items-center gap-3 text-ui">
            <span id="command-key-label">{__previewLocale === "en" ? "Key" : "キー"}</span>
            <Select items={shortcutKeys} value={shortcutKey} onValueChange={(v) => v && setShortcutKey(v as string)}>
              <SelectTrigger size="sm" aria-labelledby="command-key-label" className="w-24" data-testid="command-key">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {shortcutKeys.map((k) => (
                  <SelectItem key={k.value} value={k.value}>
                    {k.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Row>
        <Row label={__previewLocale === "en" ? "Multiple Commands" : "複数の Command"} note={__previewLocale === "en" ? "Only the Command displayed later will respond. Normally, only one is placed in an application." : "後から表示した Command だけが反応する。通常はアプリケーションに 1 つだけ置く"}>
          <label className="flex min-h-control items-center gap-3 text-ui">
            <Switch checked={second} onCheckedChange={setSecond} data-testid="command-second-toggle" />{__previewLocale === "en" ? "Display Help Search" : "ヘルプの検索を表示する"}</label>
          {second && <SecondCommand shortcutKey={shortcutKey} />}
        </Row>
        <Row label={__previewLocale === "en" ? "Another Overlay" : "別の Overlay"} note={__previewLocale === "en" ? "Do not open the Command with a shortcut while the Dialog is open" : "Dialog が開いている間は、ショートカットで Command を開かない"}>
          <Dialog>
            <DialogTrigger render={<Button variant="secondary" data-testid="command-other-dialog-open" />}>{__previewLocale === "en" ? "Open Dialog" : "Dialog を開く"}</DialogTrigger>
            <DialogContent size="sm" data-testid="command-other-dialog">
              <DialogHeader>
                <DialogTitle>{__previewLocale === "en" ? "Customer details" : "顧客の詳細"}</DialogTitle>
                <DialogDescription>{__previewLocale === "en" ? "While this Dialog is open, the Command cannot be opened using a shortcut." : "この Dialog を開いている間は、ショートカットで Command が開かない。"}</DialogDescription>
              </DialogHeader>
            </DialogContent>
          </Dialog>
        </Row>
        <Row label={__previewLocale === "en" ? "Execution results" : "実行の結果"} note={__previewLocale === "en" ? "Simulate navigating pages and performing actions" : "ページの移動と操作の実行を模擬する"}>
          <div className="flex flex-col gap-1 text-ui">
            <p data-testid="command-page">{__previewLocale === "en" ? `Current page: ${commandEnglish[page] ?? page}` : `現在のページ：${page}`}</p>
            <p data-testid="command-log" className="text-muted-foreground">
              {__previewLocale === "en" ? `Recent actions: ${log.map((item) => commandEnglish[item] ?? item).join(", ") || "none"}` : `最近の実行：${log.join("、") || "なし"}`}
            </p>
          </div>
        </Row>
        <Row label={__previewLocale === "en" ? "Conflict with other input" : "ほかの入力との競合"} note={__previewLocale === "en" ? "No response while IME conversion is in progress in the input field" : "入力欄で IME の変換中は反応しない"}>
          <input
            aria-label={__previewLocale === "en" ? "Note" : "メモ"}
            placeholder={__previewLocale === "en" ? "Even if you enter characters here, it will not open while conversion is in progress." : "ここで文字を入力しても、変換中は開かない"}
            data-testid="command-other-input"
            className="h-control w-full max-w-sm rounded-md border border-input px-4 text-body outline-none focus-visible:focus-ring"
          />
        </Row>
        <Row label={__previewLocale === "en" ? "Editing rich text" : "リッチテキストの編集"} note={__previewLocale === "en" ? "Within contenteditable, it does not respond because it is used for inserting links, etc." : "contenteditable の中では、リンクの挿入などに使われるため反応しない"}>
          <div
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-label={__previewLocale === "en" ? "Minutes" : "議事録"}
            aria-multiline="true"
            data-testid="command-editable"
            className="min-h-24 w-full max-w-sm rounded-md border border-input p-4 text-body outline-none focus-visible:focus-ring"
          >{__previewLocale === "en" ? "Enter minutes" : "議事録を入力する"}</div>
        </Row>
      </Section>

      <Section
        title={__previewLocale === "en" ? "Embedding" : "埋め込み"}
        lead={__previewLocale === "en" ? "Commands can also be placed outside the Dialog. Use ↑↓ to move and Enter to execute. Within a page, a Combobox is usually used." : "Command は Dialog の外にも置ける。↑↓ で移動し、Enter で実行する。ページの中では、通常は Combobox を使う。"}
      >
        <Row label={__previewLocale === "en" ? "Grouped candidates" : "グループ化された候補"}>
          <div className="w-full max-w-[40rem] rounded-xl border border-border" data-testid="command-inline">
            <Command items={localizedBaseGroups} className="max-h-96 rounded-xl">
              <CommandInput placeholder={__previewLocale === "en" ? "Search for pages or actions" : "ページや操作を検索"} aria-label={__previewLocale === "en" ? "Search for pages or actions" : "ページや操作を検索"} />
              <CommandEmpty>{__previewLocale === "en" ? "No matching items found" : "一致する項目がありません"}</CommandEmpty>
              <CommandItems onRun={run} />
            </Command>
          </div>
        </Row>
      </Section>

      <CommandDialog open={open} onOpenChange={changeOpen}>
        <Command items={groups} onValueChange={search.onQueryChange} data-testid="command-dialog">
          <CommandInput placeholder={__previewLocale === "en" ? "Search for pages, actions, settings, and assignees" : "ページ、操作、設定、担当者を検索"} aria-label={__previewLocale === "en" ? "Search for pages, actions, settings, and assignees" : "ページ、操作、設定、担当者を検索"} />
          {search.status === "loading" || search.status === "error" ? (
            <CommandStatus status={search.status} loadingMessage={__previewLocale === "en" ? "Searching for a person in charge" : "担当者を検索しています"} errorMessage={__previewLocale === "en" ? "The person in charge could not be found." : "担当者を検索できませんでした。"} onRetry={search.retry} />
          ) : null}
          <CommandEmpty>{__previewLocale === "en" ? "No matching items found. Please search using a different term." : "一致する項目がありません。別の言葉で検索してください。"}</CommandEmpty>
          <CommandItems onRun={run} />
        </Command>
      </CommandDialog>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent size="sm" data-testid="command-confirm" finalFocus={returnFocus}>
          <AlertDialogHeader>
            <AlertDialogTitle>{__previewLocale === "en" ? "Do you want to delete the selected customer?" : "選択中の顧客を削除しますか？"}</AlertDialogTitle>
            <AlertDialogDescription>{__previewLocale === "en" ? "Deleted customers cannot be restored." : "削除した顧客は元に戻せません。"}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{__previewLocale === "en" ? "Cancel" : "キャンセル"}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirm(false)
                setLog((l) => [__previewLocale === "en" ? "Delete selected customer" : "選択中の顧客を削除", ...l].slice(0, 5))
                toast({ variant: "success", title: __previewLocale === "en" ? "Customer deleted" : "顧客を削除しました" })
              }}
            >{__previewLocale === "en" ? "Delete" : "削除"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  )
}
