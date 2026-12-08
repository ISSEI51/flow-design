import { useCallback, useMemo } from "react"

import { NotificationSettings, type NotificationSettingsRecord } from "@/pages/settings/notification-settings"
import { OrganizationSettings, type OrganizationRecord, type PolicyItem } from "@/pages/settings/organization-settings"
import { ProfileSettings, type PasswordChange, type PreferenceItem, type PreferenceRecord } from "@/pages/settings/profile-settings"
import { partialSaveResult, withVersion, type MaybeVersioned } from "@/patterns/setting-save"

import {
  createOperationId,
  destination,
  mandatoryNotifications,
  notificationChannelLabels,
  notificationChannels,
  notificationTypeLabels,
  notificationTypes,
  passwordPolicy,
  productNotificationDefaults,
  referenceScopeKey,
  rejectionError,
  unwrap,
  type NotificationSettings as NotificationSettingsData,
  type NotificationSettingKey,
  type OrganizationSettings as OrganizationSettingsData,
  type PreferenceState,
  type ReferenceDestination,
  type RequestScope,
  type UserPreferences,
  type WeekStartsOn,
} from "../.."
import { ReferencePreview, type ReferencePageContext } from "../../adapter"
import { describeReferenceError, MockNote, orgDataScope, settingsAccessOf, SettingsShellLayout, useScreenAccess, useSettingsData, useSettingsNavigation } from "./settings-connect"

// Settings の 3 つの Page の個別のプレビュー（#/pages-profile-settings、#/pages-organization-settings、#/pages-notification-settings）。
// 3 つの設定の route を同じ枠に接続する（カテゴリの間を移動できる）。ほかのグループの route は、枠の検証用の表示になる。
// Registry の Page に、模擬のバックエンド（backend.api.settings、auth、access）と、ルーターを、データとコールバックとして渡す。

/** 3 つの設定の route（Reference Application（08）も、そのまま接続する） */
export function createSettingsRoutes(locale: "ja" | "en" = "ja") {
  return {
    "settings.profile": (context: ReferencePageContext<"settings.profile">) => context.scope && <ProfileScreen {...context} scope={context.scope} locale={locale} />,
    "settings.organization": (context: ReferencePageContext<"settings.organization">) => context.scope && <OrganizationScreen {...context} scope={context.scope} locale={locale} />,
    "settings.notifications": (context: ReferencePageContext<"settings.notifications">) => context.scope && <NotificationScreen {...context} scope={context.scope} locale={locale} />,
  }
}

export const settingsRoutes = createSettingsRoutes()

function SettingsPreview({ base, initial, locale = "ja" }: { base: string; initial: ReferenceDestination; locale?: "ja" | "en" }) {
  return <ReferencePreview base={base} initial={initial} main={false} layout={(context) => <SettingsShellLayout {...context} locale={locale} />} routes={createSettingsRoutes(locale)} locale={locale} />
}

export const ProfileSettingsPreview = ({ locale = "ja" }: { locale?: "ja" | "en" }) => <SettingsPreview base="pages-profile-settings" initial={destination("settings.profile")} locale={locale} />
export const OrganizationSettingsPreview = ({ locale = "ja" }: { locale?: "ja" | "en" }) => <SettingsPreview base="pages-organization-settings" initial={destination("settings.organization")} locale={locale} />
export const NotificationSettingsPreview = ({ locale = "ja" }: { locale?: "ja" | "en" }) => <SettingsPreview base="pages-notification-settings" initial={destination("settings.notifications")} locale={locale} />

/**
 * パスワードの変更の最後の試み（利用者ごと）。画面より長く残し、作り直した画面の照会に使う。メモリの中だけに持つ（ストレージ、URL に残さない）。
 * inFlight：送って、まだ応答（成功、拒否、例外）を受け取っていない。answered：応答を受け取った（結果が確定した）。
 * notSent：再認証に失敗し、変更を送っていない。notFound：応答が届かず、照会で「届いていない」と確かめた（同じ内容なら同じ operationId で送り直せる）
 */
