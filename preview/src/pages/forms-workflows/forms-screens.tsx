import { useFormsConfirmationLabels, useFormsDiscardLabels, useFormsText } from "./forms-copy"
import { EMAIL_FORMAT_SHORT, PHONE_SHORT, REQUIRED_SHORT, emailFormatRule, shortText, type ShortText } from "./rule-shorts"
import { useEffect, useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldControl, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLabelRow } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/components/ui/toast"
import { ConfirmActionDialog } from "@/patterns/confirm-action"
import { FormActions, SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { FormSaveError, useFormState, type FormFields, type FormState, type FormValues, submitOnEnter } from "@/patterns/form-state"
import { PageLayout } from "@/patterns/page-layout"
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle } from "@/patterns/page-header"
import { useAutosave, useInstantSave } from "@/patterns/save-modes"
import { Section, SectionDescription, SectionHeader, SectionHeading, SectionStack, SectionTitle } from "@/patterns/section-layout"
import { DiscardChangesAlert, useUnsavedChanges } from "@/patterns/unsaved-changes"

import {
  customerName,
  deleteWorkspace,
  fetchSetting,
  formsServer,
  getCustomer,
  listCustomers,
  patchCustomer,
  planLabel,
  readSetting,
  restoreCustomer,
  saveSetting,
  saveSettingsForm,
  workspaceName,
  type Customer,
} from "../../data/forms-workflows/server"
import { usePreviewLocale } from "../../preview-locale"
import { ContractWizard } from "./contract-wizard"
import { CustomerForm, customerToValues, emptyCustomer, type CustomerSaved } from "./customer-form"
import { formsHref } from "./forms-router"
import { ImportWizard } from "./import-wizard"

// Forms & Workflows の検証画面の各ページ（製品側のコードの例）。正式な Pages の実装ではない。

export type Nav = {
  navigate: (href: string, options?: { replace?: boolean }) => void
  linkProps: (href: string) => { href: string; onClick: (e: React.MouseEvent) => void }
  /** 移動の確認を表示している（利用者の移動の要求を、保存の後の移動より優先する） */
  pending: () => boolean
}

const useRefresh = () => {
  const [, setN] = useState(0)
  return () => setN((n) => n + 1)
}

export function ArchivedScreen({ nav, ws }: { nav: Nav; ws: string }) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const refresh = useRefresh()
  const { toast } = useToast()
  const [restoring, setRestoring] = useState<ReadonlySet<string>>(new Set())
  const rows = listCustomers(true, ws)
  return (
    <PageLayout width="standard" data-testid="forms-archived">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{tr("アーカイブ済みの顧客")}</PageHeaderTitle>
          <PageHeaderDescription>{tr("アーカイブした顧客は、ここからいつでも戻せます。")}</PageHeaderDescription>
        </PageHeaderContent>
      </PageHeader>
      {rows.length === 0 ? (
        <p className="text-ui text-muted-foreground">{tr("アーカイブ済みの顧客はありません。")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-4 py-3">
              <span className="text-ui">
                {c.code} {customerName(c)}
              </span>
              <Button
                size="sm"
                variant="secondary"
                loading={restoring.has(c.id)}
                onClick={async () => {
                  if (restoring.has(c.id)) return
                  setRestoring((s) => new Set([...s, c.id]))
                  try {
                    await restoreCustomer(c.id, ws)
                    toast({ variant: "success", title: locale === "en" ? `Restored ${customerName(c)}` : `${customerName(c)}を元に戻しました` })
                  } catch (e) {
                    toast({ variant: "destructive", title: tr("元に戻せませんでした"), description: e instanceof Error ? tr(e.message) : undefined })
                  }
                  setRestoring((s) => new Set([...s].filter((x) => x !== c.id)))
                  refresh()
                }}
              >{tr("元に戻す")}</Button>
            </li>
          ))}
        </ul>
      )}
      <a {...nav.linkProps(formsHref("customers", { ws }))} className="inline-flex min-h-10 w-fit items-center text-ui underline underline-offset-4 outline-none focus-visible:focus-ring">{tr("顧客の一覧へ")}</a>
    </PageLayout>
  )
}

