import { useRef, useState } from "react"
import { Trash } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { useInteractionText } from "../interaction-i18n"
import { usePreviewLocale } from "../../preview-locale"

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

// 取り消せない削除。処理中は「削除する」を loading にし、キャンセルと Escape も受け付けない。
function DeleteCustomer() {
  const i18nText = useInteractionText()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState("")
  // 製品が AlertDialogContent に ref を渡しても、キャンセルへの初期フォーカスは保たれる。
  const contentRef = useRef<HTMLDivElement>(null)
  const [refTag, setRefTag] = useState("")
  return (
    <div className="flex flex-col items-start gap-2">
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (pending) return
          setOpen(next)
        }}
        onOpenChangeComplete={(next) => setRefTag(next ? (contentRef.current?.getAttribute("data-slot") ?? "") : "")}
      >
        <AlertDialogTrigger render={<Button variant="destructive" data-testid="alert-delete-trigger" />}>
          {i18nText("山田商事を削除")}
        </AlertDialogTrigger>
        <AlertDialogContent ref={contentRef} data-testid="alert-delete">
          <AlertDialogHeader>
            <AlertDialogTitle>{i18nText("山田商事を削除しますか？")}</AlertDialogTitle>
            <AlertDialogDescription>
              {i18nText("取引の履歴 24 件と請求書 3 件も削除されます。この操作は取り消せません。")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{i18nText("キャンセル")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              loading={pending}
              data-testid="alert-delete-action"
              onClick={async () => {
                setPending(true)
                setStatus(i18nText("山田商事を削除しています"))
                await wait(800)
                setPending(false)
                setOpen(false)
                setStatus(i18nText("山田商事を削除しました"))
              }}
            >
              {i18nText("削除する")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <p role="status" data-testid="alert-delete-status" className="text-ui text-muted-foreground">
        {i18nText(status)}
      </p>
      <span hidden data-testid="alert-delete-ref">
        {i18nText(refTag)}
      </span>
    </div>
  )
}

// 大量のデータの完全な削除。対象の名前の入力を追加の確認にする（必要かどうかは製品が判断する）。
function DeleteWorkspace() {
  const i18nText = useInteractionText()
  const locale = usePreviewLocale()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState("")
  const name = "山田商事"
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setTyped("")
      }}
    >
      <AlertDialogTrigger render={<Button variant="destructive" data-testid="alert-bulk-trigger" />}>
        {i18nText("顧客データをすべて削除")}
      </AlertDialogTrigger>
      <AlertDialogContent data-testid="alert-bulk">
        <AlertDialogHeader>
          <AlertDialogTitle>{i18nText("山田商事のデータをすべて削除しますか？")}</AlertDialogTitle>
          <AlertDialogDescription>
            {i18nText("顧客情報、取引の履歴 1,284 件、請求書 312 件、添付ファイル 96 件を完全に削除します。復元はできません。")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Field>
          <FieldLabel>{i18nText("確認のため、顧客名を入力してください")}</FieldLabel>
          <Input data-testid="alert-bulk-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          <FieldDescription>{locale === "en" ? `Type “${name}” to enable deletion.` : `「${name}」と入力すると、削除できるようになります。`}</FieldDescription>
        </Field>
        <AlertDialogFooter>
          <AlertDialogCancel>{i18nText("キャンセル")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            data-testid="alert-bulk-action"
            disabled={typed !== name}
            onClick={() => setOpen(false)}
          >
            {i18nText("すべて削除する")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// 元に戻せる軽微な操作。確認せずに実行し、取り消しの手段を示す。
function ArchiveWithUndo() {
  const i18nText = useInteractionText()
  const [archived, setArchived] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-4">
      {archived ? (
        <>
          <p role="status" className="text-ui">
            {i18nText("佐藤製作所をアーカイブしました")}
          </p>
          <Button variant="link" onClick={() => setArchived(false)}>
            {i18nText("元に戻す")}
          </Button>
        </>
      ) : (
        <Button variant="secondary" onClick={() => setArchived(true)}>
          {i18nText("佐藤製作所をアーカイブ")}
        </Button>
      )}
    </div>
  )
}

function SaveWithoutConfirm() {
  const i18nText = useInteractionText()
  const [saved, setSaved] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button onClick={() => setSaved(true)}>{i18nText("保存する")}</Button>
      <p role="status" className="text-ui text-muted-foreground">
        {saved ? i18nText("保存しました") : ""}
      </p>
    </div>
  )
}

export function AlertDialogPage() {
  const i18nText = useInteractionText()
  return (
    <article>
      <PageHeader
        name="Alert Dialog"
        lead={i18nText("取り消せない操作や重要な判断を、実行する前に確かめる。外側のクリックでは閉じず、初期フォーカスは安全な選択肢に当たる。")}
      />

      <Section
        title={i18nText("削除の確認")}
        lead={i18nText("キャンセルに初期フォーカスが当たる。Escape はキャンセルとして閉じる。削除の処理中は、ボタンを処理中にして二重の実行を防ぐ。")}
      >
        <Row label={i18nText("取り消せない削除")} note={i18nText("結果を文章で示し、ボタンに操作の名前を書く")}>
          <DeleteCustomer />
        </Row>
        <Row label={i18nText("追加の確認")} note={i18nText("大量のデータの完全な削除など。必要かどうかは製品が判断する")}>
          <DeleteWorkspace />
        </Row>
      </Section>

      <Section title={i18nText("確認の強さ")} lead={i18nText("すべての削除や保存に確認を求めない。取り消せるかどうかで決める。")}>
        <Row label={i18nText("通常の保存")} note={i18nText("確認しない")}>
          <SaveWithoutConfirm />
        </Row>
        <Row label={i18nText("元に戻せる軽微な操作")} note={i18nText("すぐに実行し、取り消しの手段を示す")}>
          <ArchiveWithUndo />
        </Row>
        <Row label={i18nText("取り消せない削除")} note="Alert Dialog">
          <p className="text-ui text-muted-foreground">{i18nText("上の「削除の確認」を参照")}</p>
        </Row>
        <Row label={i18nText("大量のデータの完全な削除")} note={i18nText("Alert Dialog と、必要な追加の確認")}>
          <p className="text-ui text-muted-foreground">{i18nText("上の「追加の確認」を参照")}</p>
        </Row>
      </Section>

      <Section
        title={i18nText("shadcn/ui との互換")}
        lead={i18nText("AlertDialogMedia は、shadcn/ui から移行するコードのために提供する。Flow Design の標準では使わず、意味はタイトル、説明、ボタンで伝える。")}
      >
        <Row label="AlertDialogMedia" note={i18nText("互換のためだけに使う")}>
          <MediaExample />
        </Row>
      </Section>

      <Section title={i18nText("長い文字")}>
        <Row label="English">
          <ConfirmExample
            testId="alert-english"
            trigger="Delete workspace"
            title="Delete the Northwind Trading Co., Ltd. customer workspace permanently?"
            description="All 1,284 activities, 312 invoices and 96 attachments will be deleted. This action cannot be undone."
            cancel="Cancel"
            action="Delete workspace"
          />
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <ConfirmExample
              trigger="保存する"
              triggerVariant="secondary"
              title={i18nText("保存しますか？")}
              cancel="キャンセル"
              action="OK"
              actionVariant="default"
            />
          }
          badNote={i18nText("通常の保存に確認を求めると、手順が増え、確認を読まずに押す習慣がつく。")}
          good={<SaveWithoutConfirm />}
          goodNote={i18nText("通常の保存はすぐに実行し、結果を文字で知らせる。")}
        />
        <Compare
          bad={
            <ConfirmExample
              trigger="山田商事を削除"
              title={i18nText("確認")}
              description={i18nText("よろしいですか？")}
              cancel="いいえ"
              action="はい"
              actionVariant="default"
            />
          }
          badNote={i18nText("何が消えるのかがわからず、危険な操作が Primary のため通常の操作と区別できない。")}
          good={
            <ConfirmExample
              trigger="山田商事を削除"
              title={i18nText("山田商事を削除しますか？")}
              description={i18nText("取引の履歴 24 件と請求書 3 件も削除されます。この操作は取り消せません。")}
              cancel="キャンセル"
              action="削除する"
            />
          }
          goodNote={i18nText("消える対象と、取り消せないことを文章で示す。危険な操作は Destructive にする。")}
        />
      </Section>
    </article>
  )
}