type PasswordAttempt = { seq: number; operationId: string; newPassword: string; inFlight: boolean; answered: boolean; notSent: boolean; notFound: boolean }
/** seq：試みの番号（change ごとに増える）。照会の応答は、照会を送った時点の試みと番号が一致する場合だけ、記録に反映する */
type PendingPassword = { attempt: PasswordAttempt | null; seq: number }
const pendingPasswords = new WeakMap<object, Map<string, PendingPassword>>()
function pendingPasswordChange(backend: object, userId: string) {
  let byUser = pendingPasswords.get(backend)
  if (!byUser) pendingPasswords.set(backend, (byUser = new Map()))
  let record = byUser.get(userId)
  if (!record) byUser.set(userId, (record = { attempt: null, seq: 0 }))
  return record
}

/** 個人の表示の設定（基盤の型）を、Page の値の形（項目ごとの文字列と版）にする */
function toPreferenceRecord(p: PreferenceState): PreferenceRecord {
  return {
    values: Object.fromEntries(Object.entries(p.values).map(([k, v]) => [k, String(v)])),
    versions: { ...p.versions },
  }
}

const workspaceNameOf = (context: ReferencePageContext, scope: RequestScope) => context.session?.memberships.find((m) => m.workspaceId === scope.workspaceId)?.workspaceName ?? ""
const settingsErrorText = (locale: "ja" | "en" | undefined) => locale === "en" ? () => undefined : describeReferenceError

// ---------------------------------------------------------------- Profile Settings

const preferenceItems: PreferenceItem[] = [
  // 表示言語は、ラベルで用途が分かるため説明を添えない。密度は、対象の一覧（影響の範囲）を示す
  { key: "language", label: "表示言語", options: [{ value: "ja", label: "日本語" }, { value: "en", label: "English" }] },
  { key: "density", label: "一覧の表示の密度", description: "顧客やメンバーの一覧の行の高さです。", options: [{ value: "standard", label: "標準" }, { value: "compact", label: "コンパクト" }] },
  {
    key: "startPage",
    label: "ログインの後に開く画面",
    options: [
      { value: "dashboard.strategic", label: "経営の指標" },
      { value: "dashboard.operational", label: "業務の状況" },
      { value: "data.list", label: "顧客の一覧" },
    ],
  },
]
const englishPreferenceItems: PreferenceItem[] = [
  { key: "language", label: "Display language", options: [{ value: "ja", label: "Japanese" }, { value: "en", label: "English" }] },
  { key: "density", label: "List density", description: "Sets the row height in customer and member lists.", options: [{ value: "standard", label: "Standard" }, { value: "compact", label: "Compact" }] },
  { key: "startPage", label: "Page after sign in", options: [{ value: "dashboard.strategic", label: "Strategic dashboard" }, { value: "dashboard.operational", label: "Operational dashboard" }, { value: "data.list", label: "Customer list" }] },
]

