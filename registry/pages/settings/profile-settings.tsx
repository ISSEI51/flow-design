"use client"

import * as React from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { PasswordInput } from "@/patterns/password-input"
import { Section, SectionDescription, SectionHeader, SectionHeading, SectionTitle } from "@/patterns/section-layout"
import { useInstantSettings, useSettingsForm, type MaybeVersioned, type SaveContext, type SaveErrorText, type SettingVersion } from "@/patterns/setting-save"
import { SettingRow, SettingSaveStatus } from "@/patterns/setting-status"
import { DiscardChangesAlert, useNavigationGuard, useUnsavedChanges } from "@/patterns/unsaved-changes"

import { englishSaveMessages, englishSaveStatusTexts, SettingsFormFooter, SettingsFormFooterPlaceholder, SettingsLoadState, SettingsPage, statusSentence, useFetchedSettingsSync, useSettingsFormUnsaved, type PreferenceItem, type SettingsLoad, type SettingsNavigation } from "./settings-frame"

// Flow Design Pages / Settings / Profile Settings
// 利用者本人の設定（プロフィール、表示の設定、パスワード）。定義は docs/web/pages/profile-settings.md を参照。
//
// 保存の単位
// - プロフィール（氏名）：明示的な保存（useSettingsForm。1 つのフォームに 1 つ）。版（version）を照合する。
// - 表示の設定（製品が渡す項目）：項目ごとの即時保存（useInstantSettings。項目ごとの版を照合する）。
// - パスワード：1 回だけの操作（専用の Dialog）。現在のパスワードで確かめてから変更する。結果が不明な間は、送り直さず、照会する。
// 保存の単位ごとに状態を持ち、ある単位の保存は、ほかの単位の未保存の変更を変えない。
//
// この Page が持たないもの（製品の責務）
// - 取得と保存の API、再認証、パスワードの変更の要求の冪等キー（operationId）と照会、移動の前の確認の接続（UnsavedChangesProvider）。
// - 表示の設定の項目の定義（項目、選択肢、文言）。メールアドレスの変更、外部の認証、画像のアップロードは、提供する場合だけ製品が加える
//   （この Page は、提供していない操作の入口を置かない）。

export type ProfileValues = { name: string }
export type ProfileRecord = { name: string; email: string; version: SettingVersion }

export type { PreferenceItem }
export type PreferenceRecord = { values: Record<string, string>; versions: Record<string, SettingVersion> }

/** パスワードの変更の結果。changed：変更した／invalid-current：現在のパスワードが一致しない／unknown：変更されたかがわからない */
export type PasswordChangeOutcome =
  | { status: "changed" }
  | { status: "invalid-current" }
  | { status: "invalid"; message: string }
  | { status: "failed"; message: string }
  | { status: "unknown" }

/** 結果が不明な変更の照会の結果。not-applied：届いていない（もう一度変更できる）／rejected：拒否されていた（変更されていない） */
export type PasswordVerifyOutcome = { status: "changed" } | { status: "not-applied" } | { status: "rejected"; message: string } | { status: "unknown" }

export type PasswordChange = {
  /** まとまりの補足（変更の後に起きることなど。製品が決める） */
  description?: string
  /**
   * 結果が不明な変更がある（製品が、照会の前の operationId を保持している）。true の場合は、照会の操作から始める
   * （画面を移動して戻った場合も、結果を確かめる前に、新しい変更を送らせない）
   */
  pending?: boolean
  /** パスワードの要件（表示と入力中の確認に使う。最終的な判断はサーバーが行う） */
  requirements: readonly { id: string; label: string; test: (value: string) => boolean }[]
  /** 現在のパスワードで確かめてから、変更する。応答が届かない場合は例外にせず unknown を返す */
  change: (input: { currentPassword: string; newPassword: string }) => Promise<PasswordChangeOutcome>
  /** 結果が不明な変更を照会する（送り直さない） */
  verify: () => Promise<PasswordVerifyOutcome>
}

