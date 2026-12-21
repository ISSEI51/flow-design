import { FormsAppLink } from "./forms-app-link"
import { useFormsDiscardLabels, useFormsText } from "./forms-copy"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Drawer, DrawerBody, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { Field, FieldControl, FieldError, FieldLabel, FieldLabelRow } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { FormActions } from "@/patterns/form-layout"
import { useFormState, type FormFields, submitOnEnter } from "@/patterns/form-state"
import { DiscardChangesAlert, UnsavedChangesProvider, useNavigationGuard, useUnsavedChanges } from "@/patterns/unsaved-changes"

import { saveSettingsForm } from "../../data/forms-workflows/server"
import { PageHeader } from "../../layout/page-header"
import { Compare, Section } from "../../layout/section"
import { usePreviewLocale } from "../../preview-locale"
import { Bullets } from "../app-structure/parts"
import { DemoFrame, Mock, Rules } from "../data-browsing/doc-parts"
import { ServerModes } from "./doc-parts"
import { REQUIRED_SHORT, shortText } from "./rule-shorts"

type One = { value: string }

// 保存の単位が 1 つの小さなフォーム。保存の単位ごとに useUnsavedChanges で登録する
function SmallForm({ kind, title, initial, testId }: { kind: string; title: string; initial: string; testId: string }) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const fields: FormFields<One> = { value: { label: title, required: true } }
  // locale を渡し、必須の項目が空の文を form-state の既定の文にする（英語は "Enter the {label}."）
  const form = useFormState<One>({ initialValues: { value: initial }, fields, locale })
  // 未入力のエラーは、配置を変えずに示す（Item 50。docs/web/components/forms.md の「エラー」）。Blur で出るため、保存のボタンを押した
  // 瞬間に出る。ラベルの行の終わりの短い文、入力欄の中のアイコン、全文は入力欄の説明（sr-only の FieldError）
  const error = form.error("value")
  const rule = error !== null && form.values.value.trim() === ""
  const save = form.handleSubmit((v) => saveSettingsForm<One>(kind, v))
  useUnsavedChanges({ dirty: form.isDirty, saving: form.submitting, label: title, revision: form.revision, canSave: form.canSubmit, onSave: () => save(), onDiscard: form.discard })
  return (
    <form noValidate onSubmit={(e) => void save(e)} onKeyDown={(e) => submitOnEnter(e, save)} className="flex flex-col gap-4" data-testid={testId} data-dirty={form.isDirty || undefined}>
      <Field invalid={!!error}>
        <FieldLabelRow status={rule ? shortText(REQUIRED_SHORT, locale) : null} data-testid={`${testId}-label-row`}>
          <FieldLabel>{title}</FieldLabel>
        </FieldLabelRow>
        <FieldControl invalid={rule}>
          <Input {...form.inputProps("value")} id={`${testId}-input`} />
        </FieldControl>
        {error && (
          <FieldError className={rule ? "sr-only" : undefined} data-testid={`${testId}-error`}>
            {tr(error)}
          </FieldError>
        )}
      </Field>
      {form.formError && (
        <p role="alert" className="text-ui text-destructive">
          {tr(form.formError)}
        </p>
      )}
      <FormActions notice={form.isDirty ? <p className="text-ui text-muted-foreground">{tr("保存していない変更があります")}</p> : null}>
        <Button type="submit" size="sm" loading={form.submitting} disabled={!form.canSubmit || !form.isDirty} data-testid={`${testId}-save`}>
          {locale === "en" ? `Save ${title}` : `${title}を保存`}</Button>
      </FormActions>
    </form>
  )
}

const pages = [
  ["profile", "プロフィール"],
  ["list", "一覧"],
  ["help", "ヘルプ"],
] as const
type PageId = (typeof pages)[number][0]