function ProfileScreen(context: ReferencePageContext<"settings.profile"> & { scope: RequestScope; locale?: "ja" | "en" }) {
  const { backend, scope, params, session, locale = "ja" } = context
  const settings = backend.api.settings
  const userId = scope.userId
  const access = useScreenAccess(context, scope)
  const workspaceName = workspaceNameOf(context, scope)
  const navigation = useSettingsNavigation(context, scope, access, "profile", workspaceName, params.item, locale)
  const profile = useSettingsData({
    scope,
    dataScope: `profile:${userId}`,
    fetcher: (signal) => settings.getProfile({ userId }, { signal }).then((p) => ({ name: p.name, email: p.email, version: p.version })),
  })
  const preferences = useSettingsData({
    scope,
    dataScope: `preferences:${userId}`,
    fetcher: (signal) => settings.getPreferences({ userId }, { signal }).then(toPreferenceRecord),
  })

  // パスワードの変更：結果が不明の要求の operationId と、送った内容を、照会するまで保持する（照会の後に別の内容を送る場合は、新しい ID）。
  // 画面より長く残す（ほかのカテゴリへ移って戻った場合も、照会の前に新しい変更を送らせない）。利用者ごと、バックエンドのインスタンスごとに持つ
  const pending = pendingPasswordChange(backend, userId)
  const password: PasswordChange = useMemo(
    () => ({
      description: locale === "en" ? "Changing your password sends a security notification." : "変更すると、セキュリティの通知が届きます。",
      // 結果を確かめていない変更がある（送っている、または応答が届かなかった）
      // 送っていない試みと、「届いていない」と確かめた試みは、結果を確かめる必要がない
      pending: pending.attempt !== null && !pending.attempt.answered && !pending.attempt.notSent && !pending.attempt.notFound,
      requirements: locale === "en" ? passwordPolicy.map((r) => ({ ...r, label: ({ length: "At least 10 characters", letter: "Contains a letter", digit: "Contains a number" } as Record<string, string>)[r.id] ?? r.label })) : passwordPolicy,
      change: async ({ currentPassword, newPassword }) => {
        // 要求の内容を決めた時点で operationId を決め、再認証の前から「送っている」と記録する（再認証の間に画面を作り直しても、
        // 作り直した画面が、この変更を知らずに新しい変更を受け付けないため）。
        // 同じ operationId を使うのは、前の変更が「届いていない」と確かめられ、内容が同じ場合だけ（共通の基盤の 6 章）
        const previous = pending.attempt
        const reuse = previous !== null && previous.notFound && !previous.answered && !previous.notSent && previous.newPassword === newPassword
        const operationId = reuse ? previous.operationId : createOperationId()
        pending.seq += 1
        const attempt: PasswordAttempt = { seq: pending.seq, operationId, newPassword, inFlight: true, answered: false, notSent: false, notFound: false }
        pending.attempt = attempt
        // この変更の記録だけを更新する（遅れて届いた前の変更の応答で、新しい変更の記録を書き換えない）
        const mine = () => pending.attempt === attempt
        // 変更を送らずに終わる場合（再認証の失敗）：照会されたら「変更されていない」と答える
        const notSent = <T,>(outcome: T): T => {
          if (mine()) pending.attempt = { ...attempt, inFlight: false, notSent: true }
          return outcome
        }
        // 重要な操作の前に、本人であることを確かめる（セッションは変わらない）。届かなかった場合は、変更を送っていない
        let reauth
        try {
          reauth = await backend.api.auth.reauthenticate({ userId, password: currentPassword })
        } catch {
          return notSent({ status: "failed", message: locale === "en" ? "Identity verification failed. Check your connection and try again." : "本人の確認ができませんでした。通信の状態を確かめて、もう一度お試しください。" } as const)
        }
        if (reauth.status === "invalid-credentials") return notSent({ status: "invalid-current" } as const)
        if (reauth.status === "rate-limited") return notSent({ status: "failed", message: locale === "en" ? "Too many verification attempts. Wait and try again." : "確認の回数が上限に達しました。しばらくしてから、もう一度お試しください。" } as const)
        try {
          const result = await backend.api.auth.changePassword({ userId, newPassword }, { operationId })
          // 結果が確定した。作り直した画面が照会したときに答えられるよう、記録は残す（answered）
          if (mine()) pending.attempt = { ...attempt, inFlight: false, answered: true }
          if (result.outcome === "succeeded") return { status: "changed" }
          if (result.reason === "invalid") return { status: "invalid", message: locale === "en" ? "The new password does not meet the requirements." : result.message }
          return { status: "failed", message: locale === "en" ? "The password could not be changed." : result.message }
        } catch {
          // 応答が届かなかった。処理されたかはわからない（operationId を保持して、照会する）
          if (mine()) pending.attempt = { ...attempt, inFlight: false }
          return { status: "unknown" }
        }
      },
      verify: async () => {
        const attempt = pending.attempt
        if (!attempt) return { status: "not-applied" }
        // 送っていない（再認証に失敗した）変更：照会せずに答える
        if (attempt.notSent) {
          pending.attempt = null
          return { status: "not-applied" }
        }
        // 照会を送る時点で、この試みの応答をまだ受け取っていないか（照会の応答が届くまでの間に、変更が実行されて応答が届く場合がある。
        // 照会の応答の時点の状態ではなく、照会を送った時点の状態で判断する）
        const wasInFlight = attempt.inFlight
        try {
          // 照会の前に応答が届いた場合も、推測せずにサーバーに照会する
          const status = await backend.api.operations.status({ userId }, attempt.operationId)
          // 照会の結果は、照会を送った時点と同じ試みの記録にだけ反映する（作り直す前の画面の照会、送り直しの前の照会の応答で、
          // ほかの試みの記録を書き換えない）。結果が確定しても記録は消さない（作り直した画面の照会が、同じ結果を得られるように）
          const same = () => pending.attempt !== null && pending.attempt.seq === attempt.seq
          if (status.state === "applied" || status.state === "rejected") {
            if (same()) pending.attempt = { ...pending.attempt!, inFlight: false, answered: true }
            return status.state === "applied"
              ? { status: "changed" }
              : { status: "rejected", message: locale === "en" ? "The password change was rejected." : status.result && status.result.outcome === "rejected" ? status.result.message : "" }
          }
          // 送った要求の応答を、まだ受け取っていない：サーバーは「届いていない」（not-found）と答えたが、この後に届いて処理される
          // 場合がある。「変更されていませんでした」とは判断せず、結果が不明のままにする（応答が届いた後に、もう一度照会する）
          if (wasInFlight || !same() || pending.attempt!.inFlight) return { status: "unknown" }
          // 届いていない：同じ内容なら、同じ operationId で送り直せる（記録を残す。作り直した画面は、照会から始めない）
          pending.attempt = { ...pending.attempt!, notFound: true }
          return { status: "not-applied" }
        } catch {
          return { status: "unknown" }
        }
      },
    }),
    // pending は、利用者とバックエンドごとに同じ記録（pendingPasswordChange）である
    [backend, userId, pending, locale]
  )

  return (
    <ProfileSettings
      locale={locale}
      navigation={navigation}
      context={`${session?.name ?? ""}・${workspaceName}`}
      userName={session?.name ?? ""}
      scopeNote={locale === "en" ? "Shared across all organizations" : "すべての組織で共通です"}
      emailDescription={locale === "en" ? "Used to sign in and receive email notifications." : "ログインと、メールでの通知に使います。"}
      scopeKey={userId}
      profile={profile.load}
      saveProfile={async (values, { ifMatch }) => {
        const result = unwrap(await settings.updateProfile({ userId, expectedVersion: Number(ifMatch ?? 0), values }, { operationId: createOperationId() }))
        return withVersion({ name: result.name }, result.version)
      }}
      verifyProfile={async ({ signal }) => {
        const p = await settings.getProfile({ userId }, { signal })
        return withVersion({ name: p.name }, p.version)
      }}
      nameMaxLength={50}
      preferenceItems={locale === "en" ? englishPreferenceItems : preferenceItems}
      preferences={preferences.load}
      savePreference={async (key, value, { ifMatch }) => {
        const result = unwrap(
          await settings.setPreference({ userId, key: key as keyof UserPreferences, value: value as never, ifMatch: ifMatch === undefined ? undefined : Number(ifMatch) }, { operationId: createOperationId() })
        )
        return withVersion(String(result.value), result.version)
      }}
      verifyPreference={async (key, { signal }) => {
        const p = await settings.getPreferences({ userId }, { signal })
        const k = key as keyof UserPreferences
        return withVersion(String(p.values[k]), p.versions[k])
      }}
      password={password}
      describeError={settingsErrorText(locale)}
    />
  )
}

