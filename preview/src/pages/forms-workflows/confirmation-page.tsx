import { FormsAppLink } from "./forms-app-link"
import { useFormsConfirmationLabels, useFormsText } from "./forms-copy"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useToast } from "@/components/ui/toast"
import { ConfirmActionDialog, useUndoableAction } from "@/patterns/confirm-action"
import { FormSaveError } from "@/patterns/form-state"

import { formsServer, wait } from "../../data/forms-workflows/server"
import { PageHeader } from "../../layout/page-header"
import { Compare, Row, Section } from "../../layout/section"
import { usePreviewLocale } from "../../preview-locale"
import { Bullets } from "../app-structure/parts"
import { Mock, Rules } from "../data-browsing/doc-parts"
import { ServerModes } from "./doc-parts"

// 模擬の実行。失敗（実行されていない）と結果が不明（実行されたかわからない）を区別して投げる
const run = async (locale: "ja" | "en") => {
  await wait(formsServer.latency.action)
  if (formsServer.actionMode === "fail") throw new FormSaveError(locale === "en" ? "The server rejected the action." : "サーバーが受け付けませんでした", "failed")
  if (formsServer.actionMode === "unknown") throw new FormSaveError(locale === "en" ? "No response arrived. The action may have completed. Check the latest state before trying again." : "応答がないまま時間が過ぎました。実行されたかを確かめられていません。最新の状態を確認してください。", "unknown")
}

// 確かめずに実行する（影響が小さく、すぐに直せる）
function RenameExample() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const { toast } = useToast()
  const [name, setName] = useState(tr("4 月の訪問の予定"))
  const [saved, setSaved] = useState(name)
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          await run(locale)
          setSaved(name)
          toast({ variant: "success", title: tr("名前を変えました") })
        } catch {
          toast({ variant: "destructive", title: tr("名前を変えられませんでした"), description: tr("時間をおいて、もう一度保存してください") })
        }
      }}
    >
      <Field className="w-64">
        <FieldLabel>{tr("一覧の名前")}</FieldLabel>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Button type="submit" variant="secondary" disabled={name === saved || !name.trim()}>{tr("名前を変える")}</Button>
    </form>
  )
}

const tasks = ["見積もりの送付", "契約書の確認", "請求先の登録"]

// 安全に取り消せる：確かめずに実行し、期限まで「元に戻す」を示す
function UndoExample() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const undo = useUndoableAction({ windowMs: 8000 })
  const [items, setItems] = useState(() => tasks.map(tr))
  const [archived, setArchived] = useState<string[]>([])
  // 実行中の項目は、もう一度押せない（同じ項目を二重にアーカイブしない）
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  return (
    <div className="flex w-full max-w-md flex-col gap-3" data-testid="undo-example">
      <ul className="flex flex-col divide-y divide-border">
        {items.map((t) => (
          <li key={t} className="flex items-center justify-between gap-4 py-2 text-ui">
            {t}
            <Button
              size="sm"
              variant="ghost"
              loading={pending.has(t)}
              onClick={() =>
                void undo.run({
                  perform: async () => {
                    setPending((p) => new Set([...p, t]))
                    try {
                      await run(locale)
                    } finally {
                      setPending((p) => new Set([...p].filter((x) => x !== t)))
                    }
                    setItems((l) => l.filter((x) => x !== t))
                    setArchived((a) => [...a, t])
                    return t
                  },
                  undo: async (task) => {
                    await wait(formsServer.latency.action)
                    if (formsServer.undoMode === "fail") throw new FormSaveError(tr("サーバーが受け付けませんでした。アーカイブ済みの一覧から戻してください"), "failed")
                    if (formsServer.undoMode === "unknown") throw new FormSaveError(tr("元に戻せたかを確かめられていません。アーカイブ済みの一覧で確認してください"), "unknown")
                    // アーカイブ済みの一覧からすでに戻した場合は、二重に戻さない
                    setArchived((a) => a.filter((x) => x !== task))
                    setItems((l) => (l.includes(task) ? l : [...l, task]))
                  },
                  title: locale === "en" ? `Archived ${t}` : `「${t}」をアーカイブしました`,
                  undoneTitle: locale === "en" ? `Restored ${t}` : `「${t}」を元に戻しました`,
                  expiredDescription: tr("アーカイブ済みの一覧から戻せます"),
                  ...(locale === "en" ? {
                    undoLabel: "Undo",
                    retryUndoLabel: "Try undo again",
                    failedTitle: "Could not complete the action",
                    unknownTitle: "Could not confirm whether the action completed",
                    undoFailedTitle: "Could not undo",
                    undoUnknownTitle: "Could not confirm whether undo completed",
                    expiredTitle: "Undo period ended",
                    staleTitle: "The workspace changed, so this action cannot be undone here",
                  } : {}),
                })
              }
            >{tr("アーカイブ")}</Button>
          </li>
        ))}
      </ul>
      {archived.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-caption text-muted-foreground">{tr("アーカイブ済み（Toast が消えた後も、ここから戻せる）")}</p>
          <ul className="flex flex-col">
            {archived.map((t) => (
              <li key={t} className="flex items-center justify-between gap-4 text-ui">
                {t}
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => {
                    setArchived((a) => a.filter((x) => x !== t))
                    setItems((l) => (l.includes(t) ? l : [...l, t]))
                  }}
                >{tr("元に戻す")}</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

const invoices = ["INV-2611 株式会社山田商事", "INV-2612 有限会社佐藤工業", "INV-2613 高橋システム株式会社"]

function SendInvoices() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const dialogLabels = useFormsConfirmationLabels()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)} data-testid="confirm-send-open">{tr("請求書を送信")}</Button>
      <ConfirmActionDialog
        {...dialogLabels}
        open={open}
        onOpenChange={setOpen}
        title={tr("3件の請求書を送信しますか？")}
        description={tr("各社の請求先のメールアドレスに送ります。送信した請求書は取り消せません（訂正は、訂正の請求書で行います）。")}
        confirmLabel={tr("3件を送信")}
        retryLabel={tr("もう一度送信")}
        data-testid="confirm-send"
        onConfirm={async () => {
          try {
            await run(locale)
          } catch (e) {
            // 送信されていないことが確かな場合だけ、もう一度送信できる。結果が不明なら、再送信させない（二重の送信を防ぐ）
            if (e instanceof FormSaveError && e.outcome === "failed") return { error: tr("送信できませんでした。まだ送信していないため、もう一度送信できます。") }
            return { unknown: tr("送信されたかを確かめられていません。請求書の一覧で送信の状態を確認してください。") }
          }
          toast({ variant: "success", title: tr("3件の請求書を送信しました") })
        }}
      >
        <ul className="flex flex-col gap-1 text-ui">
          {invoices.map((i) => (
            <li key={i}>{tr(i)}</li>
          ))}
        </ul>
      </ConfirmActionDialog>
    </>
  )
}

