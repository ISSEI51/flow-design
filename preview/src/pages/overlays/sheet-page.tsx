import { useEffect, useRef, useState, type ReactNode } from "react"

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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  type SheetModal,
  type SheetMode,
} from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/components/ui/toast"

import { customers as initialCustomers, statusLabel, type Customer } from "../../data/customers"
import { industries } from "../../data/industries"
import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { DiscardAlert } from "./discard-alert"
import { HintButton } from "./hint-button"
import { CustomerActions } from "./dropdown-menu-page"
import { useInteractionText } from "../interaction-i18n"
import { usePreviewLocale } from "../../preview-locale"

type Draft = Pick<Customer, "name" | "industry" | "email" | "phone" | "note">
const pick = (c: Customer): Draft => ({ name: c.name, industry: c.industry, email: c.email, phone: c.phone, note: c.note })
const same = (a: Draft, b: Draft) => (Object.keys(a) as (keyof Draft)[]).every((k) => a[k] === b[k])
const industryLabel = (v: string) => industries.find((i) => i.value === v)?.label ?? v

function Detail({ label, children }: { label: string; children: ReactNode }) {
  const i18nText = useInteractionText()
  return (
    <div className="grid gap-1 border-t border-border py-4 first:border-t-0 first:pt-0">
      <dt className="text-ui text-muted-foreground">{i18nText(label)}</dt>
      <dd className="min-w-0 text-body [word-break:auto-phrase] break-words">{i18nText(children)}</dd>
    </div>
  )
}

