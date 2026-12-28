"use client"

import * as React from "react"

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
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { AccessState } from "@/patterns/access-state"
import { Section, SectionDescription, SectionHeader, SectionHeading, SectionTitle } from "@/patterns/section-layout"
import { settingAccess } from "@/patterns/setting-resolve"
import { useInstantSettings, useSettingsForm, type MaybeVersioned, type SaveContext, type SaveErrorText, type SettingVersion } from "@/patterns/setting-save"
import { SettingRow, SettingSaveStatus } from "@/patterns/setting-status"

import { NotificationMatrix, notificationItemLabel, notificationKey, type NotificationChannelItem, type NotificationTypeItem } from "./notification-matrix"
import {
  allowedNow,
  halfHourTimes,
  useFetchedSettingsSync,
  withCurrentTime,
  type PreferenceItem,
  contentAccess,
  englishPendingAccessTexts,
  englishSaveMessages,
  englishSaveStatusTexts,
  pendingAccessTexts,
  SettingsFormFooter,
  SettingsLoadState,
  SettingsPage,
  statusSentence,
  unresolvedAccess,
  useSettingsFormUnsaved,
  type SettingsAccess,
  type SettingsLoad,
  type SettingsNavigation,
} from "./settings-frame"

// Flow Design Pages / Settings / Organization Settings
// 選んでいる組織の設定。すべてのメンバーに適用される。定義は docs/web/pages/organization-settings.md を参照。
//
// 保存の単位
// - 組織の情報（名前、タイムゾーン、週の始まり、会計年度の開始月、業務時間）：明示的な保存（useSettingsForm。版を照合する）。
// - 組織の標準（メンバーが個人で選んでいない場合に使う値：表示言語、通知の受け取り方）：項目ごとの即時保存（useInstantSettings）。
//   メンバーの個人の設定は、組織の標準より優先する（個人の上書き）。
// - セキュリティのポリシー（メンバーが個人の設定で変えられない値）：項目ごとの即時保存。規制を強める変更は、保存の前に影響を確かめる。
//
// 閲覧と変更
// - 閲覧の権限（view）がなければ、内容を示さない（理由を示す）。変更の権限（edit）がなければ、値を文字で示し、操作を置かない。
// - セキュリティのポリシーは、変更の権限がある利用者だけに示す（機密の設定の存在を、変更できない利用者に示さない）。
// - 最新の権限を確認していない間は、保護された値を表示せず（入力中の内容は残す）、変更を送らない。操作の直前に、最新の権限で判断し直す。
// - サーバーが権限不足で拒否したら、onPermissionDenied で製品が権限を取り直す。権限を失った後も、保存されていないことを示す。
//
// この Page が持たないもの（製品の責務）
// - 取得と保存の API、実際の認可、権限の取り直し、項目と選択肢の定義（タイムゾーン、標準の項目、ポリシー）。
// - メンバーとロールの管理（Administration の画面。カテゴリの一覧から移動する）。組織の削除などの重大な操作は、提供する場合だけ、
//   通常の設定から分けて、対象の名前の入力や再認証で確かめる形で製品が加える（この Page は、提供していない操作の入口を置かない）。

export type OrganizationBasics = {
  name: string
  timeZone: string
  weekStartsOn: number
  fiscalYearStartMonth: number
  businessHours: { start: string; end: string }
}

/** セキュリティのポリシーの 1 項目（オン・オフ）。enableConfirm を渡すと、オンにする前に影響を確かめる（規制を強める変更） */
export type PolicyItem = {
  key: string
  label: string
  description?: string
  enableConfirm?: { title: string; description: string; confirmLabel: string }
}

export type OrganizationRecord = {
  basics: OrganizationBasics
  version: SettingVersion
  standards: { values: Record<string, string>; versions: Record<string, SettingVersion> }
  policies: { values: Record<string, boolean>; versions: Record<string, SettingVersion> }
  /** 組織の標準の通知の受け取り方。null は、製品の標準を使う */
  notificationDefaults: { values: Record<string, boolean | null>; versions: Record<string, SettingVersion> }
  /** 製品の標準の通知の受け取り方 */
  productNotificationDefaults: Record<string, boolean>
}