function DeleteContact() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const dialogLabels = useFormsConfirmationLabels()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" className="text-destructive" onClick={() => setOpen(true)} data-testid="confirm-delete-open">{tr("担当者を削除")}</Button>
      <ConfirmActionDialog
        {...dialogLabels}
        open={open}
        onOpenChange={setOpen}
        variant="destructive"
        title={tr("担当者「山田 太郎」を削除しますか？")}
        description={tr("この担当者に紐づく 12件の商談は、担当者が未設定になります。削除した担当者は元に戻せません。")}
        confirmLabel={tr("担当者を削除")}
        data-testid="confirm-delete"
        onConfirm={async () => {
          // 失敗と結果が不明は、ConfirmActionDialog が例外の種類で区別する
          await run(locale)
          toast({ variant: "success", title: tr("担当者「山田 太郎」を削除しました") })
        }}
      />
    </>
  )
}

function DeleteWorkspace() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const dialogLabels = useFormsConfirmationLabels()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" className="text-destructive" onClick={() => setOpen(true)} data-testid="confirm-workspace-open">{tr("ワークスペースを削除")}</Button>
      <ConfirmActionDialog
        {...dialogLabels}
        open={open}
        onOpenChange={setOpen}
        variant="destructive"
        title={tr("ワークスペース「九州支店」を削除しますか？")}
        description={tr("顧客 128件、契約、請求、取り込みの履歴を含む、すべてのデータを削除します。削除したデータは元に戻せません。")}
        confirmationText={tr("九州支店")}
        confirmationLabel={tr("確認のため、ワークスペースの名前「九州支店」を入力してください")}
        confirmLabel={tr("ワークスペースを削除")}
        data-testid="confirm-workspace"
        onConfirm={async () => {
          // 失敗と結果が不明は、ConfirmActionDialog が例外の種類で区別する
          await run(locale)
          toast({ variant: "success", title: tr("ワークスペースの削除を受け付けました"), description: tr("この例では、データを削除していません") })
        }}
      />
    </>
  )
}