export type ProfileSettingsProps = {
  locale?: "ja" | "en"
  navigation: SettingsNavigation
  /** Page Header の補足（利用者と組織の名前） */
  context?: React.ReactNode
  /** 利用者の名前（対象の文） */
  userName: string
  /** 対象の文に加える、適用範囲の補足（「すべての組織で共通です」など。製品の設定の範囲） */
  scopeNote?: string
  /** メールアドレスの補足（用途など） */
  emailDescription?: string
  /** 保存の単位のスコープ（利用者）。変わったら、保存中の応答を反映せず、取得した値から始め直す */
  scopeKey: string
  profile: SettingsLoad<ProfileRecord>
  /** 氏名の保存。保存された値（正規化した値）を withVersion(値, 版) で返す。確定した失敗は例外（classifySaveError で分類できる値） */
  saveProfile: (values: ProfileValues, context: SaveContext) => Promise<MaybeVersioned<ProfileValues>>
  verifyProfile: (context: { signal: AbortSignal }) => Promise<MaybeVersioned<ProfileValues>>
  /** 氏名の上限の文字数（入力中に示す） */
  nameMaxLength?: number
  preferenceItems: readonly PreferenceItem[]
  preferences: SettingsLoad<PreferenceRecord>
  savePreference: (key: string, value: string, context: SaveContext) => Promise<MaybeVersioned<string>>
  verifyPreference: (key: string, context: { signal: AbortSignal }) => Promise<MaybeVersioned<string>>
  /** パスワードの変更。提供しない製品は渡さない（入口を置かない） */
  password?: PasswordChange
  /**
   * バリデーションで拒否された理由（サーバーの検証の文など）。状態の場所に 1 行で収まる理由は、そのまま見える文にする。
   * 収まらない場合は「使えない値です」と、全文を開く Popover。{ message, short } で原因の短い文を渡せる
   */
  describeError?: (error: unknown) => SaveErrorText | undefined
}

export function ProfileSettings(props: ProfileSettingsProps) {
  const { navigation, userName, context, scopeNote } = props
  const en = props.locale === "en"
  return (
    <SettingsPage
      locale={props.locale}
      navigation={navigation}
      categoryId="profile"
      title={en ? "Profile" : "プロフィール"}
      context={context}
      scopeText={en ? `For ${userName} (personal settings, applied only to your account${scopeNote ? `. ${scopeNote}` : ""})` : `対象：${userName}さん（個人の設定。あなたのアカウントだけに適用されます${scopeNote ? `。${scopeNote}` : ""}）`}
      data-testid="profile-settings"
    >
      <ProfileSection {...props} />
      <PreferencesSection {...props} />
      {props.password && <PasswordSection key={props.scopeKey} password={props.password} locale={props.locale} />}
    </SettingsPage>
  )
}

// ---------------------------------------------------------------- プロフィール（明示的な保存）

function ProfileSection(props: ProfileSettingsProps) {
  const { profile } = props
  const en = props.locale === "en"
  return (
    <Section data-setting-section="profile">
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>{en ? "Name and email address" : "氏名とメールアドレス"}</SectionTitle>
          <SectionDescription>{en ? "Your name is visible to other members." : "氏名は、ほかのメンバーに表示されます。"}</SectionDescription>
        </SectionHeading>
      </SectionHeader>
      {profile.status === "ready" ? (
        // スコープ（利用者）が変わったら、フォームを作り直す（前の利用者の入力を残さない）
        <ProfileForm key={props.scopeKey} {...props} record={profile.value} />
      ) : (
        <SettingsLoadState load={profile} title={en ? "Profile" : "プロフィール"} rows={2} locale={props.locale}>
          <ProfilePlaceholder {...props} />
        </SettingsLoadState>
      )}
    </Section>
  )
}

