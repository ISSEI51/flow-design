import { FormsAppLink } from "./forms-app-link"
import { useFormsDiscardLabels, useFormsText } from "./forms-copy"
import { useState } from "react"
import { CircleAlert, LoaderCircle } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldControl, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLabelRow } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useToast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"
import { FormActions, SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { useFormState, type FormFields, submitOnEnter } from "@/patterns/form-state"
import { DiscardChangesAlert } from "@/patterns/unsaved-changes"

import { checkInvitedEmail, inviteMember, saveSettingsForm } from "../../data/forms-workflows/server"
import { PageHeader } from "../../layout/page-header"
import { Compare, Section } from "../../layout/section"
import { usePreviewLocale } from "../../preview-locale"
import { Bullets } from "../app-structure/parts"
import { DemoFrame, Mock, Rules } from "../data-browsing/doc-parts"
import { CustomerForm, emptyCustomer } from "./customer-form"
import { ServerModes } from "./doc-parts"
import { AutosaveMemo, InstantSwitch } from "./forms-screens"
import { EMAIL_FORMAT_SHORT, REQUIRED_SHORT, emailFormatRule, shortText } from "./rule-shorts"

type MemberValues = { name: string; email: string }
const MEMBER_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const memberFields = (tr: (text: string) => string): FormFields<MemberValues> => ({
  name: { label: tr("名前"), required: true },
  email: {
    label: tr("メールアドレス"),
    required: true,
    validate: (v) => (MEMBER_EMAIL.test(v) ? null : tr("メールアドレスの形式が正しくありません（例：yamada@example.com）")),
  },
})

// 少数の項目で終わる短い操作は Dialog。保存に成功したら確かめずに閉じる
function MemberDialog() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const discardLabels = useFormsDiscardLabels()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const form = useFormState<MemberValues>({ initialValues: { name: "", email: "" }, fields: memberFields(tr), locale })
  const close = () => {
    setOpen(false)
    form.reset({ name: "", email: "" })
  }
  // 規則のエラー（未入力、形式）は、配置を変えずに示す（Item 50。docs/web/components/forms.md の「エラー」）。Blur で出るため、次の欄や
  // 「追加する」を押した瞬間に出る。以前は入力欄の下に文が入り、項目が高くなって、押している操作が動いた。ラベルの行の終わりの短い文
  // （直し方）、入力欄の中のアイコン、全文は入力欄の説明（sr-only の FieldError）。規則のエラーかは値で決める
  const memberRule = (name: "name" | "email") => {
    const error = form.error(name)
    const value = form.values[name]
    const kind =
      error === null
        ? undefined
        : value.trim() === ""
          ? REQUIRED_SHORT
          : name === "email" && !MEMBER_EMAIL.test(value)
            ? EMAIL_FORMAT_SHORT[emailFormatRule(value) ?? "incomplete-domain"]
            : undefined
    return {
      rule: kind !== undefined,
      short: kind ? shortText(kind, locale) : null,
      error: error && (
        <FieldError className={kind ? "sr-only" : undefined} data-testid={`member-${name}-error`}>
          {tr(error)}
        </FieldError>
      ),
    }
  }
  const nameRule = memberRule("name")
  const emailRule = memberRule("email")
  const save = form.handleSubmit((v) => saveSettingsForm<MemberValues>("member", v), {
    onBlocked: (b) => b[0] && focusFormControl(`member-${b[0].name}`),
    onSuccess: (v) => {
      close()
      toast({ variant: "success", title: locale === "en" ? `Added ${v.name} as a team member` : `${v.name}さんを担当者に追加しました` })
    },
  })
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} data-testid="member-open">{tr("担当者を追加")}</Button>
      <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : !form.submitting && close())} unsavedChanges={form.isDirty} onDiscardRequest={() => setConfirm(true)}>
        <DialogContent data-testid="member-dialog">
          <DialogHeader>
            <DialogTitle>{tr("担当者を追加")}</DialogTitle>
            <DialogDescription>{tr("追加した担当者に、招待のメールを送ります。")}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <form id="member-form" noValidate onSubmit={(e) => void save(e)} onKeyDown={(e) => submitOnEnter(e, save)}>
              <FieldGroup>
                <Field invalid={!!form.error("name")}>
                  <FieldLabelRow status={nameRule.short} data-testid="member-name-label-row">
                    <FieldLabel>{tr("名前")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={nameRule.rule}>
                    <Input {...form.inputProps("name")} id="member-name" autoComplete="name" />
                  </FieldControl>
                  {nameRule.error}
                </Field>
                <Field invalid={!!form.error("email")}>
                  <FieldLabelRow status={emailRule.short} data-testid="member-email-label-row">
                    <FieldLabel>{tr("メールアドレス")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={emailRule.rule}>
                    <Input {...form.inputProps("email")} id="member-email" type="email" autoComplete="email" />
                  </FieldControl>
                  {emailRule.error}
                </Field>
              </FieldGroup>
            </form>
            {form.formError && (
              <p role="alert" className="mt-4 text-ui text-destructive">
                {tr(form.formError)}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <SaveBlockerNotice id="member-notice" holdWhilePressed blockers={form.blockers} reason={form.status === "unknown" ? "unknown" : form.submitting ? "submitting" : undefined} locale={locale} className="w-full sm:w-auto sm:flex-1" />
            <Button variant="secondary" disabled={form.submitting} onClick={() => (form.isDirty ? setConfirm(true) : close())}>{tr("キャンセル")}</Button>
            <Button type="submit" form="member-form" loading={form.submitting} disabled={!form.canSubmit} focusableWhenDisabled aria-describedby="member-notice" data-testid="member-submit">{tr("追加する")}</Button>
          </DialogFooter>
          <DiscardChangesAlert
            {...discardLabels}
            open={confirm}
            onOpenChange={setConfirm}
            data-testid="member-discard"
            onDiscard={() => {
              setConfirm(false)
              close()
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}

// asyncFailure: "allow" の例。招待の処理（inviteMember）の中で、サーバーが必ず同じ確認（招待済みか）を行い、
// 招待済みなら保存を拒否する（invalid）。そのため、入力中の確認ができなくても、招待を止めない。
// 権限や前提の条件の確認には使わない（確認の API の障害の間に、確かめていない保存を通すことになる）。
type InviteValues = { email: string }
const INVITE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const inviteFields = (tr: (text: string) => string): FormFields<InviteValues> => ({
  email: {
    label: tr("メールアドレス"),
    required: true,
    // 既定の文（form-state の「{label}を入力してください」）は日本語の文型のため、英語の画面では使わない
    requiredMessage: tr("メールアドレスを入力してください"),
    validate: (v) => (INVITE_EMAIL.test(v.trim()) ? null : tr("メールアドレスの形式が正しくありません（例：yamada@example.com）")),
    normalize: (v) => v.trim().toLowerCase(),
    validateAsync: (v, _all, { signal }) => checkInvitedEmail(v, { signal }),
    asyncFailure: "allow",
    asyncTimeoutMs: 3000,
  },
})
function InviteExample() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const { toast } = useToast()
  const form = useFormState<InviteValues>({ initialValues: { email: "" }, fields: inviteFields(tr), locale })
  const save = form.handleSubmit((v) => inviteMember(v), {
    onBlocked: () => focusFormControl("invite-email"),
    onSuccess: (v) => {
      toast({ variant: "success", title: locale === "en" ? `Invitation sent to ${v.email}` : `${v.email} に招待を送りました` })
      form.reset({ email: "" })
    },
  })
  const status = form.asyncStatus("email")
  // 確認の結果（招待済み、確かめられなかった）は、ラベルの行の末尾に短い文で示し、配置を変えない（Item 43、Item 50）。入力欄の下に
  // 文を出し入れすると、下の「招待する」が動き、押している間に動くと押した操作が失われる。全文は読み上げの領域と入力欄の説明で伝える。
  // 以前はラベル（「招待する担当者のメールアドレス」）が長く、短い文を入力欄の中に置き、末尾の余白を文の幅に 24px を足した値（日本語で
  // 最大 200px、英語で最大 211px）に広げていた。フォーカスのある入力欄の余白が変わると WebKit がその入力欄へスクロールし（独立レビュー
  // F1）、入力できる幅も狭くなった。ラベルを「メールアドレス」にし（招待のフォームの中で意味が通る）、短い文がラベルの行に収まるように
  // して（393px で、日本語は 284px、英語は 291px を使う。行の幅は 361px）、ほかの非同期の検証の項目と同じ配置にする。
  const emailError = form.error("email")
  const emailAsync = form.asyncMessage("email")
  // 入力の規則のエラー（未入力、形式）も、同じ場所に短い文で示す。Blur で出るため、「招待する」を押した瞬間（mousedown）に出る
  // （「招待する」は押せない間も押せる状態のままにする。下の Button を参照）。入力欄の下に出すと、押している「招待する」が動き、
  // 離した位置がボタンの外になって押した操作が失われる（Item 43）。短い文は直し方を書く。形式のエラーは、誤りの種類ごとの直し方にする
  // （Preview のほかのメールアドレスの項目と同じ。rule-shorts.ts）。以前は正しい形式の例（「例：you@example.com」）を示し、全文の例
  // （yamada@example.com）と違っていた（PR #112 の独立レビュー N4）。
  // 規則のエラーかは、値で決める（サーバーのエラーは、形式の正しい値に返るため、入力欄の下に示す）
  const emailValue = form.values.email.trim()
  const emailRule = emailError === null ? null : emailValue === "" ? ("required" as const) : !INVITE_EMAIL.test(emailValue) ? ("format" as const) : null
  const result =
    status === "invalid" && emailError !== null && emailError === emailAsync
      ? { kind: "duplicate" as const, short: tr("招待済み"), full: tr(emailError) }
      : status === "unverified"
        ? { kind: "unverified" as const, short: tr("招待するときに確認"), full: tr(emailAsync ?? "") }
        : emailRule
          ? { kind: "rule" as const, short: shortText(emailRule === "required" ? REQUIRED_SHORT : EMAIL_FORMAT_SHORT[emailFormatRule(emailValue) ?? "incomplete-domain"], locale), full: tr(emailError!) }
          : null
  // 入力欄の下に示すのは、サーバーのエラー（招待の時に返る）だけ
  const fieldError = result?.kind === "duplicate" || result?.kind === "rule" ? null : emailError
  return (
    <form noValidate onSubmit={(e) => void save(e)} onKeyDown={(e) => submitOnEnter(e, save)} className="flex max-w-[40rem] flex-col gap-4" data-testid="invite-form">
      <Field invalid={!!emailError}>
        {/* 確認中は入力欄の中の末尾の Loading、結果と規則のエラーはラベルの行の末尾の短い文と、入力欄の中のエラーのアイコン（#66、Item 43、Item 50） */}
        <div className="flex min-w-0 items-center justify-between gap-3">
          <FieldLabel className="shrink-0">{tr("メールアドレス")}</FieldLabel>
          {result && (
            <span aria-hidden="true" data-testid="invite-email-result" data-result={result.kind} className={cn("min-w-0 truncate text-ui leading-snug", result.kind === "unverified" ? "text-muted-foreground" : "text-destructive")}>
              {result.short}
            </span>
          )}
        </div>
        <div className="relative">
          {/* フォーカスがある間は、末尾の余白を固定する（WebKit は、フォーカスのある入力欄の余白が変わると、その入力欄へスクロールする。forms.md） */}
          <Input {...form.inputProps("email")} id="invite-email" type="email" autoComplete="off" className={cn(status === "validating" || (result && result.kind !== "unverified") ? "pe-11" : undefined, "focus:pe-11")} />
          {status === "validating" && (
            <LoaderCircle aria-hidden="true" data-testid="invite-email-checking" className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground motion-safe:animate-spin" />
          )}
          {result && result.kind !== "unverified" && (
            <CircleAlert aria-hidden="true" data-testid="invite-email-result-icon" className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-destructive" />
          )}
        </div>
        {fieldError && <FieldError data-testid="invite-email-error">{tr(fieldError)}</FieldError>}
        {/* 規則のエラーの全文は、場所を取らない入力欄の説明にする（Record Create の会社名と同じ） */}
        {result?.kind === "rule" && (
          <FieldError className="sr-only" data-testid="invite-email-rule-error">
            {result.full}
          </FieldError>
        )}
        {/* 支援技術には、場所を取らない読み上げの領域で伝える（常に置き、文だけを変える）。入力欄の説明にもなる */}
        <FieldDescription role="status" className="sr-only" data-testid="invite-email-check-status">
          {status === "validating" ? tr("招待済みかを確かめています") : result?.kind === "rule" ? "" : result?.full}
        </FieldDescription>
      </Field>
      {form.formError && (
        <p role="alert" className="text-ui text-destructive">
          {tr(form.formError)}
        </p>
      )}
      <FormActions
        notice={
          <SaveBlockerNotice
            id="invite-notice"
            blockers={form.blockers}
            goal={tr("招待できます")}
            locale={locale}
            reason={form.status === "unknown" ? "unknown" : form.submitting ? "submitting" : form.composing ? "composing" : undefined}
          />
        }
      >
        {/* 招待できない間も、押せる状態のまま aria-disabled で伝え、押したときに理由を示す（docs/web/components/button.md）。
            Base UI の disabled（focusableWhenDisabled）は pointerdown を止めるため、押しても入力欄の Blur が起きず、形式のエラーが
            出ない。押すと、mousedown の Blur で規則のエラーをラベルの行の末尾の短い文と入力欄の中のアイコンで示し（配置は変えない）、
            送信の処理が入力欄へフォーカスを移す。何も送らない（handleSubmit が同じ条件を確かめる） */}
        <Button
          type="submit"
          loading={form.submitting}
          aria-disabled={!form.canSubmit || undefined}
          className="aria-disabled:not-data-loading:cursor-not-allowed aria-disabled:not-data-loading:opacity-50"
          aria-describedby="invite-notice"
          data-testid="invite-submit"
        >
          {tr("招待する")}
        </Button>
      </FormActions>
    </form>
  )
}

function CustomerExample() {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const { toast } = useToast()
  const [key, setKey] = useState(0)
  return (
    <CustomerForm
      key={key}
      mode="create"
      initial={emptyCustomer}
      idPrefix="ce"
      testId="ce-form"
      onSaved={(s) => {
        toast({ variant: "success", title: locale === "en" ? `Created ${s.name}` : `${s.name}を登録しました`, description: tr("製品では、作成した顧客の詳細へ移動します") })
        setKey((k) => k + 1)
      }}
      onCancel={() => setKey((k) => k + 1)}
    />
  )
}

export function CreateEditPage() {
  const tr = useFormsText()
  return (
    <article>
      <PageHeader
        eyebrow="Patterns / Forms & Workflows"
        name="Create & Edit"
        lead={tr("登録と編集を、同じ構造のフォームで行う。必須の項目がそろい、すべての検証が成功するまで、保存ボタンは押せない。押せない理由はボタンの近くに示し、入力を終えた場所でエラーを伝える。")}
      />

      <Section title={tr("操作できる例")} lead={tr("顧客の登録。顧客コードは入力が止まってから重複を確かめる（C-0001〜C-0005 は登録済み）。郵便番号（例：1000001）から住所を補完する。")}>
        <div className="flex flex-col gap-6">
          <ServerModes keys={["saveMode"]} name="ce" />
          <DemoFrame testId="ce-demo">
            <CustomerExample />
          </DemoFrame>
          <FormsAppLink href="#/forms-app?page=customers">{tr("検証画面で、登録の後の移動と一覧からの編集を試す")}</FormsAppLink>
        </div>
      </Section>

      <Section title={tr("保存ボタンの有効と無効")} lead={tr("利用者が決めた方針。保存ボタンを押させてから初めてエラーを示す方式は、標準にしない。")}>
        <Rules
          rows={[
            [tr("未操作"), tr("エラーを表示しない。保存ボタンは押せず、近くに「あと N 項目を入力すると保存できます」と示す")],
            [tr("入力中"), tr("入力の途中の値（「yamada@」など）をエラーにしない。正しい値になった時点で、保存できるようになる")],
            [tr("入力を終えた（Blur）"), tr("その項目を検証し、問題があればエラーを表示する")],
            [tr("エラーの表示中"), tr("入力のたびに再検証し、直ったらすぐにエラーを消す")],
            [tr("IME の変換中"), tr("検証しない。確定した値を検証する。変換中は保存できない")],
            [tr("非同期の検証中"), tr("保存ボタンは押せない。古い値の応答は、現在の値の結果として使わない")],
            [tr("すべて成功"), tr("保存ボタンが押せる。最後の項目からフォーカスを外さなくてよい")],
            [tr("保存"), tr("送信の処理でも条件を確かめる（Enter、requestSubmit、プログラムからの送信）。サーバー側でも検証する")],
          ]}
        />
      </Section>

      <Section
        title={tr("入力中の確認ができなかった場合（asyncFailure）")}
        lead={tr("既定は block（確かめ直すまで保存できない）。allow は、保存の処理の中でサーバーが必ず同じ確認を行い、確認に失敗した保存を拒否する場合だけ選ぶ。")}
      >
        <div className="flex flex-col gap-6">
          <Rules
            rows={[
              [tr("block（既定）"), tr("権限、前提の条件、重複など、保存してよいかを決める確認。確かめられなかったら保存できず、「もう一度確かめる」で確かめ直す（顧客コードの例）")],
              ["allow", tr("サーバーが保存の時に同じ確認を必ず行う場合だけ。確かめられなくても保存でき、「保存するときに確かめます」と示す。保存の時に重複なら、項目のエラーとして返す")],
              [tr("使わない場面"), tr("権限と前提の条件の確認。確認の API の障害の間に、確かめていない保存を通すことになる")],
            ]}
          />
          <ServerModes keys={["checkMode"]} name="invite" />
          <p className="text-ui text-muted-foreground">{tr("招待済みのメールアドレス：yamada@example.com、sato@example.com。「通信の失敗」を選んで招待済みのアドレスを入力すると、招待の時にサーバーが拒否する。")}</p>
          <DemoFrame testId="invite-demo">
            <InviteExample />
          </DemoFrame>
        </div>
      </Section>

      <Section title={tr("表示の方法")}>
        <div className="flex flex-col gap-6">
          <Rules
            rows={[
              ["Dialog", tr("少数の項目で終わる短い操作（担当者の追加）")],
              ["Sheet", tr("一覧や詳細からの簡単な登録と編集（連絡先の変更）。閲覧の Sheet と編集の Sheet を分ける（Data Browsing）")],
              [tr("別のページ"), tr("項目が多い、複雑な判断を伴う操作（顧客の登録）")],
              ["Inline", tr("頻繁に変える単一の項目（社内のメモ）")],
            ]}
          />
          <div className="flex flex-wrap items-center gap-4">
            <MemberDialog />
            <FormsAppLink href="#/forms-app?page=customer&id=cu-1">{tr("Sheet と Inline の編集を検証画面で試す")}</FormsAppLink>
          </div>
        </div>
      </Section>

      <Section title={tr("保存の方式")} lead={tr("通常の業務のフォームは明示的な保存。独立した Switch は即時保存。継続的な入力は自動保存。")}>
        <div className="flex max-w-[40rem] flex-col gap-8">
          <div className="flex flex-col" data-testid="ce-instant">
            <InstantSwitch kind="ce-notify" label={tr("契約の更新が近づいたら通知する")} description={tr("切り替えた時点で保存します")} initial />
          </div>
          <AutosaveMemo />
        </div>
      </Section>

      <Section title={tr("保存中、失敗、成功の後")}>
        <Bullets
          items={[
            tr("保存中は、保存ボタンを Button の loading にする（大きさを保ち、二重の実行を防ぐ）。送信した時点の値を確定し、保存中に入力した値は保存した値として扱わない。短い保存で、ページ全体を読み込み中の表示にしない。"),
            tr("失敗したら、入力を残す。項目のエラーは項目に、フォーム全体のエラー（通信の失敗）はボタンの近くに示し、原因と次に行うことを伝える。"),
            tr("保存されたかわからない（タイムアウトなど）場合は、無条件に再実行させない。登録されているかを確かめてから、もう一度保存できるようにする。"),
            tr("サーバーだけが判断できるエラー（重複、同時の編集、権限の変更）は、保存の後に該当する項目に示す。"),
            tr("成功の後の移動は、次の作業で決める。新規の登録は作成した詳細、一覧からの編集は元の一覧（状態を復元する）、設定は同じ画面。連続して登録する場合だけ「登録して次へ」を置く。"),
            tr("完了は Toast かインラインの表示で知らせる。保存のたびに完了の Dialog を出さない。"),
          ]}
        />
      </Section>

      <Section title={tr("比較")}>
        <Compare
          bad={
            <Mock label={tr("保存ボタンを押すと、フォームの上にエラーの一覧が出る例")}>
              <div className="rounded-md border border-destructive p-2 text-caption text-destructive">{tr("入力内容を確認してください（3 件）")}</div>
              <div className="h-8 rounded-md border border-border" />
              <div className="h-8 rounded-md border border-border" />
              <div className="self-end rounded-md bg-primary px-3 py-1 text-caption text-primary-foreground">{tr("保存")}</div>
            </Mock>
          }
          badNote={tr("押してから初めて問題がわかり、長いフォームでは上のエラーまで戻って直す必要がある。")}
          good={
            <Mock label={tr("保存ボタンが押せない状態で、ボタンの近くに理由が示されている例")}>
              <div className="h-8 rounded-md border border-border" />
              <div className="h-8 rounded-md border border-border" />
              <div className="flex items-center justify-between gap-2">
                <span className="text-caption text-muted-foreground">{tr("あと 2 項目を入力すると保存できます")}</span>
                <span className="rounded-md bg-primary px-3 py-1 text-caption text-primary-foreground opacity-50">{tr("保存する")}</span>
              </div>
            </Mock>
          }
          goodNote={tr("入力を終えた場所でエラーを伝え、押せない理由をボタンの近くに示す。正しく入力すれば、そのまま押せる。")}
        />
      </Section>
    </article>
  )
}