export function ConfirmationPage() {
  const tr = useFormsText()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / Forms & Workflows"
        name="Confirmation"
        lead={tr("確認の要否は、影響の範囲、危険の大きさ、取り消せるかで決める。安全に取り消せる操作は確かめずに実行し、取り消しを示す。確かめる場合は、対象、件数、内容、影響を具体的に書く。")}
      />

      <Section title={tr("操作できる例")}>
        <div className="mb-8">
          <ServerModes keys={["actionMode", "undoMode"]} name="cf" />
        </div>
        <Row label={tr("確かめない")} note={tr("影響が小さく、すぐに直せる")}>
          <RenameExample />
        </Row>
        <Row label={tr("取り消せる")} note={tr("確かめずに実行し、8 秒の間「元に戻す」を示す")}>
          <UndoExample />
        </Row>
        <Row label={tr("通常の確認")} note={tr("影響が大きい。Primary")}>
          <SendInvoices />
        </Row>
        <Row label={tr("破壊的な操作")} note={tr("取り消せない。Destructive")}>
          <DeleteContact />
        </Row>
        <Row label={tr("追加の確認")} note={tr("極めて重大。対象の名前の入力")}>
          <DeleteWorkspace />
        </Row>
        <div className="pt-6">
          <FormsAppLink href="#/forms-app?page=customers">{tr("一括の削除と、確認の表示中の対象の変更を検証画面で試す")}</FormsAppLink>
        </div>
      </Section>

      <Section title={tr("判断の基準")}>
        <Rules
          rows={[
            [tr("影響が小さい"), tr("確かめない。結果を Toast かインラインで知らせる")],
            [tr("安全に取り消せる"), tr("確かめずに実行し、Toast の「元に戻す」で取り消せるようにする（useUndoableAction）。期限を過ぎたら取り消しを受け付けない")],
            [tr("影響が大きい"), tr("確認の Dialog で、対象、件数、操作の内容、影響の範囲を示す（ConfirmActionDialog）")],
            [tr("取り消せない"), tr("Alert Dialog。実行のボタンは Destructive。取り消せないことを書く")],
            [tr("極めて重大"), tr("対象の名前の入力を求める。入力が一致するまで実行できない。本人確認や権限の確認の代わりにはしない（再認証、承認は製品の責務）")],
          ]}
        />
      </Section>

      <Section title={tr("確認の Dialog")}>
        <Bullets
          items={[
            tr("見出しに操作と対象（「3件の請求書を送信しますか？」）。説明に影響と取り消せるか。実行のボタンに操作と件数（「3件を送信」）。「確認」「本当によろしいですか？」だけで済ませない。同じ情報を見出しと説明で繰り返さない。"),
            tr("初期フォーカスはキャンセル。Escape はキャンセル。外側のクリックでは閉じない。開いた直後の Enter で実行されない。"),
            tr("実行中は閉じない（キャンセルを無効にする）。二重の実行を止める。失敗したら閉じずに原因を示し、もう一度実行できる。"),
            tr("確認した対象と、実際に処理する対象を一致させる。表示中に対象が変わったら、そのことを示して確かめ直させる。古い確認の内容で別の対象を実行しない。権限、範囲、整合性の最終の確認はバックエンドが行う。"),
            tr("危険な操作は、Dropdown Menu の末尾に分けるか、設定の画面では独立したセクションに置く。大きな赤い枠や過剰な警告を標準にしない。"),
            tr("実行の前の確認、処理中の表示、実行の後の結果を分ける。結果は Toast かインラインで知らせ、完了の Dialog を出さない。"),
          ]}
        />
      </Section>

      <Section title={tr("比較")}>
        <Compare
          bad={
            <Mock label={tr("「本当によろしいですか？」だけの確認")}>
              <div className="flex flex-col gap-2 rounded-md border border-border p-3 text-caption">
                <span className="font-medium">{tr("確認")}</span>
                <span className="text-muted-foreground">{tr("本当によろしいですか？")}</span>
                <span className="self-end rounded-md bg-primary px-3 py-1 text-primary-foreground">OK</span>
              </div>
            </Mock>
          }
          badNote={tr("何に、どれだけの影響があるかわからない。確かめずに押す習慣がつく。")}
          good={
            <Mock label={tr("対象、件数、影響を示した削除の確認")}>
              <div className="flex flex-col gap-2 rounded-md border border-border p-3 text-caption">
                <span className="font-medium">{tr("3件の顧客を削除しますか？")}</span>
                <span className="text-muted-foreground">{tr("契約と請求の履歴も表示できなくなります。元に戻せません。")}</span>
                <span className="self-end rounded-md bg-destructive px-3 py-1 text-destructive-foreground">{tr("3件を削除")}</span>
              </div>
            </Mock>
          }
          goodNote={tr("何をすると何が起きるかを書き、ボタンの名前を操作と件数にする。")}
        />
      </Section>

      <Section title={tr("Undo の規則")}>
        <Bullets
          items={[
            tr("実際に安全に取り消せる場合だけ使う。取り消しの処理（バックエンド）は製品の責務である。"),
            tr("1 回の実行ごとに別の通知と別の取り消しを持つ。続けて実行しても、別の操作を取り消さない。"),
            tr("取り消しの失敗は、失敗の通知で示す。Toast は消えるため、重要な復元の手段は画面にも残す（アーカイブ済みの一覧など）。"),
          ]}
        />
        <Field className="mt-6 max-w-md">
          <FieldDescription>{tr("例の Toast は 8 秒で閉じ、その後の「元に戻す」は受け付けない。ポインターを重ねて Toast が残っても、期限は延びない。")}</FieldDescription>
        </Field>
      </Section>
    </article>
  )
}