// shadcn/ui との互換の例。標準では AlertDialogMedia を使わない。
function MediaExample() {
  const i18nText = useInteractionText()
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button variant="secondary" data-testid="alert-media-trigger" />}>{i18nText("互換の例を開く")}</AlertDialogTrigger>
      <AlertDialogContent data-testid="alert-media">
        <AlertDialogHeader>
          <AlertDialogMedia data-testid="alert-media-icon">
            <Trash aria-hidden="true" />
          </AlertDialogMedia>
          <AlertDialogTitle>{i18nText("山田商事を削除しますか？")}</AlertDialogTitle>
          <AlertDialogDescription>{i18nText("この操作は取り消せません。")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{i18nText("キャンセル")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => setOpen(false)}>
            {i18nText("削除する")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// 見た目と動きを比べるための例。実行すると閉じるだけで、処理はしない。
function ConfirmExample({
  trigger,
  triggerVariant = "destructive",
  title,
  description,
  cancel,
  action,
  actionVariant = "destructive",
  testId,
}: {
  trigger: string
  triggerVariant?: "destructive" | "secondary"
  title: string
  description?: string
  cancel: string
  action: string
  actionVariant?: "destructive" | "default"
  testId?: string
}) {
  const i18nText = useInteractionText()
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button variant={triggerVariant} data-testid={testId && `${testId}-trigger`} />}>
        {i18nText(trigger)}
      </AlertDialogTrigger>
      <AlertDialogContent data-testid={testId}>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18nText(title)}</AlertDialogTitle>
          {description && <AlertDialogDescription>{i18nText(description)}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{i18nText(cancel)}</AlertDialogCancel>
          <AlertDialogAction variant={actionVariant} onClick={() => setOpen(false)}>
            {i18nText(action)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
