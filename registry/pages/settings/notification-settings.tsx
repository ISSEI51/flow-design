"use client"

import * as React from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldGroup, FieldItem, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Section, SectionDescription, SectionHeader, SectionHeading, SectionTitle } from "@/patterns/section-layout"
import { planReset, resolveDeliveryChannel, resolveDependent, type DevicePermission } from "@/patterns/setting-resolve"
import {
  useInstantSettings,
  useSettingsForm,
  type MaybeVersioned,
  type PartialSaveResult,
  type SaveContext,
  type SaveManyContext,
  type SettingVersion,
} from "@/patterns/setting-save"

import { NotificationMatrix, notificationItemLabel, notificationKey, type NotificationChannelItem, type NotificationTypeItem } from "./notification-matrix"
import {
  halfHourTimes,
  englishSaveMessages,
  SettingsFormFooter,
  SettingsLoadState,
  SettingsPage,
  statusSentence,
  useFetchedSettingsSync,
  useSettingsFormUnsaved,
  withCurrentTime,
  type SettingsLoad,
  type SettingsNavigation,
} from "./settings-frame"

// Flow Design Pages / Settings / Notification Settings
// 利用者が、選んでいる組織での通知の受け取り方を決める。定義は docs/web/pages/notification-settings.md を参照。
//
// 区別するもの
// - 通知の種類（業務、処理の完了、セキュリティなど）と、配信のチャネル（アプリ内、メール、プッシュ通知）。種類とチャネルは製品のデータ。
// - 個人の設定（保存した値）、標準（組織の標準、なければ製品の標準）、固定（必須の通知、組織のポリシー）、実際に適用される値。
//   固定の間も、個人の設定は消さずに残す（固定が外れると使われる）。
// - 製品の配信の設定と、端末（OS、ブラウザ）の通知の許可。許可がなくても、個人の設定は変えない。この Page は許可を求めない。
// - 配信されることと、既読になること。メールやプッシュ通知で届いても、通知は既読にならない。
//
// 保存の単位
// - 種類 × チャネル：項目ごとの即時保存（useInstantSettings。項目ごとの版を照合する）。null は個人の設定を外して標準に従う。
// - 標準に戻す：範囲（個人の設定がある項目）だけを、1 つの要求で保存する（changeMany。項目ごとの結果を受け取る）。
// - まとめて受け取る、通知を控える時間：明示的な保存のフォーム（useSettingsForm。版を照合する）。時刻は組織のタイムゾーンで判定する。

/** 種類 × チャネルの 1 項目 */
export type NotificationCellRecord = {
  /** 個人の設定。保存していない場合は undefined（標準に従う） */
  user: boolean | undefined
  /** 標準の値と出所（組織の標準か、製品の標準） */
  standard: boolean
  standardSource: "organization" | "product"
  /** 固定（必須の通知、組織のポリシー）。固定されていなければ null */
  enforced: { value: boolean; reason: string } | null
  /** 個人の設定の版（保存していなければ 0） */
  version: SettingVersion
}

export type NotificationSchedule = { digest: boolean; quietHours: { enabled: boolean; start: string; end: string } }

export type NotificationSettingsRecord = {
  /** キーは `${種類}.${チャネル}` */
  cells: Record<string, NotificationCellRecord>
  schedule: NotificationSchedule
  scheduleVersion: SettingVersion
  /** 時刻の判定に使うタイムゾーン（IANA の名前）と、その表示名 */
  timeZone: string
  timeZoneLabel?: string
}

type ChannelValues = Record<string, boolean | null>