export type OrganizationSettingsProps = {
  locale?: "ja" | "en"
  navigation: SettingsNavigation
  context?: React.ReactNode
  /** 組織の名前。画面には表示しない（どの組織の設定かは、ナビゲーションのグループの名前で示す）。以前の版との互換のために受け取る */
  workspaceName?: string
  /** 保存の単位のスコープ（利用者と組織）。権限の版は含めない（権限の変更だけで、入力を失わない） */
  scopeKey: string
  /** 権限の取得の状態（useAccess）。閲覧と変更の判断、操作の直前の判断に使う */
  access: SettingsAccess
  /** 権限を取得できなかった場合に、もう一度取得する（useAccess の reload） */
  onRetryAccess?: () => void
  /** 組織の情報、タイムゾーン、業務時間の補足（何に使われるか。製品が決める） */
  descriptions?: { basics?: string; timeZone?: string; businessHours?: string }
  /** 閲覧と変更に必要な権限（製品のデータ） */
  viewPermissions: readonly string[]
  editPermissions: readonly string[]
  organization: SettingsLoad<OrganizationRecord>
  timeZoneOptions: readonly { value: string; label: string }[]
  standardItems: readonly PreferenceItem[]
  policyItems: readonly PolicyItem[]
  notificationTypes: readonly NotificationTypeItem[]
  notificationChannels: readonly NotificationChannelItem[]
  /** 無効にできない通知（製品の必須）。キーは `${種類}.${チャネル}`、値は理由 */
  mandatoryNotifications: Record<string, string>
  /** ポリシーがオンの間、オンに固定される通知（キー、ポリシー、理由） */
  policyNotificationLocks: readonly { key: string; policy: string; reason: string }[]
  saveBasics: (values: OrganizationBasics, context: SaveContext) => Promise<MaybeVersioned<OrganizationBasics>>
  verifyBasics: (context: { signal: AbortSignal }) => Promise<MaybeVersioned<OrganizationBasics>>
  saveStandard: (key: string, value: string, context: SaveContext) => Promise<MaybeVersioned<string>>
  verifyStandard: (key: string, context: { signal: AbortSignal }) => Promise<MaybeVersioned<string>>
  savePolicy: (key: string, value: boolean, context: SaveContext) => Promise<MaybeVersioned<boolean>>
  verifyPolicy: (key: string, context: { signal: AbortSignal }) => Promise<MaybeVersioned<boolean>>
  saveNotificationDefault: (key: string, value: boolean | null, context: SaveContext) => Promise<MaybeVersioned<boolean | null>>
  verifyNotificationDefault: (key: string, context: { signal: AbortSignal }) => Promise<MaybeVersioned<boolean | null>>
  /** 保存が権限不足で拒否された。製品が最新の権限を取り直す */
  onPermissionDenied?: () => void
  /** バリデーションで拒否された理由。Profile Settings の describeError と同じ */
  describeError?: (error: unknown) => SaveErrorText | undefined
}

const noEditReason = "組織の設定を変更する権限がありません。変更が必要な場合は、管理者に依頼してください。"
const weekdayLabels = ["日曜日", "月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日"]
const monthLabels = Array.from({ length: 12 }, (_, i) => `${i + 1}月`)

/** 操作の直前に最新の権限を確かめる。許可されない場合は送らずに、確定した失敗として扱う（処理されていない） */
/**
 * 保存の直前の権限の確認で、送らなかった。short は見える短い文（原因だけ。権限の確認中と、権限がない場合を見分けられるようにする）。
 * short は状態の場所（保存の後に現れうる既定の文のうち、いちばん長い「保存しました」「Checking…」の幅）に収まる長さにする。収まらない
 * 場合は、既定の失敗の文と全文を開くボタンになり、原因を見分けられない（PR #132 の独立レビュー S1 で、既定の文と合わせて短くした）
 */
class NotSentError extends Error {
  readonly outcome = "failed"
  // 引数の readonly（parameter property）は使わない。利用者の Vite の既定（erasableSyntaxOnly）で型の確認が失敗する
  readonly short: string
  constructor(message: string, short: string) {
    super(message)
    this.short = short
  }
}

/** 設定の項目の名前の要素。通知の表のセルでは、その行の種類の名前（チャネルの名前は、広い領域では見えない） */
function settingNameOf(row: HTMLElement | null | undefined) {
  const own = row?.querySelector("[data-slot=field-legend], [data-slot=setting-row-label], [data-slot=field-label]")
  const group = own ? null : row?.closest("[role=group][aria-labelledby]")
  return own ?? (group && document.getElementById(group.getAttribute("aria-labelledby")!))
}