// ---------------------------------------------------------------- 登録と編集
export function CustomerNewScreen({ nav, ws }: { nav: Nav; ws: string }) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const { toast } = useToast()
  const onSaved = (s: CustomerSaved) => {
    if (s.continueNext) {
      toast({ variant: "success", title: locale === "en" ? `Added ${s.name}` : `${s.name}を登録しました`, description: tr("続けて次の顧客を入力できます") })
      return
    }
    toast({ variant: "success", title: locale === "en" ? `Added ${s.name}` : `${s.name}を登録しました` })
    // 利用者が別の画面への移動を求めている間（保存して移動など）は、その移動を優先する。保存中に変えた内容が残る場合は移動しない
    if (!nav.pending() && !s.changedWhileSaving) nav.navigate(formsHref("customer", { id: s.id, ws }), { replace: true })
  }
  return (
    <PageLayout width="focused" data-testid="forms-customer-new">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{tr("顧客を登録")}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <CustomerForm
        mode="create"
        initial={emptyCustomer}
        ws={ws}
        idPrefix="new"
        label={tr("顧客の登録")}
        allowContinue
        sticky
        testId="customer-new-form"
        onSaved={onSaved}
        onCancel={() => nav.navigate(formsHref("customers", { ws }))}
      />
    </PageLayout>
  )
}

export function CustomerEditScreen({ nav, id, from, ws }: { nav: Nav; id: string; from: string | null; ws: string }) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const { toast } = useToast()
  const [customer] = useState(() => getCustomer(id, ws))
  // 一覧から開いた編集は、一覧に戻って条件、位置、フォーカスを復元する（restore=1）
  const back = from === "detail" ? formsHref("customer", { id, ws }) : formsHref("customers", { ws, restore: "1" })
  if (!customer) return <MissingCustomer nav={nav} ws={ws} />
  return (
    <PageLayout width="focused" data-testid="forms-customer-edit">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{locale === "en" ? `Edit ${customerName(customer)}` : `${customerName(customer)}を編集`}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <CustomerForm
        mode="edit"
        initial={customerToValues(customer)}
        customerId={customer.id}
        ws={ws}
        idPrefix="edit"
        label={tr("顧客の編集")}
        sticky
        testId="customer-edit-form"
        onSaved={(s) => {
          toast({ variant: "success", title: locale === "en" ? `Saved ${s.name}` : `${s.name}を保存しました` })
          // 一覧から開いた編集は一覧に、詳細から開いた編集は詳細に戻る。
          // 保存中に変えた内容が残っている場合は移動しない（移動の確認で破棄させない。フォームに未保存であることを示す）
          if (!nav.pending() && !s.changedWhileSaving) nav.navigate(back, { replace: true })
        }}
        onCancel={() => nav.navigate(back)}
      />
    </PageLayout>
  )
}

function MissingCustomer({ nav, ws }: { nav: Nav; ws: string }) {
  const tr = useFormsText()
  return (
    <PageLayout width="standard">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{tr("顧客が見つかりません")}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <a {...nav.linkProps(formsHref("customers", { ws }))} className="text-ui underline underline-offset-4">{tr("顧客の一覧へ")}</a>
    </PageLayout>
  )
}

// ---------------------------------------------------------------- 詳細（Sheet の編集と Inline の編集）
type ContactValues = { email: string; phone: string }
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_FORMAT = /^[0-9-]{10,13}$/
const contactFields = (tr: (text: string) => string): FormFields<ContactValues> => ({
  email: {
    label: tr("メールアドレス"),
    required: true,
    normalize: (v) => v.trim().toLowerCase(),
    validate: (v) => (EMAIL_FORMAT.test(v.trim()) ? null : tr("メールアドレスの形式が正しくありません（例：yamada@example.com）")),
  },
  phone: { label: tr("電話番号"), validate: (v) => (PHONE_FORMAT.test(v) ? null : tr("電話番号は数字とハイフンで入力してください（例：03-1234-5678）")) },
})

// 規則のエラー（未入力、形式）は、配置を変えずに示す（Item 50。docs/web/components/forms.md の「エラー」）。Blur で出るため、次の欄や
// 保存のボタンを押した瞬間に出る。以前は入力欄の下に文が入り、項目が高くなって、押している操作が動いた。ラベルの行の終わりの短い文
// （直し方）、入力欄の中のアイコン、全文は入力欄の説明（sr-only の FieldError）。規則のエラーかは値で決め（kind）、規則に合う値の
// エラー（サーバーが保存の時に返したエラー）は、これまでどおり入力欄の下に示す
const requiredRule = (value: string): ShortText | undefined => (value.trim() === "" ? REQUIRED_SHORT : undefined)
const emailRule = (value: string): ShortText | undefined =>
  value.trim() === "" ? REQUIRED_SHORT : EMAIL_FORMAT.test(value) ? undefined : EMAIL_FORMAT_SHORT[emailFormatRule(value) ?? "incomplete-domain"]