export type NotificationSettingsProps = {
  locale?: "ja" | "en"
  navigation: SettingsNavigation
  context?: React.ReactNode
  /** 利用者の名前。画面には表示しない（個人の設定であることは、ナビゲーションの区分で示す）。以前の版との互換のために受け取る */
  userName?: string
  /** 対象の組織の名前（通知の設定は、組織ごとに持つ。対象の文で示す） */
  workspaceName: string
  /** 保存の単位のスコープ（利用者と組織） */
  scopeKey: string
  types: readonly NotificationTypeItem[]
  channels: readonly (NotificationChannelItem & { requiresDevicePermission?: boolean })[]
  settings: SettingsLoad<NotificationSettingsRecord>
  /** 1 項目の保存。value が null の場合は、個人の設定を外す。保存された個人の値を withVersion(値, 版) で返す */
  saveChannel: (key: string, value: boolean | null, context: SaveContext) => Promise<MaybeVersioned<boolean | null>>
  verifyChannel: (key: string, context: { signal: AbortSignal }) => Promise<MaybeVersioned<boolean | null>>
  /** 複数の項目の保存（標準に戻す）。項目ごとの結果を partialSaveResult で返す */
  saveChannels: (values: Partial<ChannelValues>, context: SaveManyContext<ChannelValues>) => Promise<PartialSaveResult<ChannelValues>>
  saveSchedule: (values: NotificationSchedule, context: SaveContext) => Promise<MaybeVersioned<NotificationSchedule>>
  verifySchedule: (context: { signal: AbortSignal }) => Promise<MaybeVersioned<NotificationSchedule>>
  /** 端末の通知の許可（製品が読み取る。渡さない場合は、許可の状態を示さない） */
  devicePermission?: DevicePermission
  /** 配信と既読の関係の説明（「メールで届いても、通知は既読になりません。」など。既読の扱いは製品が決める） */
  readNote?: string
  /** 配信についての補足（製品の配信の方法など）。Page の説明の下に置く */
  deliveryNote?: React.ReactNode
  /** 時刻の選択肢（"HH:MM"）。既定は 30 分ごと */
  timeOptions?: readonly string[]
  /**
   * まとめと控える時間の文。対象のチャネルと種類は製品が決める（例：メールだけをまとめる、セキュリティの通知は控えない）。
   * 渡さない場合は、チャネルと種類を特定しない文にする
   */
  scheduleText?: Partial<ScheduleText>
  describeError?: (error: unknown) => string | undefined
}

export type ScheduleText = {
  /** まとめる設定の名前 */
  digestLabel: string
  /**
   * まとめる設定の補足（まとめない通知など）。空の場合は説明を置かない。
   * 1 日の区切り（組織のタイムゾーン）は、節の説明で示す
   */
  digestNote: string
  /** 控える時間の設定の名前 */
  quietLabel: string
  /** 控える時間に起きること（「通知を控えます。」） */
  quietEffect: string
  /** 控える時間の補足（控えない通知など） */
  quietNote: string
}

const defaultScheduleText: ScheduleText = {
  digestLabel: "通知を 1 日 1 回にまとめて受け取る",
  digestNote: "",
  quietLabel: "通知を控える時間を決める",
  quietEffect: "通知を控えます。",
  quietNote: "",
}

export function NotificationSettings(props: NotificationSettingsProps) {
  const { settings } = props
  const en = props.locale === "en"
  return (
    <SettingsPage
      navigation={props.navigation}
      categoryId="notifications"
      title={en ? "Notifications" : "通知"}
      locale={props.locale}
      context={props.context}
      // 個人の設定であることは、ナビゲーションの区分で示す。示すのは、組織ごとに分かれること（どの組織の通知か）だけにする
      scopeText={en ? `Applies to notifications in ${props.workspaceName}.` : `${props.workspaceName}での通知に適用されます。`}
      data-testid="notification-settings"
    >
      {settings.status === "ready" ? (
        // スコープ（利用者と組織）が変わったら、作り直す（前の組織の設定と保存の状態を残さない）
        <NotificationContent key={props.scopeKey} {...props} record={settings.value} />
      ) : (
        <SettingsLoadState load={settings} title={en ? "Notification settings" : "通知の設定"} rows={4} locale={props.locale} />
      )}
    </SettingsPage>
  )
}

function NotificationContent(props: NotificationSettingsProps & { record: NotificationSettingsRecord }) {
  return (
    <>
      <ChannelSection {...props} />
      <ScheduleSection {...props} />
    </>
  )
}