export function OrganizationSettings(props: OrganizationSettingsProps) {
  const { navigation, context, organization, access, viewPermissions, editPermissions } = props
  const en = props.locale === "en"
  const content = contentAccess(access, viewPermissions, editPermissions)
  // 最新の権限を確認している間（pending）は、直前に確認できた変更の可否で、フォームを保つ（入力中の内容を消さない）。
  // この間は、内容を表示せず（hidden と inert）、保存も送らない（unresolved）
  const [settled, setSettled] = React.useState({ scope: props.scopeKey, editable: content.mode === "edit" })
  if (content.mode !== "pending" && (settled.scope !== props.scopeKey || settled.editable !== (content.mode === "edit"))) {
    setSettled({ scope: props.scopeKey, editable: content.mode === "edit" })
  }
  const editable = content.mode === "pending" && settled.scope === props.scopeKey ? settled.editable : content.mode === "edit"
  const unresolved = unresolvedAccess(access)
  const pending = content.mode === "pending" ? content.status : null

  // 権限を失ったことを、閲覧だけの表示に変わった後も示す（入力していた内容は保存されていない）。同じスコープの中の変化だけを示す
  const [lost, setLost] = React.useState<string | null>(null)
  const previous = React.useRef({ scope: props.scopeKey, editable })
  // 保存の直前の権限の確認で、変更を送らなかった（その項目の状態は、内容が閲覧だけに変わると見えなくなるため、lost で伝える）。
  // 権限の確認が終わった時点で、lost に使うか、消す
  const notSent = React.useRef(false)
  const onNotSent = React.useCallback(() => {
    notSent.current = true
  }, [])
  React.useEffect(() => {
    const p = previous.current
    if (content.mode === "pending") return
    if (p.scope === props.scopeKey && p.editable && !editable) {
      setLost(
        notSent.current
          ? en
            ? "Your role changed, so you can no longer edit organization settings. Your last change and any unsaved changes were not applied."
            : "あなたのロールが変更されたため、組織の設定を変更できなくなりました。直前の変更と、保存していない変更は反映されていません。"
          : en
            ? "Your role changed, so you can no longer edit organization settings. Unsaved changes were not applied."
            : "あなたのロールが変更されたため、組織の設定を変更できなくなりました。保存していない変更は反映されていません。"
      )
    } else if (p.scope !== props.scopeKey || editable) setLost(null)
    notSent.current = false
    previous.current = { scope: props.scopeKey, editable }
  }, [props.scopeKey, editable, content.mode, en])

  // 内容を隠す間（最新の権限の確認中）のフォーカス。内容の中にフォーカスがあった場合は、確認中の文へ移し、
  // 確認が終わって同じ項目が表示されていれば、その項目へ戻す（利用者が操作していない出来事で、入力の位置を失わせない）
  const contentRef = React.useRef<HTMLDivElement>(null)
  const pendingRef = React.useRef<HTMLParagraphElement>(null)
  const lostRef = React.useRef<HTMLDivElement>(null)
  // 戻す先：フォーカスしていた要素（内容はアンマウントしないため、要素のまま保持する）と、その項目
  const restoreTo = React.useRef<{ element: HTMLElement | null; id: string | null } | null>(null)
  /** 内容の外（確認の Dialog）にあったフォーカスを、確認中の文へ移し、確認の後に戻す先を記録する */
  const rememberFocus = React.useCallback((id: string, element: HTMLElement | null = null) => {
    restoreTo.current = { element, id }
    window.requestAnimationFrame(() => pendingRef.current?.focus({ preventScroll: true }))
  }, [])
  const hiding = pending !== null && organization.status === "ready"
  React.useLayoutEffect(() => {
    if (!hiding) return
    const active = document.activeElement
    if (active instanceof HTMLElement && contentRef.current?.contains(active)) {
      restoreTo.current = { element: active, id: active.closest("[data-setting-id]")?.getAttribute("data-setting-id") ?? null }
      pendingRef.current?.focus({ preventScroll: true })
    }
  }, [hiding])
  React.useEffect(() => {
    if (hiding || !restoreTo.current) return
    const { element, id } = restoreTo.current
    restoreTo.current = null
    // 権限の知らせの表示（lost）が描画された後に判断する
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement
      if (active && active !== document.body && active !== pendingRef.current) return
      const shown = (el: Element | null | undefined): el is HTMLElement => el instanceof HTMLElement && el.isConnected && el.getClientRects().length > 0
      const row = id ? contentRef.current?.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(id)}"]`) : null
      // 要素を記録していない場合（確認の Dialog を閉じた）は、その項目の値を変える操作が、利用者が選んだ操作。保存の状態のボタンは含めない
      const chosen = element ?? row?.querySelector<HTMLElement>("[role=switch], [role=combobox], input:not([type=hidden])")
      // 選んだ操作が表示されていれば、その操作へ。なければ、権限の知らせ、項目の名前、画面の見出しの順。項目のほかの操作へは移さない
      // （続けて押したキーで、設定が変わる）
      const target = [chosen, lostRef.current, settingNameOf(row), document.querySelector("[data-settings-heading]")].find(shown)
      if (target && target !== chosen && !target.hasAttribute("tabindex")) target.tabIndex = -1
      target?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [hiding])

  let body: React.ReactNode
  if (content.mode === "hidden") {
    body = (
      <AccessState
        kind="forbidden"
        headingLevel={3}
        title={en ? "You do not have permission to view organization settings" : "組織の設定を閲覧する権限がありません"}
        description={en ? "Ask an organization administrator for view permission if needed." : "必要な場合は、組織の管理者に閲覧の権限を依頼してください。"}
        data-testid="organization-forbidden"
      />
    )
  } else if (organization.status !== "ready" && (pending === "error" || pending === "stale")) {
    // 権限を取得できなかった：内容を取得しないため、読み込み中のままにせず、理由ともう一度取得する操作を示す
    body = (
      <div className="flex flex-col items-start gap-3">
        <p role="status" className="text-ui text-muted-foreground" data-testid="organization-pending">
          {(en ? englishPendingAccessTexts : pendingAccessTexts)[pending]}
        </p>
        {props.onRetryAccess && (
          <Button variant="outline" onClick={props.onRetryAccess} data-testid="organization-retry-access">
            {en ? "Try again" : "もう一度確認"}
          </Button>
        )}
      </div>
    )
  } else if (organization.status !== "ready") {
    body = <SettingsLoadState load={organization} title={en ? "Organization settings" : "組織の設定"} rows={5} locale={props.locale} />
  } else {
    body = (
      <>
        {pending && (
          <div className="flex flex-col items-start gap-3">
            <p ref={pendingRef} tabIndex={-1} role="status" className="text-ui text-muted-foreground outline-none" data-testid="organization-pending">
              {(en ? englishPendingAccessTexts : pendingAccessTexts)[pending]}
            </p>
            {(pending === "error" || pending === "stale") && props.onRetryAccess && (
              <Button variant="outline" onClick={props.onRetryAccess} data-testid="organization-retry-access">
                {en ? "Try again" : "もう一度確認"}
              </Button>
            )}
          </div>
        )}
        {/* 最新の権限を確認していない間は、保護された値を表示しない。入力中の内容を残すため、アンマウントせず、表示と操作の対象から外す */}
        <div ref={contentRef} className="flex flex-col gap-12" hidden={pending !== null} inert={pending !== null} data-testid="organization-content">
          <OrganizationContent key={props.scopeKey} {...props} record={organization.value} editable={editable} unresolved={unresolved} rememberFocus={rememberFocus} onNotSent={onNotSent} />
        </div>
      </>
    )
  }

  return (
    <SettingsPage
      navigation={navigation}
      categoryId="organization"
      title={en ? "Organization" : "組織"}
      locale={props.locale}
      context={context}
      // どの組織の設定かは、ナビゲーションのグループの名前（「組織の設定（組織の名前）」）で示す。対象の文は置かない
      notice={
        lost ? (
          // 権限の変更は、利用者の操作と関係なく起きるため、読み上げる（フォームが閲覧だけに変わり、フォーカスがなくなる場合は、ここへ移す）
          <Alert ref={lostRef} tabIndex={-1} variant="warning" role="alert" className="outline-none" data-testid="organization-lost">
            <AlertDescription>{lost}</AlertDescription>
          </Alert>
        ) : (
          content.mode === "read-only" && (
            // 変更できない理由は、見出しの直後に 1 回だけ示す（項目ごとに繰り返さない）
            <p className="text-ui text-muted-foreground" data-testid="basics-readonly-reason">
              {noEditReason}
            </p>
          )
        )
      }
      data-testid="organization-settings"
    >
      {body}
    </SettingsPage>
  )
}

