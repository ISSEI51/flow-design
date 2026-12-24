"use client"

import * as React from "react"
import { usePageLocale, usePageText } from "./locale"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/components/ui/toast"
import { AccessState } from "@/patterns/access-state"
import { BlockedReason, useBlockedPress } from "@/patterns/blocked-press"
import { RestrictionNotice } from "@/patterns/restricted-action"
import { useBrowseData } from "@/patterns/browse-data"
import { DataRegionError } from "@/patterns/data-states"
import { FormActions, SaveBlockerNotice, focusFormControl } from "@/patterns/form-layout"
import { submitOnEnter, useFormState, type FormSaveResult } from "@/patterns/form-state"
import { RecheckReturn } from "@/patterns/list-detail"
import { PageHeader, PageHeaderContent, PageHeaderTitle } from "@/patterns/page-header"
import { PageLayout } from "@/patterns/page-layout"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

import {
  defaultDiscardOnError,
  labelOf,
  permitLatest,
  localizePermit,
  permitOf,
  restrictionKindOf,
  valuesOfRecord,
  viewAccessOf,
  type AccessInput,
  type CustomerDetail,
  type CustomerRecord,
  type CustomerValues,
  type MutationOutcome,
  type Option,
  type OwnerOption,
  type UnknownResolution,
} from "./customer-data"
import { CustomerFormFields, customerFormFields } from "./customer-form"
import { AccessPending, accessFailed, RecordBreadcrumb, type TrailLink } from "./record-parts"
import { PageLocaleProvider } from "./locale"

// Flow Design Pages / Data Management：Record Edit（顧客の編集）。資料は docs/web/pages/record-edit.md。
// - 保存済みの値を基準にする（useFormState の requireChanges）。変更がない間は保存しない。最後の入力欄にフォーカスがあっても、
//   現在の値が正しければ保存できる。IME の変換中、非同期の検証中、権限がない間、接続がない間は保存しない。
// - ほかの人の変更は版（version）で検出する。保存されている値と、入力した値を分けて示し、黙って上書きも破棄もしない。
//   解決の方法（入力した内容で保存し直す）は、製品が版を照合して保存できる場合だけ置く（conflictResolution）。
// - 結果が不明な保存は、照会するまで保存し直させない。失敗した場合は入力を残す。保存の後は、元の画面（詳細か一覧）へ戻る。
// - 編集の権限を失っても、入力は残す（保存できない理由を示す）。閲覧の権限を失った場合は、フォームを外す（入力を表示しない）。

export type RecordEditProps = AccessInput & {
  scopeKey: string
  dataScopeKey: string
  customerId: string
  fetchDetail: (id: string, context: { signal: AbortSignal }) => Promise<CustomerDetail | null>
  regionOptions: readonly Option[]
  ownerOptions: readonly OwnerOption[] | null
  ownerOptionsFailed?: boolean
  /** 会社名を使えるか（対象の顧客を除いて確かめる） */
  checkName: (name: string, context: { signal: AbortSignal }) => Promise<boolean>
  suggestRegion?: (phone: string) => string | null
  /** 保存する。確定した結果を返す。応答が届かない場合は例外を投げる（結果が不明として扱う） */
  save: (input: { id: string; expectedVersion: number; values: CustomerValues }) => Promise<MutationOutcome<CustomerRecord>>
  confirmUnknown: () => Promise<UnknownResolution<CustomerRecord>>
  /**
   * 競合の解決の方法。overwrite：製品が版を照合して保存できる（入力した内容で、新しい版に保存し直せる）。
   * none：入力した内容を残す方法を置かない（保存されている内容にすることだけを置く）。変更が重なっていない場合は、
   * どちらでも「ほかの人の変更と合わせる」を置く（利用者が変えた項目だけを入力した値にし、新しい版で保存する）
   */
  conflictResolution?: "overwrite" | "none"
  /** 一覧と詳細へのリンク（移動の階層。詳細の名前は、閲覧を確かめた後に顧客の名前にする） */
  listLink: TrailLink
  detailLink: Omit<TrailLink, "label">
  onSaved: (record: CustomerRecord | null) => void
  onCancel: () => void
  /** 業務データの変更の知らせ。変わると取得し直し、ほかの人の変更を検出する */
  refreshKey?: number
  /** 取得し直しの失敗のうち、前の内容を捨てるもの（Record Detail の discardOnError と同じ）。省略すると `defaultDiscardOnError` */
  discardOnError?: (error: unknown) => boolean
}