const phoneRule = (value: string): ShortText | undefined => (value !== "" && !PHONE_FORMAT.test(value) ? PHONE_SHORT : undefined)
function ruleShown(error: string | null, kind: ShortText | undefined, locale: "ja" | "en", tr: (text: string) => string, testId: string) {
  const rule = error !== null && kind !== undefined
  return {
    rule,
    short: rule ? shortText(kind, locale) : null,
    error: error && (
      <FieldError className={rule ? "sr-only" : undefined} data-testid={testId}>
        {tr(error)}
      </FieldError>
    ),
  }
}

export function CustomerDetailScreen({ nav, id, ws }: { nav: Nav; id: string; ws: string }) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const refresh = useRefresh()
  const { toast } = useToast()
  const customer = getCustomer(id, ws)
  const [contactOpen, setContactOpen] = useState(false)
  if (!customer) return <MissingCustomer nav={nav} ws={ws} />
  return (
    <PageLayout width="standard" data-testid="forms-customer">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{customerName(customer)}</PageHeaderTitle>
          <PageHeaderDescription>{customer.code}</PageHeaderDescription>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button variant="secondary" onClick={() => nav.navigate(formsHref("customer-edit", { id, from: "detail", ws }))}>{tr("編集")}</Button>
        </PageHeaderActions>
      </PageHeader>
      <SectionStack>
        <Section>
          <SectionHeader>
            <SectionHeading>
              <SectionTitle>{tr("連絡先")}</SectionTitle>
            </SectionHeading>
            <Button variant="secondary" size="sm" onClick={() => setContactOpen(true)} data-testid="contact-edit">{tr("連絡先を変更")}</Button>
          </SectionHeader>
          <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[10rem_1fr]">
            <dt className="text-muted-foreground">{tr("メールアドレス")}</dt>
            <dd data-testid="detail-email">{customer.email}</dd>
            <dt className="text-muted-foreground">{tr("電話番号")}</dt>
            <dd>{customer.phone || tr("未登録")}</dd>
            <dt className="text-muted-foreground">{tr("住所")}</dt>
            <dd>{customer.address || tr("未登録")}</dd>
          </dl>
        </Section>
        <Section>
          <SectionHeader>
            <SectionTitle>{tr("契約")}</SectionTitle>
          </SectionHeader>
          <dl className="grid gap-x-6 gap-y-2 text-ui sm:grid-cols-[10rem_1fr]">
            <dt className="text-muted-foreground">{tr("プラン")}</dt>
            <dd>{tr(planLabel(customer.plan))}</dd>
            <dt className="text-muted-foreground">{tr("期間")}</dt>
            <dd>
              {locale === "en" ? `${new Date(`${customer.start}T00:00:00`).toLocaleDateString("en-US")}–${new Date(`${customer.end}T00:00:00`).toLocaleDateString("en-US")}` : `${customer.start.replaceAll("-", "/")}〜${customer.end.replaceAll("-", "/")}`}
            </dd>
          </dl>
        </Section>
        <Section>
          <SectionHeader>
            <SectionTitle>{tr("社内のメモ")}</SectionTitle>
          </SectionHeader>
          <InlineNote
            value={customer.note}
            onSave={async (note) => {
              await patchCustomer(id, { note }, ws)
              refresh()
            }}
          />
        </Section>
      </SectionStack>
      <ContactSheet
        ws={ws}
        open={contactOpen}
        onOpenChange={setContactOpen}
        customer={customer}
        onSaved={() => {
          refresh()
          toast({ variant: "success", title: tr("連絡先を保存しました") })
        }}
      />
    </PageLayout>
  )
}