// ---------------------------------------------------------------- Organization Settings

const timeZoneOptions = [
  { value: "Asia/Tokyo", label: "日本（東京）" },
  { value: "Asia/Singapore", label: "シンガポール" },
  { value: "Europe/London", label: "イギリス（ロンドン）" },
  { value: "America/Los_Angeles", label: "アメリカ（ロサンゼルス）" },
]
const englishTimeZoneOptions = [
  { value: "Asia/Tokyo", label: "Japan (Tokyo)" }, { value: "Asia/Singapore", label: "Singapore" },
  { value: "Europe/London", label: "United Kingdom (London)" }, { value: "America/Los_Angeles", label: "United States (Los Angeles)" },
]
const standardItems: PreferenceItem[] = [
  { key: "defaultLanguage", label: "標準の表示言語", options: [{ value: "ja", label: "日本語" }, { value: "en", label: "English" }] },
]
const englishStandardItems: PreferenceItem[] = [{ key: "defaultLanguage", label: "Default display language", options: [{ value: "ja", label: "Japanese" }, { value: "en", label: "English" }] }]
const policyItems: PolicyItem[] = [
  {
    key: "requireMfa",
    label: "多要素認証を必須にする",
    description: "すべてのメンバーが、ログインのときに確認コードを入力します。",
    enableConfirm: {
      title: "多要素認証を必須にしますか？",
      description: "すべてのメンバーが、次のログインから確認コードの入力を求められます。多要素認証を設定していないメンバーは、設定するまで業務の画面を使えません。",
      confirmLabel: "必須にする",
    },
  },
  {
    key: "enforceSecurityEmail",
    label: "セキュリティの通知をメールで必ず送る",
    description: "メンバーは、セキュリティの通知のメールを個人の設定で止められなくなります。",
    enableConfirm: {
      title: "セキュリティの通知のメールを必須にしますか？",
      description: "すべてのメンバーに、セキュリティの通知がメールでも届くようになります。メンバーが個人の設定でメールを止めていても、使われなくなります（個人の設定は残ります）。",
      confirmLabel: "必須にする",
    },
  },
]
const englishPolicyItems: PolicyItem[] = [
  { key: "requireMfa", label: "Require multifactor authentication", description: "All members enter a verification code at sign in.", enableConfirm: { title: "Require multifactor authentication?", description: "All members will need a verification code at their next sign in. Members who have not set it up cannot access work pages until they do.", confirmLabel: "Require it" } },
  { key: "enforceSecurityEmail", label: "Require security emails", description: "Members cannot turn off security emails in their personal settings.", enableConfirm: { title: "Require security emails?", description: "All members will receive security notifications by email. A personal choice to turn off email will be retained but will not apply while this policy is enabled.", confirmLabel: "Require it" } },
]
const englishNotificationTypeLabels: Record<string, string> = { business: "Business", job: "Jobs", security: "Security", system: "System", product: "Product" }
const englishNotificationChannelLabels: Record<string, string> = { "in-app": "In app", email: "Email", push: "Push" }
const englishNotificationTypeItems = notificationTypes.map((id) => ({ id, label: englishNotificationTypeLabels[id] ?? id }))
const englishNotificationChannelItems = notificationChannels.map((id) => ({ id, label: englishNotificationChannelLabels[id] ?? id }))
const notificationTypeItems = notificationTypes.map((id) => ({ id, label: notificationTypeLabels[id] }))
const notificationChannelItems = notificationChannels.map((id) => ({ id, label: notificationChannelLabels[id] }))
const mandatoryMap = Object.fromEntries(mandatoryNotifications.map((m) => [m.key, m.reason]))
// 固定の理由は、固定の出所で書き分ける。製品が必須にしている通知（アカウントの保護）と、組織のポリシーで必須にした通知は、
// 解除できる人が異なる（前者は解除できない。後者は組織の管理者がポリシーを外せる）。英語でも同じ出所の理由を示す
const englishMandatoryReasons: Record<string, string> = { "security.in-app": "In-app security notifications cannot be turned off to protect your account" }
const englishMandatoryMap = Object.fromEntries(mandatoryNotifications.map((m) => [m.key, englishMandatoryReasons[m.key] ?? "Required by the product to protect your account"]))
const policyLocks = [{ key: "security.email", policy: "enforceSecurityEmail", reason: "組織のポリシーで、セキュリティの通知はメールで必ず届きます" }]
const englishPolicyLocks = [{ key: "security.email", policy: "enforceSecurityEmail", reason: "Organization policy requires security notifications by email" }]
/** 個人の通知の固定の理由（英語）。サービスの固定の出所（enforcedBy）で、製品の必須と組織のポリシーを区別する */
const englishEnforcedReason = (key: string, by: "product" | "organization" | null) =>
  by === "product" ? englishMandatoryMap[key] ?? "Required by the product to protect your account" : englishPolicyLocks.find((l) => l.key === key)?.reason ?? "Required by organization policy"