function MiniApp() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const guard = useNavigationGuard()
  const [page, setPage] = useState<PageId>("profile")
  const [log, setLog] = useState<string[]>([])
  const go = (to: PageId) => {
    const label = tr(pages.find((p) => p[0] === to)![1])
    guard.confirmNavigation(
      () => {
        setPage(to)
        setLog((l) => [locale === "en" ? `Opened ${label}` : `「${label}」へ移動しました`, ...l].slice(0, 3))
      },
      { onCancel: () => setLog((l) => [locale === "en" ? `Canceled navigation to ${label}` : `「${label}」への移動を取りやめました`, ...l].slice(0, 3)) }
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="uc-app" data-page={page}>
      <nav aria-label={tr("例のページ")} className="flex flex-wrap gap-2">
        {pages.map(([id, label]) => (
          <Button key={id} size="sm" variant={page === id ? "secondary" : "ghost"} aria-current={page === id ? "page" : undefined} onClick={() => page !== id && go(id)}>
            {tr(label)}
          </Button>
        ))}
      </nav>
      {page === "profile" ? (
        <div className="flex flex-col gap-8">
          <SmallForm kind="uc-name" title={tr("表示名")} initial={tr("佐藤 花子")} testId="uc-name" />
          <SmallForm kind="uc-team" title={tr("所属")} initial={tr("東日本営業部")} testId="uc-team" />
          <Tabs defaultValue="a">
            <TabsList>
              <TabsTrigger value="a">{tr("自己紹介")}</TabsTrigger>
              <TabsTrigger value="b">{tr("補足")}</TabsTrigger>
            </TabsList>
            <TabsContent value="a" className="pt-4">
              <p className="text-ui text-muted-foreground">{tr("フォームの中の Tabs、Accordion の切り替えは、入力が残るため確かめない。")}</p>
            </TabsContent>
            <TabsContent value="b" className="pt-4">
              <Textarea rows={2} aria-label={tr("補足")} defaultValue="" />
            </TabsContent>
          </Tabs>
        </div>
      ) : (
        <p className="text-ui text-muted-foreground">{locale === "en" ? `${tr(pages.find((p) => p[0] === page)![1])} page (no content in this example)` : `「${pages.find((p) => p[0] === page)![1]}」のページ（例のため内容はない）`}</p>
      )}
      <ul className="flex flex-col gap-1 text-ui text-muted-foreground" aria-label={tr("移動の記録")} data-testid="uc-log">
        {log.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  )
}

function DrawerExample() {
  const tr = useFormsText()
  const discardLabels = useFormsDiscardLabels()
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [note, setNote] = useState("")
  const dirty = note.trim() !== ""
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} data-testid="uc-drawer-open">{tr("メモを追加")}</Button>
      <Drawer open={open} onOpenChange={setOpen} unsavedChanges={dirty} onDiscardRequest={() => setConfirm(true)}>
        <DrawerContent data-testid="uc-drawer">
          <DrawerHeader>
            <DrawerTitle>{tr("メモを追加")}</DrawerTitle>
            <DrawerDescription>{tr("入力中に下へスワイプ、Escape、閉じるボタンで閉じると、破棄を確かめる")}</DrawerDescription>
          </DrawerHeader>
          <DrawerBody>
            <Field>
              <FieldLabel>{tr("メモ")}</FieldLabel>
              <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} data-testid="uc-drawer-note" />
            </Field>
          </DrawerBody>
          <DrawerFooter>
            <Button
              disabled={!dirty}
              onClick={() => {
                setNote("")
                setOpen(false)
              }}
            >{tr("メモを追加")}</Button>
          </DrawerFooter>
          <DiscardChangesAlert
            {...discardLabels}
            open={confirm}
            onOpenChange={setConfirm}
            data-testid="uc-drawer-discard"
            onDiscard={() => {
              setConfirm(false)
              setNote("")
              setOpen(false)
            }}
          />
        </DrawerContent>
      </Drawer>
    </>
  )
}