/** 頻繁に変える単一の項目の Inline の編集。保存とキャンセルを項目の近くに置く */
function InlineNote({ value, onSave }: { value: string; onSave: (v: string) => Promise<void> }) {
  const tr = useFormsText()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editRef = useRef<HTMLButtonElement>(null)
  // 編集を終えた後に「メモを編集」へフォーカスを戻す。ボタンが描画された後（コミットの後）に移す
  // （requestAnimationFrame では、負荷が高いと描画の前に実行され、フォーカスが失われる）
  const [restoreFocus, setRestoreFocus] = useState(false)
  useEffect(() => {
    if (editing || !restoreFocus) return
    setRestoreFocus(false)
    editRef.current?.focus()
  }, [editing, restoreFocus])
  useUnsavedChanges({ dirty: editing && draft !== value, saving, label: tr("社内のメモ"), onDiscard: () => setEditing(false) })
  if (!editing)
    return (
      <div className="flex items-start justify-between gap-4">
        <p className="text-ui whitespace-pre-wrap" data-testid="inline-note-value">
          {value || <span className="text-muted-foreground">{tr("メモはありません")}</span>}
        </p>
        <Button
          ref={editRef}
          size="sm"
          variant="ghost"
          onClick={() => {
            setDraft(value)
            setError(null)
            setEditing(true)
          }}
          data-testid="inline-note-edit"
        >{tr("メモを編集")}</Button>
      </div>
    )
  const finish = () => {
    setEditing(false)
    setRestoreFocus(true)
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        if (saving) return
        setSaving(true)
        setError(null)
        try {
          await onSave(draft)
          finish()
        } catch (e) {
          setError(
            e instanceof FormSaveError && e.outcome === "failed"
              ? tr("保存できませんでした。入力した内容は残っています。もう一度保存してください。")
              : tr("保存されたかを確かめられていません。ページを開き直して確認してください。")
          )
        } finally {
          setSaving(false)
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && draft === value) finish()
      }}
    >
      <Field invalid={!!error}>
        <FieldLabel className="sr-only">{tr("社内のメモ")}</FieldLabel>
        <Textarea autoFocus rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} data-testid="inline-note-input" />
        {error && <FieldError>{error}</FieldError>}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={saving} disabled={draft === value}>{tr("メモを保存")}</Button>
        <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={finish}>{tr("キャンセル")}</Button>
      </div>
    </form>
  )
}

/** 一覧や詳細からの簡単な編集（編集の Sheet）。Sheet の未保存の変更の仕組みを使い、移動の確認と二重にしない */
function ContactSheet({
  open,
  onOpenChange,
  customer,
  onSaved,
  ws,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  customer: Customer
  onSaved: () => void
  ws: string
}) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const discardLabels = useFormsDiscardLabels()
  // スコープはワークスペースとレコード。別のレコードで開き直した後に、前の保存の結果を使わない
  const form = useFormState<ContactValues>({
    initialValues: { email: customer.email, phone: customer.phone },
    fields: contactFields(tr),
    scopeKey: `${ws}:${customer.id}`,
    requireChanges: true,
    // 必須の項目が空の文を、form-state の既定の文にする（英語は "Enter the {label}."）
    locale,
  })
  // メールアドレスは、前後の空白を除いて確かめる（validate と同じ）
  const contactEmail = ruleShown(form.error("email"), emailRule(form.values.email.trim()), locale, tr, "contact-email-error")
  const contactPhone = ruleShown(form.error("phone"), phoneRule(form.values.phone), locale, tr, "contact-phone-error")
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (open) form.reset({ email: customer.email, phone: customer.phone })
    // 開いたときに、保存されている値から始める
  }, [open])
  // ページの移動（ブラウザの戻るなど）でも失われないよう登録する。Sheet を閉じる操作は Sheet の確認だけが扱う
  useUnsavedChanges({ dirty: open && form.isDirty, saving: form.submitting, label: tr("連絡先"), revision: form.revision, onDiscard: form.discard })
  const close = () => onOpenChange(false)
  const save = form.handleSubmit(
    async (v) => {
      await patchCustomer(customer.id, { email: (v.email ?? "").trim().toLowerCase(), phone: v.phone }, ws)
      return { status: "success" }
    },
    {
      onBlocked: (b) => b[0] && focusFormControl(`contact-${b[0].name}`),
      onSuccess: () => {
        close()
        onSaved()
      },
    }
  )
  return (
    <Sheet
      mode="edit"
      open={open}
      onOpenChange={(o) => !form.submitting && onOpenChange(o)}
      unsavedChanges={form.isDirty}
      onDiscardRequest={() => setConfirm(true)}
    >
      <SheetContent data-testid="contact-sheet" closeLabel={tr("連絡先の変更を閉じる")}>
        <SheetHeader>
          <SheetTitle>{tr("連絡先を変更")}</SheetTitle>
          <SheetDescription>{customerName(customer)}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <form id="contact-form" noValidate onSubmit={(e) => void save(e)} onKeyDown={(e) => submitOnEnter(e, save)}>
            <FieldGroup>
              <Field invalid={!!form.error("email")}>
                <FieldLabelRow status={contactEmail.short} data-testid="contact-email-label-row">
                  <FieldLabel>{tr("メールアドレス")}</FieldLabel>
                </FieldLabelRow>
                <FieldControl invalid={contactEmail.rule}>
                  <Input {...form.inputProps("email")} id="contact-email" type="email" />
                </FieldControl>
                {contactEmail.error}
              </Field>
              <Field invalid={!!form.error("phone")}>
                <FieldLabelRow status={contactPhone.short} data-testid="contact-phone-label-row">
                  <FieldLabel>{tr("電話番号")}</FieldLabel>
                </FieldLabelRow>
                <FieldControl invalid={contactPhone.rule}>
                  <Input {...form.inputProps("phone")} id="contact-phone" type="tel" />
                </FieldControl>
                {contactPhone.error}
              </Field>
            </FieldGroup>
          </form>
          {form.formError && <p role="alert" className="text-ui text-destructive">{tr(form.formError)}</p>}
        </SheetBody>
        <SheetFooter>
          <SaveBlockerNotice id="contact-notice" holdWhilePressed blockers={form.blockers} unchanged={!form.isDirty} locale={locale} className="w-full" />
          <Button variant="secondary" disabled={form.submitting} onClick={() => (form.isDirty ? setConfirm(true) : close())}>{tr("キャンセル")}</Button>
          <Button type="submit" form="contact-form" loading={form.submitting} disabled={!form.canSubmit || !form.isDirty} focusableWhenDisabled aria-describedby="contact-notice">{tr("保存する")}</Button>
        </SheetFooter>
        <DiscardChangesAlert
          {...discardLabels}
          open={confirm}
          onOpenChange={setConfirm}
          data-testid="contact-discard"
          unknown={form.status === "unknown"}
          onDiscard={() => {
            setConfirm(false)
            form.discard()
            close()
          }}
        />
      </SheetContent>
    </Sheet>
  )
}