// ---------------------------------------------------------------- 種類 × チャネル（項目ごとの即時保存）

function ChannelSection({ record, types, channels, scopeKey, saveChannel, verifyChannel, saveChannels, devicePermission, deliveryNote, readNote, describeError, locale = "ja" }: NotificationSettingsProps & { record: NotificationSettingsRecord }) {
  const en = locale === "en"
  const keys = React.useMemo(() => types.flatMap((t) => channels.map((c) => notificationKey(t.id, c.id))), [types, channels])
  const initial = React.useMemo(() => Object.fromEntries(keys.map((k) => [k, record.cells[k]?.user ?? null])) as ChannelValues, [keys, record])
  const versions = React.useMemo(() => Object.fromEntries(keys.map((k) => [k, record.cells[k]?.version ?? 0])), [keys, record])
  const labelOf = (key: string) => `${notificationItemLabel(types, channels, key, locale)}${en ? " setting" : "の設定"}`
  const [announcement, setAnnouncement] = React.useState("")
  const [resetNote, setResetNote] = React.useState("")
  const [resetting, setResetting] = React.useState(false)
  const resetId = React.useId()
  const s = useInstantSettings<ChannelValues>({
    values: initial,
    versions,
    scopeKey,
    save: (key, value, context) => saveChannel(key, value, context).then((r) => track(key, r)),
    verify: (key, context) => verifyChannel(key, context).then((r) => track(key, r)),
    describe: (error, kind) => (kind === "invalid" ? describeError?.(error) : undefined),
    messages: en ? englishSaveMessages : undefined,
    onSettled: (key, status) => setAnnouncement(statusSentence(labelOf(key), status, locale)),
    onVerified: (key, status) => setAnnouncement(statusSentence(labelOf(key), status, locale)),
  })

  // ほかの場所の変更の後に取得し直した値を、保存中でない項目に反映する
  const track = useFetchedSettingsSync(s, initial, versions)

  const cellOf = (type: string, channel: string) => {
    const key = notificationKey(type, channel)
    const c = record.cells[key]
    const user = s.values[key]
    const lock = c?.enforced ?? null
    const checked = lock ? lock.value : (user ?? c?.standard ?? false)
    return { key, record: c, user, lock, checked }
  }

  // 個人の設定がある項目（固定されていない項目）だけを、標準に戻す範囲にする
  const locked = keys.filter((k) => record.cells[k]?.enforced)
  const standardValues = Object.fromEntries(keys.map((k) => [k, null])) as ChannelValues
  const plan = planReset(s.values, standardValues, keys, { locked })
  const blocked = plan.changes.filter((c) => !s.canChange(String(c.key)))

  const reset = async () => {
    if (plan.changes.length === 0 || blocked.length > 0) return
    setResetting(true)
    setResetNote("")
    const outcome = await s.changeMany(Object.fromEntries(plan.changes.map((c) => [c.key, null])) as ChannelValues, (values, context) => saveChannels(values, context))
    setResetting(false)
    const texts: Partial<Record<typeof outcome, string>> = {
      saved: "標準に戻しました。",
      superseded: "標準に戻しました。戻している間に変えた項目は、変えた値を保存しています。",
      partial: "一部の項目を標準に戻せませんでした。各項目の状態を確かめてください。",
      failed: "標準に戻せませんでした。元の設定に戻しました。",
      invalid: "標準に戻せませんでした。元の設定に戻しました。",
      forbidden: "変更する権限がないため、標準に戻せませんでした。",
      conflict: "ほかの場所で変更されていたため、標準に戻しませんでした。各項目の「保存されたかを確認」で確かめてください。",
      unknown: "標準に戻せたかを確認できませんでした。各項目の「保存されたかを確認」で確かめてください。",
      blocked: "保存の結果を確認していない項目があるため、標準に戻していません。",
    }
    const englishTexts: typeof texts = {
      saved: "Restored defaults.", superseded: "Restored defaults. Changes made during the reset were saved separately.",
      partial: "Some settings could not be reset. Check each setting's status.",
      failed: "Could not restore defaults. The previous settings have been restored.", invalid: "Could not restore defaults. The previous settings have been restored.",
      forbidden: "You do not have permission to restore defaults.", conflict: "Settings changed elsewhere. Verify whether each affected setting was saved.",
      unknown: "Could not confirm whether defaults were restored. Verify each setting.", blocked: "Verify pending save results before restoring defaults.",
    }
    setResetNote((en ? englishTexts : texts)[outcome] ?? "")
  }

  // 端末の通知の許可がないため届かないプッシュ通知（個人の設定は変えない）
  const permissionChannels = channels.filter((c) => c.requiresDevicePermission)
  const undelivered =
    devicePermission === undefined
      ? []
      : types.flatMap((t) =>
          permissionChannels
            .filter((c) => resolveDeliveryChannel({ userEnabled: cellOf(t.id, c.id).checked, permission: devicePermission }).blockedBy === "permission")
            .map((c) => en ? `${t.label} via ${c.label}` : `${t.label}の${c.label}`)
        )

  const rowNote = (type: string) => {
    // 個人の設定が、標準と異なる項目と、固定の間も保持している個人の値を示す
    const parts: string[] = []
    for (const channel of channels) {
      const { record: c, user, lock } = cellOf(type, channel.id)
      if (!c) continue
      if (lock) {
        if (user !== null && user !== lock.value) parts.push(en ? `Your ${channel.label} choice (${user ? "receive" : "do not receive"}) is retained and will apply when the policy is removed.` : `${channel.label}のあなたの設定（${user ? "受け取る" : "受け取らない"}）は保持しており、固定が外れると使われます。`)
      } else if (user !== null) {
        parts.push(en ? `${channel.label} is your choice (default: ${c.standard ? "receive" : "do not receive"}).` : `${channel.label}は、あなたが選んだ設定です（標準：${c.standard ? "受け取る" : "受け取らない"}）。`)
      }
    }
    return parts.length ? parts.map((p) => <p key={p}>{p}</p>) : null
  }

  return (
    <Section data-setting-section="channels">
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>{en ? "Notification types and channels" : "通知の種類と受け取り方"}</SectionTitle>
          <SectionDescription>
            {/* 保存の方法（この節は即時保存、次の節は明示的な保存）だけを示す。標準に従う項目と選んだ項目の違いは、各行の表示と「標準に戻す」の件数で示す */}
            {en ? "Changes are saved immediately." : "変更はすぐに保存されます。"}
            {readNote && (en ? ` ${readNote}` : readNote)}
          </SectionDescription>
        </SectionHeading>
      </SectionHeader>
      {deliveryNote && <div className="text-ui text-muted-foreground" data-testid="notification-delivery-note">{deliveryNote}</div>}
      <p role="status" className="sr-only" data-testid="notification-live">
        {announcement}
      </p>
      <NotificationMatrix
        types={types}
        channels={channels}
        label={en ? "Notification types and channels" : "通知の種類と受け取り方"}
        locale={locale}
        valueText={(on) => en ? on ? "Receive" : "Do not receive" : on ? "受け取る" : "受け取らない"}
        testId="notification-matrix"
        cell={(type, channel) => {
          const { key, lock, checked } = cellOf(type, channel)
          return { checked, lockReason: lock?.reason ?? null, readOnly: !s.canChange(key) }
        }}
        onToggle={(key, value) => {
          setAnnouncement("")
          s.change(key, value)
        }}
        statusOf={s.statusOf}
        onVerify={(key) => s.verify(key)}
        rowNote={rowNote}
      />
      {devicePermission !== undefined && permissionChannels.length > 0 && (
        <p className="text-ui text-muted-foreground" data-testid="notification-device-permission" data-permission={devicePermission}>
          {devicePermission === "granted"
            ? en ? `${permissionChannels.map((c) => c.label).join(", ")} is allowed on this device.` : `この端末では、${permissionChannels.map((c) => c.label).join("、")}が許可されています。`
            : devicePermission === "unsupported"
              ? en ? `${permissionChannels.map((c) => c.label).join(", ")} is not supported on this device.` : `この端末は、${permissionChannels.map((c) => c.label).join("、")}に対応していません。`
              : en ? `${permissionChannels.map((c) => c.label).join(", ")} is not allowed on this device. Change permission in your browser or operating system settings.` : `この端末では、${permissionChannels.map((c) => c.label).join("、")}が許可されていません。端末の許可は、ブラウザや OS の設定で変えます。`}
          {undelivered.length > 0 && (en ? ` ${undelivered.join(", ")} will not arrive on this device until allowed. Your choices remain saved.` : `${undelivered.join("、")}は、許可されるまでこの端末には届きません（設定はオンのまま保存されています）。`)}
        </p>
      )}
      <div className="flex flex-col gap-2" data-testid="notification-reset">
        <div>
          <Button
            variant="outline"
            onClick={() => void reset()}
            loading={resetting}
            // 標準に戻した後も、フォーカスを失わせない（押せない理由は、下の文で示す）
            disabled={plan.changes.length === 0 || blocked.length > 0}
            focusableWhenDisabled
            aria-describedby={`${resetId}-plan`}
            data-testid="notification-reset-button"
          >
            {en ? "Restore notification defaults" : "通知の受け取り方を標準に戻す"}
          </Button>
        </div>
        <p id={`${resetId}-plan`} className="text-ui text-muted-foreground" data-testid="notification-reset-plan">
          {blocked.length > 0
            ? en ? "Verify pending save results before restoring defaults." : "保存の結果を確認していない項目があるため、標準に戻せません。"
            : plan.changes.length === 0
              ? en ? "All settings already use the defaults." : "すべての項目が標準の設定です。"
              : en ? `Restore ${plan.changes.length} ${plan.changes.length === 1 ? "choice" : "choices"} to the defaults.` : `あなたが選んだ ${plan.changes.length} 件を標準に戻します。`}
        </p>
        <p role="status" className="text-ui text-muted-foreground empty:hidden" data-testid="notification-reset-status">
          {resetNote}
        </p>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- まとめて受け取る、通知を控える時間（明示的な保存）

function ScheduleSection({ record, scopeKey, saveSchedule, verifySchedule, timeOptions = halfHourTimes, scheduleText, describeError, locale = "ja" }: NotificationSettingsProps & { record: NotificationSettingsRecord }) {
  const en = locale === "en"
  const id = React.useId()
  const form = useSettingsForm<NotificationSchedule>({
    values: record.schedule,
    version: record.scheduleVersion,
    scopeKey,
    save: saveSchedule,
    verify: verifySchedule,
    requireChanges: true,
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    describe: (error, kind) => (kind === "invalid" ? describeError?.(error) : undefined),
    messages: en ? englishSaveMessages : undefined,
  })
  const text = { ...(en ? { digestLabel: "Receive one daily digest", digestNote: "", quietLabel: "Set quiet hours", quietEffect: "Notifications are paused.", quietNote: "" } : defaultScheduleText), ...scheduleText }
  const quiet = form.values.quietHours
  const zone = record.timeZoneLabel ?? record.timeZone
  const sameTime = quiet.enabled && quiet.start === quiet.end
  // 送らない入力（開始と終了が同じ時刻）は、移動の確認の「保存して移動」でも送らない
  useSettingsFormUnsaved({ label: en ? "Delivery schedule" : "受け取る量の設定", form, values: form.values, canSave: !sameTime })
  const crosses = quiet.start > quiet.end
  // 使っていないことは、チェックボックスの状態で示す。オフの間も時刻の選択は表示したままのため、時刻が残ることは文で示さない
  const dependent = resolveDependent({ parentEnabled: quiet.enabled, value: quiet, inactiveReason: "" })
  const quietNoteId = dependent.active ? `${id}-quiet-note` : undefined
  const times = (current: string) => withCurrentTime(timeOptions, current)
  return (
    <Section data-setting-section="schedule">
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>{en ? "Reduce notifications" : "受け取る量を減らす"}</SectionTitle>
          <SectionDescription>{en ? `Times use the organization's time zone: ${zone}` : `時刻の判定には、組織のタイムゾーンを使います：${zone}`}</SectionDescription>
        </SectionHeading>
      </SectionHeader>
      <form
        noValidate
        className="flex max-w-[40rem] flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault()
          if (!sameTime) void form.submit()
        }}
        data-testid="schedule-form"
      >
        <FieldGroup>
          <Field data-setting-id="digest">
            <FieldItem>
              <Checkbox
                id={`${id}-digest`}
                checked={form.values.digest}
                onCheckedChange={(on) => form.setValue("digest", on === true)}
                aria-describedby={text.digestNote ? `${id}-digest-note` : undefined}
                data-testid="schedule-digest"
              />
              <FieldLabel htmlFor={`${id}-digest`}>{text.digestLabel}</FieldLabel>
            </FieldItem>
            {/* 1 日の区切りは、節の説明（組織のタイムゾーン）で示す。説明は、製品が決める補足（まとめない通知など）だけにする */}
            {text.digestNote && (
              <FieldDescription id={`${id}-digest-note`} className="-mt-2 ps-8" data-testid="schedule-digest-note">
                {text.digestNote}
              </FieldDescription>
            )}
          </Field>
          <FieldSet data-setting-id="quiet-hours">
            <FieldLegend variant="label">{en ? "Quiet hours" : "通知を控える時間"}</FieldLegend>
            <Field>
              <FieldItem>
                <Checkbox
                  id={`${id}-quiet`}
                  checked={quiet.enabled}
                  onCheckedChange={(on) => form.setValue("quietHours", { ...quiet, enabled: on === true })}
                  aria-describedby={quietNoteId}
                  data-testid="schedule-quiet"
                />
                <FieldLabel htmlFor={`${id}-quiet`}>{text.quietLabel}</FieldLabel>
              </FieldItem>
              {dependent.active && (
                <FieldDescription id={quietNoteId} className="-mt-2 ps-8" data-testid="schedule-quiet-summary">
                  {en ? `From ${quiet.start} to ${crosses ? "the next day at " : ""}${quiet.end} in ${zone}, ${text.quietEffect} ${text.quietNote}` : `${zone} の ${quiet.start}〜${crosses ? "翌日の " : ""}${quiet.end} は、${text.quietEffect}${text.quietNote}`}
                </FieldDescription>
              )}
            </Field>
            <div className="flex flex-wrap items-end gap-4 ps-8">
              {(["start", "end"] as const).map((edge) => (
                <Field key={edge} className="w-32" data-invalid={sameTime || undefined}>
                  <FieldLabel id={`${id}-quiet-${edge}`}>{edge === "start" ? en ? "Start" : "開始" : en ? "End" : "終了"}</FieldLabel>
                  <Select items={times(quiet[edge]).map((t) => ({ value: t, label: t }))} value={quiet[edge]} onValueChange={(v) => v && form.setValue("quietHours", { ...quiet, [edge]: String(v) })}>
                    <SelectTrigger
                      aria-labelledby={`${id}-quiet-${edge}`}
                      aria-describedby={[quietNoteId, sameTime ? `${id}-same-time` : undefined].filter(Boolean).join(" ") || undefined}
                      aria-invalid={sameTime || undefined}
                      className="w-32"
                      data-testid={`schedule-quiet-${edge}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {times(quiet[edge]).map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              ))}
            </div>
            {sameTime && (
              <p id={`${id}-same-time`} role="alert" className="ps-8 text-ui text-destructive" data-testid="schedule-same-time">
                {en ? "Choose different start and end times." : "開始と終了を別の時刻にしてください。"}
              </p>
            )}
          </FieldSet>
        </FieldGroup>
        <SettingsFormFooter form={form} saveLabel={en ? "Save delivery schedule" : "受け取る量の設定を保存"} testId="schedule" blocked={sameTime ? en ? "Choose different start and end times." : "開始と終了を別の時刻にしてください。" : null} locale={locale} />
      </form>
    </Section>
  )
}