function ProfileForm({ record, scopeKey, saveProfile, verifyProfile, nameMaxLength = 50, describeError, emailDescription, locale = "ja" }: ProfileSettingsProps & { record: ProfileRecord }) {
  const en = locale === "en"
  const id = React.useId()
  const form = useSettingsForm<ProfileValues>({
    values: { name: record.name },
    version: record.version,
    scopeKey,
    save: saveProfile,
    verify: verifyProfile,
    requireChanges: true,
    // 前後の空白は、サーバーが取り除く。空白だけの違いは、変更として扱わない
    equals: (a, b) => (typeof a === "string" && typeof b === "string" ? a.trim() === b.trim() : Object.is(a, b)),
    describe: (error, kind) => (kind === "invalid" ? describeError?.(error) : undefined),
    messages: en ? englishSaveMessages : undefined,
  })
  const invalid = form.status.state === "invalid"
  const length = form.values.name.trim().length
  const tooLong = length > nameMaxLength
  // 送らない入力（上限を超えた氏名）は、移動の確認の「保存して移動」でも送らない
  useSettingsFormUnsaved({ label: en ? "Name" : "氏名", form, values: form.values, canSave: !tooLong })
  return (
    <form
      className="flex max-w-[40rem] flex-col gap-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void form.submit()
      }}
      data-testid="profile-form"
    >
      <FieldGroup>
        <Field data-invalid={invalid || tooLong || undefined} data-setting-id="profile-name">
          <FieldLabel htmlFor={`${id}-name`}>{en ? "Name" : "氏名"}</FieldLabel>
          <Input
            id={`${id}-name`}
            name="name"
            autoComplete="name"
            value={form.values.name}
            aria-invalid={invalid || tooLong || undefined}
            aria-describedby={`${id}-name-note`}
            onChange={(e) => form.setValue("name", e.target.value)}
            className="max-w-sm"
            data-testid="profile-name"
          />
          {tooLong ? (
            <FieldError id={`${id}-name-note`}>{en ? `Enter a name of ${nameMaxLength} characters or fewer (${length} entered).` : `氏名は ${nameMaxLength} 文字以内で入力してください（${length} 文字）`}</FieldError>
          ) : (
            <FieldDescription id={`${id}-name-note`}>{en ? `${nameMaxLength} characters maximum` : `${nameMaxLength} 文字以内`}</FieldDescription>
          )}
        </Field>
        <dl className="flex flex-col gap-1" data-setting-id="profile-email">
          <dt className="text-ui font-medium">{en ? "Email address" : "メールアドレス"}</dt>
          <dd className="text-body [overflow-wrap:anywhere]" data-testid="profile-email">
            {record.email}
          </dd>
          {emailDescription && <dd className="text-ui text-muted-foreground">{emailDescription}</dd>}
        </dl>
      </FieldGroup>
      <SettingsFormFooter form={form} saveLabel={en ? "Save profile" : "プロフィールを保存"} testId="profile" blocked={tooLong ? en ? `Enter a name of ${nameMaxLength} characters or fewer.` : `氏名は ${nameMaxLength} 文字以内で入力してください。` : null} locale={locale} />
    </form>
  )
}

/**
 * 読み込み中の氏名とメールアドレス。ProfileForm と同じ部品と配置で、名前と補足（読み込む前から決まっている文）は文字で示し、
 * 入力欄、メールアドレス、ボタンは同じ大きさの Skeleton にする。下の「パスワード」の操作を、読み込みの後に動かさない
 */
function ProfilePlaceholder({ nameMaxLength = 50, emailDescription, locale = "ja" }: ProfileSettingsProps) {
  const en = locale === "en"
  return (
    <div className="flex max-w-[40rem] flex-col gap-6" aria-hidden="true" data-testid="profile-placeholder">
      <FieldGroup>
        <Field>
          <FieldLabel>{en ? "Name" : "氏名"}</FieldLabel>
          <Skeleton className="h-control w-full max-w-sm" />
          <FieldDescription>{en ? `${nameMaxLength} characters maximum` : `${nameMaxLength} 文字以内`}</FieldDescription>
        </Field>
        <div className="flex flex-col gap-1">
          <p className="text-ui font-medium">{en ? "Email address" : "メールアドレス"}</p>
          <div className="text-body">
            <Skeleton className="w-56 max-w-full rounded-sm">{"\u00a0"}</Skeleton>
          </div>
          {emailDescription && <p className="text-ui text-muted-foreground">{emailDescription}</p>}
        </div>
      </FieldGroup>
      <SettingsFormFooterPlaceholder saveLabel={en ? "Save profile" : "プロフィールを保存"} locale={locale} />
    </div>
  )
}