/** 組織、利用者、顧客ごとに作り直す（前のスコープや前の顧客の内容を、表示も送信もしない） */
export function RecordEdit(props: RecordEditProps) {
  return <PageLocaleProvider locale={props.locale}><RecordEditBody key={`${props.scopeKey}:${props.customerId}`} {...props} /></PageLocaleProvider>
}

function RecordEditBody(props: RecordEditProps) {
  const t = usePageText()
  const en = usePageLocale() === "en"
  const { scopeKey, dataScopeKey, customerId, fetchDetail, listLink, detailLink, refreshKey = 0 } = props
  const viewAccess = viewAccessOf(props.access, props.permissions)
  const viewing = viewAccess === "allowed"
  const detail = useBrowseData<string, CustomerDetail | null>({
    query: customerId,
    scopeKey: dataScopeKey,
    enabled: viewing,
    keepPreviousData: (previousKey, nextKey) => previousKey === nextKey,
    discardOnError: (error) => (props.discardOnError ?? defaultDiscardOnError)(error),
    fetcher: (id, { signal }) => fetchDetail(id, { signal }),
  })
  const reload = detail.reload
  const seenRefresh = React.useRef(refreshKey)
  React.useEffect(() => {
    if (seenRefresh.current === refreshKey) return
    seenRefresh.current = refreshKey
    reload()
  }, [refreshKey, reload])
  // フォームは、最初に取得した内容で作る。取得し直しでは作り直さない（入力を残す）。閲覧を確かめている間も、フォームの状態は保つ
  const [first, setFirst] = React.useState<CustomerRecord | null>(null)
  const latest = detail.data?.record ?? null
  React.useEffect(() => {
    if (!first && latest && viewing) setFirst(latest)
  }, [first, latest, viewing])
  // 閲覧できなくなった（サーバーが権限、認証、見つからないで拒否した。または対象がない）：フォームを外し、内容と入力を表示しない。
  // 判定は失敗の種類で行い（通信の一時的な失敗では外さない）、次に取得に成功するまで解除しない（取得し直しの間に、最初の内容で
  // フォームを作り直さない）。取得に成功したら、その内容でフォームを作り直す
  const discard = props.discardOnError ?? defaultDiscardOnError
  const refusedNow = viewing && detail.status === "error" && detail.data === undefined && discard(detail.error)
  const missingNow = viewing && detail.status === "ready" && detail.data === null
  // フォームの保存の状態（外すときの文を、保存の結果に合わせる）
  const [formState, setFormState] = React.useState<{ unknown: boolean; submitting: boolean; dirty: boolean }>({ unknown: false, submitting: false, dirty: false })
  const unsettledNow = formState.unknown || formState.submitting
  // 閲覧できなくなった記録。外した時点の保存の状態（unsettled）を固定する（後の認可の確認やフォームの作り直しで、文を変えない）
  const [blocked, setBlocked] = React.useState<{ kind: "refused" | "missing"; unsettled: boolean; dirty: boolean } | null>(null)
  // 外した間に保存の結果が不明だったまま回復した：最新の内容で確かめるよう知らせる
  const [recoveredUnsettled, setRecoveredUnsettled] = React.useState(false)
  React.useEffect(() => {
    if (!blocked && (refusedNow || missingNow)) setBlocked({ kind: refusedNow ? "refused" : "missing", unsettled: unsettledNow, dirty: formState.dirty })
    else if (blocked && viewing && detail.status === "ready" && latest) {
      setRecoveredUnsettled(blocked.unsettled)
      setBlocked(null)
      setFirst(latest)
    }
  }, [refusedNow, missingNow, blocked, viewing, detail.status, latest, unsettledNow, formState.dirty])
  // 回復の知らせは、次の保存を始めたら消す
  React.useEffect(() => {
    if (formState.submitting) setRecoveredUnsettled(false)
  }, [formState.submitting])
  const lostKind = blocked?.kind ?? (refusedNow ? "refused" : missingNow ? "missing" : null)
  // 知らせは保護された情報を含まないため、認可の確認中も表示を保つ（確認のたびに入れ替えて、読み上げとフォーカスを繰り返さない）
  const missing = viewAccess !== "denied" && lostKind === "missing"
  const refused = viewAccess !== "denied" && lostKind === "refused"
  // 通信の一時的な失敗：入力を残し、保存のボタンの近くの理由（FormActions の notice の先頭）に、理由と再試行を示す（Item 50。以前は
  // フォームの上に示し、現れると、押している欄と開いている一覧が動いた）
  const temporaryFailure = viewing && !lostKind && first !== null && detail.status === "error"
  const showName = viewing && first !== null && !lostKind
  // フォームを外したときは、知らせの見出しへフォーカスを移す（入力欄にあったフォーカスを <body> に落とさない）
  const blockedRef = React.useRef<HTMLDivElement>(null)
  // フォーカスが <body> にある場合だけ移す。開いていた確認の Dialog が閉じた後も確かめる（数フレームの間）
  const lost = refused || missing
  React.useEffect(() => {
    if (!lost) return
    // フレームの数ではなく時間（1 秒）で区切る（画面の更新の頻度が高い環境でも、Dialog の閉じる動きの後まで確かめる）
    const until = performance.now() + 1000
    let frame = 0
    const check = () => {
      const active = document.activeElement
      if (!active || active === document.body || !active.isConnected) {
        const heading = blockedRef.current?.querySelector<HTMLElement>('[role="heading"], h2')
        if (heading) {
          heading.tabIndex = -1
          heading.focus()
        }
        return
      }
      if (performance.now() < until) frame = requestAnimationFrame(check)
    }
    check()
    return () => cancelAnimationFrame(frame)
  }, [lost])
  // 回復した：フォームの最初の入力欄へフォーカスを戻す（フォーカスが <body> にある場合だけ）
  const pageRef = React.useRef<HTMLDivElement>(null)
  const wasLost = React.useRef(false)
  React.useEffect(() => {
    if (lost) {
      wasLost.current = true
      return
    }
    if (!wasLost.current || !first) return
    wasLost.current = false
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement
      if (!active || active === document.body || !active.isConnected) document.getElementById("record-edit-name")?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [lost, first])
  const unsettled = blocked ? blocked.unsettled : unsettledNow
  // 最初の取得から拒否された（入力がない）場合は、入力と「なくなった」に触れない
  const dirtyAtLoss = blocked ? blocked.dirty : formState.dirty
  const lostText =
    first === null ? "" : unsettled ? t("保存されたかを確かめられていません。閲覧できなくなったため、入力した内容と保存の結果は表示しません。") : dirtyAtLoss ? t("入力した内容は保存されていません。") : ""

  return (
    <PageLayout ref={pageRef} width="focused" data-testid="record-edit">
      <RecheckReturn
        checking={viewAccess === "pending" && !accessFailed(props.access.status)}
        unverified={viewAccess === "pending" && accessFailed(props.access.status)}
        hidden={viewAccess === "pending" || (first === null && !lostKind && detail.status !== "error")}
        conditions=""
        root={pageRef}
      />
      <PageHeader>
        <div className="basis-full">
          <RecordBreadcrumb items={showName ? [listLink, { ...detailLink, label: first.name }] : [listLink]} current={t("編集")} />
        </div>
        <PageHeaderContent>
          {/* 認可の確認中は、見出しに顧客の名前を入れない */}
          <PageHeaderTitle data-testid="record-edit-title">
            {/* 英語は動詞を先に置く（「Edit 富士見印刷株式会社」）。日本語の語順の訳を名前の後に付けない */}
            {showName ? (
              en ? (
                <>
                  <span className="whitespace-nowrap">Edit </span>
                  {first.name}
                </>
              ) : (
                <>
                  {first.name}
                  <span className="whitespace-nowrap">{t("を編集")}</span>
                </>
              )
            ) : (
              t("顧客を編集")
            )}
          </PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      {/* 回復の知らせの領域は、分岐の外に常に置き、文だけを入れ替える（挿入と同時の内容は読み上げられない場合がある） */}
      <p role="status" className="text-ui empty:hidden" data-testid="record-edit-recovered">
        {recoveredUnsettled && showName ? t("最新の内容を表示しています。閲覧できなかった間の保存が反映されたかは、この内容で確かめてください。") : ""}
      </p>
      {viewAccess === "denied" ? (
        <AccessState kind="forbidden" headingLevel={2} title={props.locale === "en" ? "Customer access denied" : undefined} description={t("顧客を閲覧する権限がありません。必要な場合は、組織の管理者に依頼してください。")} data-testid="record-edit-forbidden" />
      ) : missing ? (
        <div ref={blockedRef} className="[&_[role=heading]]:outline-none">
        <AccessState
          kind="not-found"
          headingLevel={2}
          title={t("顧客が見つかりません")}
          description={t(`削除されたか、閲覧できない顧客です。${lostText}`)}
          actions={
            <Button variant="secondary" nativeButton={false} render={<a href={listLink.href} onClick={listLink.onClick} />}>
              {t("顧客の一覧へ")}
            </Button>
          }
          data-testid="record-edit-missing"
        />
        </div>
      ) : refused ? (
        <div ref={blockedRef} className="[&_[role=heading]]:outline-none">
        <AccessState
          kind="forbidden"
          headingLevel={2}
          title={t("この顧客を表示できません")}
          description={first === null ? t("閲覧する権限がないか、この顧客を表示できません。") : t(`閲覧する権限がなくなったか、顧客を表示できなくなりました。${lostText}`)}
          actions={
            <Button variant="secondary" nativeButton={false} render={<a href={listLink.href} onClick={listLink.onClick} />}>
              {t("顧客の一覧へ")}
            </Button>
          }
          data-testid="record-edit-refused"
        />
        </div>
      ) : lostKind ? (
        // 閲覧できなくなった記録がある間は、認可の確認中でもフォームを作らない（最初の内容を描画しない。外した時点の文を保つ）
        <AccessPending access={props.access} subject="record" testId="record-edit" />
      ) : viewing && detail.status === "error" && !first ? (
        <DataRegionError retryLabel={t("再試行")} title={t("顧客の情報を取得できませんでした")} onRetry={reload} data-testid="record-edit-error" />
      ) : first ? (
        // 閲覧の権限を失った場合だけ作り直す（入力を表示しない）。認可の再確認や、編集の権限の変更では作り直さない
        // 取得し直しの失敗（temporaryFailure）は、フォームの上ではなく、操作の領域（FormActions）の理由の文に示す（EditForm）
        <EditForm key={`${scopeKey}:${first.id}`} {...props} record={first} latest={viewing ? latest : null} hidden={!viewing} reloadLatest={reload} latestFailed={viewing && (detail.status === "error" || detail.refreshFailed)} refreshFailed={temporaryFailure} onStateChange={setFormState} />
      ) : viewAccess === "pending" ? (
        <AccessPending access={props.access} subject="record" testId="record-edit" />
      ) : (
        <div className="flex flex-col gap-6" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-12 w-full" />
            </div>
          ))}
        </div>
      )}
    </PageLayout>
  )
}