type ContentProps = OrganizationSettingsProps & {
  record: OrganizationRecord
  /** 保存の直前の権限の確認で、変更を送らなかった（権限の知らせ lost が、その変更も反映していないと伝える） */
  onNotSent: () => void
  editable: boolean
  unresolved: ReturnType<typeof unresolvedAccess>
  /** 内容の外のフォーカスを、確認中の文へ移し、確認の後に戻す項目を記録する */
  rememberFocus: (settingId: string, element?: HTMLElement | null) => void
}

function OrganizationContent(props: ContentProps) {
  return (
    <>
      <BasicsSection {...props} />
      <StandardsSection {...props} />
      {/* 機密の設定：変更の権限がある利用者だけに示す */}
      {props.editable && <PoliciesSection {...props} />}
    </>
  )
}

/**
 * 保存の直前に、最新の権限を確かめる（描画の時点の判断だけに頼らない）。unit は保存の単位（即時保存は表示を元に戻し、
 * 明示的な保存は入力を残す。全文で、表示がどうなったかを正しく伝える）
 */
function useGuardedSave(props: ContentProps, unit: "instant" | "form") {
  const { access, editPermissions, onNotSent, locale } = props
  return React.useCallback(
    <T,>(send: () => Promise<T>): Promise<T> => {
      if (!allowedNow(access, { permissions: editPermissions })) {
        const en = locale === "en"
        onNotSent()
        // 文は、利用者が見る時点（確認が終わった後）でも正しい過去の出来事として書く。確認中の間は内容を隠すため、
        // 「確認中」と示しても、見える時には確認は終わっている（Item 43 の独立レビュー L1）
        const after = unit === "instant" ? (en ? " The previous setting was restored. Change it again." : "元の設定に戻しました。もう一度変更してください。") : en ? " Your entries are still here. Save again." : "入力した内容は残っています。もう一度保存してください。"
        return Promise.reject(
          access && unresolvedAccess(access.latest())
            ? new NotSentError(`${en ? "This change was not sent because your permissions were being checked." : "最新の権限を確認していたため、この変更は送っていません。"}${after}`, en ? "Not sent" : "未送信")
            : // 権限がない場合は、同じ描画で内容が閲覧だけに変わり、この状態は見えない。権限の知らせ（lost）が、この変更を反映していないことを伝える
              new NotSentError(`${en ? "This change was not sent because you do not have permission to change organization settings." : "組織の設定を変更する権限がないため、この変更は送っていません。"}${after}`, en ? "No access" : "権限なし")
        )
      }
      return send()
    },
    [access, editPermissions, onNotSent, locale, unit]
  )
}

const onDenied = (props: OrganizationSettingsProps) => (state: { state: string; cause?: string }) => {
  if (state.state === "forbidden" || (state.state === "unknown" && state.cause === "forbidden")) props.onPermissionDenied?.()
}

/**
 * 最新の権限を確認している間は、開いている Select の一覧（Portal。内容を隠す inert の外にある）を閉じる。
 * 閉じた後は、隠したトリガーへフォーカスを戻せないため、確認中の文へ移し、確認の後にその項目へ戻す
 */
function useSelectsClosedWhileUnresolved(unresolved: ContentProps["unresolved"], rememberFocus: ContentProps["rememberFocus"]) {
  const [openKey, setOpenKey] = React.useState<string | null>(null)
  const [closedFor, setClosedFor] = React.useState<string | null>(null)
  // 一覧を開いたトリガー（確認の後に、同じ操作へフォーカスを戻す。1 つの項目に 2 つの操作がある場合も）
  const trigger = React.useRef<HTMLElement | null>(null)
  if (unresolved !== null && openKey !== null) {
    setClosedFor(openKey)
    setOpenKey(null)
  }
  React.useEffect(() => {
    if (!closedFor) return
    // キーは「項目の data-setting-id|操作」。戻す先は、その項目
    rememberFocus(closedFor.split("|")[0], trigger.current)
    setClosedFor(null)
  }, [closedFor, rememberFocus])
  return (key: string) => ({
    open: openKey === key && unresolved === null,
    onOpenChange: (open: boolean) => {
      if (open && document.activeElement instanceof HTMLElement) trigger.current = document.activeElement
      setOpenKey(open && unresolved === null ? key : null)
    },
  })
}

// ---------------------------------------------------------------- 組織の情報（明示的な保存）