function toOrganizationRecord(o: OrganizationSettingsData): OrganizationRecord {
  const { defaultLanguage, requireMfa, enforceSecurityEmail } = o.policies.values
  const keys = notificationTypes.flatMap((t) => notificationChannels.map((c) => `${t}.${c}` as NotificationSettingKey))
  return {
    basics: o.basics,
    version: o.version,
    standards: { values: { defaultLanguage }, versions: { defaultLanguage: o.policies.versions.defaultLanguage } },
    policies: { values: { requireMfa, enforceSecurityEmail }, versions: { requireMfa: o.policies.versions.requireMfa, enforceSecurityEmail: o.policies.versions.enforceSecurityEmail } },
    notificationDefaults: {
      values: Object.fromEntries(keys.map((k) => [k, o.notificationDefaults[k] ?? null])),
      versions: Object.fromEntries(keys.map((k) => [k, o.notificationDefaultVersions[k] ?? 0])),
    },
    productNotificationDefaults: productNotificationDefaults,
  }
}

function OrganizationScreen(context: ReferencePageContext<"settings.organization"> & { scope: RequestScope; locale?: "ja" | "en" }) {
  const { backend, scope, params, session } = context
  const settings = backend.api.settings
  const access = useScreenAccess(context, scope)
  const canView = (access.grants?.permissions as readonly string[] | undefined)?.includes("settings.org.view") ?? false
  const organization = useSettingsData({
    scope,
    dataScope: orgDataScope(scope, access),
    enabled: access.grants !== null && canView,
    keep: true,
    fetcher: (signal) => settings.getOrganization(scope, { signal }).then(toOrganizationRecord),
  })
  // 組織の名前は、保存した組織の設定を正とする（保存の後、カテゴリの一覧と見出しの名前を更新する）
  const workspaceName = organization.load.status === "ready" ? organization.load.value.basics.name : workspaceNameOf(context, scope)
  const navigation = useSettingsNavigation(context, scope, access, "organization", workspaceName, params.item, context.locale)
  const ifMatch = (v: unknown) => (v === undefined ? undefined : Number(v))
  const verifyOrg = useCallback((signal: AbortSignal) => settings.getOrganization(scope, { signal }).then(toOrganizationRecord), [settings, scope])
  return (
    <OrganizationSettings
      locale={context.locale}
      navigation={navigation}
      context={`${session?.name ?? ""}・${workspaceName}`}
      workspaceName={workspaceName}
      scopeKey={referenceScopeKey(scope)}
      access={settingsAccessOf(access, organization.fresh)}
      viewPermissions={["settings.org.view"]}
      editPermissions={["settings.org.edit"]}
      organization={organization.load}
      timeZoneOptions={context.locale === "en" ? englishTimeZoneOptions : timeZoneOptions}
      standardItems={context.locale === "en" ? englishStandardItems : standardItems}
      policyItems={context.locale === "en" ? englishPolicyItems : policyItems}
      notificationTypes={context.locale === "en" ? englishNotificationTypeItems : notificationTypeItems}
      notificationChannels={context.locale === "en" ? englishNotificationChannelItems : notificationChannelItems}
      mandatoryNotifications={context.locale === "en" ? englishMandatoryMap : mandatoryMap}
      policyNotificationLocks={context.locale === "en" ? englishPolicyLocks : policyLocks}
      saveBasics={async (values, { ifMatch: version }) => {
        const result = unwrap(await settings.updateOrganization(scope, { expectedVersion: Number(version ?? 0), values: { ...values, weekStartsOn: values.weekStartsOn as WeekStartsOn } }, { operationId: createOperationId() }))
        return withVersion(result.basics, result.version)
      }}
      verifyBasics={async ({ signal }) => {
        const o = await verifyOrg(signal)
        return withVersion(o.basics, o.version)
      }}
      saveStandard={async (key, value, context) => {
        const result = unwrap(await settings.setPolicy(scope, { key: key as "defaultLanguage", value: value as "ja", ifMatch: ifMatch(context.ifMatch) }, { operationId: createOperationId() }))
        return withVersion(String(result.value), result.version)
      }}
      verifyStandard={async (key, { signal }) => {
        const o = await verifyOrg(signal)
        return withVersion(o.standards.values[key], o.standards.versions[key])
      }}
      savePolicy={async (key, value, context) => {
        const result = unwrap(await settings.setPolicy(scope, { key: key as "requireMfa", value, ifMatch: ifMatch(context.ifMatch) }, { operationId: createOperationId() }))
        return withVersion(Boolean(result.value), result.version)
      }}
      verifyPolicy={async (key, { signal }) => {
        const o = await verifyOrg(signal)
        return withVersion(o.policies.values[key], o.policies.versions[key])
      }}
      saveNotificationDefault={async (key, value, context) => {
        const result = unwrap(await settings.setNotificationDefault(scope, { key: key as NotificationSettingKey, value, ifMatch: ifMatch(context.ifMatch) ?? 0 }, { operationId: createOperationId() }))
        return withVersion(result.value, result.version)
      }}
      verifyNotificationDefault={async (key, { signal }) => {
        const o = await verifyOrg(signal)
        return withVersion(o.notificationDefaults.values[key] ?? null, o.notificationDefaults.versions[key] ?? 0)
      }}
      onPermissionDenied={access.reload}
      onRetryAccess={access.reload}
      descriptions={{
        // 変更の影響（集計の期間）は、対象の 3 項目とともに節で 1 回示す。タイムゾーンの説明は、節の説明にない影響（通知を控える時間）だけにする
        basics: context.locale === "en" ? "Changing the time zone, week start, or fiscal year changes dashboard and analytics reporting periods." : "タイムゾーン、週の始まり、会計年度を変更すると、ダッシュボードと分析の集計の期間が変わります。",
        timeZone: context.locale === "en" ? "Also used for quiet hours." : "通知を控える時間の判定にも使います。",
        businessHours: context.locale === "en" ? "Used to calculate daily work progress from completed work and elapsed business hours." : "その日の業務の進み具合（処理した件数と、経過した業務時間の割合）の計算に使います。",
      }}
      describeError={settingsErrorText(context.locale)}
    />
  )
}