// ---------------------------------------------------------------- 設定（複数の独立したフォーム）
function SettingsForm<V extends FormValues>({
  kind,
  title,
  description,
  initial,
  fields,
  children,
  ws,
}: {
  ws: string
  kind: string
  title: string
  description?: string
  initial: V
  fields: FormFields<V>
  children: (form: FormState<V>, id: (n: keyof V) => string, locale: "ja" | "en") => ReactNode
}) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const { toast } = useToast()
  // スコープはワークスペース。保存中に切り替わった場合、古い保存の結果で新しいワークスペースの値と通知を変えない
  // ワークスペースごとにサーバーが保存している値から始める（保存したことがなければ initial）
  const stored = () => ({ ...initial, ...readSetting<Partial<V>>(ws, `form-${kind}`, {}) })
  // locale を渡し、必須の項目が空の文を form-state の既定の文にする（英語は "Enter the {label}."）
  const form = useFormState<V>({ initialValues: stored(), fields, scopeKey: ws, requireChanges: true, locale })
  const id = (n: keyof V) => `settings-${kind}-${String(n)}`
  const lastWs = useRef(ws)
  useEffect(() => {
    if (lastWs.current === ws) return
    lastWs.current = ws
    form.reset(stored())
    // ワークスペースが変わったときだけ、そのワークスペースの値から始める
  }, [ws])
  const save = form.handleSubmit((v) => saveSettingsForm<V>(kind, v, ws), {
    onBlocked: (b) => b[0] && focusFormControl(id(b[0].name)),
    onSuccess: () => toast({ variant: "success", title: locale === "en" ? `Saved ${title}` : `${title}を保存しました` }),
  })
  // 保存の単位ごとに登録する。1 つを保存しても、ほかのフォームの未保存の状態は残る
  useUnsavedChanges({ dirty: form.isDirty, saving: form.submitting, label: title, revision: form.revision, canSave: form.canSubmit, onSave: () => save(), onDiscard: form.discard })
  return (
    <Section data-testid={`settings-${kind}`} data-dirty={form.isDirty || undefined}>
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>{title}</SectionTitle>
          {description && <SectionDescription>{description}</SectionDescription>}
        </SectionHeading>
      </SectionHeader>
      <form noValidate onSubmit={(e) => void save(e)} onKeyDown={(e) => submitOnEnter(e, save)} className="flex max-w-[40rem] flex-col gap-6">
        <FieldGroup>{children(form, id, locale)}</FieldGroup>
        {form.formError && <p role="alert" className="text-ui text-destructive">{tr(form.formError)}</p>}
        <FormActions
          notice={
            <>
              <SaveBlockerNotice id={`${id("notice" as keyof V)}`} blockers={form.blockers} reason={form.status === "unknown" ? "unknown" : form.submitting ? "submitting" : undefined} unchanged={!form.isDirty} locale={locale} />
              {form.isDirty && !form.submitting && form.blockers.length === 0 && <p className="text-ui text-muted-foreground">{tr("保存していない変更があります")}</p>}
            </>
          }
        >
          <Button
            type="submit"
            loading={form.submitting}
            disabled={!form.canSubmit || !form.isDirty}
            focusableWhenDisabled
            aria-describedby={id("notice" as keyof V)}
            data-testid={`settings-${kind}-save`}
          >
            {locale === "en" ? `Save ${title}` : `${title}を保存`}
          </Button>
        </FormActions>
      </form>
    </Section>
  )
}