function BasicsSection(props: ContentProps) {
  const { record, editable, timeZoneOptions } = props
  const en = props.locale === "en"
  const days = en ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] : weekdayLabels
  const months = en ? Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat("en-US", { month: "long" }).format(new Date(2024, i, 1))) : monthLabels
  const zoneLabel = (z: string) => timeZoneOptions.find((o) => o.value === z)?.label ?? z
  return (
    <Section data-setting-section="basics">
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>{en ? "Organization details" : "組織の情報"}</SectionTitle>
          {props.descriptions?.basics && <SectionDescription>{props.descriptions.basics}</SectionDescription>}
        </SectionHeading>
      </SectionHeader>
      {editable ? (
        <BasicsForm {...props} />
      ) : (
        <div className="flex max-w-[40rem] flex-col gap-6" data-testid="basics-readonly">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-4 @md/page:grid-cols-[12rem_minmax(0,1fr)]">
            {(
              [
                [en ? "Organization name" : "組織の名前", record.basics.name, "org-name"],
                [en ? "Time zone" : "タイムゾーン", zoneLabel(record.basics.timeZone), "org-time-zone"],
                [en ? "Week starts on" : "週の始まり", days[record.basics.weekStartsOn] ?? "", "org-week-start"],
                [en ? "Fiscal year starts in" : "会計年度の開始月", months[record.basics.fiscalYearStartMonth - 1] ?? "", "org-fiscal-year"],
                [en ? "Business hours" : "業務時間", `${record.basics.businessHours.start}${en ? "–" : "〜"}${record.basics.businessHours.end}`, "org-business-hours"],
              ] as const
            ).map(([label, value, id]) => (
              <div key={id} className="contents" data-setting-id={id}>
                <dt className="text-ui font-medium">{label}</dt>
                <dd className="text-body [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Section>
  )
}

function BasicsForm(props: ContentProps) {
  const { record, scopeKey, saveBasics, verifyBasics, timeZoneOptions, describeError, unresolved } = props
  const en = props.locale === "en"
  const days = en ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] : weekdayLabels
  const months = en ? Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat("en-US", { month: "long" }).format(new Date(2024, i, 1))) : monthLabels
  const id = React.useId()
  const guarded = useGuardedSave(props, "form")
  const form = useSettingsForm<OrganizationBasics>({
    values: record.basics,
    version: record.version,
    scopeKey,
    save: (values, context) => guarded(() => saveBasics(values, context)),
    verify: verifyBasics,
    requireChanges: true,
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    describe: (error, kind) => (error instanceof NotSentError ? { message: error.message, short: error.short } : kind === "invalid" ? describeError?.(error) : undefined),
    messages: en ? englishSaveMessages : undefined,
    onSettled: onDenied(props),
  })
  const v = form.values
  const nameEmpty = v.name.trim() === ""
  const hoursInvalid = v.businessHours.start >= v.businessHours.end
  const blocked = unresolved ? en ? "Wait until current permissions are verified before saving." : "最新の権限を確認できるまで、保存できません。" : nameEmpty ? en ? "Enter an organization name." : "組織の名前を入力してください。" : hoursInvalid ? en ? "Business hours must start before they end." : "業務時間は、開始を終了より前の時刻にしてください。" : null
  // 送らない入力は、移動の確認の「保存して移動」でも送らない。最新の権限も、送る直前に確かめる
  useSettingsFormUnsaved({ label: en ? "Organization details" : "組織の情報", form, values: form.values, canSave: blocked === null, beforeSave: () => allowedNow(props.access, { permissions: props.editPermissions }) })
  const selectOpen = useSelectsClosedWhileUnresolved(unresolved, props.rememberFocus)
  const select = (key: string, label: string, value: string, items: readonly { value: string; label: string }[], onChange: (v: string) => void, note?: string) => (
    <Field data-setting-id={key}>
      <FieldLabel id={`${id}-${key}`}>{label}</FieldLabel>
      <Select items={items} value={value} onValueChange={(next) => next != null && onChange(String(next))} {...selectOpen(key)}>
        <SelectTrigger aria-labelledby={`${id}-${key}`} aria-describedby={note ? `${id}-${key}-note` : undefined} className="w-64 max-w-full" data-testid={key}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {note && <FieldDescription id={`${id}-${key}-note`}>{note}</FieldDescription>}
    </Field>
  )
  const zones = timeZoneOptions.some((o) => o.value === v.timeZone) ? timeZoneOptions : [...timeZoneOptions, { value: v.timeZone, label: v.timeZone }]
  const hours = (current: string) => withCurrentTime(halfHourTimes, current).map((h) => ({ value: h, label: h }))
  return (
    <form
      noValidate
      className="flex max-w-[40rem] flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault()
        if (!blocked) void form.submit()
      }}
      data-testid="basics-form"
    >
      <FieldGroup>
        <Field data-invalid={nameEmpty || undefined} data-setting-id="org-name">
          <FieldLabel htmlFor={`${id}-name`}>{en ? "Organization name" : "組織の名前"}</FieldLabel>
          <Input
            id={`${id}-name`}
            value={v.name}
            autoComplete="organization"
            aria-invalid={nameEmpty || undefined}
            aria-describedby={nameEmpty ? `${id}-name-error` : undefined}
            onChange={(e) => form.setValue("name", e.target.value)}
            className="max-w-sm"
            data-testid="org-name-input"
          />
          {nameEmpty && <FieldError id={`${id}-name-error`}>{en ? "Enter an organization name" : "組織の名前を入力してください"}</FieldError>}
        </Field>
        {select("org-time-zone", en ? "Time zone" : "タイムゾーン", v.timeZone, zones, (z) => form.setValue("timeZone", z), props.descriptions?.timeZone)}
        {select(
          "org-week-start",
          en ? "Week starts on" : "週の始まり",
          String(v.weekStartsOn),
          days.map((l, i) => ({ value: String(i), label: l })),
          (d) => form.setValue("weekStartsOn", Number(d))
        )}
        {select(
          "org-fiscal-year",
          en ? "Fiscal year starts in" : "会計年度の開始月",
          String(v.fiscalYearStartMonth),
          months.map((l, i) => ({ value: String(i + 1), label: l })),
          (m) => form.setValue("fiscalYearStartMonth", Number(m))
        )}
        <FieldSet data-setting-id="org-business-hours">
          <FieldLegend variant="label">{en ? "Business hours" : "業務時間"}</FieldLegend>
          {props.descriptions?.businessHours && (
            <p id={`${id}-hours-note`} className="text-ui text-muted-foreground">
              {props.descriptions.businessHours}
            </p>
          )}
          <div className="flex flex-wrap items-end gap-4">
            {(["start", "end"] as const).map((edge) => (
              <Field key={edge} className="w-32" data-invalid={hoursInvalid || undefined}>
                <FieldLabel id={`${id}-hours-${edge}`}>{edge === "start" ? en ? "Start" : "開始" : en ? "End" : "終了"}</FieldLabel>
                <Select
                  items={hours(v.businessHours[edge])}
                  value={v.businessHours[edge]}
                  onValueChange={(next) => next != null && form.setValue("businessHours", { ...v.businessHours, [edge]: String(next) })}
                  {...selectOpen(`org-business-hours|${edge}`)}
                >
                  <SelectTrigger
                    aria-labelledby={`${id}-hours-${edge}`}
                    aria-describedby={[props.descriptions?.businessHours ? `${id}-hours-note` : "", hoursInvalid ? `${id}-hours-error` : ""].filter(Boolean).join(" ") || undefined}
                    aria-invalid={hoursInvalid || undefined}
                    className="w-32"
                    data-testid={`org-hours-${edge}`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {hours(v.businessHours[edge]).map((h) => (
                      <SelectItem key={h.value} value={h.value}>
                        {h.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ))}
          </div>
          {hoursInvalid && (
            <p id={`${id}-hours-error`} role="alert" className="text-ui text-destructive" data-testid="org-hours-error">
              {en ? "Business hours must start before they end" : "業務時間は、開始を終了より前の時刻にしてください"}
            </p>
          )}
        </FieldSet>
      </FieldGroup>
      <SettingsFormFooter form={form} saveLabel={en ? "Save organization details" : "組織の情報を保存"} testId="basics" blocked={blocked} locale={props.locale} />
    </form>
  )
}

// ---------------------------------------------------------------- 組織の標準（即時保存。メンバーの個人の設定が優先する）

function StandardsSection(props: ContentProps) {
  const { record, editable, scopeKey, standardItems, saveStandard, verifyStandard, describeError, unresolved } = props
  const en = props.locale === "en"
  const guarded = useGuardedSave(props, "instant")
  const [announcement, setAnnouncement] = React.useState("")
  const labels = React.useMemo(() => new Map(standardItems.map((i) => [i.key, i.label])), [standardItems])
  const s = useInstantSettings<Record<string, string>>({
    values: record.standards.values,
    versions: record.standards.versions,
    scopeKey,
    save: (key, value, context) => guarded(() => saveStandard(key, value, context)).then((r) => track(key, r)),
    verify: (key, context) => verifyStandard(key, context).then((r) => track(key, r)),
    describe: (error, kind) => (error instanceof NotSentError ? { message: error.message, short: error.short } : kind === "invalid" ? describeError?.(error) : undefined),
    messages: en ? englishSaveMessages : undefined,
    onSettled: (key, status) => {
      setAnnouncement(statusSentence(labels.get(key) ?? "", status, props.locale))
      onDenied(props)(status)
    },
    onVerified: (key, status) => setAnnouncement(statusSentence(labels.get(key) ?? "", status, props.locale)),
  })
  // ほかの場所の変更の後に取得し直した値を、保存中でない項目に反映する
  const track = useFetchedSettingsSync(s, record.standards.values, record.standards.versions)
  const editAccess = settingAccess({ canView: true, canEdit: editable, unresolved, noPermissionReason: en ? "You do not have permission to change organization settings." : noEditReason })
  const selectOpen = useSelectsClosedWhileUnresolved(unresolved, props.rememberFocus)
  return (
    <Section data-setting-section="standards">
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>{en ? "Organization defaults" : "組織の標準"}</SectionTitle>
          {/* いつ使うか（個人の設定で選んでいない場合）は、「標準」の名前で分かるため書かない。保存の方法（すぐに保存）は、
              ほかの節（保存のボタン）と異なるため示す */}
          {editable && <SectionDescription>{en ? "Changes are saved immediately." : "変更はすぐに保存されます。"}</SectionDescription>}
        </SectionHeading>
      </SectionHeader>
      <p role="status" className="sr-only" data-testid="standards-live">
        {announcement}
      </p>
      {editable ? (
        <div className="flex max-w-[40rem] flex-col gap-6">
          {standardItems.map((item) => {
            const value = s.values[item.key]
            return (
              <SettingRow
                key={item.key}
                data-setting-id={item.key}
                label={item.label}
                description={item.description}
                status={<SettingSaveStatus status={s.statusOf(item.key)} onVerify={() => s.verify(item.key)} texts={en ? englishSaveStatusTexts : undefined} verifyLabel={en ? "Verify save" : undefined} data-testid={`standard-${item.key}-status`} />}
              >
                <Select
                  {...selectOpen(item.key)}
                  items={item.options}
                  value={value}
                  readOnly={!s.canChange(item.key) || !editAccess.editable}
                  onValueChange={(next) => {
                    if (next == null || next === value) return
                    setAnnouncement("")
                    s.change(item.key, String(next))
                  }}
                >
                  <SelectTrigger className="w-64 max-w-full" data-testid={`standard-${item.key}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {item.options.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingRow>
            )
          })}
        </div>
      ) : (
        // 閲覧だけ：取得した値を、組織の情報と同じ配置の文字で示す
        <dl className="grid max-w-[40rem] grid-cols-1 gap-x-6 gap-y-4 @md/page:grid-cols-[12rem_minmax(0,1fr)]">
          {standardItems.map((item) => {
            const value = record.standards.values[item.key]
            return (
              <div key={item.key} className="contents" data-setting-id={item.key}>
                <dt className="text-ui font-medium">{item.label}</dt>
                <dd className="text-body" data-testid={`standard-${item.key}-value`}>
                  {item.options.find((o) => o.value === value)?.label ?? value}
                </dd>
              </div>
            )
          })}
        </dl>
      )}
      <NotificationDefaults {...props} />
    </Section>
  )
}

function NotificationDefaults(props: ContentProps) {
  const { record, editable, scopeKey, notificationTypes, notificationChannels, mandatoryNotifications, policyNotificationLocks, saveNotificationDefault, verifyNotificationDefault, describeError, unresolved } = props
  const en = props.locale === "en"
  const guarded = useGuardedSave(props, "instant")
  const id = React.useId()
  const [announcement, setAnnouncement] = React.useState("")
  const labelOf = (key: string) => `${notificationItemLabel(notificationTypes, notificationChannels, key, props.locale)}${en ? " default" : "の標準"}`
  const keys = React.useMemo(() => notificationTypes.flatMap((t) => notificationChannels.map((c) => notificationKey(t.id, c.id))), [notificationTypes, notificationChannels])
  const initial = React.useMemo(() => Object.fromEntries(keys.map((k) => [k, record.notificationDefaults.values[k] ?? null])), [keys, record])
  const versions = React.useMemo(() => Object.fromEntries(keys.map((k) => [k, record.notificationDefaults.versions[k] ?? 0])), [keys, record])
  const s = useInstantSettings<Record<string, boolean | null>>({
    values: initial,
    versions,
    scopeKey,
    save: (key, value, context) => guarded(() => saveNotificationDefault(key, value, context)).then((r) => track(key, r)),
    verify: (key, context) => verifyNotificationDefault(key, context).then((r) => track(key, r)),
    describe: (error, kind) => (error instanceof NotSentError ? { message: error.message, short: error.short } : kind === "invalid" ? describeError?.(error) : undefined),
    messages: en ? englishSaveMessages : undefined,
    onSettled: (key, status) => {
      setAnnouncement(statusSentence(labelOf(key), status, props.locale))
      onDenied(props)(status)
    },
    onVerified: (key, status) => setAnnouncement(statusSentence(labelOf(key), status, props.locale)),
  })
  const track = useFetchedSettingsSync(s, initial, versions)
  // 閲覧だけの表示は、取得した値を示す（変更の操作の状態を持たない）
  const valueOf = (key: string) => (editable ? s.values[key] : (record.notificationDefaults.values[key] ?? null))
  // ポリシーによる固定は、取得したポリシーの値で判断する
  const lockOf = (key: string) =>
    mandatoryNotifications[key] ?? policyNotificationLocks.find((l) => l.key === key && record.policies.values[l.policy])?.reason ?? null
  return (
    <section aria-labelledby={`${id}-title`} className="flex min-w-0 flex-col gap-3" data-setting-id="notification-defaults">
      <div className="flex flex-col gap-1">
        <h4 id={`${id}-title`} className="text-ui font-medium">
          {en ? "Notification defaults" : "通知の受け取り方の標準"}
        </h4>
        {/* いつ使うか（メンバーが個人の設定で選んでいない場合）は、節の説明「組織の標準」で示す。製品の標準との関係は、表の値で分かるため文を置かない */}
      </div>
      <p role="status" className="sr-only" data-testid="notification-defaults-live">
        {announcement}
      </p>
      <NotificationMatrix
        types={notificationTypes}
        channels={notificationChannels}
        label={en ? "Notification defaults" : "通知の受け取り方の標準"}
        locale={props.locale}
        testId="org-notification-matrix"
        readOnly={!editable}
        valueText={(on) => en ? on ? "Send" : "Do not send" : on ? "送る" : "送らない"}
        cell={(type, channel) => {
          const key = notificationKey(type, channel)
          const lock = lockOf(key)
          const value = valueOf(key)
          return { checked: lock ? true : (value ?? record.productNotificationDefaults[key] ?? false), lockReason: lock, readOnly: !s.canChange(key) || unresolved !== null }
        }}
        onToggle={(key, value) => {
          setAnnouncement("")
          s.change(key, value)
        }}
        statusOf={editable ? s.statusOf : undefined}
        onVerify={(key) => s.verify(key)}
        rowNote={(type) => {
          const changed = notificationChannels.filter((c) => {
            const key = notificationKey(type, c.id)
            const value = valueOf(key)
            return !lockOf(key) && value !== null && value !== record.productNotificationDefaults[key]
          })
          return changed.length ? en ? `Changed from product defaults: ${changed.map((c) => c.label).join(", ")}` : `製品の標準から変えた項目：${changed.map((c) => c.label).join("、")}` : null
        }}
      />
    </section>
  )
}

// ---------------------------------------------------------------- セキュリティのポリシー（即時保存。規制を強める変更は確かめる）

function PoliciesSection(props: ContentProps) {
  const { record, scopeKey, policyItems, savePolicy, verifyPolicy, describeError, unresolved } = props
  const en = props.locale === "en"
  const guarded = useGuardedSave(props, "instant")
  const [announcement, setAnnouncement] = React.useState("")
  const [confirm, setConfirm] = React.useState<PolicyItem | null>(null)
  const s = useInstantSettings<Record<string, boolean>>({
    values: record.policies.values,
    versions: record.policies.versions,
    scopeKey,
    save: (key, value, context) => guarded(() => savePolicy(key, value, context)).then((r) => track(key, r)),
    verify: (key, context) => verifyPolicy(key, context).then((r) => track(key, r)),
    describe: (error, kind) => (error instanceof NotSentError ? { message: error.message, short: error.short } : kind === "invalid" ? describeError?.(error) : undefined),
    messages: en ? englishSaveMessages : undefined,
    onSettled: (key, status) => {
      setAnnouncement(statusSentence(policyItems.find((p) => p.key === key)?.label ?? "", status, props.locale))
      onDenied(props)(status)
    },
    onVerified: (key, status) => setAnnouncement(statusSentence(policyItems.find((p) => p.key === key)?.label ?? "", status, props.locale)),
  })
  const track = useFetchedSettingsSync(s, record.policies.values, record.policies.versions)
  // 最新の権限を確認していない間は、確認の Dialog を閉じる（Portal の中は、内容を隠す inert の外にある）
  const [confirmScope, setConfirmScope] = React.useState(unresolved)
  const [pendingFocus, setPendingFocus] = React.useState<string | null>(null)
  if (confirmScope !== unresolved) {
    setConfirmScope(unresolved)
    if (unresolved !== null && confirm) {
      setConfirm(null)
      setPendingFocus(confirm.key)
    }
  }
  // 確認中のために閉じた場合は、Dialog が隠した Switch へフォーカスを戻さず、確認中の文へ移す（確認の後に、その Switch へ戻す）
  const unresolvedNow = React.useRef(unresolved)
  React.useLayoutEffect(() => {
    unresolvedNow.current = unresolved
  })
  const { rememberFocus } = props
  React.useEffect(() => {
    if (!pendingFocus) return
    rememberFocus(pendingFocus)
    setPendingFocus(null)
  }, [pendingFocus, rememberFocus])
  const change = (item: PolicyItem, value: boolean) => {
    // 規制を強める変更（オンにする）は、保存の前に影響を確かめる。緩める変更は確かめない
    if (value && item.enableConfirm) {
      setConfirm(item)
      return
    }
    setAnnouncement("")
    s.change(item.key, value)
  }
  return (
    <Section data-setting-section="policies">
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>{en ? "Security policies" : "セキュリティのポリシー"}</SectionTitle>
          <SectionDescription>{/* 全員に適用されることは、組織の設定であることと「メンバーは個人の設定で変えられません」で分かるため書かない */}
          {en ? "Members cannot change these in personal settings. Changes are saved immediately." : "メンバーは個人の設定で変えられません。変更はすぐに保存されます。"}</SectionDescription>
        </SectionHeading>
      </SectionHeader>
      <p role="status" className="sr-only" data-testid="policies-live">
        {announcement}
      </p>
      <div className="flex max-w-[40rem] flex-col gap-6">
        {policyItems.map((item) => (
          <SettingRow
            key={item.key}
            layout="inline"
            data-setting-id={item.key}
            label={item.label}
            description={[item.description, unresolved ? en ? "Wait until current permissions are verified before changing settings." : "最新の権限を確認できるまで、変更できません。" : null].filter(Boolean).join(" ")}
            status={<SettingSaveStatus status={s.statusOf(item.key)} onVerify={() => s.verify(item.key)} texts={en ? englishSaveStatusTexts : undefined} verifyLabel={en ? "Verify save" : undefined} data-testid={`policy-${item.key}-status`} />}
          >
            <Switch
              checked={s.values[item.key] === true}
              readOnly={!s.canChange(item.key) || unresolved !== null}
              className="data-readonly:cursor-not-allowed data-readonly:opacity-50"
              onCheckedChange={(value) => {
                if (!s.canChange(item.key) || unresolved !== null) return
                change(item, value)
              }}
              data-testid={`policy-${item.key}`}
            />
          </SettingRow>
        ))}
      </div>
      <AlertDialog open={confirm !== null && unresolved === null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent
          data-testid="policy-confirm"
          finalFocus={() => unresolvedNow.current === null}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.enableConfirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.enableConfirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{en ? "Cancel" : "キャンセル"}</AlertDialogCancel>
            {/* 取り消せる設定の変更のため、確定のボタンは Destructive にしない */}
            <AlertDialogAction
              onClick={() => {
                const item = confirm
                setConfirm(null)
                if (!item) return
                setAnnouncement("")
                s.change(item.key, true)
              }}
              data-testid="policy-confirm-action"
            >
              {confirm?.enableConfirm?.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  )
}