// ---------------------------------------------------------------- Notification Settings

const typeDescriptions: Record<string, string> = {
  business: "担当している顧客の担当の変更、契約の登録と解約",
  job: "顧客の取り込みが終わったとき",
  security: "ロールの変更、パスワードの変更",
  system: "メンテナンスと障害",
  product: "新しい機能のお知らせ",
}
const englishTypeDescriptions: Record<string, string> = {
  business: "Changes in assigned customers, new contracts, and cancellations",
  job: "Customer import completed",
  security: "Role and password changes",
  system: "Maintenance and incidents",
  product: "New features",
}
const deliveryTypes = notificationTypes.map((id) => ({ id, label: notificationTypeLabels[id], description: typeDescriptions[id] }))
const deliveryChannels = notificationChannels.map((id) => ({ id, label: notificationChannelLabels[id], requiresDevicePermission: id === "push" }))
const englishDeliveryTypes = notificationTypes.map((id) => ({ id, label: englishNotificationTypeLabels[id] ?? id, description: englishTypeDescriptions[id] }))
const englishDeliveryChannels = notificationChannels.map((id) => ({ id, label: englishNotificationChannelLabels[id] ?? id, requiresDevicePermission: id === "push" }))

function toNotificationRecord(n: NotificationSettingsData, locale: "ja" | "en" = "ja"): NotificationSettingsRecord {
  return {
    cells: Object.fromEntries(
      n.channels.map((c) => [
        c.key,
        {
          user: c.user,
          standard: c.organizationDefault ?? c.productDefault,
          standardSource: c.organizationDefault !== undefined ? "organization" : "product",
          enforced: c.enforced !== undefined ? { value: c.enforced, reason: locale === "en" ? englishEnforcedReason(c.key, c.enforcedBy) : c.enforcedReason ?? "" } : null,
          version: c.version,
        },
      ])
    ),
    schedule: { digest: n.digest === "daily", quietHours: n.quietHours },
    scheduleVersion: n.scheduleVersion,
    timeZone: n.timeZone,
    timeZoneLabel: (locale === "en" ? englishTimeZoneOptions : timeZoneOptions).find((o) => o.value === n.timeZone)?.label,
  }
}