// ---------------------------------------------------------------- 表示の設定（項目ごとの即時保存）

function PreferencesSection(props: ProfileSettingsProps) {
  const { preferences } = props
  const en = props.locale === "en"
  return (
    <Section data-setting-section="preferences">
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>{en ? "Display" : "表示"}</SectionTitle>
          <SectionDescription>{en ? "Changes are saved immediately." : "変更はすぐに保存されます。"}</SectionDescription>
        </SectionHeading>
      </SectionHeader>
      {preferences.status === "ready" ? (
        <PreferenceRows key={props.scopeKey} {...props} record={preferences.value} />
      ) : (
        <SettingsLoadState load={preferences} title={en ? "Display preferences" : "表示の設定"} rows={props.preferenceItems.length} locale={props.locale}>
          <PreferencePlaceholder preferenceItems={props.preferenceItems} />
        </SettingsLoadState>
      )}
    </Section>
  )
}

function PreferenceRows({ record, preferenceItems, scopeKey, savePreference, verifyPreference, describeError, locale = "ja" }: ProfileSettingsProps & { record: PreferenceRecord }) {
  const labels = React.useMemo(() => new Map(preferenceItems.map((i) => [i.key, i.label])), [preferenceItems])
  // 失敗と結果の不明を、常に置いた読み上げの領域で伝える（項目の下の状態は、次の変更まで残る）
  const [announcement, setAnnouncement] = React.useState("")
  const s = useInstantSettings<Record<string, string>>({
    values: record.values,
    versions: record.versions,
    scopeKey,
    // 変更の要求には、画面の移動で中止される signal を渡さない（製品の save で使わない）
    save: (key, value, context) => savePreference(key, value, context).then((r) => track(key, r)),
    verify: (key, context) => verifyPreference(key, context).then((r) => track(key, r)),
    describe: (error, kind) => (kind === "invalid" ? describeError?.(error) : undefined),
    messages: locale === "en" ? englishSaveMessages : undefined,
    onSettled: (key, status) => setAnnouncement(statusSentence(labels.get(key) ?? "", status, locale)),
    onVerified: (key, status) => setAnnouncement(statusSentence(labels.get(key) ?? "", status, locale)),
  })
  // ほかの場所の変更の後に取得し直した値を、保存中でない項目に反映する
  const track = useFetchedSettingsSync(s, record.values, record.versions)
  return (
    <div className="flex max-w-[40rem] flex-col gap-6" data-testid="preferences">
      <p role="status" className="sr-only" data-testid="preferences-live">
        {announcement}
      </p>
      {preferenceItems.map((item) => {
        const value = s.values[item.key]
        return (
          <SettingRow
            key={item.key}
            data-setting-id={item.key}
            label={item.label}
            description={item.description}
            status={<SettingSaveStatus status={s.statusOf(item.key)} onVerify={() => s.verify(item.key)} verifyLabel={locale === "en" ? "Check save result" : undefined} texts={locale === "en" ? englishSaveStatusTexts : undefined} data-testid={`preference-${item.key}-status`} />}
          >
            <Select
              items={item.options}
              value={value}
              readOnly={!s.canChange(item.key)}
              onValueChange={(v) => {
                if (v == null || v === value) return
                setAnnouncement("")
                s.change(item.key, String(v))
              }}
            >
              <SelectTrigger className="w-64 max-w-full" data-testid={`preference-${item.key}`}>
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
  )
}

/**
 * 読み込み中の表示の設定。PreferenceRows と同じ SettingRow で、名前と補足は文字で示し、Select は同じ大きさの Skeleton にする
 */
function PreferencePlaceholder({ preferenceItems }: { preferenceItems: readonly PreferenceItem[] }) {
  return (
    <div className="flex max-w-[40rem] flex-col gap-6" aria-hidden="true" data-testid="preferences-placeholder">
      {preferenceItems.map((item) => (
        <SettingRow key={item.key} label={item.label} description={item.description} status={<SettingSaveStatus status={{ state: "idle" }} />}>
          <Skeleton className="h-control w-64 max-w-full" />
        </SettingRow>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- パスワード（1 回だけの操作）

type PasswordState =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "verifying" }
  | { kind: "changed" }
  | { kind: "error"; field: "current" | "new" | null; message: string }
  | { kind: "unknown"; message: string }

const unknownText = "パスワードを変更できたかを確認できませんでした。確認するまで、もう一度変更できません。"
const englishUnknownText = "Could not confirm whether the password changed. Check the result before trying again."

function PasswordSection({ password, locale = "ja" }: { password: PasswordChange; locale?: "ja" | "en" }) {
  const en = locale === "en"
  const id = React.useId()
  const [open, setOpen] = React.useState(false)
  const [discardOpen, setDiscardOpen] = React.useState(false)
  const [current, setCurrent] = React.useState("")
  const [next, setNext] = React.useState("")
  const [state, setState] = React.useState<PasswordState>(() => (password.pending ? { kind: "unknown", message: en ? englishUnknownText : unknownText } : { kind: "idle" }))
  const [note, setNote] = React.useState("")
  const mounted = React.useRef(true)
  React.useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // 行の操作（「パスワードを変更」か、結果が不明な間の「変更されたかを確認」）。Dialog を閉じたら、ここへフォーカスを戻す
  const openButton = React.useRef<HTMLButtonElement>(null)
  const unresolved = state.kind === "unknown" || state.kind === "verifying"
  const busy = state.kind === "busy" || state.kind === "verifying"
  const dirty = current !== "" || next !== ""
  // 結果が不明な変更は、移動の前に確かめる（「保存されたかを確認できていません」。保存して移動は出さない）
  // 画面の移動の確認が出たら、この Dialog の破棄の確認は閉じる（確認を 2 つ重ねない。移動の確認が、同じ入力を扱う）
  const navigation = useNavigationGuard()
  React.useEffect(() => {
    if (navigation.pending) setDiscardOpen(false)
  }, [navigation.pending])
  // 変更を送っている間と、Dialog に入力がある間も対象にする。移動の確認は「保存しています」を示して応答を待ち、
  // 確定した失敗で終わった場合は、確認に切り替える（失敗を知らせずに移動しない。入力と誤りの表示は残る）
  useUnsavedChanges({
    dirty: unresolved || busy || (open && dirty),
    unknown: unresolved,
    saving: busy,
    label: en ? "Password change" : "パスワードの変更",
    canSave: false,
    onDiscard: () => {
      if (!unresolved) close()
    },
  })

  // 入力したパスワードは、閉じたら消す（メモリの外に残さない）
  const close = () => {
    setOpen(false)
    setDiscardOpen(false)
    setCurrent("")
    setNext("")
    setNote("")
    if (state.kind === "error") setState({ kind: "idle" })
  }

  const submit = async () => {
    if (busy) return
    if (unresolved) {
      setNote(en ? "Check the previous change result before trying again." : "前の変更の結果を確認するまで、もう一度変更できません。「変更されたかを確認」で確かめてください。")
      return
    }
    setNote("")
    if (!current) {
      setState({ kind: "error", field: "current", message: en ? "Enter your current password" : "現在のパスワードを入力してください" })
      return
    }
    const unmet = password.requirements.filter((r) => !r.test(next))
    if (unmet.length > 0) {
      setState({ kind: "error", field: "new", message: en ? `New password does not meet these requirements: ${unmet.map((r) => r.label).join(", ")}` : `新しいパスワードの要件を満たしていません（${unmet.map((r) => r.label).join("、")}）` })
      return
    }
    setState({ kind: "busy" })
    const outcome = await password.change({ currentPassword: current, newPassword: next })
    if (!mounted.current) return
    if (outcome.status === "changed") {
      close()
      setState({ kind: "changed" })
    } else if (outcome.status === "invalid-current") setState({ kind: "error", field: "current", message: en ? "Current password is incorrect" : "現在のパスワードが正しくありません" })
    else if (outcome.status === "invalid") setState({ kind: "error", field: "new", message: outcome.message })
    else if (outcome.status === "failed") setState({ kind: "error", field: null, message: outcome.message })
    else setState({ kind: "unknown", message: en ? englishUnknownText : unknownText })
  }

  const verify = async () => {
    if (state.kind !== "unknown") return
    setState({ kind: "verifying" })
    const outcome = await password.verify()
    if (!mounted.current) return
    if (outcome.status === "changed") {
      close()
      setState({ kind: "changed" })
    } else if (outcome.status === "not-applied") setState({ kind: "error", field: null, message: en ? "The password was not changed. You can try again." : "パスワードは変更されていませんでした。もう一度変更できます。" })
    else if (outcome.status === "rejected") setState({ kind: "error", field: null, message: en ? `The password was not changed. ${outcome.message}` : `パスワードは変更されていませんでした。${outcome.message}` })
    else setState({ kind: "unknown", message: en ? "Could not confirm the result. Please try checking again later." : "変更されたかを確認できませんでした。時間をおいて、もう一度確認してください。" })
  }

  // Dialog を閉じている間は、照会の結果（変更されていなかった、確かめられなかった）も行に示す
  const rowStatus =
    state.kind === "changed"
      ? en ? "Password changed" : "パスワードを変更しました"
      : open
        ? ""
        : state.kind === "verifying"
          ? en ? "Checking whether the password changed" : "変更されたかを確認しています"
          : state.kind === "unknown" || (state.kind === "error" && state.field === null)
            ? state.message
            : ""

  const errorFor = (field: "current" | "new") => (state.kind === "error" && state.field === field ? state.message : null)
  const formError = state.kind === "error" && state.field === null ? state.message : null

  return (
    <Section data-setting-section="password">
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>{en ? "Password" : "パスワード"}</SectionTitle>
          {password.description && <SectionDescription>{password.description}</SectionDescription>}
        </SectionHeading>
      </SectionHeader>
      <div className="flex max-w-[40rem] flex-col gap-3" data-setting-id="password">
        <div className="flex flex-wrap items-center gap-3">
          {/* 結果が不明な間は、同じ操作の入口を置かない（重ねて実行させない）。照会の操作を置く */}
          {!open && unresolved ? (
            <Button ref={openButton} variant="outline" loading={state.kind === "verifying"} onClick={() => void verify()} data-testid="password-verify-row">
              {en ? "Check change result" : "変更されたかを確認"}
            </Button>
          ) : (
            <Button
              ref={openButton}
              variant="outline"
              onClick={() => {
                if (state.kind === "changed") setState({ kind: "idle" })
                setOpen(true)
              }}
              data-testid="password-open"
            >
              {en ? "Change password" : "パスワードを変更"}
            </Button>
          )}
        </div>
        <p role="status" className={state.kind === "unknown" ? "text-ui text-warning" : state.kind === "error" ? "text-ui text-destructive" : "text-ui text-muted-foreground"} data-testid="password-status">
          {rowStatus}
        </p>
      </div>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!o && !busy) close()
        }}
        // 送っている間は閉じない（Escape でも破棄の確認を開かない。onOpenChange が閉じる操作を受け付けない）
        unsavedChanges={dirty && !unresolved && !busy}
        onDiscardRequest={() => setDiscardOpen(true)}
      >
        <DialogContent data-testid="password-dialog" finalFocus={openButton}>
          <DialogHeader>
            <DialogTitle>{en ? "Change password" : "パスワードを変更"}</DialogTitle>
            <DialogDescription>{en ? "Enter your current password to verify your identity." : "本人であることを確かめるため、現在のパスワードも入力してください。"}</DialogDescription>
          </DialogHeader>
          <form
            id={`${id}-form`}
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
            className="contents"
          >
            <DialogBody>
              <FieldGroup>
                {state.kind === "unknown" || state.kind === "verifying" ? (
                  <Alert variant="warning" role="alert" data-testid="password-unknown">
                    <AlertTitle>{en ? "Could not confirm the change" : "変更できたかを確認できませんでした"}</AlertTitle>
                    <AlertDescription>
                      <p>{en ? "Check the result before trying again. Your entries are still here." : "確認するまで、もう一度変更できません。入力した内容は残っています。"}</p>
                      <Button type="button" variant="outline" size="sm" className="mt-3" loading={state.kind === "verifying"} onClick={() => void verify()} data-testid="password-verify">
                        {en ? "Check change result" : "変更されたかを確認"}
                      </Button>
                    </AlertDescription>
                  </Alert>
                ) : (
                  formError && (
                    <Alert variant="destructive" role="alert" data-testid="password-error">
                      <AlertDescription>{formError}</AlertDescription>
                    </Alert>
                  )
                )}
                <Field data-invalid={errorFor("current") ? true : undefined}>
                  <FieldLabel htmlFor={`${id}-current`}>{en ? "Current password" : "現在のパスワード"}</FieldLabel>
                  <PasswordInput
                    id={`${id}-current`}
                    autoComplete="current-password"
                    value={current}
                    aria-invalid={errorFor("current") ? true : undefined}
                    aria-describedby={errorFor("current") ? `${id}-current-error` : undefined}
                    onChange={(e) => setCurrent(e.target.value)}
                    data-testid="password-current"
                  />
                  {errorFor("current") && <FieldError id={`${id}-current-error`}>{errorFor("current")}</FieldError>}
                </Field>
                <Field data-invalid={errorFor("new") ? true : undefined}>
                  <FieldLabel htmlFor={`${id}-new`}>{en ? "New password" : "新しいパスワード"}</FieldLabel>
                  <PasswordInput
                    id={`${id}-new`}
                    autoComplete="new-password"
                    toggleLabel={en ? "Show new password" : "新しいパスワードを表示"}
                    value={next}
                    aria-invalid={errorFor("new") ? true : undefined}
                    aria-describedby={`${id}-requirements${errorFor("new") ? ` ${id}-new-error` : ""}`}
                    onChange={(e) => setNext(e.target.value)}
                    data-testid="password-new"
                  />
                  <ul id={`${id}-requirements`} className="flex flex-col gap-1 text-ui text-muted-foreground" data-testid="password-requirements">
                    {password.requirements.map((r) => {
                      const met = next !== "" && r.test(next)
                      return (
                        <li key={r.id} data-met={met || undefined}>
                          {r.label}
                          <span className="sr-only">{met ? en ? " (met)" : "（満たしています）" : en ? " (not met)" : "（満たしていません）"}</span>
                          {met && (
                            <span aria-hidden="true" className="ms-1 text-success">
                              ✓
                            </span>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                  {errorFor("new") && <FieldError id={`${id}-new-error`}>{errorFor("new")}</FieldError>}
                </Field>
                <p role="status" className="text-ui text-muted-foreground empty:hidden" data-testid="password-blocked">
                  {note}
                </p>
              </FieldGroup>
            </DialogBody>
          </form>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => (dirty && !unresolved ? setDiscardOpen(true) : close())}
              data-testid="password-cancel"
            >
              {en ? "Cancel" : "キャンセル"}
            </Button>
            <Button type="submit" form={`${id}-form`} loading={state.kind === "busy"} data-testid="password-submit">
              {en ? "Change password" : "パスワードを変更"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DiscardChangesAlert open={discardOpen} onOpenChange={setDiscardOpen} onDiscard={close} title={en ? "Discard changes?" : undefined} description={en ? "The entered passwords will be cleared." : "入力したパスワードは消えます。"} keepEditingLabel={en ? "Keep editing" : undefined} discardLabel={en ? "Discard changes" : undefined} />
    </Section>
  )
}
