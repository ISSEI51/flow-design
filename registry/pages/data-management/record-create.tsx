"use client"

import * as React from "react"
import { usePageLocale, usePageText } from "./locale"

import { CircleHelp } from "lucide-react"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useToast } from "@/components/ui/toast"
import { AccessState } from "@/patterns/access-state"
import { BlockedReason, useBlockedPress } from "@/patterns/blocked-press"
import { FormActions, SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { submitOnEnter, useFormState, type FormSaveResult } from "@/patterns/form-state"
import { RecheckReturn } from "@/patterns/list-detail"
import { PageHeader, PageHeaderContent, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { DiscardChangesAlert, useUnsavedChanges } from "@/patterns/unsaved-changes"

import { emptyCustomerValues, localizePermit, permitLatest, permitOf, restrictionKindOf, transientReason, viewAccessOf, type AccessInput, type CustomerValues, type MutationOutcome, type Option, type OwnerOption, type UnknownResolution } from "./customer-data"
import { CustomerFormFields, customerFormFields } from "./customer-form"
import { accessFailed, RecordBreadcrumb, type TrailLink } from "./record-parts"
import { PageLocaleProvider } from "./locale"

// Flow Design Pages / Data Management：Record Create（顧客の登録）。資料は docs/web/pages/record-create.md。
// - 標準は専用のページ（幅 640px、業務の画面の中では左寄せ）。一覧から短く登録する構成例として、Sheet の形（RecordCreateSheet）も置く。
// - 最小限の必須の情報（会社名、地域）から始め、連絡先とメモは必要なときに開く。担当者は、製品が渡す初期値（操作する本人など）から始める。
// - ID と登録日時はサーバーが決める（入力させない）。会社名の重複は、入力が止まってから確かめる（サーバーも保存の時点で確かめる）。
// - 保存の状態は useFormState、移動の前の確認は useUnsavedChanges。結果が不明な場合は、照会するまでもう一度登録させない。
// - 登録に成功したら、作成した顧客の詳細へ移る（製品が replace で移動する）。

export type CreatedCustomer = { id: string; name: string }

export type RecordCreateProps = AccessInput & {
  /** フォームのスコープ（利用者と組織）。変わると、フォームを作り直す（前の組織の入力を引き継がない） */
  scopeKey: string
  regionOptions: readonly Option[]
  ownerOptions: readonly OwnerOption[] | null
  ownerOptionsFailed?: boolean
  /** 合理的な初期値（担当者を操作する本人にする、など）。利用者がすぐに変えられるものだけ */
  initialValues?: Partial<CustomerValues>
  checkName: (name: string, context: { signal: AbortSignal }) => Promise<boolean>
  suggestRegion?: (phone: string) => string | null
  /** 登録する。確定した結果を返す。応答が届かない場合は例外を投げる（結果が不明として扱う） */
  create: (values: CustomerValues) => Promise<MutationOutcome<CreatedCustomer>>
  /** 結果が不明の登録を照会する（同じ冪等キーで、現在の認可で照会するのは製品の責務） */
  confirmUnknown: () => Promise<UnknownResolution<CreatedCustomer>>
  onCreated: (customer: CreatedCustomer) => void
  onCancel: () => void
}

type CreateFormProps = RecordCreateProps & { idPrefix: string; variant: "page" | "sheet"; onStateChange?: (state: CreateFormState) => void; formRef?: React.RefObject<CreateFormHandle | null>; focusedAtRemoval?: React.RefObject<boolean> }
type CreateFormHandle = { discard: () => void }
/** フォームの状態（入力がある、結果が不明、登録中）。開いた Overlay を閉じる前の確認と、権限を失ったときの表示に使う */
type CreateFormState = { dirty: boolean; unknown: boolean; submitting: boolean }

export function RecordCreate(props: RecordCreateProps & { listLink: TrailLink }) {
  return <PageLocaleProvider locale={props.locale}><RecordCreateBody {...props} /></PageLocaleProvider>
}

function RecordCreateBody(props: RecordCreateProps & { listLink: TrailLink }) {
  const t = usePageText()
  const pageRef = React.useRef<HTMLDivElement>(null)
  const viewAccess = viewAccessOf(props.access, props.permissions)
  const create = localizePermit(permitOf(props, "create"), t)
  // 入力を始めた後（結果が不明の場合を含む）に登録の権限を失った場合は、フォームを外さない（入力と照会の手段を残し、登録できない理由を示す）。
  // 閲覧の権限を失った場合だけ外す
  const [state, setState] = React.useState<CreateFormState>({ dirty: false, unknown: false, submitting: false })
  const engaged = state.dirty || state.unknown || state.submitting
  const noPermission = (props.access.status === "ready" && create.presentation.mode === "hidden") || (props.access.status === "ready" && !create.allowed && create.presentation.reason?.kind === "authorization")
  const forbidden = viewAccess === "denied" || (noPermission && !engaged)
  // フォームが外れてフォーカスが <body> に落ちた場合は、見出しへ移す。操作にフォーカスがなかった場合は動かさない
  const focusedAtRemoval = React.useRef(false)
  React.useLayoutEffect(() => {
    if (!forbidden || !focusedAtRemoval.current || (document.activeElement && document.activeElement !== document.body)) return
    const title = pageRef.current?.querySelector<HTMLElement>("h1")
    if (!title) return
    title.tabIndex = -1
    title.focus({ preventScroll: true })
  }, [forbidden])
  return (
    <PageLayout ref={pageRef} width="focused" data-testid="record-create">
      {/* 押した「再確認」は、確認を始めると外れる。フォーカスを見出しへ移す（入力欄は外れないため、位置とほかのフォーカスは動かない） */}
      <RecheckReturn unverified={accessFailed(props.access.status)} hidden={false} conditions="" root={pageRef} />
      <PageHeader>
        <div className="basis-full">
          <RecordBreadcrumb items={[props.listLink]} current={t("顧客の登録")} />
        </div>
        <PageHeaderContent>
          <div className="relative min-w-0">
            <PageHeaderTitle>{t("顧客を登録")}</PageHeaderTitle>
            <AccessUnconfirmed access={props.access} />
          </div>
        </PageHeaderContent>
      </PageHeader>
      {forbidden ? (
        <AccessState kind="forbidden" headingLevel={2} title={props.locale === "en" ? "Customer access denied" : undefined} description={t("顧客を登録する権限がありません。必要な場合は、組織の管理者に依頼してください。")} data-testid="record-create-forbidden" />
      ) : (
        <CreateForm key={props.scopeKey} {...props} idPrefix="record-create" variant="page" onStateChange={setState} focusedAtRemoval={focusedAtRemoval} />
      )}
    </PageLayout>
  )
}

/**
 * 権限を確かめられなかったことの表示。登録のボタンは、確かめられるまで止まる（確認中は、登録のボタンの読み込みの表示で示す）。
 * - 題名と入力欄の間の余白に重ねて置く。題名の右に並べると、狭い画面と英語では次の行に折り返し、入力欄とボタンが下へ動く
 * - 押すと、理由と「権限を再確認」を示す（AnalysisRegion の「更新失敗」と同じ形）。useAccess は、失敗の後に自分では取得し直さない
 * - 入力は、確認の失敗、再確認、成功のどれでも残る（フォームは作り直さない）
 * - 再確認を始めると、この表示は外れる。フォーカスは RecheckReturn が見出しへ移す。Popover も、外れるときのフォーカスの戻し先を見出しにする
 *   （既定では、前に Popover か Select を開いた要素へ移し、次の矢印キーが地域の一覧を開く）
 */
function AccessUnconfirmed({ access }: { access: AccessInput["access"] }) {
  const t = usePageText()
  const failed = accessFailed(access.status)
  const root = React.useRef<HTMLDivElement>(null)
  const trigger = React.useRef<HTMLButtonElement>(null)
  // Escape や外側を押して閉じた場合は、この表示へ戻す。外側の入力欄を押して閉じた場合は、押した入力欄のままにする
  const finalFocus = () => {
    const active = document.activeElement
    if (active && active !== document.body && !active.closest("[data-slot=popover-content]")) return false
    if (trigger.current?.isConnected) return true
    const title = root.current?.parentElement?.querySelector<HTMLElement>("h1, [data-slot=sheet-title]")
    if (title && !title.hasAttribute("tabindex")) title.setAttribute("tabindex", "-1")
    return title ?? false
  }
  return (
    <div ref={root} className="absolute inset-x-0 top-full z-10 mt-0.5 flex text-caption">
      <span role="status" className="sr-only">
        {failed ? t("権限を確認できません") : ""}
      </span>
      {failed && (
        <Popover>
          <PopoverTrigger
            ref={trigger}
            className="group/unconfirmed relative inline-flex max-w-full min-w-0 items-center gap-1 rounded-sm font-medium outline-none after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] focus-visible:focus-ring"
            data-testid="record-create-access-unconfirmed"
          >
            <CircleHelp aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate underline decoration-dotted underline-offset-4 group-hover/unconfirmed:decoration-solid">{t("権限を確認できません")}</span>
          </PopoverTrigger>
          <PopoverContent align="start" finalFocus={finalFocus}>
            <PopoverHeader>
              <PopoverTitle className="text-ui font-medium">{access.status === "stale" ? t("最新の権限を確認できませんでした") : t("権限を確認できませんでした")}</PopoverTitle>
              <PopoverDescription>{t("確認できるまで登録できません。")}</PopoverDescription>
            </PopoverHeader>
            {access.reload && (
              <Button variant="outline" size="sm" className="self-start" onClick={access.reload} data-testid="record-create-access-retry">
                {t("権限を再確認")}
              </Button>
            )}
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}

/** 一覧から短く登録する構成例（モーダルの Sheet）。未保存の入力がある場合は、閉じる前に確かめる */
export function RecordCreateSheet(props: Omit<RecordCreateProps, "onCancel"> & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return <PageLocaleProvider locale={props.locale}><RecordCreateSheetBody {...props} /></PageLocaleProvider>
}

function RecordCreateSheetBody({ open, onOpenChange, ...props }: Omit<RecordCreateProps, "onCancel"> & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = usePageText()
  const [state, setState] = React.useState<CreateFormState>({ dirty: false, unknown: false, submitting: false })
  const headerRef = React.useRef<HTMLDivElement>(null)
  const [discardOpen, setDiscardOpen] = React.useState(false)
  const handle = React.useRef<CreateFormHandle | null>(null)
  const guarded = state.dirty || state.unknown
  // 閉じる操作（閉じるボタン、Escape、外側、キャンセル）は、すべて同じ確認を通す。登録中は閉じない
  const requestClose = () => {
    if (state.submitting) return
    if (guarded) setDiscardOpen(true)
    else onOpenChange(false)
  }
  return (
    <>
      <Sheet mode="edit" open={open} onOpenChange={(o) => (o ? onOpenChange(true) : requestClose())} unsavedChanges={guarded || state.submitting} onDiscardRequest={requestClose}>
        <SheetContent data-testid="record-create-sheet" closeLabel={t("登録をやめる")}>
          <SheetHeader>
            <div ref={headerRef} className="relative min-w-0">
              <RecheckReturn unverified={accessFailed(props.access.status)} hidden={false} conditions="" root={headerRef} />
              <SheetTitle>{t("顧客を登録")}</SheetTitle>
              <AccessUnconfirmed access={props.access} />
            </div>
          </SheetHeader>
          {open && <CreateForm key={props.scopeKey} {...props} idPrefix="record-create-sheet" variant="sheet" onStateChange={setState} formRef={handle} onCancel={requestClose} />}
        </SheetContent>
      </Sheet>
      <DiscardChangesAlert
        title={t("変更を破棄しますか？")}
        description={state.unknown ? t("保存されたかを確認できていません。閉じる前に、保存されたかを確かめてください。") : t("入力した内容は保存されません。")}
        {...(props.locale === "en" ? { keepEditingLabel: "Keep editing", discardLabel: "Discard changes" } : {})}
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        // 結果が不明の間は「保存されません」と示さない（登録されている場合がある）
        unknown={state.unknown}
        onDiscard={() => {
          handle.current?.discard()
          setDiscardOpen(false)
          setState({ dirty: false, unknown: false, submitting: false })
          onOpenChange(false)
        }}
      />
    </>
  )
}

function CreateForm(props: CreateFormProps) {
  const t = usePageText()
  const locale = usePageLocale()
  const { scopeKey, idPrefix, variant, regionOptions, ownerOptions, ownerOptionsFailed, initialValues, checkName, suggestRegion, create: createRecord, confirmUnknown, onCreated, onCancel, onStateChange, formRef, focusedAtRemoval } = props
  const { toast } = useToast()
  const create = localizePermit(permitOf(props, "create"), t)
  const [initial] = React.useState<CustomerValues>(() => ({ ...emptyCustomerValues, ...initialValues }))
  const fields = React.useMemo(() => customerFormFields(checkName, locale), [checkName, locale])
  const form = useFormState<CustomerValues>({ initialValues: initial, fields, scopeKey, locale })
  const [created, setCreated] = React.useState<CreatedCustomer | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [checking, setChecking] = React.useState(false)
  const unknown = form.status === "unknown"

  // 後始末は、フォームの要素が文書から外れる前に実行される
  React.useLayoutEffect(() => {
    if (!focusedAtRemoval) return
    return () => {
      focusedAtRemoval.current = document.activeElement !== null && document.activeElement !== document.body
    }
  }, [focusedAtRemoval])
  React.useImperativeHandle(formRef, () => ({ discard: form.discard }), [form.discard])
  React.useEffect(() => {
    onStateChange?.({ dirty: form.isDirty, unknown, submitting: form.submitting })
  }, [form.isDirty, unknown, form.submitting, onStateChange])
  // 照会で、登録されていたが内容を受け取れなかった：同じ内容をもう一度登録させない
  const [registered, setRegistered] = React.useState(false)

  const save = form.handleSubmit(
    async (_submitted, { values }): Promise<FormSaveResult<CustomerValues>> => {
      if (registered) return { status: "failed", formError: t("この内容は登録済みです。顧客の一覧で確かめてください。") }
      // 送信の直前に、最新の権限と接続で確かめる（ボタンの無効化だけに頼らない）
      const latest = localizePermit(permitLatest(props, "create"), t)
      if (!latest.allowed) return { status: "failed", formError: `${latest.reason ?? t("顧客を登録できません")}。` }
      setNotice(null)
      const result = await createRecord(values)
      if (result.status === "success") {
        setCreated(result.value)
        return { status: "success" }
      }
      if (result.status === "invalid") return result.fieldErrors ? { status: "invalid", fieldErrors: result.fieldErrors, formError: result.message } : { status: "invalid", formError: result.message }
      return { status: "failed", formError: result.message }
    },
    { onBlocked: (blockers) => blockers[0] && focusFormControl(`${idPrefix}-${blockers[0].name}`) }
  )

  useUnsavedChanges({
    dirty: form.isDirty || unknown,
    saving: form.submitting,
    unknown,
    label: t("顧客の登録"),
    revision: form.revision,
    canSave: form.canSubmit && create.allowed,
    onSave: () => save(),
    onDiscard: form.discard,
  })

  // 登録した（または照会で登録を確かめた）：未保存の変更の登録が更新された後に、作成した顧客の詳細へ移る
  React.useEffect(() => {
    if (!created) return
    toast({ variant: "success", title: t(`${created.name}を登録しました`) })
    onCreated(created)
  }, [created])

  const check = async () => {
    if (checking || !unknown) return
    setChecking(true)
    try {
      const r = await confirmUnknown()
      if (r.state === "applied") {
        form.resolveUnknown({ saved: true })
        if (r.value) setCreated(r.value)
        else {
          setRegistered(true)
          setNotice(t("登録されていました。現在の権限では、登録した内容を表示できません。顧客の一覧で確かめてください。"))
        }
      } else if (r.state === "rejected") {
        form.resolveUnknown({ saved: false })
        setNotice(t(`登録されていませんでした。${r.message}`))
      } else {
        form.resolveUnknown({ saved: false })
        setNotice(t("登録されていませんでした。もう一度登録できます。"))
      }
    } catch {
      toast({ variant: "destructive", title: t("登録されたかを確かめられませんでした"), description: t("時間をおいて、もう一度確かめてください。") })
    } finally {
      setChecking(false)
    }
  }

  const errorRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (form.formError) errorRef.current?.scrollIntoView({ block: "nearest" })
  }, [form.formError])
  const canPress = form.canSubmit && create.allowed && !registered
  const { pressProps, pressReason } = useBlockedPress()
  const noticeId = `${idPrefix}-notice`
  const blockedId = `${idPrefix}-blocked`

  const fieldsNode = (
    <CustomerFormFields form={form} idPrefix={idPrefix} regionOptions={regionOptions} ownerOptions={ownerOptions} ownerOptionsFailed={ownerOptionsFailed} suggestRegion={suggestRegion} collapsibleDetails />
  )
  const messages = (
    <>
      {form.formError && (
        <Alert ref={errorRef} variant={unknown ? "warning" : "destructive"} role="alert" className="scroll-mb-40" data-testid={`${idPrefix}-error`}>
          <AlertTitle>{unknown ? t("登録されたかを確かめられていません") : t("登録できませんでした")}</AlertTitle>
          <AlertDescription>{unknown ? t("応答を受け取れませんでした。登録されている場合があります。「登録されたかを確認」で確かめてから、必要な場合だけもう一度登録してください。") : form.formError}</AlertDescription>
          {unknown && (
            <AlertAction>
              <Button type="button" size="sm" variant="secondary" loading={checking} onClick={() => void check()} data-testid={`${idPrefix}-check`}>
                {t("登録されたかを確認")}
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}
      <p role="status" className="text-ui empty:hidden" data-testid={`${idPrefix}-status`}>
        {notice}
      </p>
    </>
  )
  const notices = (
    <>
      <SaveBlockerNotice
        locale={locale}
        id={noticeId}
        blockers={form.blockers}
        reason={unknown ? "unknown" : form.submitting ? "submitting" : form.composing ? "composing" : undefined}
        detail
        goal={t("登録できます")}
        onFocusField={(name) => focusFormControl(`${idPrefix}-${name}`)}
      />
      {!create.allowed && create.reason && (
        // 権限の確認中と接続の理由（利用者が何もしなくても現れて消える）は、見える行に置かない（下のボタンを動かすため）。
        // 登録のボタンの説明にし、押したときに、ボタンの近くで示す（blocked-press.tsx）。
        // 権限の確認中であることは、登録のボタンの読み込みの表示（loading、aria-busy）でも示す
        <BlockedReason id={blockedId} kind={restrictionKindOf(create)} data-testid={`${idPrefix}-blocked`}>
          {create.reason}
        </BlockedReason>
      )}
    </>
  )
  const buttons = (
    <>
      <Button type="button" variant="secondary" onClick={onCancel} disabled={form.submitting} data-testid={`${idPrefix}-cancel`}>
        {t("キャンセル")}
      </Button>
      <Button type="submit" form={`${idPrefix}-form`} loading={form.submitting || transientReason(create)} disabled={!canPress} focusableWhenDisabled aria-describedby={!create.allowed && create.reason ? `${noticeId} ${blockedId}` : noticeId} data-testid={`${idPrefix}-submit`}>
        {t("登録する")}
      </Button>
    </>
  )
  const formProps = {
    id: `${idPrefix}-form`,
    noValidate: true,
    onSubmit: (e: React.FormEvent<HTMLFormElement>) => void save(e),
    onKeyDown: (e: React.KeyboardEvent<HTMLFormElement>) => submitOnEnter(e, () => save()),
    "data-testid": `${idPrefix}-form`,
    "data-status": form.status,
  }

  if (variant === "sheet") {
    return (
      <>
        <SheetBody>
          <form {...formProps} className="flex min-w-0 flex-col gap-6">
            {fieldsNode}
            {messages}
          </form>
        </SheetBody>
        <SheetFooter className="flex-col items-stretch gap-3 sm:flex-col" {...pressProps}>
          <div className="text-ui">{notices}</div>
          <div className="flex flex-wrap justify-end gap-2">{buttons}</div>
        </SheetFooter>
        {pressReason}
      </>
    )
  }
  return (
    <form {...formProps} className="flex min-w-0 flex-col gap-8">
      {fieldsNode}
      {messages}
      <FormActions sticky notice={notices} {...pressProps}>
        {buttons}
      </FormActions>
      {pressReason}
    </form>
  )
}