// 顧客一覧と Sheet。
// - 一覧の会社名を押すと、閲覧（非モーダル）の Sheet を開く。開いたまま別の行を押すと、表示が切り替わる。
// - 「編集」で編集（モーダル）に切り替える。未保存の変更があるときは、閉じる前に破棄を確かめる。
// モードの切り替えは、この画面が mode で指定する。Sheet は推測しない。
function CustomerList() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  const [list, setList] = useState(initialCustomers)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mode, setMode] = useState<SheetMode>("view")
  const [draft, setDraft] = useState<Draft | null>(null)
  // 破棄を確かめた後の行き先。閉じる操作なら Sheet を閉じ、キャンセルなら閲覧に戻る。
  const [confirm, setConfirm] = useState<null | "close" | "view">(null)
  const [status, setStatus] = useState("")
  const { toast } = useToast()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const firstFieldRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)

  const selected = list.find((c) => c.id === selectedId) ?? null
  const dirty = mode === "edit" && selected !== null && draft !== null && !same(draft, pick(selected))

  const startEdit = () => {
    if (!selected) return
    setDraft(pick(selected))
    setMode("edit")
  }
  const backToView = () => {
    setMode("view")
    setDraft(null)
  }

  // 編集に切り替えたら、最初の入力欄にフォーカスを移す。
  // タッチ操作の端末では、意図せずキーボードが開かないよう、見出しにフォーカスを移す。
  useEffect(() => {
    if (mode !== "edit") return
    const fine = window.matchMedia("(pointer: fine)").matches
    ;(fine ? firstFieldRef.current : titleRef.current)?.focus()
  }, [mode])

  return (
    <div className="@container/sheet-list flex w-full flex-col gap-4">
      <table className="w-full table-fixed text-left text-ui" data-testid="sheet-list">
        <thead className="text-muted-foreground">
          <tr className="border-b border-border">
            <th className="py-3 pr-4 font-medium">{i18nText("会社名")}</th>
            <th className="hidden w-32 py-3 pr-4 font-medium sm:table-cell">{i18nText("担当者")}</th>
            <th className="w-20 py-3 pr-4 font-medium @max-[16rem]/sheet-list:hidden">{i18nText("状態")}</th>
            <th className="w-12 py-3">
              <span className="sr-only">{i18nText("操作")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map((c) => (
            <tr
              key={c.id}
              aria-current={c.id === selectedId ? "true" : undefined}
              className="border-b border-border aria-[current=true]:bg-accent"
            >
              <td className="py-1 pr-4">
                <Button
                  variant="link"
                  className="min-h-10 justify-start text-left"
                  data-testid={`sheet-row-${c.id}`}
                  onClick={() => {
                    setSelectedId(c.id)
                    setMode("view")
                  }}
                >
                  <span className="min-w-0 wrap-break-word">{i18nText(c.name)}</span>
                </Button>
                {/* 文字を拡大して列が狭い場合は、状態を会社名の下に示す（会社名が 1 行に 1 文字になるため） */}
                <span className="hidden @max-[16rem]/sheet-list:block">{i18nText(statusLabel[c.status])}</span>
              </td>
              <td className="hidden py-1 pr-4 sm:table-cell">{i18nText(c.contact)}</td>
              <td className="py-1 pr-4 @max-[16rem]/sheet-list:hidden">{i18nText(statusLabel[c.status])}</td>
              <td className="py-1">
                <CustomerActions name={i18nText(c.name)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p role="status" data-testid="sheet-status" className="text-ui text-muted-foreground">
        {i18nText(status)}
      </p>

      <Sheet
        mode={mode}
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedId(null)
            backToView()
          }
        }}
        unsavedChanges={dirty}
        onDiscardRequest={() => setConfirm("close")}
      >
        <SheetContent data-testid="sheet-customer">
          {selected && mode === "view" && (
            <>
              <SheetHeader>
                <SheetTitle>{i18nText(selected.name)}</SheetTitle>
                <SheetDescription>{locale === "en" ? `Customer ID ${selected.id}` : `顧客 ID ${selected.id}`}</SheetDescription>
                <div className="mt-2 flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={startEdit} data-testid="sheet-edit">
                    {i18nText("編集")}
                  </Button>
                  <HintButton label={i18nText("顧客 ID について")} hint={i18nText("請求書と問い合わせで使う番号です")} testId="sheet-hint" />
                  <CustomerActions name={i18nText(selected.name)} testId="sheet-actions" align="start" onSelect={(a) => {
                      setStatus(locale === "en" ? `Selected ${i18nText(a)}` : `「${a}」を選びました`)
                      if (a === "複製") toast({ variant: "success", title: locale === "en" ? `Duplicated ${i18nText(selected.name)}` : `${selected.name}を複製しました`, id: "sheet-duplicate" })
                      if (a === "削除") setDeleteOpen(true)
                    }} />
                </div>
              </SheetHeader>
              <SheetBody>
                <dl>
                  <Detail label={i18nText("担当者")}>{i18nText(selected.contact)}</Detail>
                  <Detail label={i18nText("業種")}>{industryLabel(selected.industry)}</Detail>
                  <Detail label={i18nText("状態")}>{i18nText(statusLabel[selected.status])}</Detail>
                  <Detail label={i18nText("メールアドレス")}>{i18nText(selected.email)}</Detail>
                  <Detail label={i18nText("電話番号")}>{i18nText(selected.phone)}</Detail>
                  <Detail label={i18nText("住所")}>{i18nText(selected.address)}</Detail>
                  <Detail label={i18nText("契約プラン")}>{i18nText(selected.plan)}</Detail>
                  <Detail label={i18nText("最終更新")}>{i18nText(selected.updated)}</Detail>
                  <Detail label={i18nText("メモ")}>{i18nText(selected.note)}</Detail>
                </dl>
              </SheetBody>
            </>
          )}
          {selected && mode === "edit" && draft && (
            <form
              className="contents"
              onSubmit={(e) => {
                e.preventDefault()
                setList((l) => l.map((c) => (c.id === selected.id ? { ...c, ...draft } : c)))
                setStatus(locale === "en" ? `Saved changes to ${i18nText(draft.name)}` : `${draft.name}の変更を保存しました`)
                backToView()
              }}
            >
              <SheetHeader>
                <SheetTitle ref={titleRef} tabIndex={-1} className="outline-none">
                  {locale === "en" ? `Edit ${i18nText(selected.name)}` : `${selected.name}を編集`}
                </SheetTitle>
                <SheetDescription>{i18nText("保存するまで、一覧には反映されません。")}</SheetDescription>
              </SheetHeader>
              <SheetBody>
                <FieldGroup>
                  <Field>
                    <FieldLabel>{i18nText("会社名")}</FieldLabel>
                    <Input
                      ref={firstFieldRef}
                      data-testid="sheet-field-name"
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel>{i18nText("業種")}</FieldLabel>
                    <Select items={industries.map((item) => ({ ...item, label: i18nText(item.label) }))} value={draft.industry} onValueChange={(v) => setDraft({ ...draft, industry: v as string })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {industries.map((i) => (
                          <SelectItem key={i.value} value={i.value}>
                            {i18nText(i.label)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel>{i18nText("メールアドレス")}</FieldLabel>
                    <Input type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
                  </Field>
                  <Field>
                    <FieldLabel>{i18nText("電話番号")}</FieldLabel>
                    <Input type="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
                  </Field>
                  <Field>
                    <FieldLabel>{i18nText("メモ")}</FieldLabel>
                    <Textarea rows={5} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
                  </Field>
                </FieldGroup>
              </SheetBody>
              <SheetFooter>
                <Button
                  type="button"
                  variant="secondary"
                  data-testid="sheet-cancel"
                  onClick={() => (dirty ? setConfirm("view") : backToView())}
                >
                  {i18nText("キャンセル")}
                </Button>
                <Button type="submit" data-testid="sheet-save">
                  {i18nText("保存する")}
                </Button>
              </SheetFooter>
            </form>
          )}
          <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
            <AlertDialogContent data-testid="sheet-delete-alert">
              <AlertDialogHeader>
                <AlertDialogTitle>{locale === "en" ? `Delete ${i18nText(selected?.name ?? "")}?` : `${selected?.name ?? ""}を削除しますか？`}</AlertDialogTitle>
                <AlertDialogDescription>{i18nText("この操作は取り消せません。")}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{i18nText("キャンセル")}</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => setDeleteOpen(false)}>
                  {i18nText("削除する")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <DiscardAlert
            testId="sheet-discard"
            open={confirm !== null}
            onOpenChange={(open) => !open && setConfirm(null)}
            onDiscard={() => {
              if (confirm === "close") setSelectedId(null)
              setConfirm(null)
              backToView()
            }}
          />
        </SheetContent>
      </Sheet>
    </div>
  )
}

const modalOptions = [
  { value: "unset", label: "指定しない" },
  { value: "true", label: "true" },
  { value: "false", label: "false" },
  { value: "trap-focus", label: '"trap-focus"' },
]
const modeOptions = [
  { value: "edit", label: "edit" },
  { value: "view", label: "view" },
]

// mode と modal の組み合わせ。modal を指定した場合は modal が優先し、背景の表示も実際のモーダル性に従う。
function ModeModalMatrix() {
  const i18nText = useInteractionText()
  const [mode, setMode] = useState<SheetMode>("edit")
  const [modal, setModal] = useState("unset")
  const modalProp: SheetModal | undefined = modal === "unset" ? undefined : modal === "trap-focus" ? "trap-focus" : modal === "true"
  return (
    <div className="flex w-full flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>mode</FieldLabel>
          <Select items={modeOptions.map((item) => ({ ...item, label: i18nText(item.label) }))} value={mode} onValueChange={(v) => setMode(v as SheetMode)}>
            <SelectTrigger data-testid="sheet-matrix-mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {modeOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {i18nText(o.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel>modal</FieldLabel>
          <Select items={modalOptions.map((item) => ({ ...item, label: i18nText(item.label) }))} value={modal} onValueChange={(v) => setModal(v as string)}>
            <SelectTrigger data-testid="sheet-matrix-modal">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {modalOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {i18nText(o.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Sheet mode={mode} modal={modalProp}>
        <SheetTrigger render={<Button variant="secondary" className="self-start" data-testid="sheet-matrix-trigger" />}>
          {i18nText("この組み合わせで開く")}
        </SheetTrigger>
        <SheetContent size="sm" data-testid="sheet-matrix">
          <SheetHeader>
            <SheetTitle>{`mode="${mode}"、modal=${modalOptions.find((o) => o.value === modal)!.label}`}</SheetTitle>
            <SheetDescription>{i18nText("背景の表示、背景の操作、スクロール、フォーカスの閉じ込めは、実際のモーダル性に従う。")}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <Field>
              <FieldLabel>{i18nText("メモ")}</FieldLabel>
              <Input data-testid="sheet-matrix-input" />
            </Field>
          </SheetBody>
          <SheetFooter>
            <SheetClose render={<Button variant="secondary" />}>{i18nText("閉じる")}</SheetClose>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      <Button variant="outline" size="sm" className="self-start" data-testid="sheet-matrix-behind">
        {i18nText("背景のボタン")}
      </Button>
    </div>
  )
}

const sizes = [
  { size: "sm", name: "Small", width: "360px" },
  { size: "default", name: "Default", width: "480px" },
  { size: "lg", name: "Large", width: "640px" },
] as const

export function SheetPage() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        name="Sheet"
        lead={i18nText("一覧などの元の画面との関係を保ったまま、詳細の確認や編集を行う。閲覧と編集でモーダルかどうかを切り替え、その指定は画面が行う。")}
      />

      <Section
        title={i18nText("顧客一覧")}
        lead={i18nText("会社名を押すと、閲覧の Sheet が開く。背景は暗くならず、開いたまま別の顧客を選ぶと表示が切り替わる。「編集」を押すと、背景の操作を止める編集に切り替わる。")}
      >
        <CustomerList />
      </Section>

      <Section
        title={i18nText("mode と modal")}
        lead={i18nText("modal を指定した場合は modal が mode より優先する。背景を暗くするのは、実際のモーダル性が true のときだけ。")}
      >
        <ModeModalMatrix />
      </Section>

      <Section title={i18nText("幅")} lead={i18nText("左右に開くときは 3 段階から選ぶ。画面の幅が足りないときは、画面の幅全体に広がる。")}>
        {sizes.map((s) => (
          <Row key={s.size} label={i18nText(s.name)} note={locale === "en" ? `Width ${s.width}` : `幅 ${s.width}`}>
            <Sheet mode="view">
              <SheetTrigger render={<Button variant="secondary" data-testid={`sheet-trigger-${s.size}`} />}>
                {locale === "en" ? `Open ${s.name} sheet` : `${s.name} の Sheet を開く`}
              </SheetTrigger>
              <SheetContent size={s.size} data-testid={`sheet-${s.size}`}>
                <SheetHeader>
                  <SheetTitle>{`${s.name}（${s.width}）`}</SheetTitle>
                  <SheetDescription>{i18nText("閲覧の Sheet。閉じるボタンか Escape で閉じる。")}</SheetDescription>
                </SheetHeader>
                <SheetBody>
                  <p>{i18nText(initialCustomers[2].note)}</p>
                </SheetBody>
                <SheetFooter>
                  <SheetClose render={<Button variant="secondary" />}>{i18nText("閉じる")}</SheetClose>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          </Row>
        ))}
        <Row label={i18nText("左から開く")} note='side="left"'>
          <Sheet mode="view">
            <SheetTrigger render={<Button variant="secondary" />}>{i18nText("左の Sheet を開く")}</SheetTrigger>
            <SheetContent side="left" size="sm">
              <SheetHeader>
                <SheetTitle>{i18nText("絞り込みの条件")}</SheetTitle>
              </SheetHeader>
              <SheetBody>
                <p className="text-ui text-muted-foreground">{i18nText("表示方向は shadcn/ui と同じく side で指定する。")}</p>
              </SheetBody>
            </SheetContent>
          </Sheet>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={<p className="text-ui">{i18nText("一覧から顧客の詳細を、中央の Dialog で開く。")}</p>}
          badNote={i18nText("一覧が隠れ、別の顧客を見るたびに閉じて開き直す必要がある。")}
          good={<p className="text-ui">{i18nText("一覧から顧客の詳細を、閲覧の Sheet で開く。")}</p>}
          goodNote={i18nText("一覧を見ながら、別の顧客へ表示を切り替えられる。")}
        />
        <Compare
          bad={<p className="text-ui">{i18nText("編集中の Sheet を、外側のクリックで閉じられるようにする。")}</p>}
          badNote={i18nText("一覧を押したつもりで、入力した内容が失われる。")}
          good={<p className="text-ui">{i18nText("編集は mode=\"edit\" にし、未保存の変更があるときは破棄を確かめる。")}</p>}
          goodNote={i18nText("背景の操作を止め、編集の完了、キャンセル、変更の破棄をはっきり分ける。")}
        />
      </Section>
    </article>
  )
}