const fieldKeys: (keyof CustomerValues)[] = ["name", "region", "ownerId", "contactName", "email", "phone", "note"]
const fieldLabels: Record<keyof CustomerValues, string> = { name: "会社名", region: "地域", ownerId: "担当者", contactName: "連絡先の氏名", email: "メールアドレス", phone: "電話番号", note: "メモ" }
const same = (a: unknown, b: unknown) => String(a ?? "").trim() === String(b ?? "").trim()

function EditForm(props: RecordEditProps & { record: CustomerRecord; latest: CustomerRecord | null; hidden: boolean; reloadLatest: () => void; latestFailed: boolean; refreshFailed: boolean; onStateChange: (state: { unknown: boolean; submitting: boolean; dirty: boolean }) => void }) {
  const t = usePageText()
  const locale = usePageLocale()
  const { scopeKey, record, latest, hidden, reloadLatest, latestFailed, refreshFailed, onStateChange, regionOptions, ownerOptions, ownerOptionsFailed, checkName, suggestRegion, save: saveRecord, confirmUnknown, conflictResolution = "none", onSaved, onCancel } = props
  const { toast } = useToast()
  const { pressProps, pressReason } = useBlockedPress()
  const edit = localizePermit(permitOf(props, "edit"), t)
  const fields = React.useMemo(() => customerFormFields(checkName, locale), [checkName, locale])
  const form = useFormState<CustomerValues>({ initialValues: valuesOfRecord(record), fields, scopeKey: `${scopeKey}:${record.id}`, requireChanges: true, locale })
  // 保存に使う版。保存に成功したら、サーバーが返した版に進める
  const version = React.useRef(record.version)
  // ほかの人の変更：保存されている内容（current）と、入力した値を分けて示す
  const [conflict, setConflict] = React.useState<{ current: CustomerRecord | null } | null>(null)
  const [saved, setSaved] = React.useState<{ record: CustomerRecord | null } | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [checking, setChecking] = React.useState(false)
  const unknown = form.status === "unknown"
  React.useEffect(() => {
    onStateChange({ unknown, submitting: form.submitting, dirty: form.isDirty })
  }, [unknown, form.submitting, form.isDirty, onStateChange])
  // 照会で保存を確かめたが、内容を受け取れなかった：取得し直した内容の版を、次の保存の基準にする
  const rebase = React.useRef(false)
  React.useEffect(() => {
    if (!rebase.current || !latest) return
    rebase.current = false
    version.current = latest.version
  }, [latest])
  // 編集の権限を失った：保存すると入力した内容で保存する、という前の知らせを消す
  React.useEffect(() => {
    if (!edit.allowed) setNotice(null)
  }, [edit.allowed])

  // 取得し直した内容が、保存に使う版より新しい：入力がなければ、新しい内容を基準にする。入力があれば、競合として示す
  React.useEffect(() => {
    if (!latest || latest.version <= version.current || form.submitting || unknown) return
    if (!form.isDirty) {
      version.current = latest.version
      form.reset(valuesOfRecord(latest))
      setNotice(t("ほかの人の変更を反映しました。"))
    } else setConflict({ current: latest })
  }, [latest?.version])
  // 競合の応答に、保存されている内容がなかった：利用者が「最新の内容を読み込む」を押した後に取得した内容で示す
  const [awaiting, setAwaiting] = React.useState(false)
  // 利用者が「最新の内容を読み込む」を押した後の失敗だけを示す（背景の取得し直しの失敗を、押す前に示さない）
  const [loadPressed, setLoadPressed] = React.useState(false)
  // 読み込みに失敗した：読み込み中のまま止めず、理由を示してもう一度読み込めるようにする
  React.useEffect(() => {
    if (awaiting && latestFailed) setAwaiting(false)
  }, [awaiting, latestFailed])
  React.useEffect(() => {
    if (!awaiting || !latest) return
    setAwaiting(false)
    setConflict((c) => (c ? { current: latest } : c))
  }, [latest])

  const submit = form.handleSubmit(
    async (_submitted, { values }): Promise<FormSaveResult<CustomerValues>> => {
      const allowed = localizePermit(permitLatest(props, "edit"), t)
      if (!allowed.allowed) return { status: "failed", formError: locale === "en" ? `${allowed.reason ? t(allowed.reason) : "Cannot edit this customer"}. Your input is still available.` : `${allowed.reason ?? "顧客を編集できません"}。入力した内容は残っています。` }
      setNotice(null)
      const result = await saveRecord({ id: record.id, expectedVersion: version.current, values })
      if (result.status === "success") {
        version.current = result.value.version
        setConflict(null)
        setSaved({ record: result.value })
        return { status: "success", values: valuesOfRecord(result.value) }
      }
      if (result.status === "conflict") {
        setConflict({ current: result.current })
        return { status: "invalid", formError: result.message }
      }
      if (result.status === "invalid") return result.fieldErrors ? { status: "invalid", fieldErrors: result.fieldErrors, formError: result.message } : { status: "invalid", formError: result.message }
      return { status: "failed", formError: result.message }
    },
    { onBlocked: (blockers) => blockers[0] && focusFormControl(`record-edit-${blockers[0].name}`) }
  )

  useUnsavedChanges({
    dirty: form.isDirty || unknown,
    saving: form.submitting,
    unknown,
    label: t("顧客の編集"),
    revision: form.revision,
    canSave: form.canSubmit && edit.allowed && conflict === null,
    onSave: () => submit(),
    onDiscard: form.discard,
  })

  // 保存した（照会で保存を確かめた）：未保存の変更の登録が更新された後に、元の画面へ戻る。保存中に変えた内容が残る場合は戻らない
  React.useEffect(() => {
    if (!saved) return
    if (form.isDirty) {
      setNotice(t("保存しました。保存中に変えた内容は、まだ保存していません。"))
      setSaved(null)
      return
    }
    // 認可を確かめ直している間は、通知に顧客の名前を入れない
    const viewingNow = viewAccessOf(props.access.latest(), props.permissions) === "allowed"
    toast({ variant: "success", title: saved.record && viewingNow ? t(`${saved.record.name}を保存しました`) : t("顧客を保存しました") })
    onSaved(saved.record)
  }, [saved])

  const check = async () => {
    if (checking || !unknown) return
    setChecking(true)
    try {
      const r = await confirmUnknown()
      if (r.state === "applied") {
        if (r.value) {
          version.current = r.value.version
          form.resolveUnknown({ saved: true, values: valuesOfRecord(r.value) })
        } else {
          form.resolveUnknown({ saved: true })
          rebase.current = true
          reloadLatest()
        }
        setSaved({ record: r.value })
      } else if (r.state === "rejected") {
        form.resolveUnknown({ saved: false })
        setNotice(t(`保存されていませんでした。${r.message}`))
      } else {
        form.resolveUnknown({ saved: false })
        setNotice(t("保存されていませんでした。もう一度保存できます。"))
      }
    } catch {
      toast({ variant: "destructive", title: t("保存されたかを確かめられませんでした"), description: t("時間をおいて、もう一度確かめてください。") })
    } finally {
      setChecking(false)
    }
  }

  // 競合の解決：入力した内容を残し、保存されている内容を新しい基準にする（入力と異なる項目が、未保存の変更として残る）
  const keepMine = () => {
    const current = conflict?.current
    if (!current) return
    const mine = form.values
    const base = form.baseline
    version.current = current.version
    form.reset(valuesOfRecord(current))
    // 利用者が変えた項目だけを、入力した値に戻す。利用者が変えていない項目は、ほかの人の変更を残す
    for (const k of fieldKeys) if (!same(mine[k], base[k]) && !same(mine[k], current[k])) form.setValue(k, mine[k] as never)
    setConflict(null)
    form.clearFormError()
    setNotice(t("保存されている内容を確かめました。入力した内容は残っています。保存すると、入力した内容で保存します。"))
  }
  const useTheirs = () => {
    const current = conflict?.current
    if (!current) return
    version.current = current.version
    form.reset(valuesOfRecord(current))
    setConflict(null)
    form.clearFormError()
    setNotice(t("保存されている内容に戻しました。"))
  }

  const errorRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (form.formError || conflict) errorRef.current?.scrollIntoView({ block: "nearest" })
  }, [form.formError, conflict])
  const canPress = form.canSubmit && edit.allowed && conflict === null
  // 3 つの値を比べる：編集を始めた基準値（baseline）、入力した値、保存されている値（current）。
  // 競合は、利用者もほかの人も変えた項目で、値が異なるもの。ほかの人だけが変えた項目は、競合にせず、保存されている値を残す
  const base = form.baseline
  const diff = conflict?.current ? fieldKeys.filter((k) => !same(form.values[k], base[k]) && !same(form.values[k], conflict.current![k])) : []
  const theirsOnly = conflict?.current ? fieldKeys.filter((k) => same(form.values[k], base[k]) && !same(base[k], conflict.current![k])) : []
  const display = (k: keyof CustomerValues, v: unknown) => {
    if (v === null || v === undefined || v === "") return t("未設定")
    if (k === "region") return labelOf(regionOptions, String(v))
    if (k === "ownerId") return ownerOptions?.find((o) => o.value === v)?.label ?? (conflict?.current?.ownerId === v ? (conflict.current.ownerName ?? t("未設定")) : t("選べないメンバー"))
    return String(v)
  }

  // 閲覧の権限を確かめている間は、入力欄（顧客の内容を含む）を描画しない。フォームの状態（入力と保存の処理）は保つ
  if (hidden) return <AccessPending access={props.access} subject="record" testId="record-edit" inputKept={form.isDirty} />
  return (
    <form
      noValidate
      onSubmit={(e) => {
        // ほかの人の変更を確かめるまで、Enter を含めて送信しない
        if (conflict) return e.preventDefault()
        void submit(e)
      }}
      onKeyDown={(e) => (conflict ? undefined : submitOnEnter(e, () => submit()))}
      className="flex min-w-0 flex-col gap-8"
      data-testid="record-edit-form"
      data-status={form.status}
      data-dirty={form.isDirty || undefined}
    >
      <CustomerFormFields form={form} idPrefix="record-edit" regionOptions={regionOptions} ownerOptions={ownerOptions} ownerOptionsFailed={ownerOptionsFailed} restricted={record.restricted} suggestRegion={suggestRegion} />

      {conflict ? (
        <Alert ref={errorRef} variant="warning" role="alert" className="scroll-mb-40" data-testid="record-edit-conflict">
          <AlertTitle>{t("ほかの人がこの顧客を変更しました")}</AlertTitle>
          <AlertDescription>
            {conflict.current
              ? `${diff.length > 0 ? t("あなたとほかの人が、同じ項目を異なる値に変えました。どちらを残すかを決めてから保存してください。") : t("あなたが変えた項目は、ほかの人の変更と重なっていません。")}${theirsOnly.length > 0 ? locale === "en" ? ` The other person's changes to ${theirsOnly.map((k) => t(fieldLabels[k])).join(", ")} will be kept.` : t(`${theirsOnly.map((k) => fieldLabels[k]).join("、")}は、ほかの人の変更を残します。`) : ""}`
              : t("保存されている内容を受け取れませんでした。最新の内容を読み込んで、入力した内容と比べてください。入力した内容は残っています。")}
          </AlertDescription>
          {conflict.current && diff.length + theirsOnly.length > 0 && (
            // 狭い画面でも値が切れないよう、表ではなく、項目ごとに「保存されている内容」と「あなたが入力した内容」を縦に並べる
            <dl className="col-span-full mt-3 flex flex-col gap-4 text-ui" data-testid="record-edit-conflict-diff">
              {[...diff, ...theirsOnly].map((k) => (
                <div key={k} className="flex flex-col gap-1">
                  <dt className="font-medium text-foreground">{t(fieldLabels[k])}</dt>
                  <dd className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
                    <span className="text-muted-foreground">{t("保存されている内容")}</span>
                    <span className="[overflow-wrap:anywhere]">{display(k, conflict.current![k])}</span>
                    <span className="text-muted-foreground">{t("あなたが入力した内容")}</span>
                    <span className="[overflow-wrap:anywhere]">{diff.includes(k) ? display(k, form.values[k]) : t("変更していません（保存されている内容を残します）")}</span>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {!conflict.current && loadPressed && latestFailed && !awaiting && (
            <p className="col-span-full text-ui text-destructive" data-testid="record-edit-load-latest-failed">
              {t("最新の内容を読み込めませんでした。時間をおいて、もう一度読み込んでください。")}
            </p>
          )}
          {/* 狭い画面でも、ボタンを枠の外に出さない（全幅で縦に並べ、文字を折り返す） */}
          <AlertAction className="col-span-full flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center [&_button]:h-auto [&_button]:min-h-8 [&_button]:whitespace-normal">
            {!conflict.current && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={awaiting}
                onClick={() => {
                  setLoadPressed(true)
                  setAwaiting(true)
                  reloadLatest()
                }}
                data-testid="record-edit-load-latest"
              >
                {t("最新の内容を読み込む")}
              </Button>
            )}
            {conflict.current && (conflictResolution === "overwrite" || diff.length === 0) && (
              <Button type="button" size="sm" variant="secondary" onClick={keepMine} data-testid="record-edit-keep-mine">
                {diff.length > 0 ? t("入力した内容を残す") : t("ほかの人の変更と合わせる")}
              </Button>
            )}
            {conflict.current && (
              <Button type="button" size="sm" variant="secondary" onClick={useTheirs} data-testid="record-edit-use-theirs">
                {t("保存されている内容にする（入力を破棄）")}
              </Button>
            )}
          </AlertAction>
        </Alert>
      ) : (
        form.formError && (
          <Alert ref={errorRef} variant={unknown ? "warning" : "destructive"} role="alert" className="scroll-mb-40" data-testid="record-edit-error-message">
            <AlertTitle>{unknown ? t("保存されたかを確かめられていません") : t("保存できませんでした")}</AlertTitle>
            <AlertDescription>{unknown ? t("応答を受け取れませんでした。保存されている場合があります。「保存されたかを確認」で確かめてから、必要な場合だけもう一度保存してください。") : form.formError}</AlertDescription>
            {unknown && (
              <AlertAction>
                <Button type="button" size="sm" variant="secondary" loading={checking} onClick={() => void check()} data-testid="record-edit-check">
                  {t("保存されたかを確認")}
                </Button>
              </AlertAction>
            )}
          </Alert>
        )
      )}
      {!edit.allowed && edit.presentation.mode !== "hidden" && edit.presentation.reason?.kind === "authorization" && (
        // 入力の途中で編集の権限を失った：入力は残し、保存できないことを、保存のボタンの近くだけでなくフォームの中で示す
        <RestrictionNotice
          restriction="authorization"
          title={t("この顧客を編集する権限がありません")}
          description={t("入力した内容は残っていますが、保存できません。必要な場合は、組織の管理者に権限を依頼してください。")}
          data-testid="record-edit-permission-lost"
        />
      )}
      <p role="status" className="text-ui empty:hidden" data-testid="record-edit-status">
        {notice}
      </p>

      <FormActions
        {...pressProps}
        sticky
        notice={
          <>
            {/*
              通信の一時的な失敗（最新の内容を取得し直せなかった）。入力を残し、理由と再試行を示す。フォームの上に入れると、入力欄と、
              開いている一覧（担当者など）が押している間に動き、別の候補が選ばれた（Item 50。5 回のうち 5 回）。操作の領域は、文が
              増えてもボタンと入力欄を動かさない（FormActions）
            */}
            {refreshFailed && (
              <DataRegionError retryLabel={t("再試行")} variant="warning" title={t("最新の内容を取得できませんでした")} description={t("入力した内容は残っています。保存すると、サーバーがほかの人の変更を確かめます。")} onRetry={reloadLatest} data-testid="record-edit-refresh-failed" />
            )}
            <SaveBlockerNotice
              className={refreshFailed ? "[&:has(>:not(.sr-only))]:mt-3" : undefined}
              locale={locale}
              id="record-edit-notice"
              blockers={form.blockers}
              reason={unknown ? "unknown" : form.submitting ? "submitting" : form.composing ? "composing" : undefined}
              unchanged={form.unchanged}
              detail
              onFocusField={(name) => focusFormControl(`record-edit-${name}`)}
            />
            {conflict && (
              <p id="record-edit-conflict-reason" className="text-ui text-muted-foreground">
                {conflictResolution === "overwrite" || diff.length === 0 ? t("残す内容を選ぶと保存できます") : t("入力した内容では保存できません。保存されている内容にしてから、もう一度変更してください")}
              </p>
            )}
            {!edit.allowed && edit.reason && (
              <BlockedReason id="record-edit-blocked" kind={restrictionKindOf(edit)} data-testid="record-edit-blocked">
                {edit.reason}
              </BlockedReason>
            )}
          </>
        }
      >
        <Button type="button" variant="secondary" onClick={onCancel} disabled={form.submitting} data-testid="record-edit-cancel">
          {t("キャンセル")}
        </Button>
        <Button
          type="submit"
          loading={form.submitting}
          disabled={!canPress}
          focusableWhenDisabled
          aria-describedby={["record-edit-notice", conflict ? "record-edit-conflict-reason" : null, !edit.allowed && edit.reason ? "record-edit-blocked" : null].filter(Boolean).join(" ")}
          data-testid="record-edit-submit"
        >
          {t("保存する")}
        </Button>
      </FormActions>
      {pressReason}
    </form>
  )
}