function NotificationScreen(context: ReferencePageContext<"settings.notifications"> & { scope: RequestScope; locale?: "ja" | "en" }) {
  const { backend, scope, params, session } = context
  const settings = backend.api.settings
  const access = useScreenAccess(context, scope)
  const workspaceName = workspaceNameOf(context, scope)
  const navigation = useSettingsNavigation(context, scope, access, "notifications", workspaceName, params.item, context.locale)
  const data = useSettingsData({
    scope,
    dataScope: `notifications:${referenceScopeKey(scope)}`,
    fetcher: (signal) => settings.getNotifications(scope, { signal }).then((n) => toNotificationRecord(n, context.locale)),
  })
  const fetchCell = async (key: string, signal?: AbortSignal) => {
    const n = await settings.getNotifications(scope, { signal })
    const c = n.channels.find((x) => x.key === key)
    return withVersion(c?.user ?? null, c?.version ?? 0)
  }
  return (
    <NotificationSettings
      locale={context.locale}
      navigation={navigation}
      context={`${session?.name ?? ""}・${workspaceName}`}
      userName={session?.name ?? ""}
      workspaceName={workspaceName}
      scopeKey={referenceScopeKey(scope)}
      types={context.locale === "en" ? englishDeliveryTypes : deliveryTypes}
      channels={context.locale === "en" ? englishDeliveryChannels : deliveryChannels}
      settings={data.load}
      saveChannel={async (key, value, { ifMatch }) => {
        const state = unwrap(await settings.setNotificationChannel(scope, { key: key as NotificationSettingKey, value, ifMatch: Number(ifMatch ?? 0) }, { operationId: createOperationId() }))
        return withVersion(state.user ?? null, state.version)
      }}
      verifyChannel={(key, { signal }) => fetchCell(key, signal)}
      saveChannels={async (values, { ifMatch }) => {
        const changes = Object.keys(values).map((key) => ({ key: key as NotificationSettingKey, value: values[key] ?? null, ifMatch: Number(ifMatch[key] ?? 0) }))
        const result = await settings.setNotificationChannels(scope, { changes }, { operationId: createOperationId() })
        if (result.outcome === "rejected") throw rejectionError(result)
        // 応答は項目ごとの結果だけを持つ。保存された項目の値と版は、取得し直して確かめる（応答にない項目は、結果が不明になる）
        const current = await settings.getNotifications(scope)
        const saved: Record<string, MaybeVersioned<boolean | null>> = {}
        const errors: Record<string, unknown> = {}
        for (const item of result.items) {
          if (item.outcome === "succeeded") {
            const c = current.channels.find((x) => x.key === item.id)
            if (c) saved[item.id] = withVersion(c.user ?? null, c.version)
          } else if (item.outcome === "failed") {
            errors[item.id] = rejectionError({ outcome: "rejected", operationId: null, reason: (item.reason ?? "failed") as never, code: item.code ?? null, message: context.locale === "en" ? "Could not save this setting" : item.message ?? "保存できませんでした" })
          }
        }
        return partialSaveResult<Record<string, boolean | null>>(saved, errors)
      }}
      saveSchedule={async (values, { ifMatch }) => {
        const result = unwrap(
          await settings.updateNotificationSchedule(scope, { expectedVersion: Number(ifMatch ?? 0), values: { digest: values.digest ? "daily" : "off", quietHours: values.quietHours } }, { operationId: createOperationId() })
        )
        return withVersion({ digest: result.digest === "daily", quietHours: result.quietHours }, result.scheduleVersion)
      }}
      verifySchedule={async ({ signal }) => {
        const n = await settings.getNotifications(scope, { signal })
        return withVersion({ digest: n.digest === "daily", quietHours: n.quietHours }, n.scheduleVersion)
      }}
      devicePermission="default"
      // 既読の扱い（readNote）は渡さない：この画面の判断（通知を受け取るか）を変えない補足のため。
      // まとめる対象がメールであることは、設定の名前で示す。補足は、まとめない通知（セキュリティ）だけにする
      scheduleText={{
        digestLabel: context.locale === "en" ? "Receive email notifications once a day" : "メールを 1 日 1 回にまとめて受け取る",
        digestNote: context.locale === "en" ? "Security notifications are sent immediately, not in the digest." : "セキュリティの通知は、まとめずにすぐ送ります。",
        quietLabel: context.locale === "en" ? "Set quiet hours for email and push" : "メールとプッシュ通知を控える時間を決める",
        quietEffect: context.locale === "en" ? "Email and push notifications are paused." : "メールとプッシュ通知を送りません。",
        quietNote: context.locale === "en" ? "In-app and security notifications still arrive during this time." : "アプリ内の通知と、セキュリティの通知は、この時間も届きます。",
      }}
      deliveryNote={<MockNote>{context.locale === "en" ? "Demo: settings here use simulated processing. Email and push notifications are not sent, and device permission is not requested." : "検証用の表示：この画面の設定は模擬の処理です。メールとプッシュ通知は送信しません。端末の通知の許可も求めません。"}</MockNote>}
      describeError={settingsErrorText(context.locale)}
    />
  )
}
