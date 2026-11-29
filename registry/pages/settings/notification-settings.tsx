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
import { SettingsFormFooter, SettingsLoadState, SettingsPage, statusSentence, useSettingsFormUnsaved, type SettingsLoad, type SettingsNavigation } from "./settings-frame"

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
  navigation: SettingsNavigation
  context?: React.ReactNode
  userName: string
  /** 対象の組織の名前（通知の設定は、組織ごとに持つ） */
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
  /** 配信についての補足（製品の配信の方法など）。Page の説明の下に置く */
  deliveryNote?: React.ReactNode
  /** 時刻の選択肢（"HH:MM"）。既定は 30 分ごと */
  timeOptions?: readonly string[]
  describeError?: (error: unknown) => string | undefined
}

const defaultTimes = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`)

export function NotificationSettings(props: NotificationSettingsProps) {
  const { settings } = props
  return (
    <SettingsPage
      navigation={props.navigation}
      categoryId="notifications"
      title="通知"
      context={props.context}
      scopeText={`対象：${props.userName}さん（${props.workspaceName}での通知。あなただけに適用されます）`}
      data-testid="notification-settings"
    >
      {settings.status === "ready" ? (
        // スコープ（利用者と組織）が変わったら、作り直す（前の組織の設定と保存の状態を残さない）
        <NotificationContent key={props.scopeKey} {...props} record={settings.value} />
      ) : (
        <SettingsLoadState load={settings} title="通知の設定" rows={4} />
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

function ChannelSection({ record, types, channels, scopeKey, saveChannel, verifyChannel, saveChannels, devicePermission, deliveryNote, describeError }: NotificationSettingsProps & { record: NotificationSettingsRecord }) {
  const keys = React.useMemo(() => types.flatMap((t) => channels.map((c) => notificationKey(t.id, c.id))), [types, channels])
  const initial = React.useMemo(() => Object.fromEntries(keys.map((k) => [k, record.cells[k]?.user ?? null])) as ChannelValues, [keys, record])
  const versions = React.useMemo(() => Object.fromEntries(keys.map((k) => [k, record.cells[k]?.version ?? 0])), [keys, record])
  const labelOf = (key: string) => `${notificationItemLabel(types, channels, key)}の設定`
  const [announcement, setAnnouncement] = React.useState("")
  const [resetNote, setResetNote] = React.useState("")
  const [resetting, setResetting] = React.useState(false)
  const s = useInstantSettings<ChannelValues>({
    values: initial,
    versions,
    scopeKey,
    save: (key, value, context) => saveChannel(key, value, context),
    verify: (key, context) => verifyChannel(key, context),
    describe: (error, kind) => (kind === "invalid" ? describeError?.(error) : undefined),
    onSettled: (key, status) => setAnnouncement(statusSentence(labelOf(key), status)),
    onVerified: (key, status) => setAnnouncement(statusSentence(labelOf(key), status)),
  })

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
    setResetNote(texts[outcome] ?? "")
  }

  // 端末の通知の許可がないため届かないプッシュ通知（個人の設定は変えない）
  const permissionChannels = channels.filter((c) => c.requiresDevicePermission)
  const undelivered =
    devicePermission === undefined
      ? 0
      : types.reduce(
          (n, t) =>
            n +
            permissionChannels.filter((c) => {
              const { checked } = cellOf(t.id, c.id)
              return resolveDeliveryChannel({ userEnabled: checked, permission: devicePermission }).blockedBy === "permission"
            }).length,
          0
        )

  const rowNote = (type: string) => {
    // 個人の設定が、標準と異なる項目と、固定の間も保持している個人の値を示す
    const parts: string[] = []
    for (const channel of channels) {
      const { record: c, user, lock } = cellOf(type, channel.id)
      if (!c) continue
      if (lock) {
        if (user !== null && user !== lock.value) parts.push(`${channel.label}のあなたの設定（${user ? "受け取る" : "受け取らない"}）は保持しており、固定が外れると使われます。`)
      } else if (user !== null) {
        parts.push(`${channel.label}は、あなたが選んだ設定です（標準：${c.standard ? "受け取る" : "受け取らない"}）。`)
      }
    }
    return parts.length ? parts.map((p) => <p key={p}>{p}</p>) : null
  }

  return (
    <Section data-setting-section="channels">
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>通知の種類と受け取り方</SectionTitle>
          <SectionDescription>
            変更はすぐに保存されます。変えていない項目は、組織の標準（組織が決めていない項目は製品の標準）に従います。メールやプッシュ通知で届いても、通知は既読になりません。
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
        label="通知の種類と受け取り方"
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
            ? `この端末では、${permissionChannels.map((c) => c.label).join("、")}が許可されています。`
            : devicePermission === "unsupported"
              ? `この端末は、${permissionChannels.map((c) => c.label).join("、")}に対応していません。`
              : `この端末では、${permissionChannels.map((c) => c.label).join("、")}が許可されていません。端末の許可は、ブラウザや OS の設定で変えます。`}
          {undelivered > 0 && `オンにしている ${undelivered} 件は、許可されるまでこの端末には届きません（設定はオンのまま保存されています）。`}
        </p>
      )}
      <div className="flex flex-col gap-2" data-testid="notification-reset">
        <div>
          <Button variant="outline" onClick={() => void reset()} loading={resetting} disabled={plan.changes.length === 0 || blocked.length > 0} data-testid="notification-reset-button">
            通知の受け取り方を標準に戻す
          </Button>
        </div>
        <p className="text-ui text-muted-foreground" data-testid="notification-reset-plan">
          {blocked.length > 0
            ? "保存の結果を確認していない項目があるため、標準に戻せません。"
            : plan.changes.length === 0
              ? "すべての項目が標準の設定です。"
              : `あなたが選んだ ${plan.changes.length} 件を標準に戻します。まとめて受け取る設定と、通知を控える時間は変わりません。`}
        </p>
        <p role="status" className="text-ui text-muted-foreground empty:hidden" data-testid="notification-reset-status">
          {resetNote}
        </p>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- まとめて受け取る、通知を控える時間（明示的な保存）

function ScheduleSection({ record, scopeKey, saveSchedule, verifySchedule, timeOptions = defaultTimes, describeError }: NotificationSettingsProps & { record: NotificationSettingsRecord }) {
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
  })
  useSettingsFormUnsaved({ label: "通知のまとめと控える時間", form, values: form.values })
  const quiet = form.values.quietHours
  const zone = record.timeZoneLabel ?? record.timeZone
  const sameTime = quiet.enabled && quiet.start === quiet.end
  const crosses = quiet.start > quiet.end
  const dependent = resolveDependent({ parentEnabled: quiet.enabled, value: quiet, inactiveReason: "通知を控える時間を使っていません。時刻は保存したまま残ります。" })
  const times = (current: string) => (timeOptions.includes(current) ? timeOptions : [...timeOptions, current].sort())
  return (
    <Section data-setting-section="schedule">
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>受け取る量を減らす</SectionTitle>
          <SectionDescription>時刻は、組織のタイムゾーン（{zone}）で判定します。</SectionDescription>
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
                aria-describedby={`${id}-digest-note`}
                data-testid="schedule-digest"
              />
              <FieldLabel htmlFor={`${id}-digest`}>メールを 1 日 1 回にまとめて受け取る</FieldLabel>
            </FieldItem>
            <FieldDescription id={`${id}-digest-note`} className="-mt-2 ps-8">
              1 日（{zone} の 0:00〜24:00）のメールの通知を、まとめて送ります。セキュリティの通知は、まとめずにすぐ送ります。
            </FieldDescription>
          </Field>
          <FieldSet data-setting-id="quiet-hours">
            <FieldLegend variant="label">通知を控える時間</FieldLegend>
            <Field>
              <FieldItem>
                <Checkbox
                  id={`${id}-quiet`}
                  checked={quiet.enabled}
                  onCheckedChange={(on) => form.setValue("quietHours", { ...quiet, enabled: on === true })}
                  aria-describedby={`${id}-quiet-note`}
                  data-testid="schedule-quiet"
                />
                <FieldLabel htmlFor={`${id}-quiet`}>メールとプッシュ通知を控える時間を決める</FieldLabel>
              </FieldItem>
              <FieldDescription id={`${id}-quiet-note`} className="-mt-2 ps-8" data-testid="schedule-quiet-summary">
                {dependent.active
                  ? `${quiet.start}〜${crosses ? "翌日の " : ""}${quiet.end}（${zone}）は、メールとプッシュ通知を送りません。アプリ内の通知と、セキュリティの通知は、この時間も届きます。`
                  : dependent.inactiveReason}
              </FieldDescription>
            </Field>
            <div className="flex flex-wrap items-end gap-4 ps-8">
              {(["start", "end"] as const).map((edge) => (
                <Field key={edge} className="w-32">
                  <FieldLabel id={`${id}-quiet-${edge}`}>{edge === "start" ? "開始" : "終了"}</FieldLabel>
                  <Select items={times(quiet[edge]).map((t) => ({ value: t, label: t }))} value={quiet[edge]} onValueChange={(v) => v && form.setValue("quietHours", { ...quiet, [edge]: String(v) })}>
                    <SelectTrigger aria-labelledby={`${id}-quiet-${edge}`} aria-describedby={`${id}-quiet-note`} className="w-32" data-testid={`schedule-quiet-${edge}`}>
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
              <p className="ps-8 text-ui text-destructive" data-testid="schedule-same-time">
                開始と終了を別の時刻にしてください。
              </p>
            )}
          </FieldSet>
        </FieldGroup>
        <SettingsFormFooter form={form} saveLabel="受け取る量の設定を保存" testId="schedule" blocked={sameTime ? "開始と終了を別の時刻にしてください。" : null} />
      </form>
    </Section>
  )
}