const text = <V extends FormValues>(form: FormState<V>, name: keyof V & string, id: string) => ({
  ...(form.inputProps as (n: string) => ReturnType<FormState<{ x: string }>["inputProps"]>)(name),
  id,
})

export function InstantSwitch({ label, description, initial, kind, ws = "hq" }: { label: string; description: string; initial: boolean; kind: string; ws?: string }) {
  const tr = useFormsText()
  // 取得したサーバーの値。ワークスペースと組で持ち、ワークスペースが変わった描画から、前のワークスペースの値を渡さない。
  // 保存した値はこの画面では持たない（保存の結果は useInstantSave が持つ。同じ保存を 2 か所で管理しない）
  const [fetched, setFetched] = useState(() => ({ ws, value: readSetting(ws, kind, initial) }))
  const saved = fetched.ws === ws ? fetched.value : readSetting(ws, kind, initial)
  useEffect(() => setFetched({ ws, value: readSetting(ws, kind, initial) }), [ws, kind, initial])
  const s = useInstantSave<boolean>({
    value: saved,
    scopeKey: ws,
    save: (next) => saveSetting(kind, next, { mode: formsServer.instantMode, ws }),
    // 結果が不明な場合に、サーバーの値を読み直す
    verify: () => fetchSetting(kind, initial, ws),
  })
  const message = {
    idle: description,
    saving: tr("保存しています"),
    saved: s.value ? tr("オンにしました") : tr("オフにしました"),
    failed: tr("保存できなかったため、元の設定に戻しました。もう一度切り替えてください"),
    unknown: tr("保存されたかを確かめられていません。表示はサーバーの値と異なる場合があります"),
    checking: tr("サーバーの設定を確かめています"),
  }[s.status]
  return (
    <Field orientation="horizontal" invalid={s.status === "failed"} data-testid={`instant-${kind}`} data-status={s.status}>
      <FieldContent>
        <FieldLabel>{label}</FieldLabel>
        <FieldDescription role="status" className={s.status === "failed" ? "text-destructive" : s.status === "unknown" ? "text-warning" : undefined}>
          {message}
        </FieldDescription>
        {s.unknown && (
          <div>
            <Button size="xs" variant="secondary" onClick={() => void s.check()}>{tr("設定を確かめる")}</Button>
          </div>
        )}
      </FieldContent>
      <Switch checked={s.value} onCheckedChange={(v) => s.change(v)} disabled={s.pending || s.unknown} />
    </Field>
  )
}

export function AutosaveMemo({ ws = "hq" }: { ws?: string }) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const initialMemo = "毎月第 1 営業日に、契約の更新が近い顧客を確認する。"
  const [value, setValue] = useState(() => readSetting(ws, "memo", initialMemo))
  // ワークスペースが変わったら、そのワークスペースのメモを表示する（scopeKey で、前のワークスペースの保存の結果を使わない）
  const lastWs = useRef(ws)
  if (lastWs.current !== ws) {
    lastWs.current = ws
    setValue(readSetting(ws, "memo", initialMemo))
  }
  const auto = useAutosave({
    value,
    scopeKey: ws,
    save: async (v) => {
      await saveSetting("memo", v, { mode: formsServer.autosaveMode, ws })
    },
  })
  useUnsavedChanges({ dirty: auto.hasUnsavedChanges, saving: auto.status === "saving", unknown: auto.status === "unknown", label: tr("チームのメモ"), canSave: auto.status !== "unknown", onSave: () => auto.flush() })
  const status = {
    saved: auto.savedAt ? locale === "en" ? `Saved at ${auto.savedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" })}` : `${auto.savedAt.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} に保存しました` : tr("保存済み"),
    unsaved: tr("入力が止まると保存します"),
    saving: tr("保存しています"),
    failed: tr("保存できませんでした。通信の状態を確認してください"),
    unknown: tr("保存されたかを確かめられていません。自動では保存し直しません"),
  }[auto.status]
  return (
    <Field invalid={auto.status === "failed"}>
      <FieldLabel>{tr("チームのメモ")}</FieldLabel>
      <Textarea rows={4} value={value} onChange={(e) => setValue(e.target.value)} data-testid="autosave-memo" />
      <div className="flex flex-wrap items-center gap-3">
        <FieldDescription
          role="status"
          data-testid="autosave-status"
          data-status={auto.status}
          className={auto.status === "failed" ? "text-destructive" : auto.status === "unknown" ? "text-warning" : undefined}
        >
          {status}
        </FieldDescription>
        {(auto.status === "failed" || auto.status === "unknown") && (
          // メモの全体を保存する（同じ内容を保存し直しても結果が変わらない）ため、利用者の操作で保存し直せる
          <Button size="xs" variant="secondary" onClick={() => void auto.retry()}>{tr("もう一度保存")}</Button>
        )}
      </div>
    </Field>
  )
}