export function UnsavedChangesPage() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / Forms & Workflows"
        name="Unsaved Changes"
        lead={tr("入力した内容が失われる場合だけ、破棄を確かめる。未保存かどうかは、最後に保存した値と現在の値で判断する。触れただけ、元の値に戻した場合は確かめない。")}
      />

      <Section title={tr("操作できる例")} lead={tr("2 つの独立したフォーム（表示名、所属）と、例のページの移動。どちらかを変えてから別のページへ移ると、確認が出る。保存できる場合は「保存して移動」も選べる。")}>
        <div className="flex flex-col gap-6">
          <ServerModes keys={["saveMode"]} name="uc" />
          <DemoFrame testId="uc-demo">
            <UnsavedChangesProvider labels={locale === "en" ? {
              title: "Discard changes?",
              description: (names) => names.length ? `Changes to ${names.map((n) => `“${n}”`).join(", ")} have not been saved.` : "Your entries will not be saved.",
              unknownDescription: (names) => `Could not confirm whether ${names.length ? `changes to ${names.map((n) => `“${n}”`).join(", ")}` : "your changes"} were saved. Check before leaving.`,
              keepEditing: "Keep editing",
              discard: "Discard changes",
              saveAndLeave: "Save and leave",
              waitingTitle: "Saving",
              waitingDescription: "You will leave when saving finishes.",
              stopLeaving: "Stop leaving",
            } : undefined}>
              <MiniApp />
            </UnsavedChangesProvider>
          </DemoFrame>
          <div className="flex flex-wrap items-center gap-4">
            <DrawerExample />
            <FormsAppLink href="#/forms-app?page=settings">{tr("Sidebar、ブラウザの戻る・進む、再読み込みを検証画面で試す")}</FormsAppLink>
          </div>
        </div>
      </Section>

      <Section title={tr("判定")}>
        <Rules
          rows={[
            [tr("比べる値"), tr("最後に保存した値と現在の値。入力欄に触れただけでは未保存にしない。元の値に戻したら解除する")],
            [tr("比べ方"), tr("保存するデータとしての値で比べる（前後の空白、順序のない配列は normalize でそろえる）。オブジェクトの参照や配列の並びだけで判断しない")],
            [tr("保存の後"), tr("保存に成功したら、基準値を保存した値に更新する。保存中に入力した値は、保存した値として扱わない")],
            [tr("複数のフォーム"), tr("保存の単位ごとに判断する。1 つを保存しても、ほかのフォームの未保存の状態は残る。ページを離れるときは、すべてのフォームを対象にする")],
            [tr("表示"), tr("保存ボタンの状態を基本にする。検証のエラーで保存ボタンが押せないときは、「保存していない変更があります」と文字でも示す")],
          ]}
        />
      </Section>

      <Section title={tr("確認の動作")}>
        <Rules
          rows={[
            [tr("選択肢"), tr("「編集を続ける」（初期フォーカス、Escape）と「変更を破棄」。すべての対象が保存できる場合だけ「保存して移動」を加える")],
            [tr("保存して移動"), tr("保存がすべて成功した場合だけ移動する。失敗したら移動せず、画面と入力を残す")],
            [tr("保存中の移動"), tr("保存が終わるまで待つ。成功して未保存の変更がなければ移動し、失敗したら確認に切り替える。待っている間も「移動をやめる」で取り消せる")],
            [tr("続けての移動"), tr("確認中に別の移動を求めた場合は、最後の要求だけを残す")],
            [tr("確認の繰り返し"), tr("破棄、または保存して移動した後の移動では、もう一度確かめない")],
            ["Overlay", tr("Dialog、Sheet、Drawer を閉じる操作は、各部品の unsavedChanges と onDiscardRequest で確かめる（外側のクリックでは閉じない）。ページの移動の確認と二重にしない")],
            [tr("再読み込み・タブを閉じる"), tr("未保存の変更か保存中の処理がある間だけ beforeunload を登録する。ブラウザの標準の確認で、文言は指定できない。ブラウザによっては表示されない（ページを操作していない場合など）")],
          ]}
        />
      </Section>

      <Section title={tr("下書き")}>
        <Bullets
          items={[
            tr("長い入力や複雑なフォームでは、下書きを用意する。正式な保存と下書きを区別し、更新の日時、再開、破棄を示す。"),
            tr("パスワードや機密の情報を、下書きに安易に保存しない。アカウント、ワークスペース、レコードの境界を越えて下書きを共有しない。"),
            tr("下書きの保存先と保存の方法（サーバー、ブラウザ）は製品の責務である。"),
          ]}
        />
      </Section>

      <Section title={tr("比較")}>
        <Compare
          bad={
            <Mock label={tr("何も変えていないのに、移動のたびに確認を出す例")}>
              <div className="rounded-md border border-border p-3 text-caption">{tr("このページを離れますか？")}</div>
            </Mock>
          }
          badNote={tr("確認が習慣になり、本当に失われる場面でも読まずに進むようになる。")}
          good={
            <Mock label={tr("変更がある場合だけ、どの変更が失われるかを示して確かめる例")}>
              <div className="flex flex-col gap-2 rounded-md border border-border p-3 text-caption">
                <span className="font-medium">{tr("変更を破棄しますか？")}</span>
                <span className="text-muted-foreground">{tr("「表示名」の変更は保存されていません。")}</span>
              </div>
            </Mock>
          }
          goodNote={tr("失われる内容がある場合だけ確かめ、対象を示す。")}
        />
      </Section>
    </article>
  )
}
