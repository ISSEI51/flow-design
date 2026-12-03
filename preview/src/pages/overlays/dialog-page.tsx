import { useState } from "react"
import { Copy } from "lucide-react"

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
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { DiscardAlert } from "./discard-alert"
import { HintButton } from "./hint-button"
import { useInteractionText } from "../interaction-i18n"
import { usePreviewLocale } from "../../preview-locale"

const sizes = [
  { size: "sm", name: "Small", width: "360px", title: "メモを追加", body: "short" },
  { size: "default", name: "Default", width: "480px", title: "担当者を変更", body: "form" },
  { size: "lg", name: "Large", width: "640px", title: "請求先を編集", body: "wide" },
  { size: "xl", name: "Extra Large", width: "800px", title: "取り込む内容を確認", body: "table" },
] as const

const departments = [
  { value: "sales1", label: "営業第一部" },
  { value: "sales2", label: "営業第二部" },
  { value: "support", label: "カスタマーサポート" },
  { value: "billing", label: "請求管理" },
]

function SizeBody({ kind }: { kind: (typeof sizes)[number]["body"] }) {
  const i18nText = useInteractionText()
  if (kind === "short")
    return (
      <Field>
        <FieldLabel>{i18nText("メモ")}</FieldLabel>
        <Textarea rows={3} />
      </Field>
    )
  if (kind === "form")
    return (
      <Field>
        <FieldLabel>{i18nText("新しい担当者")}</FieldLabel>
        <Input defaultValue="佐藤 花子" />
      </Field>
    )
  if (kind === "wide")
    return (
      <FieldGroup className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>{i18nText("請求先の会社名")}</FieldLabel>
          <Input defaultValue="山田商事" />
        </Field>
        <Field>
          <FieldLabel>{i18nText("部署")}</FieldLabel>
          <Input defaultValue="経理部" />
        </Field>
      </FieldGroup>
    )
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] text-left text-ui">
        <thead className="text-muted-foreground">
          <tr className="border-b border-border">
            <th className="py-2 pr-4 font-medium">{i18nText("会社名")}</th>
            <th className="py-2 pr-4 font-medium">{i18nText("担当者")}</th>
            <th className="py-2 pr-4 font-medium">{i18nText("メールアドレス")}</th>
            <th className="py-2 font-medium">{i18nText("結果")}</th>
          </tr>
        </thead>
        <tbody>
          {[
            [i18nText("山田商事"), i18nText("山田 太郎"), "yamada@example.com", i18nText("追加")],
            [i18nText("佐藤製作所"), i18nText("佐藤 花子"), "sato@example.com", i18nText("更新")],
            [i18nText("高橋建設"), i18nText("高橋 次郎"), "takahashi@example.com", i18nText("追加")],
          ].map((r) => (
            <tr key={r[0]} className="border-b border-border">
              {r.map((c, i) => (
                <td key={i} className="py-2 pr-4">
                  {i18nText(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// 未保存の変更を持つ Dialog。未保存かどうかの判断は、この画面が行う。
function EditCompanyDialog() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  const { toast } = useToast()
  const saved = { name: "山田商事", phone: "03-1234-5678" }
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState(saved)
  const [current, setCurrent] = useState(saved)
  const [confirm, setConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState("")
  const dirty = values.name !== current.name || values.phone !== current.phone

  return (
    <div className="flex flex-col items-start gap-2">
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) setValues(current)
        }}
        unsavedChanges={dirty}
        // 保存中は閉じる操作を受け付けない。保存が終わると、この画面が open を false にして閉じる。
        onDiscardRequest={() => !saving && setConfirm(true)}
      >
        <DialogTrigger render={<Button variant="secondary" data-testid="dialog-dirty-trigger" />}>{i18nText("会社情報を編集")}</DialogTrigger>
        <DialogContent data-testid="dialog-dirty">
          <form
            className="contents"
            onSubmit={async (e) => {
              e.preventDefault()
              if (saving) return
              setSaving(true)
              setStatus(i18nText("会社情報を保存しています"))
              await new Promise((r) => setTimeout(r, 800))
              setSaving(false)
              setCurrent(values)
              setOpen(false)
              setStatus(i18nText("会社情報を保存しました"))
            }}
          >
            <DialogHeader>
              <DialogTitle>{i18nText("会社情報を編集")}</DialogTitle>
              <DialogDescription>{i18nText("変更は保存するまで反映されません。")}</DialogDescription>
            </DialogHeader>
            <DialogBody>
              <FieldGroup>
                <Field>
                  <FieldLabel>{i18nText("会社名")}</FieldLabel>
                  <Input
                    data-testid="dialog-dirty-name"
                    value={values.name}
                    onChange={(e) => setValues({ ...values, name: e.target.value })}
                  />
                </Field>
                <Field>
                  <div className="flex items-center gap-1">
                    <FieldLabel>{i18nText("電話番号")}</FieldLabel>
                    <HintButton label={i18nText("電話番号の書き方")} hint={i18nText("ハイフンを含めて入力します")} testId="dialog-dirty-hint" />
                  </div>
                  <Input
                    type="tel"
                    value={values.phone}
                    onChange={(e) => setValues({ ...values, phone: e.target.value })}
                  />
                </Field>
              </FieldGroup>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                data-testid="dialog-dirty-draft"
                onClick={() =>
                  toast({
                    variant: "info",
                    title: i18nText("下書きを保存しました"),
                    id: "dialog-draft",
                    action: { label: i18nText("元に戻す"), onClick: () => toast({ variant: "info", title: i18nText("下書きの保存を取り消しました"), id: "dialog-draft-undo" }) },
                  })
                }
              >
                {i18nText("下書きを保存")}
              </Button>
              <DialogClose render={<Button variant="secondary" disabled={saving} />}>{i18nText("キャンセル")}</DialogClose>
              <Button type="submit" loading={saving} data-testid="dialog-dirty-save">
                {i18nText("保存する")}
              </Button>
            </DialogFooter>
          </form>
          <DiscardAlert
            testId="dialog-discard"
            open={confirm}
            onOpenChange={setConfirm}
            onDiscard={() => {
              setConfirm(false)
              setValues(current)
              setOpen(false)
            }}
          />
        </DialogContent>
      </Dialog>
      <p role="status" data-testid="dialog-dirty-status" className="text-ui text-muted-foreground">
        {status || (locale === "en" ? `Current company: ${i18nText(current.name)}` : `現在の会社名：${current.name}`)}
      </p>
    </div>
  )
}

// onDiscardRequest を渡さない場合。外側のクリックだけを止め、明示的な閉じる操作では閉じる。
function GuardWithoutConfirm() {
  const i18nText = useInteractionText()
  const [note, setNote] = useState("")
  return (
    <Dialog unsavedChanges={note !== ""} onDiscardRequest={null} onOpenChange={(open) => !open && setNote("")}>
      <DialogTrigger render={<Button variant="secondary" data-testid="dialog-noconfirm-trigger" />}>{i18nText("メモを書く")}</DialogTrigger>
      <DialogContent size="sm" data-testid="dialog-noconfirm">
        <DialogHeader>
          <DialogTitle>{i18nText("メモを書く")}</DialogTitle>
          <DialogDescription>{i18nText("入力中は、外側のクリックでは閉じない。")}</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel>{i18nText("メモ")}</FieldLabel>
          <Textarea data-testid="dialog-noconfirm-field" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <DialogFooter>
          <DialogClose render={<Button variant="secondary" />}>{i18nText("閉じる")}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// 避ける例：unsavedChanges を渡し、onDiscardRequest を指定し忘れる。型エラーになり（下の @ts-expect-error）、
// 型を通らない場合も開発時に警告を出す。動作は onDiscardRequest={null} と同じで、閉じる手段は残る。
function MissingDiscardRequest() {
  const i18nText = useInteractionText()
  const [note, setNote] = useState("")
  return (
    // @ts-expect-error unsavedChanges を渡す場合は onDiscardRequest が必須（指定漏れを型で検出する例）
    <Dialog unsavedChanges={note !== ""}>
      <DialogTrigger render={<Button variant="secondary" data-testid="dialog-missing-trigger" />}>{i18nText("指定漏れの例")}</DialogTrigger>
      <DialogContent size="sm" data-testid="dialog-missing">
        <DialogHeader>
          <DialogTitle>{i18nText("メモを書く")}</DialogTitle>
          <DialogDescription>{i18nText("onDiscardRequest を指定し忘れた例。")}</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel>{i18nText("メモ")}</FieldLabel>
          <Textarea data-testid="dialog-missing-field" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </DialogContent>
    </Dialog>
  )
}

// 操作できる要素が閉じるボタンだけの Dialog。フォーカスの閉じ込めの確認用。
function SingleActionDialog() {
  const i18nText = useInteractionText()
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="secondary" data-testid="dialog-single-trigger" />}>{i18nText("請求書の送付先を見る")}</DialogTrigger>
      <DialogContent size="sm" data-testid="dialog-single">
        <DialogHeader>
          <DialogTitle>{i18nText("請求書の送付先")}</DialogTitle>
          <DialogDescription>{i18nText("山田商事 経理部（yamada@example.com）")}</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  )
}

// Dialog の中の Popover、Tooltip、Toast。
function CombinedDialog() {
  const i18nText = useInteractionText()
  const { toast } = useToast()
  const [removeOpen, setRemoveOpen] = useState(false)
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="secondary" data-testid="dialog-combo-trigger" />}>{i18nText("担当者を確認")}</DialogTrigger>
      <DialogContent data-testid="dialog-combo">
        <DialogHeader>
          <DialogTitle>{i18nText("担当者を確認")}</DialogTitle>
          <DialogDescription>{i18nText("山田商事の担当者と連絡先。")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Popover>
            <PopoverTrigger render={<Button variant="link" data-testid="dialog-combo-popover-trigger" />}>{i18nText("山田 太郎")}</PopoverTrigger>
            <PopoverContent align="start" data-testid="dialog-combo-popover">
              <PopoverHeader>
                <PopoverTitle>{i18nText("山田 太郎")}</PopoverTitle>
                <PopoverDescription>yamada@example.com</PopoverDescription>
              </PopoverHeader>
              <div className="flex gap-2">
                <PopoverClose render={<Button variant="secondary" size="sm" />}>{i18nText("閉じる")}</PopoverClose>
                <Button variant="destructive" size="sm" data-testid="dialog-combo-remove" onClick={() => setRemoveOpen(true)}>
                  {i18nText("担当者から外す")}
                </Button>
              </div>
            </PopoverContent>
          </Popover>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={i18nText("メールアドレスをコピー")}
                  data-testid="dialog-combo-copy"
                  onClick={() => toast({ variant: "success", title: i18nText("メールアドレスをコピーしました"), id: "dialog-copy" })}
                />
              }
            >
              <Copy />
            </TooltipTrigger>
            <TooltipContent data-testid="dialog-combo-tooltip">{i18nText("メールアドレスをコピー")}</TooltipContent>
          </Tooltip>
        </div>
        <AlertDialog open={removeOpen} onOpenChange={setRemoveOpen}>
          <AlertDialogContent size="sm" data-testid="dialog-combo-alert">
            <AlertDialogHeader>
              <AlertDialogTitle>{i18nText("山田 太郎を担当者から外しますか？")}</AlertDialogTitle>
              <AlertDialogDescription>{i18nText("山田商事の担当者がいなくなります。")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{i18nText("キャンセル")}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => setRemoveOpen(false)}>
                {i18nText("担当者から外す")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <DialogFooter>
          <DialogClose render={<Button variant="secondary" />}>{i18nText("閉じる")}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SelectInDialog() {
  const i18nText = useInteractionText()
  const [dept, setDept] = useState<string | null>(null)
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="secondary" data-testid="dialog-select-trigger" />}>{i18nText("担当部署を割り当てる")}</DialogTrigger>
      <DialogContent data-testid="dialog-select">
        <DialogHeader>
          <DialogTitle>{i18nText("担当部署を割り当てる")}</DialogTitle>
          <DialogDescription>{i18nText("山田商事の問い合わせを受ける部署を選びます。")}</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel>{i18nText("担当部署")}</FieldLabel>
          <Select items={departments.map((item) => ({ ...item, label: i18nText(item.label) }))} value={dept} onValueChange={(v) => setDept(v as string | null)}>
            <SelectTrigger data-testid="dialog-select-field">
              <SelectValue placeholder={i18nText("選択してください")} />
            </SelectTrigger>
            <SelectContent>
              {departments.map((d) => (
                <SelectItem key={d.value} value={d.value}>
                  {i18nText(d.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>{i18nText("Escape を押すと、開いている選択肢だけが閉じる。")}</FieldDescription>
        </Field>
        <DialogFooter>
          <DialogClose render={<Button variant="secondary" />}>{i18nText("キャンセル")}</DialogClose>
          <DialogClose render={<Button />}>{i18nText("割り当てる")}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const terms = Array.from({ length: 14 }, (_, i) => i + 1)

export function DialogPage() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        name="Dialog"
        lead={i18nText("今の画面から移動せずに、短い入力や編集を終えるために使う。背景の操作を止め、終わったら元の場所に戻る。")}
      />

      <Section
        title={i18nText("大きさ")}
        lead={i18nText("内容に合わせて 4 段階から選ぶ。画面の幅が足りないときは、画面の端に 16px を残して縮む。")}
      >
        {sizes.map((s) => (
          <Row key={s.size} label={i18nText(s.name)} note={locale === "en" ? `Maximum width ${s.width}` : `最大幅 ${s.width}`}>
            <Dialog>
              <DialogTrigger render={<Button variant="secondary" data-testid={`dialog-trigger-${s.size}`} />}>
                {i18nText(s.title)}
              </DialogTrigger>
              <DialogContent size={s.size} data-testid={`dialog-${s.size}`}>
                <DialogHeader>
                  <DialogTitle>{i18nText(s.title)}</DialogTitle>
                  <DialogDescription>{locale === "en" ? `${s.name} dialog. Maximum width: ${s.width}.` : `${s.name} の Dialog。最大幅は ${s.width}。`}</DialogDescription>
                </DialogHeader>
                <SizeBody kind={s.body} />
                <DialogFooter>
                  <DialogClose render={<Button variant="secondary" />}>{i18nText("キャンセル")}</DialogClose>
                  <DialogClose render={<Button />}>{s.size === "xl" ? i18nText("3 件を取り込む") : i18nText("保存する")}</DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </Row>
        ))}
      </Section>

      <Section
        title={i18nText("未保存の変更")}
        lead={i18nText("内容を変えると、外側のクリックでは閉じなくなる。Escape、閉じるボタン、キャンセルでは、変更を破棄するかを確かめる。変更がなければ、どの操作でもすぐに閉じる。")}
      >
        <Row label={i18nText("編集")} note={i18nText("未保存かどうかは画面が判断し、unsavedChanges で渡す")}>
          <EditCompanyDialog />
        </Row>
      </Section>

      <Section title={i18nText("入れ子")} lead={i18nText("Dialog の中で Select を開ける。Escape は最前面の Select だけを閉じ、フォーカスを Select の欄に戻す。")}>
        <Row label="Select">
          <SelectInDialog />
        </Row>
        <Row label="Popover、Tooltip、Toast" note={i18nText("Toast は Dialog の上に表示し、閉じるボタンを押せる")}>
          <CombinedDialog />
        </Row>
      </Section>

      <Section title={i18nText("閉じる操作")} lead={i18nText("確認を出さない場合は onDiscardRequest={null} と明示する。外側のクリックだけを止め、Escape と閉じるボタンでは閉じる。閉じる手段がなくならないようにするため。")}>
        <Row label={i18nText("確認を出さない")} note={i18nText("onDiscardRequest={null} と明示する")}>
          <GuardWithoutConfirm />
        </Row>
        <Row label={i18nText("指定漏れ（避ける）")} note={i18nText("型エラーと開発時の警告で気付ける")}>
          <MissingDiscardRequest />
        </Row>
        <Row label={i18nText("操作が 1 つ")} note={i18nText("Tab を押しても閉じるボタンから移らない")}>
          <SingleActionDialog />
        </Row>
      </Section>

      <Section title={i18nText("長い内容")} lead={i18nText("画面の高さを超えると、ヘッダーと操作ボタンを残して内容だけがスクロールする。")}>
        <Row label={i18nText("日本語")}>
          <Dialog>
            <DialogTrigger render={<Button variant="secondary" data-testid="dialog-long-trigger" />}>{i18nText("利用規約の変更点を確認")}</DialogTrigger>
            <DialogContent size="lg" data-testid="dialog-long">
              <DialogHeader>
                <DialogTitle>{i18nText("2027 年 1 月 1 日から適用される利用規約の変更点を確認してください")}</DialogTitle>
                <DialogDescription>{i18nText("変更に同意すると、新しい規約が次回の請求から適用されます。")}</DialogDescription>
              </DialogHeader>
              <DialogBody data-testid="dialog-long-body">
                <ol className="flex list-decimal flex-col gap-4 pl-6 text-body">
                  {terms.map((n) => (
                    <li key={n}>
                      {i18nText("第")} {i18nText(n)} {i18nText("条：データの保管期間、請求書の発行日、問い合わせの受付時間などの記載を、現在の運用に合わせて改めます。")}
                    </li>
                  ))}
                </ol>
              </DialogBody>
              <DialogFooter>
                <DialogClose render={<Button variant="secondary" />}>{i18nText("あとで確認する")}</DialogClose>
                <DialogClose render={<Button />}>{i18nText("変更に同意する")}</DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </Row>
        <Row label="English">
          <Dialog>
            <DialogTrigger render={<Button variant="secondary" data-testid="dialog-english-trigger" />}>Rename workspace</DialogTrigger>
            <DialogContent size="sm" closeLabel="Close" data-testid="dialog-english">
              <DialogHeader>
                <DialogTitle>Rename the Northwind Trading customer workspace</DialogTitle>
                <DialogDescription>Members will see the new name the next time they sign in.</DialogDescription>
              </DialogHeader>
              <Field>
                <FieldLabel>Workspace name</FieldLabel>
                <Input defaultValue="Northwind Trading" />
              </Field>
              <DialogFooter>
                <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
                <DialogClose render={<Button />}>Rename workspace</DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <Dialog>
              <DialogTrigger render={<Button variant="secondary" />}>{i18nText("担当者を変更")}</DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{i18nText("確認")}</DialogTitle>
                </DialogHeader>
                <p>{i18nText("よろしいですか？")}</p>
                <DialogFooter>
                  <DialogClose render={<Button variant="secondary" />}>{i18nText("いいえ")}</DialogClose>
                  <DialogClose render={<Button />}>{i18nText("はい")}</DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          }
          badNote={i18nText("タイトルとボタンから、何が起きるかがわからない。")}
          good={
            <Dialog>
              <DialogTrigger render={<Button variant="secondary" />}>{i18nText("担当者を変更")}</DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{i18nText("担当者を変更")}</DialogTitle>
                  <DialogDescription>{i18nText("山田商事の担当者を、佐藤 花子に変更します。")}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose render={<Button variant="secondary" />}>{i18nText("キャンセル")}</DialogClose>
                  <DialogClose render={<Button />}>{i18nText("担当者を変更")}</DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          }
          goodNote={i18nText("タイトルで目的を、ボタンで押した結果を示す。")}
        />
        <Compare
          bad={<p className="text-ui">{i18nText("顧客の登録（20 項目、3 段階）を Dialog の中で行う。")}</p>}
          badNote={i18nText("長い作業は、閉じたときに失うものが大きく、URL で戻ることもできない。")}
          good={<p className="text-ui">{i18nText("顧客の登録は専用のページで行い、Dialog は担当者の変更などの短い編集に使う。")}</p>}
          goodNote={i18nText("Dialog には、数項目で終わる入力と確認だけを置く。")}
        />
      </Section>
    </article>
  )
}