type CompanyValues = { name: string; phone: string }
type BillingValues = { recipient: string; email: string }

export function SettingsScreen({ ws }: { ws: string }) {
  const tr = useFormsText()
  const locale = usePreviewLocale()
  const confirmationLabels = useFormsConfirmationLabels()
  const { toast } = useToast()
  const [deleting, setDeleting] = useState(false)
  return (
    <PageLayout width="standard" data-testid="forms-settings">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{tr("設定")}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <SectionStack>
        <SettingsForm<CompanyValues>
          ws={ws}
          kind="company"
          title={tr("会社の情報")}
          initial={{ name: "株式会社フロー", phone: "03-0000-1111" }}
          fields={{
            name: { label: tr("会社名"), required: true },
            phone: { label: tr("代表の電話番号"), validate: (v) => (PHONE_FORMAT.test(v) ? null : tr("電話番号は数字とハイフンで入力してください（例：03-1234-5678）")) },
          }}
        >
          {(form, id, locale) => {
            const name = ruleShown(form.error("name"), requiredRule(form.values.name), locale, tr, `${id("name")}-error`)
            const phone = ruleShown(form.error("phone"), phoneRule(form.values.phone), locale, tr, `${id("phone")}-error`)
            return (
              <>
                <Field invalid={!!form.error("name")}>
                  <FieldLabelRow status={name.short} data-testid={`${id("name")}-label-row`}>
                    <FieldLabel>{tr("会社名")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={name.rule}>
                    <Input {...text(form, "name", id("name"))} />
                  </FieldControl>
                  {name.error}
                </Field>
                <Field invalid={!!form.error("phone")}>
                  <FieldLabelRow status={phone.short} className="max-w-64" data-testid={`${id("phone")}-label-row`}>
                    <FieldLabel>{tr("代表の電話番号")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={phone.rule} className="max-w-64">
                    <Input {...text(form, "phone", id("phone"))} type="tel" />
                  </FieldControl>
                  {phone.error}
                </Field>
              </>
            )
          }}
        </SettingsForm>
        <SettingsForm<BillingValues>
          ws={ws}
          kind="billing"
          title={tr("請求先")}
          description={tr("請求書の宛名と送付先")}
          initial={{ recipient: "株式会社フロー 経理部", email: "keiri@example.com" }}
          fields={{
            recipient: { label: tr("宛名"), required: true },
            email: { label: tr("送付先のメールアドレス"), required: true, validate: (v) => (EMAIL_FORMAT.test(v) ? null : tr("メールアドレスの形式が正しくありません（例：keiri@example.com）")) },
          }}
        >
          {(form, id, locale) => {
            const recipient = ruleShown(form.error("recipient"), requiredRule(form.values.recipient), locale, tr, `${id("recipient")}-error`)
            const email = ruleShown(form.error("email"), emailRule(form.values.email), locale, tr, `${id("email")}-error`)
            return (
              <>
                <Field invalid={!!form.error("recipient")}>
                  <FieldLabelRow status={recipient.short} data-testid={`${id("recipient")}-label-row`}>
                    <FieldLabel>{tr("宛名")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={recipient.rule}>
                    <Input {...text(form, "recipient", id("recipient"))} />
                  </FieldControl>
                  {recipient.error}
                </Field>
                <Field invalid={!!form.error("email")}>
                  <FieldLabelRow status={email.short} data-testid={`${id("email")}-label-row`}>
                    <FieldLabel>{tr("送付先のメールアドレス")}</FieldLabel>
                  </FieldLabelRow>
                  <FieldControl invalid={email.rule}>
                    <Input {...text(form, "email", id("email"))} type="email" />
                  </FieldControl>
                  {email.error}
                </Field>
              </>
            )
          }}
        </SettingsForm>
        <Section>
          <SectionHeader>
            <SectionHeading>
              <SectionTitle>{tr("通知")}</SectionTitle>
              <SectionDescription>{tr("切り替えた時点で保存します")}</SectionDescription>
            </SectionHeading>
          </SectionHeader>
          <div className="flex max-w-[40rem] flex-col">
            <InstantSwitch ws={ws} kind="notify-renewal" label={tr("契約の更新が近づいたら通知する")} description={tr("更新日の 30 日前に通知します")} initial />
            <InstantSwitch ws={ws} kind="notify-import" label={tr("取り込みが終わったら通知する")} description={tr("取り込みの結果をメールで送ります")} initial={false} />
          </div>
        </Section>
        <Section>
          <SectionHeader>
            <SectionHeading>
              <SectionTitle>{tr("メモ")}</SectionTitle>
              <SectionDescription>{tr("入力すると自動で保存します")}</SectionDescription>
            </SectionHeading>
          </SectionHeader>
          <div className="max-w-[40rem]">
            <AutosaveMemo ws={ws} />
          </div>
        </Section>
        <Section divider>
          <SectionHeader>
            <SectionHeading>
              <SectionTitle>{tr("ワークスペースの削除")}</SectionTitle>
              <SectionDescription>{tr("顧客、契約、請求のすべてのデータを削除します。削除したデータは元に戻せません。")}</SectionDescription>
            </SectionHeading>
          </SectionHeader>
          <div>
            <Button variant="secondary" className="text-destructive" onClick={() => setDeleting(true)} data-testid="workspace-delete">{tr("ワークスペースを削除")}</Button>
          </div>
        </Section>
      </SectionStack>
      <ConfirmActionDialog
        {...confirmationLabels}
        open={deleting}
        onOpenChange={setDeleting}
        variant="destructive"
        title={locale === "en" ? `Delete workspace ${tr(workspaceName(ws))}?` : `ワークスペース「${workspaceName(ws)}」を削除しますか？`}
        description={locale === "en" ? `This deletes all data, including ${listCustomers(false, ws).length.toLocaleString("en-US")} customers, contracts, invoices, and import history. Deleted data cannot be restored.` : `顧客 ${listCustomers(false, ws).length}件、契約、請求、取り込みの履歴を含む、すべてのデータを削除します。削除したデータは元に戻せません。`}
        confirmationText={workspaceName(ws)}
        confirmationLabel={locale === "en" ? `Enter the workspace name ${workspaceName(ws)} to confirm` : `確認のため、ワークスペースの名前「${workspaceName(ws)}」を入力してください`}
        confirmLabel={tr("ワークスペースを削除")}
        // 示している名前と件数を含める
        targetKey={JSON.stringify([ws, workspaceName(ws), listCustomers(false, ws).length])}
        operationKey={`delete-workspace:${ws}`}
        data-testid="workspace-delete-dialog"
        onConfirm={async () => {
          try {
            await deleteWorkspace(workspaceName(ws))
            toast({ variant: "success", title: tr("ワークスペースの削除を受け付けました"), description: tr("検証画面のため、データは削除していません") })
          } catch (error) {
            if (error instanceof FormSaveError) return error.outcome === "failed" ? { error: tr(error.message) } : { unknown: tr(error.message) }
            throw error
          }
        }}
      />
    </PageLayout>
  )
}

// ---------------------------------------------------------------- 契約と取り込み
export function ContractsScreen({ nav, ws }: { nav: Nav; ws: string }) {
  const tr = useFormsText()
  return (
    <PageLayout width="standard" data-testid="forms-contracts">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{tr("契約")}</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button onClick={() => nav.navigate(formsHref("contract-new", { ws }))} data-testid="contracts-new">{tr("契約を登録")}</Button>
        </PageHeaderActions>
      </PageHeader>
      <p className="text-ui text-muted-foreground">{tr("契約の一覧は、この検証画面の範囲外です。")}</p>
    </PageLayout>
  )
}

export function ContractNewScreen({ nav, ws }: { nav: Nav; ws: string }) {
  const tr = useFormsText()
  return (
    <PageLayout width="focused" data-testid="forms-contract-new">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{tr("契約を登録")}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      {/* 下書きは、アカウント、ワークスペース、画面で分ける（境界を越えて共有しない） */}
      <ContractWizard
        key={ws}
        draftKey={`hanako.sato:${ws}:contract-new`}
        idPrefix="contract"
        onCancel={() => nav.navigate(formsHref("contracts", { ws }))}
        onDone={() => nav.navigate(formsHref("contracts", { ws }))}
      />
    </PageLayout>
  )
}

export function ImportScreen({ nav, ws }: { nav: Nav; ws: string }) {
  const tr = useFormsText()
  return (
    <PageLayout width="standard" data-testid="forms-import">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{tr("顧客を取り込む")}</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <ImportWizard key={ws} idPrefix="import" onFinished={() => nav.navigate(formsHref("customers", { ws }))} />
    </PageLayout>
  )
}
